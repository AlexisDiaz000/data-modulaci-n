const crypto = require('crypto');
const fs = require('fs/promises');
const sharp = require('sharp');

const FORMATOS_ADMITIDOS = new Set(['jpeg', 'png', 'webp']);

function hashSha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

function rutaRemota(fecha, hash) {
    const mes = /^\d{4}-\d{2}/.test(String(fecha || ''))
        ? String(fecha).slice(0, 7)
        : 'sin-fecha';
    return `${mes}/${hash}.webp`;
}

async function comprimirBuffer(buffer, { fecha = '' } = {}) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error('La evidencia está vacía.');
    }
    const imagen = sharp(buffer, { failOn: 'error' });
    const metadata = await imagen.metadata();
    if (!FORMATOS_ADMITIDOS.has(metadata.format)) {
        throw new Error(`Formato de evidencia no admitido: ${metadata.format || 'desconocido'}.`);
    }
    const salida = await imagen
        .rotate()
        .resize({
            width: 1600,
            height: 1600,
            fit: 'inside',
            withoutEnlargement: true
        })
        .webp({ quality: 72, effort: 4 })
        .toBuffer();
    const hash = hashSha256(salida);
    return {
        buffer: salida,
        mime: 'image/webp',
        hash,
        ruta: rutaRemota(fecha, hash),
        bytesOriginales: buffer.length,
        bytesComprimidos: salida.length
    };
}

async function comprimirArchivo(ruta, opciones = {}) {
    const original = await fs.readFile(ruta);
    return comprimirBuffer(original, opciones);
}

module.exports = {
    FORMATOS_ADMITIDOS,
    hashSha256,
    rutaRemota,
    comprimirBuffer,
    comprimirArchivo
};
