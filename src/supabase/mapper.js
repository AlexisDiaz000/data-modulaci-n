function texto(valor) {
    return valor === null || valor === undefined ? '' : String(valor);
}

function enteroONulo(valor) {
    const numero = Number(valor);
    return Number.isFinite(numero) && numero >= 0 ? Math.trunc(numero) : null;
}

function fechaONula(valor) {
    return /^\d{4}-\d{2}-\d{2}$/.test(texto(valor)) ? texto(valor) : null;
}

function instante(valor) {
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? new Date().toISOString() : fecha.toISOString();
}

function mapearModulacion(fila, evidencia = {}) {
    return {
        message_id: texto(fila.message_id),
        fecha: fechaONula(fila.fecha),
        hora: texto(fila.hora),
        fecha_hora: texto(fila.fecha_hora),
        dt: texto(fila.dt),
        placa: texto(fila.placa),
        cliente: texto(fila.cliente),
        novedad: texto(fila.novedad),
        cantidad: texto(fila.cantidad),
        texto_completo: texto(fila.texto_completo),
        chat_id: texto(fila.chat_id),
        chat_nombre: texto(fila.chat_nombre),
        sin_imagen: Boolean(Number(fila.sin_imagen)),
        fallo_descarga: Boolean(Number(fila.fallo_descarga)),
        completo: Boolean(Number(fila.completo)),
        fuente: texto(fila.fuente) || 'tiempo-real',
        estado: texto(fila.estado) || 'pendiente',
        reenvio_estado: texto(fila.reenvio_estado) || 'apagado',
        ia_nota: texto(fila.ia_nota),
        ia_estado: texto(fila.ia_estado),
        evidencia_ruta: evidencia.ruta || fila.evidencia_remota || null,
        evidencia_mime: evidencia.mime || fila.evidencia_mime_remota || null,
        evidencia_sha256: evidencia.hash || fila.evidencia_hash || null,
        evidencia_bytes_original: enteroONulo(
            evidencia.bytesOriginales ?? fila.evidencia_bytes_original
        ),
        evidencia_bytes_comprimida: enteroONulo(
            evidencia.bytesComprimidos ?? fila.evidencia_bytes_comprimida
        ),
        creado_en: instante(fila.creado_en),
        sincronizado_en: new Date().toISOString()
    };
}

module.exports = { mapearModulacion };
