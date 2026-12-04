const assert = require('assert');
const { parsearModulacion, limpiarTexto, tienePalabraActivacion, esInformeDeModulacion, inicioDeLectura } = require('./parser');

const ejemplo = `Buenas días
MODULACION
Euro mayorista devuelve por averia y humedad
5 pacas de Kaufman x 310
Vehículo TRG456
CONDUCTOR Juan arismendi
Dt 8009107541
Gracias`;

const ordenDistinto = `Dt 8009107541
TRG456
12 cajas devueltas por humedad
MODULANDO`;

const incompleto = `Buenos días
hay una avería en el cliente norte
gracias`;

const normal = parsearModulacion(ejemplo);
assert.strictEqual(normal.dt, '8009107541');
assert.strictEqual(normal.placa, 'TRG456');
assert.strictEqual(normal.cantidad, '5 pacas');
assert.strictEqual(normal.cliente, 'Euro mayorista');
assert.ok(!normal.novedad.includes('Euro mayorista'));
assert.ok(normal.novedad.toLowerCase().includes('averia'));
assert.ok(normal.novedad.includes('Kaufman'));
assert.ok(!/CONDUCTOR/i.test(normal.novedad));
assert.strictEqual(normal.completo, true);

const otro = parsearModulacion(ordenDistinto);
assert.strictEqual(otro.dt, '8009107541');
assert.strictEqual(otro.placa, 'TRG456');
assert.strictEqual(otro.cantidad, '12 cajas');
assert.ok(otro.novedad.includes('humedad'));

const vacio = parsearModulacion(incompleto);
assert.strictEqual(vacio.dt, '');
assert.strictEqual(vacio.completo, false);
assert.ok(vacio.novedad.includes('avería'));

const sucio = 'Modulación\nÉxito del este devuelve 4 sixpack\n/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEABsbGxscGx4hIR4qLSgtKj04MzM4PV1CR0JHQl2NWGdYWGdYjX2Xe3N7l33gsJycsOD';
const limpio = limpiarTexto(sucio);
assert.ok(limpio.includes('Modulación'));
assert.ok(!limpio.includes('/9j/'));
assert.strictEqual(tienePalabraActivacion('MODULANDO una avería', ['modulación', 'modulacion', 'modulando']), true);
assert.strictEqual(tienePalabraActivacion('Buenos días\n/9j/4AAQSkZJRgABAQAAAQABAAD/2wCE', ['modulacion']), false);
assert.strictEqual(tienePalabraActivacion('hay una avería y la placa es ABC123', ['modulación', 'modulacion', 'modulando']), false);
assert.strictEqual(esInformeDeModulacion('hay una avería y la placa es ABC123', ['modulacion']), false);
assert.strictEqual(esInformeDeModulacion('hola equipo', ['modulacion']), false);
assert.strictEqual(esInformeDeModulacion('8009000001\nCliente prueba devuelve 2 cajas\nABC123', ['modulacion']), true);
assert.strictEqual(inicioDeLectura('2026-12-04', '2026-12-04', 14), '2026-11-20');
assert.strictEqual(inicioDeLectura('2026-12-04', '2026-11-01', 14), '2026-11-01');
assert.strictEqual(inicioDeLectura('2026-12-04', '', 14), '2026-11-20');

const conNumero = parsearModulacion('Modulación\n8009061803\nSuper mu devuelve 4 sixpack por humedad\nWLB039');
assert.strictEqual(conNumero.dt, '8009061803');
assert.strictEqual(conNumero.placa, 'WLB039');
assert.strictEqual(conNumero.cantidad, '4 sixpack');
assert.strictEqual(conNumero.cliente, 'Super mu');
assert.ok(!conNumero.novedad.includes('8009061803'));
assert.ok(!conNumero.novedad.includes('WLB039'));
assert.ok(!conNumero.novedad.includes('Super mu'));

const conFecha = parsearModulacion('Modulación\n16/10/2026 Surtimax camino verde devuelve 8 kg\nKCW141');
assert.strictEqual(conFecha.cliente, 'Surtimax camino verde');
assert.strictEqual(conFecha.cantidad, '8 kg');
assert.ok(conFecha.novedad.toLowerCase().includes('devuelve'));
assert.ok(!conFecha.novedad.includes('Surtimax'));

const arriba = parsearModulacion('Modulación\nSuper mu san Cristóbal\nDevuelve 30 frp de bbc\nWLB039\n8009061803');
assert.strictEqual(arriba.cliente, 'Super mu san Cristóbal');
assert.ok(!arriba.novedad.includes('Super mu'));

const etiqueta = parsearModulacion('MODULACION\nCLIENTE= DISLICORES\ndevuelve por avería\n• 28 sixpac de aguila\nDT=8009111549');
assert.strictEqual(etiqueta.cliente, 'DISLICORES');

const abreviado = parsearModulacion('Modulación\nDistrimar Rgro\nDv 1 sxp águila\nAvería\n8009115288');
assert.strictEqual(abreviado.cliente, 'Distrimar Rgro');

const siguiente = parsearModulacion('Modulación\ndevuede por avería y humedad\nMakro san juan\n24 sixpa de aguila\nDt 8009120263');
assert.strictEqual(siguiente.cliente, 'Makro san juan');

const junto = parsearModulacion('Modulacion Vaquita pedregal\ndevuelve\n1 paca de pony\nDt 8009115276');
assert.strictEqual(junto.cliente, 'Vaquita pedregal');

const varios = parsearModulacion('Modulación\nSurtimax zamora devuelve x averías 2 sxp\nEuro Florida devuelve x averías 1 sxp');
assert.strictEqual(varios.cliente, 'Surtimax zamora · Euro Florida');

const vehiculo = parsearModulacion('MODULACIÓN\nASÍ RETORNA EL VEHÍCULO\nDT:8009115277');
assert.strictEqual(vehiculo.cliente, '');

const conGuion = parsearModulacion('MODULACIÓN,\nASÍ RETORNA EL VEHÍCULO\nPLACA:KVW-137\nCONDUCTOR:JESUS CARRANZA\nDT:8009115277');
assert.strictEqual(conGuion.placa, 'KVW137');
assert.ok(!conGuion.novedad.includes('KVW'));
assert.notStrictEqual(conGuion.placa, 'PLACA');

const conEspacio = parsearModulacion('Modulacion Vaquita pedregal\ndevuelve\n1 paca de pony 330 x24\nDt 8009115276\nConductor víctor alvarez\nPlaca kvw 127');
assert.strictEqual(conEspacio.placa, 'KVW127');
assert.ok(!conEspacio.novedad.toLowerCase().includes('kvw'));

console.log('parser ok');
