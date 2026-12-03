const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { comprimirBuffer, rutaRemota } = require('./image');

test('comprime, autorrota y limita una evidencia a 1600 px en WebP', async () => {
    const original = await sharp({
        create: {
            width: 2400,
            height: 1800,
            channels: 3,
            background: { r: 90, g: 145, b: 210 }
        }
    }).jpeg({ quality: 95 }).toBuffer();

    const resultado = await comprimirBuffer(original, { fecha: '2026-12-02' });
    const metadata = await sharp(resultado.buffer).metadata();

    assert.equal(metadata.format, 'webp');
    assert.ok(metadata.width <= 1600);
    assert.ok(metadata.height <= 1600);
    assert.equal(resultado.bytesOriginales, original.length);
    assert.equal(resultado.bytesComprimidos, resultado.buffer.length);
    assert.match(resultado.hash, /^[a-f0-9]{64}$/);
    assert.equal(resultado.ruta, `2026-12/${resultado.hash}.webp`);
});

test('la ruta remota es determinista y no expone nombres locales', () => {
    const hash = 'a'.repeat(64);
    assert.equal(rutaRemota('2026-11-30', hash), `2026-11/${hash}.webp`);
    assert.equal(rutaRemota('', hash), `sin-fecha/${hash}.webp`);
});
