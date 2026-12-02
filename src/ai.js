const fs = require('fs');
const path = require('path');
const { parsearModulacion, limpiarTexto, normalizarPlaca } = require('./parser');

const ENV_PATH = path.join(__dirname, '..', '.env');
const GUIA_PATH = path.join(__dirname, 'guia-modulacion.md');

const MODELOS_GRATIS = [
    'google/gemma-4-31b-it:free',
    'google/gemma-4-26b-a4b-it:free',
    'nvidia/nemotron-3.5-lightning:free'
];

function recargarEntorno() {
    require('dotenv').config({ path: ENV_PATH, override: true });
}

function estadoClave() {
    recargarEntorno();
    const clave = (process.env.OPENROUTER_API_KEY || '').trim();
    const modelo = (process.env.OPENROUTER_MODEL || MODELOS_GRATIS[0]).trim();
    return {
        claveConfigurada: Boolean(clave),
        modelo
    };
}

function modelosDisponibles() {
    recargarEntorno();
    const preferido = (process.env.OPENROUTER_MODEL || '').trim();
    return [...new Set([preferido, ...MODELOS_GRATIS].filter((id) => id && id.endsWith(':free')))];
}

function guia() {
    try {
        return fs.readFileSync(GUIA_PATH, 'utf8').trim();
    } catch (error) {
        return 'Ordena la modulación en JSON con dt, placa, cliente, novedad y cantidad. No inventes.';
    }
}

function extraerJson(texto) {
    if (!texto) return null;
    const limpio = String(texto).trim();
    const bloque = limpio.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidato = bloque ? bloque[1] : limpio;
    const inicio = candidato.indexOf('{');
    const fin = candidato.lastIndexOf('}');
    if (inicio === -1 || fin === -1) return null;
    try {
        return JSON.parse(candidato.slice(inicio, fin + 1));
    } catch (error) {
        return null;
    }
}

function compacto(texto) {
    return String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function aparece(texto, token) {
    const pieza = compacto(token);
    return Boolean(pieza) && compacto(texto).includes(pieza);
}

function sinTildes(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase();
}

function clienteEnTexto(texto, cliente) {
    const nombre = String(cliente || '').replace(/\s+/g, ' ').trim();
    if (nombre.length < 2) return '';
    const plano = sinTildes(texto);
    const palabras = nombre.split(' ').map((parte) => sinTildes(parte)).filter((parte) => parte.length >= 3);
    const objetivos = palabras.length ? palabras : [sinTildes(nombre).replace(/\s+/g, '')];
    if (!objetivos.every((parte) => parte && plano.includes(parte))) return '';
    return nombre;
}

function notaSinCliente(novedad, cliente) {
    const nota = String(novedad || '').trim();
    const nombre = String(cliente || '').trim();
    if (!nota || !nombre) return nota;
    const escapado = nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const sinNombre = nota.replace(new RegExp(`^${escapado}\\s*`, 'i'), '').trim();
    return sinNombre || nota;
}

function textoErrorProveedor(status, detalle) {
    const texto = String(detalle || '');
    if (status === 429 || /provider returned error|rate-limited|temporarily rate/i.test(texto)) {
        return 'El modelo gratis está ocupado. Se intentó el de respaldo y esta modulación sigue sin revisar. Prueba de nuevo en un momento.';
    }
    return '';
}

function validarContraTexto(texto, campos) {
    const origen = limpiarTexto(texto);
    const dts = String(campos?.dt || '')
        .split(/[,\n]+/)
        .map((parte) => parte.replace(/\D/g, ''))
        .filter((numero) => /^800\d{6,8}$/.test(numero) && aparece(origen, numero));
    const placas = String(campos?.placa || '')
        .split(/[,\n]+/)
        .map((parte) => normalizarPlaca(parte))
        .filter((placa) => placa && aparece(origen, placa));
    const cantidad = String(campos?.cantidad || '').replace(/\s+/g, ' ').trim();
    const numeros = cantidad.match(/\d+/g) || [];
    const cantidadValida = cantidad && numeros.length > 0 && numeros.every((numero) => {
        const busqueda = new RegExp(`(?<!\\d)${numero}(?!\\d)`);
        return busqueda.test(origen);
    });
    const cliente = clienteEnTexto(origen, campos?.cliente);
    return {
        dt: [...new Set(dts)].join(', '),
        placa: [...new Set(placas)].join(', '),
        cliente,
        cantidad: cantidadValida ? cantidad : '',
        novedad: notaSinCliente(limpiarTexto(campos?.novedad || ''), cliente)
    };
}

function elegirCampo(principal, respaldo) {
    return String(principal || '').trim() || String(respaldo || '').trim();
}

function faltantes(fila, campos) {
    const falta = [];
    if (!String(fila?.fecha || '').trim()) falta.push('fecha');
    if (!campos.dt) falta.push('DT');
    if (!campos.placa) falta.push('placa');
    if (!campos.cliente) falta.push('cliente');
    if (!campos.cantidad) falta.push('cantidad');
    if (!campos.novedad) falta.push('nota');
    const ruta = fila?.ruta_imagen;
    if (!ruta || !fs.existsSync(ruta)) falta.push('imagen');
    return falta;
}

async function pedirModelo(clave, modelo, texto, opciones) {
    const contenido = [{ type: 'text', text: `${guia()}\n\nTEXTO:\n${texto || ''}` }];
    if (opciones.imagenBase64 && opciones.mime) {
        contenido.push({
            type: 'image_url',
            image_url: { url: `data:${opciones.mime};base64,${opciones.imagenBase64}` }
        });
    }
    const controlador = new AbortController();
    const reloj = setTimeout(() => controlador.abort(), 40000);
    try {
        const respuesta = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            signal: controlador.signal,
            headers: {
                Authorization: `Bearer ${clave}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': 'http://127.0.0.1:3780',
                'X-Title': 'Registro de modulaciones'
            },
            body: JSON.stringify({
                model: modelo,
                temperature: 0,
                messages: [{ role: 'user', content: contenido }]
            })
        });
        const cuerpo = await respuesta.json().catch(() => ({}));
        return { respuesta, cuerpo };
    } finally {
        clearTimeout(reloj);
    }
}

async function organizarConIA(texto, opciones = {}) {
    recargarEntorno();
    const clave = (process.env.OPENROUTER_API_KEY || '').trim();
    if (!clave) {
        return {
            ok: false,
            detener: true,
            error: 'Todavía no hay OPENROUTER_API_KEY en el archivo .env. El registro sigue guardando los datos con reglas.'
        };
    }
    const modelos = modelosDisponibles();
    if (!modelos.length) {
        return { ok: false, detener: true, error: 'El modelo configurado no es gratuito. Usa un id que termine en :free.' };
    }

    let usoExtra = false;
    let ultimo = 'OpenRouter no respondió.';
    for (const modelo of modelos) {
        let respuesta;
        let cuerpo;
        try {
            ({ respuesta, cuerpo } = await pedirModelo(clave, modelo, texto, opciones));
        } catch (error) {
            ultimo = error.name === 'AbortError'
                ? 'El modelo no respondió a tiempo.'
                : `No se pudo contactar a OpenRouter: ${error.message}`;
            if (usoExtra) return { ok: false, detener: true, error: ultimo };
            usoExtra = true;
            continue;
        }
        const detalle = cuerpo?.error?.message || '';
        const ocupado = textoErrorProveedor(respuesta.status, detalle);
        if (ocupado) {
            ultimo = ocupado;
            if (usoExtra) return { ok: false, detener: true, error: ultimo };
            usoExtra = true;
            continue;
        }
        if (!respuesta.ok) {
            const mensaje = detalle || `HTTP ${respuesta.status}`;
            return { ok: false, detener: respuesta.status === 402, error: `OpenRouter rechazó la petición: ${mensaje}` };
        }
        const textoModelo = cuerpo?.choices?.[0]?.message?.content || '';
        const json = extraerJson(typeof textoModelo === 'string' ? textoModelo : JSON.stringify(textoModelo));
        if (!json) {
            return { ok: false, detener: false, error: 'El modelo respondió, pero no devolvió un JSON utilizable.' };
        }
        return {
            ok: true,
            campos: validarContraTexto(texto, json),
            modelo: cuerpo?.model || modelo
        };
    }
    return { ok: false, detener: true, error: ultimo };
}

async function revisarModulacion(fila, opciones = {}) {
    const texto = limpiarTexto(fila?.texto_completo || '');
    const reglas = validarContraTexto(texto, parsearModulacion(texto));
    const ia = await organizarConIA(texto, opciones);
    if (!ia.ok) return ia;
    const cliente = elegirCampo(ia.campos.cliente, reglas.cliente);
    const campos = {
        dt: elegirCampo(ia.campos.dt, reglas.dt),
        placa: elegirCampo(ia.campos.placa, reglas.placa),
        cliente,
        cantidad: elegirCampo(ia.campos.cantidad, reglas.cantidad),
        novedad: notaSinCliente(elegirCampo(ia.campos.novedad, reglas.novedad), cliente)
    };
    const falta = faltantes(fila, campos);
    const iaEstado = falta.length ? 'revision-manual' : 'organizada';
    return {
        ok: true,
        campos,
        ia_estado: iaEstado,
        ia_nota: falta.length
            ? `Revisión manual. Falta ${falta.join(', ')}.`
            : `Organizada con ${ia.modelo}.`,
        completo: iaEstado === 'organizada',
        modelo: ia.modelo
    };
}

module.exports = {
    organizarConIA,
    revisarModulacion,
    validarContraTexto,
    faltantes,
    textoErrorProveedor,
    estadoClave
};
