const fs = require('fs');
const path = require('path');

const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');

const config = require('./config');
const db = require('./db');
const { ConnectionManager } = require('./connection-manager');
const { NetworkProxy, modosConexion, esErrorDeRed } = require('./network-proxy');
const { parsearModulacion, limpiarTexto, tienePalabraActivacion, esInformeDeModulacion, inicioDeLectura } = require('./parser');
const { revisarModulacion, estadoClave } = require('./ai');

const ZONA = 'America/Bogota';
const SESION = path.join(__dirname, '..', 'sesion');

const estado = {
    fase: 'iniciando',
    qr: null,
    error: null,
    numero: null,
    rescate: {
        corriendo: false,
        revisados: 0,
        guardados: 0,
        duplicados: 0,
        fueraDeRango: 0,
        noCandidatos: 0,
        errores: 0,
        nota: ''
    },
    jornada: null
};

let client = null;
let cadena = Promise.resolve();
let rescateEnCurso = null;
const proxy = new NetworkProxy();
let manager = null;

function mensajeDeArranque(error) {
    const texto = error?.message || String(error);
    if (/browser is already running/i.test(texto)) {
        return 'La sesión ya está abierta en otro proceso. Cierra la otra copia del bot o usa liberar-sesion.bat.';
    }
    if (/detached Frame|Target closed/i.test(texto)) {
        return 'La página de WhatsApp se cerró mientras iniciaba. El administrador detuvo esa copia; vuelve a intentar una sola vez.';
    }
    if (/protocolTimeout|Page\.navigate timed out|Navigation timeout/i.test(texto)) {
        return 'WhatsApp no terminó de abrir. Revisa la red y usa Reiniciar WhatsApp una sola vez.';
    }
    return texto;
}

function esperar(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function encolar(fn) {
    const corrida = cadena.then(fn, fn);
    cadena = corrida.then(
        () => undefined,
        () => undefined
    );
    return corrida;
}

function normalizarId(message) {
    if (message && message.id && typeof message.id === 'object') {
        if (!message.id._serialized && message.id.$1) {
            message.id._serialized = message.id.$1;
        }
    }
    return message?.id?._serialized || message?.id?.$1 || null;
}

function partirFecha(unixSegundos) {
    const fecha = new Date((Number(unixSegundos) || Math.floor(Date.now() / 1000)) * 1000);
    const fechaTxt = fecha.toLocaleDateString('en-CA', { timeZone: ZONA });
    const hora = fecha.toLocaleTimeString('en-GB', {
        timeZone: ZONA,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });
    return { fecha: fechaTxt, hora, fechaHora: `${fechaTxt}T${hora}` };
}

function textoDelMensaje(message) {
    if (!message || typeof message === 'string') return limpiarTexto(message);
    const datos = message._data || {};
    const partes = [datos.caption, message.body, datos.body]
        .map((parte) => limpiarTexto(parte))
        .filter(Boolean);
    return [...new Set(partes)].join('\n');
}

function pareceReporte(texto, palabras) {
    return esInformeDeModulacion(texto, palabras);
}

function esCandidato(grupoId, message) {
    const cfg = config.leer();
    if (cfg.grupoDestinoId && grupoId === cfg.grupoDestinoId) return false;
    if (cfg.grupoOrigenId && grupoId !== cfg.grupoOrigenId) return false;
    return pareceReporte(textoDelMensaje(message), cfg.palabrasClave);
}

function grupoDelMensaje(message) {
    if (message.fromMe) return message.to || message.from;
    return message.from;
}

async function parcharIds() {
    if (!client?.pupPage || client.pupPage.isClosed()) return;
    try {
        await client.pupPage.evaluate(() => {
            if (!window.WWebJS || !window.WWebJS.getMessageModel || window.WWebJS.getMessageModel._isPatched) return;
            const original = window.WWebJS.getMessageModel;
            window.WWebJS.getMessageModel = (message) => {
                const msg = original(message);
                if (msg && msg.id && !msg.id._serialized && msg.id.$1) {
                    msg.id._serialized = msg.id.$1;
                }
                return msg;
            };
            window.WWebJS.getMessageModel._isPatched = true;
        });
    } catch (error) {
        // La página todavía no está lista.
    }
}

async function descargarMedia(message, fuente) {
    if (!message.hasMedia) return null;
    const esperas = fuente === 'rescate' ? [400, 1200, 2500, 4000] : [1200, 2200, 3500, 5000];
    let ultimo = null;
    for (let intento = 0; intento < esperas.length; intento += 1) {
        await esperar(esperas[intento]);
        normalizarId(message);
        try {
            const media = await message.downloadMedia();
            if (media && media.data) return media;
        } catch (error) {
            ultimo = error;
            console.log(`Intento ${intento + 1} de descarga falló: ${error.message}`);
        }
    }
    if (ultimo) console.log(`Imagen no descargada: ${ultimo.message}`);
    return null;
}

function extensionDe(mime) {
    if (!mime) return 'bin';
    if (mime.includes('jpeg')) return 'jpg';
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('mp4')) return 'mp4';
    if (mime.includes('pdf')) return 'pdf';
    return mime.split('/')[1] || 'bin';
}

function guardarEvidencia(media, fecha, dt) {
    const carpeta = path.join(db.CARPETA_EVIDENCIAS, fecha.slice(0, 7));
    fs.mkdirSync(carpeta, { recursive: true });
    const dtLimpio = String(dt || 'sin-dt').replace(/[^\dA-Za-z,-]+/g, '').slice(0, 40) || 'sin-dt';
    const nombre = `${fecha}_${Date.now()}_${dtLimpio}.${extensionDe(media.mimetype)}`;
    const ruta = path.join(carpeta, nombre);
    fs.writeFileSync(ruta, Buffer.from(media.data, 'base64'));
    return { ruta, mime: media.mimetype || '' };
}

async function nombreGrupo(message) {
    try {
        const chat = await message.getChat();
        return chat?.name || '';
    } catch (error) {
        return '';
    }
}

async function organizarGuardada(registro) {
    const cfg = config.leer();
    if (!cfg.iaAutomatica || !estadoClave().claveConfigurada) return;
    const resultado = await revisarModulacion(registro);
    if (!resultado.ok) {
        console.log(`La IA no revisó el registro #${registro.id}: ${resultado.error}`);
        return;
    }
    db.actualizar(registro.id, {
        dt: resultado.campos.dt,
        placa: resultado.campos.placa,
        cliente: resultado.campos.cliente,
        novedad: resultado.campos.novedad,
        cantidad: resultado.campos.cantidad,
        completo: resultado.completo ? 1 : 0,
        ia_nota: resultado.ia_nota,
        ia_estado: resultado.ia_estado
    });
}

async function reenviar(registro, media, opciones = {}) {
    const cfg = config.leer();
    if (!opciones.forzar && !cfg.reenvioActivo) return 'apagado';
    if (!cfg.grupoDestinoId) return 'sin-destino';
    if (registro.chat_id === cfg.grupoDestinoId) return 'apagado';

    const texto = limpiarTexto(registro.texto_completo || '');
    if (!tienePalabraActivacion(texto, cfg.palabrasClave)) return 'sin-palabra';

    const caption = `*Reporte*\n${texto}`.slice(0, 1000);
    try {
        if (registro.ruta_imagen && fs.existsSync(registro.ruta_imagen)) {
            const archivo = MessageMedia.fromFilePath(registro.ruta_imagen);
            if (registro.mime_imagen) archivo.mimetype = registro.mime_imagen;
            await client.sendMessage(cfg.grupoDestinoId, archivo, { caption });
            return 'enviado';
        }
        if (media && media.data) {
            const archivo = new MessageMedia(media.mimetype, media.data, media.filename || 'evidencia');
            await client.sendMessage(cfg.grupoDestinoId, archivo, { caption });
            return 'enviado';
        }
        if (!registro.fallo_descarga) {
            await client.sendMessage(cfg.grupoDestinoId, caption);
            return 'enviado-texto';
        }
        console.log('Reenvío detenido: el mensaje traía imagen y no se pudo descargar.');
        return 'fallo-imagen';
    } catch (error) {
        const detalle = String(error.message || 'error').replace(/\s+/g, ' ').slice(0, 180);
        console.log(`Error al reenviar: ${detalle}`);
        return `error: ${detalle}`;
    }
}

async function procesar(message, fuente) {
    const messageId = normalizarId(message);
    if (!messageId) return { motivo: 'sin-id' };
    if (db.existe(messageId)) return { motivo: 'duplicado' };

    const texto = textoDelMensaje(message);
    const chatId = grupoDelMensaje(message);
    if (!esCandidato(chatId, message)) return { motivo: 'no-candidato' };

    const tiempos = partirFecha(message.timestamp);
    const parseado = parsearModulacion(texto);
    let media = null;
    let evidencia = null;
    let falloDescarga = 0;
    if (message.hasMedia) {
        media = await descargarMedia(message, fuente);
        if (media) {
            evidencia = guardarEvidencia(media, tiempos.fecha, parseado.dt);
        } else {
            falloDescarga = 1;
        }
    }

    const chatNombre = await nombreGrupo(message);
    const base = {
        message_id: messageId,
        fecha: tiempos.fecha,
        hora: tiempos.hora,
        fecha_hora: tiempos.fechaHora,
        dt: parseado.dt,
        placa: parseado.placa,
        cliente: parseado.cliente,
        novedad: parseado.novedad,
        cantidad: parseado.cantidad,
        texto_completo: texto,
        ruta_imagen: evidencia?.ruta || null,
        mime_imagen: evidencia?.mime || null,
        chat_id: chatId,
        chat_nombre: chatNombre,
        sin_imagen: evidencia ? 0 : 1,
        fallo_descarga: falloDescarga,
        completo: Boolean(parseado.dt && parseado.placa && parseado.cliente && parseado.novedad && parseado.cantidad && evidencia),
        fuente,
        estado: 'pendiente',
        reenvio_estado: 'apagado',
        ia_nota: '',
        ia_estado: '',
        creado_en: new Date().toISOString()
    };

    const guardado = db.insertar(base);
    if (fuente === 'tiempo-real') {
        const reenvio = await reenviar(guardado, media);
        db.actualizar(guardado.id, { reenvio_estado: reenvio });
        await organizarGuardada(guardado);
    }
    console.log(`Registro #${guardado.id} guardado (${fuente}) DT=${guardado.dt || 'sin DT'}`);
    return { motivo: 'guardado', id: guardado.id };
}

function crearCliente({ mode }) {
    const args = [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--window-size=1280,860',
        '--lang=es-CO',
        '--disable-quic'
    ];
    if (mode === 'proxy') args.push(`--proxy-server=${proxy.url()}`);
    const nuevo = new Client({
        authStrategy: new LocalAuth({ dataPath: SESION }),
        authTimeoutMs: 180000,
        takeoverOnConflict: true,
        takeoverTimeoutMs: 5000,
        puppeteer: {
            headless: false,
            protocolTimeout: 180000,
            timeout: 180000,
            defaultViewport: null,
            args
        }
    });

    nuevo.on('qr', async (qr) => {
        if (!manager?.setClientState(nuevo, 'qr')) return;
        qrcode.generate(qr, { small: true });
        try {
            estado.qr = await QRCode.toDataURL(qr);
        } catch (error) {
            estado.qr = null;
        }
        console.log('Escanea el QR en http://127.0.0.1:3780');
    });

    nuevo.on('authenticated', () => {
        if (!manager?.setClientState(nuevo, 'autenticando')) return;
        estado.qr = null;
    });

    nuevo.on('ready', async () => {
        if (!manager?.owns(nuevo)) return;
        await parcharIds();
        manager.markReady(nuevo);
        estado.qr = null;
        estado.error = null;
        estado.numero = nuevo.info?.wid?.user || null;
        console.log('WhatsApp conectado. Registro listo en http://127.0.0.1:3780');
        const cfg = config.leer();
        console.log(cfg.grupoOrigenId
            ? `Grupo principal: ${cfg.grupoOrigenNombre || cfg.grupoOrigenId}`
            : 'Todavía no eliges el grupo principal. Hasta entonces se archiva cualquier chat que diga modulación o traiga DT, excepto el grupo de reportes.');
        console.log(cfg.reenvioActivo
            ? `Reenvío activo hacia ${cfg.grupoDestinoId}`
            : 'Reenvío apagado. Se activa en Ajustes cuando las imágenes vuelvan a salir bien.');
    });

    nuevo.on('auth_failure', (mensaje) => {
        if (!manager?.setClientState(nuevo, 'error', `Falló la autenticación: ${mensaje}`)) return;
        console.log(`Falló la autenticación: ${mensaje}`);
    });

    nuevo.on('disconnected', (razon) => {
        estado.qr = null;
        console.log(`WhatsApp se desconectó (${razon}).`);
        manager?.disconnected(nuevo, razon);
    });

    nuevo.on('message_create', (message) => {
        if (!manager?.owns(nuevo) || manager.state !== 'conectado') return;
        encolar(async () => {
            try {
                await procesar(message, 'tiempo-real');
            } catch (error) {
                console.log(`No se pudo procesar un mensaje: ${error.message}`);
            }
        });
    });

    return nuevo;
}

manager = new ConnectionManager({
    modes: modosConexion(),
    shouldFallback: esErrorDeRed,
    createClient: async ({ mode }) => {
        if (mode === 'proxy') await proxy.start();
        else await proxy.close();
        client = crearCliente({ mode });
        return client;
    }
});

manager.on('state', (snapshot) => {
    client = manager.client;
    estado.fase = snapshot.state;
    if (snapshot.state === 'conectado') {
        estado.error = null;
    } else if (snapshot.error) {
        estado.error = snapshot.state === 'desconectado'
            ? `WhatsApp se desconectó (${snapshot.error}).`
            : mensajeDeArranque(snapshot.error);
    } else {
        estado.error = null;
    }
    if (!['qr', 'autenticando'].includes(snapshot.state)) estado.qr = null;
    if (['detenido', 'error', 'desconectado'].includes(snapshot.state)) estado.numero = null;
});

async function iniciar() {
    return manager.start();
}

async function reiniciar() {
    if (rescateEnCurso) throw new Error('Espera a que termine la recolección antes de reiniciar WhatsApp.');
    await cadena;
    return manager.restart();
}

async function detener() {
    await cadena;
    await manager.stop();
    await proxy.close();
}

async function listarGrupos() {
    if (!client || estado.fase !== 'conectado' || client.pupPage?.isClosed()) {
        throw new Error('WhatsApp todavía no está conectado.');
    }
    const grupos = await client.pupPage.evaluate(() => {
        try {
            const modelos = window.require('WAWebCollections').Chat.getModelsArray();
            return modelos
                .map((chat) => ({
                    nombre: chat.formattedTitle || chat.name || '',
                    id: chat.id?._serialized || chat.id?.$1 || ''
                }))
                .filter((chat) => chat.id.endsWith('@g.us'));
        } catch (error) {
            return [];
        }
    });
    return grupos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

async function rescatar(dias) {
    if (rescateEnCurso) {
        throw new Error('Ya hay un rescate en curso.');
    }
    if (!client || estado.fase !== 'conectado') {
        throw new Error('Conecta WhatsApp antes de rescatar el historial.');
    }
    const cfg = config.leer();
    if (!cfg.grupoOrigenId) {
        throw new Error('Elige primero el grupo principal en Ajustes.');
    }

    const ventana = Math.min(180, Math.max(1, Number(dias) || cfg.diasHistorial || 90));
    estado.rescate = {
        corriendo: true,
        revisados: 0,
        guardados: 0,
        duplicados: 0,
        fueraDeRango: 0,
        noCandidatos: 0,
        errores: 0,
        nota: 'Cargando mensajes del grupo...'
    };

    rescateEnCurso = (async () => {
        try {
            const chat = await client.getChatById(cfg.grupoOrigenId);
            const corte = Math.floor(Date.now() / 1000) - ventana * 86400;
            let limite = 400;
            let mensajes = [];
            let sinAvance = 0;
            while (sinAvance < 3 && limite <= 12000) {
                const lote = await chat.fetchMessages({ limit: limite });
                const antiguos = lote.map((m) => m.timestamp || 0).filter(Boolean);
                const menor = antiguos.length ? Math.min(...antiguos) : corte;
                const fechaAntigua = antiguos.length ? partirFecha(menor).fecha : 'sin fecha';
                estado.rescate.nota = `Cargados ${lote.length} mensajes. El más antiguo es ${fechaAntigua}.`;
                mensajes = lote;
                if (menor <= corte) break;
                if (lote.length < limite) {
                    sinAvance += 1;
                    await esperar(2000);
                } else {
                    sinAvance = 0;
                }
                limite += 500;
            }

            for (const mensaje of mensajes) {
                estado.rescate.revisados += 1;
                if ((mensaje.timestamp || 0) < corte) {
                    estado.rescate.fueraDeRango += 1;
                    continue;
                }
                try {
                    const resultado = await encolar(() => procesar(mensaje, 'rescate'));
                    if (resultado?.motivo === 'guardado') estado.rescate.guardados += 1;
                    else if (resultado?.motivo === 'duplicado') estado.rescate.duplicados += 1;
                    else estado.rescate.noCandidatos += 1;
                } catch (error) {
                    estado.rescate.errores += 1;
                }
            }
            estado.rescate.nota = 'Rescate terminado. Revisa los incompletos en la tabla.';
        } catch (error) {
            estado.rescate.errores += 1;
            estado.rescate.nota = error.message;
        } finally {
            estado.rescate.corriendo = false;
            rescateEnCurso = null;
        }
    })();

    return { ...estado.rescate };
}

async function diagnosticar(desdePedido) {
    if (rescateEnCurso) throw new Error('Ya hay una recolección en curso.');
    if (!client || estado.fase !== 'conectado') {
        throw new Error('Conecta WhatsApp antes de revisar la extracción.');
    }
    const cfg = config.leer();
    if (!cfg.grupoOrigenId) throw new Error('Elige primero el grupo principal en Ajustes.');
    const hoy = fechaHoy();
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(desdePedido || '')
        ? desdePedido
        : inicioDeLectura(hoy, db.ultimaFecha(), 14);
    if (desde > hoy) throw new Error('La fecha inicial es posterior a hoy.');

    let resultado = null;
    rescateEnCurso = (async () => {
        const chat = await client.getChatById(cfg.grupoOrigenId);
        let masAntiguo = 'sin fecha';
        const mensajes = await leerHistorial(chat, desde, (cantidad, fechaAntigua) => {
            masAntiguo = fechaAntigua;
            estado.jornada = {
                corriendo: true,
                cargadas: 0,
                enviadas: 0,
                yaEstaban: 0,
                sinPalabra: 0,
                fallidas: 0,
                nota: `Revisando ${cantidad} mensajes. El más antiguo es ${fechaAntigua}.`
            };
        });
        const dias = new Map();
        const asegurar = (fecha) => {
            if (!dias.has(fecha)) {
                dias.set(fecha, {
                    fecha,
                    mensajes: 0,
                    guardados: 0,
                    conPalabra: 0,
                    conDtSinPalabra: 0,
                    conPlacaSinPalabra: 0,
                    otros: 0
                });
            }
            return dias.get(fecha);
        };
        for (const mensaje of mensajes) {
            const fecha = partirFecha(mensaje.timestamp).fecha;
            if (fecha < desde || fecha > hoy) continue;
            const cubo = asegurar(fecha);
            cubo.mensajes += 1;
            const texto = textoDelMensaje(mensaje);
            const id = normalizarId(mensaje);
            if (id && db.existe(id)) cubo.guardados += 1;
            if (tienePalabraActivacion(texto, cfg.palabrasClave)) cubo.conPalabra += 1;
            else {
                const parseado = parsearModulacion(texto);
                if (parseado.dt) cubo.conDtSinPalabra += 1;
                else if (parseado.placa && (parseado.cliente || parseado.novedad || parseado.cantidad)) cubo.conPlacaSinPalabra += 1;
                else cubo.otros += 1;
            }
        }
        resultado = {
            desde,
            hasta: hoy,
            leidos: mensajes.length,
            masAntiguo,
            cubrioElInicio: masAntiguo < desde,
            dias: [...dias.values()].sort((a, b) => a.fecha.localeCompare(b.fecha))
        };
        estado.jornada = {
            corriendo: false,
            cargadas: 0,
            enviadas: 0,
            yaEstaban: 0,
            sinPalabra: 0,
            fallidas: 0,
            nota: `Revisión lista. El historial cargado llega a ${masAntiguo}.`
        };
    })();

    try {
        await rescateEnCurso;
        return resultado;
    } finally {
        rescateEnCurso = null;
    }
}

function yaEnviado(valor) {
    return valor === 'enviado' || valor === 'enviado-texto';
}

function fechaHoy() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(new Date());
}

async function leerHistorial(chat, desde, anotar) {
    const corte = Math.floor(new Date(`${desde}T00:00:00-05:00`).getTime() / 1000);
    let limite = 200;
    let mensajes = [];
    let sinAvance = 0;
    while (sinAvance < 3 && limite <= 12000) {
        const lote = await chat.fetchMessages({ limit: limite });
        const antiguos = lote.map((m) => m.timestamp || 0).filter(Boolean);
        const menor = antiguos.length ? Math.min(...antiguos) : corte;
        const fechaAntigua = antiguos.length ? partirFecha(menor).fecha : 'sin fecha';
        anotar(lote.length, fechaAntigua);
        mensajes = lote;
        if (menor < corte) break;
        if (lote.length < limite) {
            sinAvance += 1;
            await esperar(1500);
        } else {
            sinAvance = 0;
        }
        limite += 300;
    }
    return mensajes;
}

async function recolectarFaltante() {
    if (rescateEnCurso) throw new Error('Ya hay una recolección en curso.');
    if (!client || estado.fase !== 'conectado') {
        throw new Error('Conecta WhatsApp antes de recolectar.');
    }
    const cfg = config.leer();
    if (!cfg.grupoOrigenId) throw new Error('Elige primero el grupo principal en Ajustes.');
    const hoy = fechaHoy();
    const desde = inicioDeLectura(hoy, db.ultimaFecha(), 14);
    estado.jornada = {
        corriendo: true,
        cargadas: 0,
        enviadas: 0,
        yaEstaban: 0,
        sinPalabra: 0,
        fallidas: 0,
        nota: `Leyendo el grupo desde ${desde} hasta ${hoy}.`
    };
    rescateEnCurso = (async () => {
        try {
            const chat = await client.getChatById(cfg.grupoOrigenId);
            const mensajes = await leerHistorial(chat, desde, (cantidad, fechaAntigua) => {
                estado.jornada.nota = `Leyendo ${cantidad} mensajes. El más antiguo es ${fechaAntigua}.`;
            });
            let nuevas = 0;
            let yaEstaban = 0;
            let omitidos = 0;
            for (const mensaje of mensajes) {
                const fecha = partirFecha(mensaje.timestamp).fecha;
                if (fecha < desde || fecha > hoy) continue;
                try {
                    const resultado = await encolar(() => procesar(mensaje, 'rescate'));
                    if (resultado?.motivo === 'guardado') nuevas += 1;
                    else if (resultado?.motivo === 'duplicado') yaEstaban += 1;
                    else omitidos += 1;
                } catch (error) {
                    estado.jornada.fallidas += 1;
                }
            }
            estado.jornada.cargadas = nuevas;
            estado.jornada.yaEstaban = yaEstaban;
            estado.jornada.sinPalabra = omitidos;
            estado.jornada.nota = `Listo. Desde ${desde}: ${nuevas} nuevas, ${yaEstaban} ya estaban y ${omitidos} mensajes no tenían forma de modulación.`;
        } catch (error) {
            estado.jornada.nota = error.message;
        } finally {
            estado.jornada.corriendo = false;
            rescateEnCurso = null;
        }
    })();
    return { ...estado.jornada, desde, hasta: hoy };
}

async function reenviarDia(desde, hasta) {
    if (rescateEnCurso) {
        throw new Error('Ya hay una carga o un reenvío en curso.');
    }
    if (!client || estado.fase !== 'conectado') {
        throw new Error('Conecta WhatsApp antes de reenviar el día.');
    }
    const cfg = config.leer();
    if (!cfg.grupoOrigenId) throw new Error('Elige primero el grupo principal en Ajustes.');
    if (!cfg.grupoDestinoId) throw new Error('Elige el grupo de registros en Ajustes.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde || '') || !/^\d{4}-\d{2}-\d{2}$/.test(hasta || '')) {
        throw new Error('Elige un rango de fechas válido.');
    }
    if (desde > hasta) throw new Error('La fecha Desde no puede ser posterior a Hasta.');

    estado.jornada = {
        corriendo: true,
        cargadas: 0,
        enviadas: 0,
        yaEstaban: 0,
        sinPalabra: 0,
        fallidas: 0,
        nota: 'Leyendo el grupo...'
    };

    rescateEnCurso = (async () => {
        try {
            const chat = await client.getChatById(cfg.grupoOrigenId);
            const mensajes = await leerHistorial(chat, desde, (cantidad, fechaAntigua) => {
                estado.jornada.nota = `Leyendo ${cantidad} mensajes. El más antiguo es ${fechaAntigua}.`;
            });

            let nuevas = 0;
            for (const mensaje of mensajes) {
                const fecha = partirFecha(mensaje.timestamp).fecha;
                if (fecha < desde || fecha > hasta) continue;
                try {
                    const resultado = await encolar(() => procesar(mensaje, 'rescate'));
                    if (resultado?.motivo === 'guardado') nuevas += 1;
                } catch (error) {
                    estado.jornada.fallidas += 1;
                }
            }
            estado.jornada.cargadas = nuevas;

            const filas = db.listarParaExportar({ desde, hasta });
            const notaJornada = () => `Cargadas ${estado.jornada.cargadas}. Enviadas ${estado.jornada.enviadas}. Ya estaban ${estado.jornada.yaEstaban}. Sin palabra ${estado.jornada.sinPalabra}. Fallidas ${estado.jornada.fallidas}.`;
            for (const fila of filas) {
                if (yaEnviado(fila.reenvio_estado)) {
                    estado.jornada.yaEstaban += 1;
                    continue;
                }
                if (fila.reenvio_estado === 'sin-palabra') {
                    estado.jornada.sinPalabra += 1;
                    continue;
                }
                const resultado = await encolar(() => reenviar(fila, null, { forzar: true }));
                db.actualizar(fila.id, { reenvio_estado: resultado });
                if (yaEnviado(resultado)) estado.jornada.enviadas += 1;
                else if (resultado === 'sin-palabra') estado.jornada.sinPalabra += 1;
                else estado.jornada.fallidas += 1;
                estado.jornada.nota = notaJornada();
                if (resultado !== 'sin-palabra') await esperar(700);
            }
            estado.jornada.nota = `Listo. ${notaJornada()}`;
        } catch (error) {
            estado.jornada.nota = error.message;
        } finally {
            estado.jornada.corriendo = false;
            rescateEnCurso = null;
        }
    })();

    return { ...estado.jornada };
}

async function publicarAviso() {
    if (!client || estado.fase !== 'conectado') {
        throw new Error('WhatsApp no está conectado.');
    }
    const cfg = config.leer();
    const destino = cfg.grupoOrigenId || cfg.grupoDestinoId;
    if (!destino) throw new Error('Elige un grupo antes de publicar el aviso.');
    const texto = [
        '*Aviso de control*',
        'Los reportes de modulación (devoluciones y averías) de este grupo se archivan durante 3 meses para auditoría interna.',
        'El registro guarda fecha, hora, DT, placa, novedad, cantidad y la imagen de la evidencia.',
        'El uso es laboral y queda en el equipo de control.'
    ].join('\n');
    await client.sendMessage(destino, texto);
    return { ok: true };
}

function getEstado() {
    const cfg = config.leer();
    return {
        fase: estado.fase,
        qr: estado.qr,
        error: estado.error,
        numero: estado.numero,
        rescate: estado.rescate,
        jornada: estado.jornada,
        hoy: fechaHoy(),
        conexion: manager.snapshot(),
        grupoOrigenListo: Boolean(cfg.grupoOrigenId),
        reenvioActivo: cfg.reenvioActivo
    };
}

module.exports = {
    iniciar,
    reiniciar,
    detener,
    getEstado,
    listarGrupos,
    rescatar,
    reenviarDia,
    recolectarFaltante,
    diagnosticar,
    publicarAviso,
    encolar
};
