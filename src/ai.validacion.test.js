const assert = require('assert');
const fs = require('fs');
const { validarContraTexto, faltantes, textoErrorProveedor } = require('./ai');

const texto = 'Modulación\n8009061803\nSuper mu devuelve 4 sixpack por humedad\nWLB039';
const valido = validarContraTexto(texto, {
    dt: '8009061803',
    placa: 'WLB039',
    cliente: 'Super mu',
    cantidad: '4 sixpack',
    novedad: 'Super mu devuelve 4 sixpack por humedad'
});
assert.strictEqual(valido.dt, '8009061803');
assert.strictEqual(valido.placa, 'WLB039');
assert.strictEqual(valido.cliente, 'Super mu');
assert.strictEqual(valido.cantidad, '4 sixpack');
assert.ok(!valido.novedad.startsWith('Super mu'));

const inventado = validarContraTexto(texto, {
    dt: '8000000001',
    placa: 'ZZZ999',
    cliente: 'Euro inventado',
    cantidad: '9 pacas',
    novedad: 'dato inventado'
});
assert.strictEqual(inventado.dt, '');
assert.strictEqual(inventado.placa, '');
const rechazaEtiqueta = validarContraTexto('MODULACIÓN\nPLACA:KVW-137\nDT:8009115277', {
    dt: '8009115277',
    placa: 'PLACA',
    cliente: '',
    cantidad: '',
    novedad: 'ASÍ RETORNA EL VEHÍCULO'
});
assert.strictEqual(rechazaEtiqueta.placa, '');
const aceptaGuion = validarContraTexto('MODULACIÓN\nPLACA:KVW-137\nDT:8009115277', {
    dt: '8009115277',
    placa: 'KVW-137',
    cliente: '',
    cantidad: '',
    novedad: 'ASÍ RETORNA EL VEHÍCULO'
});
assert.strictEqual(aceptaGuion.placa, 'KVW137');
assert.strictEqual(inventado.cliente, '');
assert.strictEqual(inventado.cantidad, '');

const sinImagen = faltantes({ fecha: '2026-11-04', ruta_imagen: '' }, valido);
assert.deepStrictEqual(sinImagen, ['imagen']);

const guia = fs.readFileSync(require('path').join(__dirname, 'guia-modulacion.md'), 'utf8');
assert.ok(guia.includes('800'));
assert.ok(guia.includes('sixpac'));
assert.ok(guia.includes('cliente'));
const ocupado = textoErrorProveedor(429, 'Provider returned error');
assert.ok(ocupado.includes('modelo gratis'));
assert.ok(!/provider returned error/i.test(ocupado));

console.log('validacion ok');
