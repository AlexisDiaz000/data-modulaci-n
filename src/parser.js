const RUIDO = /^(buenos?\s+d[ií]as|buenas?\s+(tardes|noches|d[ií]as)|hola|gracias|muchas\s+gracias|ok|listo|modulaci[oó]n|modulando)\.?$/i;

function unicos(lista) {
    return [...new Set(lista.filter(Boolean))];
}

function quitarFechaInicial(linea) {
    return String(linea || '').replace(/^(?:\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{4}-\d{2}-\d{2})\s+/, '').trim();
}

function normalizarPlaca(valor) {
    const compacta = String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^[A-Z]{3}\d{3}$/.test(compacta) || /^[A-Z]{3}\d{2}[A-Z]$/.test(compacta)) return compacta;
    return '';
}

function parecePlacaODt(valor) {
    const compacto = String(valor || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /^800\d{6,8}$/.test(compacto) || Boolean(normalizarPlaca(compacto));
}

function extraerPlacas(texto) {
    const encontradas = [];
    const anotar = (letras, numeros) => {
        const placa = normalizarPlaca(`${letras}${numeros}`);
        if (placa && !encontradas.includes(placa)) encontradas.push(placa);
    };
    const cuerpo = String(texto || '');
    const etiqueta = /\b(?:veh[ií]culos?|placas?|plaka|vh)\s*[:#.=-]?\s*([A-Za-z]{3})\s*[-.\s]?\s*(\d{3}|\d{2}\s*[A-Za-z])/gi;
    for (const coincidencia of cuerpo.matchAll(etiqueta)) anotar(coincidencia[1], coincidencia[2]);
    const suelta = /\b([A-Za-z]{3})\s*[-.]?\s*(\d{3}|\d{2}\s*[A-Za-z])\b/g;
    for (const coincidencia of cuerpo.matchAll(suelta)) anotar(coincidencia[1], coincidencia[2]);
    return encontradas;
}

const VERBO = 'devuelve|devuelven|devuede|devuleven|devolvi[oó]|rechaza|rechaz[oó]';
const LINEA_VERBO = new RegExp(`^(?:se\\s+)?(?:${VERBO}|devoluci[oó]n(?:\\s+de)?|dv)\\b`, 'i');
const NO_NOMBRE = /^(se|el|la|los|las|un|una|por|asi|así|aqui|aquí|hoy|gracias|modulaci[oó]n|modulando)$/i;

function nombreValido(valor) {
    const partes = String(valor || '').split(',');
    const nota = partes.slice(1).join(',').trim();
    let nombre = partes[0].replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, '').trim();
    nombre = nombre.replace(/^cliente\s*[:=]?\s*/i, '').replace(/[.,;:\s]+$/g, '').trim();
    if (nombre.length < 2 || nombre.length > 60) return null;
    if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(nombre)) return null;
    if (NO_NOMBRE.test(nombre)) return null;
    if (parecePlacaODt(nombre)) return null;
    if (/^\d/.test(nombre) || /^(por|porque)\b/i.test(nombre)) return null;
    return { cliente: nombre, nota };
}

function sinVineta(linea) {
    return quitarFechaInicial(linea).replace(/^[•\-*]+\s*/, '').trim();
}

function esCantidad(linea) {
    return /^\d+\b/.test(sinVineta(linea));
}

function esNombreSuelto(linea) {
    const limpia = sinVineta(linea).replace(/[.\s]+$/g, '');
    if (!limpia || esCantidad(limpia) || LINEA_VERBO.test(limpia)) return null;
    if (/^(dt|conductor|veh[ií]culo|placa|fecha|gracias|vh|plaka)\b/i.test(limpia)) return null;
    if (/^\d{7,}$/.test(limpia.replace(/\s+/g, ''))) return null;
    return nombreValido(limpia);
}

function extraerCliente(linea) {
    const limpia = quitarFechaInicial(linea);
    const verbo = limpia.match(new RegExp(`^(.{2,80}?)\\s+(${VERBO})\\b(.*)$`, 'i'));
    if (!verbo) return null;
    const nombre = nombreValido(verbo[1]);
    if (!nombre) return null;
    const resto = [nombre.nota, `${verbo[2]}${verbo[3] || ''}`].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    return { cliente: nombre.cliente, resto };
}

function clienteEtiquetado(linea) {
    const limpia = quitarFechaInicial(linea);
    const match = limpia.match(/^cliente\s*[:=]\s*(.+)$/i) || limpia.match(/^cliente\s+(.+)$/i);
    if (!match || new RegExp(`\\b(?:${VERBO})\\b`, 'i').test(match[1])) return null;
    return nombreValido(match[1]);
}

function clienteTrasModulacion(linea) {
    const match = String(linea || '').match(/^modulaci[oó]n[:\s]+(.+)$/i);
    if (!match || esCantidad(match[1])) return null;
    return nombreValido(match[1]);
}

function parsearModulacion(texto) {
    const original = String(texto || '').replace(/\u00a0/g, ' ').trim();
    const lineas = original
        .split(/\r?\n/)
        .map((linea) => linea.trim())
        .filter(Boolean);

    const dts = unicos([
        ...[...original.matchAll(/\b(?:dt|d\.?\s*t\.?)\s*[:#\-]?\s*(800\d{6,8})\b/gi)].map((m) => m[1]),
        ...[...original.matchAll(/\b(800\d{6,8})\b/g)].map((m) => m[1])
    ]);

    const placas = extraerPlacas(original);

    const cantidades = unicos(
        [...original.matchAll(/(\d+)\s*(pacas?|six\s*pac(?:k|s)?|sixpac(?:k|s)?|sxp|unidades?|cajas?|bultos?|unds?|kg|litros?|botellas?|canastas?|estibas?|bandejas?|frp|fardos?)/gi)].map(
            (m) => `${m[1]} ${m[2].toLowerCase()}`
        )
    );

    const dtTexto = dts.join(', ');
    const utiles = [];
    for (const linea of lineas) {
        if (RUIDO.test(linea.replace(/[,.;:]+$/g, ''))) continue;
        if (/^conductor\b/i.test(linea)) continue;
        const lineaCompacta = linea.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (/\b(?:veh[ií]culo|placa|plaka|vh)\b/i.test(linea) && placas.some((p) => lineaCompacta.includes(p))) {
            continue;
        }
        if (dts.some((dt) => linea.replace(/\s+/g, '') === dt || linea.includes(dt) && /\b(?:dt|d\.?\s*t\.?)\b/i.test(linea))) {
            continue;
        }
        if (placas.some((placa) => lineaCompacta === placa)) {
            continue;
        }
        utiles.push(linea);
    }

    const clientes = [];
    const anotar = (nombre) => {
        if (!nombre) return;
        if (!clientes.some((actual) => actual.toLowerCase() === nombre.toLowerCase())) clientes.push(nombre);
    };
    const rol = utiles.map((linea) => ({ tipo: 'nota', texto: linea }));
    for (let i = 0; i < utiles.length; i += 1) {
        const etiquetado = clienteEtiquetado(utiles[i]);
        if (etiquetado) {
            anotar(etiquetado.cliente);
            rol[i] = { tipo: 'cliente', texto: etiquetado.nota || '' };
            continue;
        }
        const enLinea = extraerCliente(utiles[i]);
        if (enLinea) {
            anotar(enLinea.cliente);
            rol[i] = { tipo: 'nota', texto: enLinea.resto };
            continue;
        }
        const trasPalabra = clienteTrasModulacion(utiles[i]);
        const siguiente = utiles[i + 1] || '';
        if (trasPalabra && LINEA_VERBO.test(quitarFechaInicial(siguiente))) {
            anotar(trasPalabra.cliente);
            rol[i] = { tipo: 'cliente', texto: trasPalabra.nota || '' };
        }
    }
    for (let i = 0; i < utiles.length; i += 1) {
        if (!LINEA_VERBO.test(quitarFechaInicial(utiles[i])) || extraerCliente(utiles[i])) continue;
        const anterior = i > 0 ? esNombreSuelto(utiles[i - 1]) : null;
        if (i > 0 && rol[i - 1].tipo === 'cliente') continue;
        if (anterior && rol[i - 1].tipo !== 'cliente') {
            anotar(anterior.cliente);
            rol[i - 1] = { tipo: 'cliente', texto: '' };
            continue;
        }
        for (let j = i + 1; j < Math.min(utiles.length, i + 3); j += 1) {
            if (esCantidad(utiles[j])) continue;
            const siguienteNombre = esNombreSuelto(utiles[j]);
            if (!siguienteNombre) break;
            anotar(siguienteNombre.cliente);
            rol[j] = { tipo: 'cliente', texto: '' };
            break;
        }
    }

    const cliente = clientes.join(' · ');
    const novedad = rol.map((item) => item.texto).filter(Boolean).join('\n');
    const cantidad = cantidades.join(' + ');
    const placa = placas.join(', ');
    const completo = Boolean(dtTexto && placa && cliente && novedad && cantidad);

    return {
        dt: dtTexto,
        placa,
        cliente,
        novedad,
        cantidad,
        textoCompleto: original,
        completo
    };
}

function fusionarCampos(base, extra, sobrescribir) {
    const salida = { ...base };
    for (const campo of ['dt', 'placa', 'cliente', 'novedad', 'cantidad']) {
        const valor = String(extra?.[campo] || '').trim();
        if (!valor) continue;
        if (sobrescribir || !String(salida[campo] || '').trim()) {
            salida[campo] = valor;
        }
    }
    salida.completo = Boolean(salida.dt && salida.placa && salida.cliente && salida.novedad && salida.cantidad);
    return salida;
}

function limpiarTexto(texto) {
    const sinBloques = String(texto || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\/9j\/[A-Za-z0-9+/=]+/g, '')
        .replace(/\b(?:iVBOR|UklGR|R0lGOD)[A-Za-z0-9+/=]+/g, '');
    return sinBloques
        .split(/\r?\n/)
        .map((linea) => linea.trim())
        .filter((linea) => {
            if (!linea) return false;
            const compacta = linea.replace(/\s+/g, '');
            if (compacta.length < 80) return true;
            return !/^[A-Za-z0-9+/]+={0,2}$/.test(compacta);
        })
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function sinTildes(valor) {
    return String(valor || '')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase();
}

function tienePalabraActivacion(texto, palabras) {
    const plano = sinTildes(limpiarTexto(texto));
    const lista = Array.isArray(palabras) && palabras.length
        ? palabras
        : ['modulación', 'modulacion', 'modulando'];
    return lista.some((palabra) => {
        const clave = sinTildes(palabra).trim();
        return clave && plano.includes(clave);
    });
}

function esInformeDeModulacion(texto, palabras) {
    if (tienePalabraActivacion(texto, palabras)) return true;
    const parseado = parsearModulacion(texto);
    if (parseado.dt) return true;
    return Boolean(parseado.placa && (parseado.cliente || parseado.novedad || parseado.cantidad));
}

function inicioDeLectura(hoy, ultima, dias = 14) {
    const ventana = Math.min(180, Math.max(1, Number(dias) || 14));
    const [anio, mes, dia] = String(hoy || '').split('-').map(Number);
    if (!anio || !mes || !dia) return String(ultima || '');
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    fecha.setUTCDate(fecha.getUTCDate() - ventana);
    const limite = fecha.toISOString().slice(0, 10);
    if (!ultima) return limite;
    return ultima < limite ? ultima : limite;
}

module.exports = {
    parsearModulacion,
    fusionarCampos,
    limpiarTexto,
    tienePalabraActivacion,
    esInformeDeModulacion,
    inicioDeLectura,
    normalizarPlaca
};
