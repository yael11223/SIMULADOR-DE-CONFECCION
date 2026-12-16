const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function search() {
  const context = {
    window: { addEventListener() {} }, document: { addEventListener() {} }, setInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ data: { user: { id: '1', role: 'admin' } } }) })
  };
  vm.runInNewContext(fs.readFileSync('public/js/common.js', 'utf8'), context);
  return context.window.SACOP.matchesSearch;
}
const matches = search();

test('búsqueda por varias palabras en cualquier orden, fragmentos y distintos campos', () => {
  assert.equal(matches('PT-040 PEGAR BOLSA TRASERA · Preparación trasera', 'trasera pegar'), true);
  assert.equal(matches('María Fernanda Navarrete 00014637', 'NAVARRETE maría'), true);
  assert.equal(matches('MBYAR4D4T50 CABALLERO Marca de prueba', 'marca caballero'), true);
  assert.equal(matches('PEGAR BOLSA TRASERA', 'bol tra'), true);
  assert.equal(matches('PEGAR BOLSA TRASERA', 'bolsa delantera'), false);
  assert.equal(matches('PEGAR BOLSA TRASERA', 'bolsa inexistente'), false);
});

test('acentos, mayúsculas, espacios, guiones y signos no impiden las coincidencias', () => {
  assert.equal(matches('María de Jesús Hernández', ' HERNANDEZ,   maria '), true);
  assert.equal(matches('OP-040: DESHEBRAR Y REVISAR PRENDA COMPLETA', 'OP 040 revisar'), true);
  assert.equal(matches('OP-040: DESHEBRAR Y REVISAR PRENDA COMPLETA', 'OP040'), true);
  assert.equal(matches('SOBRE HILAR COSTADOS', 'sobrehilar'), true);
  assert.equal(matches('SOBREHILAR COSTADOS', 'sobre hilar'), true);
});

test('un error de inserción, omisión, sustitución o intercambio contiguo en palabras largas', () => {
  for (const query of ['costdados', 'costdos', 'costadoss', 'costadox', 'costdaos']) {
    assert.equal(matches('SOBREHILAR COSTADOS', query), true, query);
  }
  assert.equal(matches('Preparación delantera', 'preparacion delantra'), true);
  assert.equal(matches('PEGAR BOLSA TRASERA', 'blsa'), false, 'las palabras cortas no se corrigen');
  assert.equal(matches('SOBREHILAR COSTADOS', 'csotdaos'), false, 'no se aceptan dos errores en la misma palabra');
});

test('códigos, números y usuarios con números no reciben correcciones aproximadas', () => {
  assert.equal(matches('OP-040', 'OP-041'), false);
  assert.equal(matches('00014637 María Fernanda', '00014638'), false);
  assert.equal(matches('operario12', 'operario13'), false);
  assert.equal(matches('10 00', '1000'), false, 'no se combinan dos campos numéricos');
  assert.equal(matches('PT-001', 'PT002'), false);
  assert.equal(matches('00014637 María Fernanda', '14637'), true, 'se conserva la búsqueda por fragmentos');
});

test('vaciar y alternar consultas no conserva criterios de la consulta anterior', () => {
  assert.equal(matches('BOLSA TRASERA', ''), true);
  assert.equal(matches(null, '   '), true);
  assert.equal(matches(null, 'bolsa'), false);
  assert.equal(matches('BOLSA TRASERA', 'trasera'), true);
  assert.equal(matches('BOLSA TRASERA', 'delantera'), false);
  assert.equal(matches('BOLSA TRASERA', 'trasera'), true);
  assert.equal(matches('BOLSA TRASERA', ''), true);
});
