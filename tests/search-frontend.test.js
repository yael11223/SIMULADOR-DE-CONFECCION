const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const catalogs = require('../src/config/catalogs');
const drain = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };

async function browser(t, page = 'operaciones.html') {
  const records = Object.fromEntries(catalogs.metadata().map(schema => [schema.key, []])), requests = [];
  records.areas = [{ AreaId: 1, Nombre: 'Preparación trasera', Activo: true }, { AreaId: 2, Nombre: 'Preparación delantera', Activo: true }];
  records.operaciones = [
    { OperacionId: 1, Codigo: 'PT-001', Nombre: 'PEGAR BOLSA TRASERA', Descripcion: 'Bolsa de prueba', AreaId: 1, Activo: true, SAMPorPieza: '0.5', SAMPorConfirmar: false },
    { OperacionId: 2, Codigo: 'PD-002', Nombre: 'PEGAR BOLSA DELANTERA', Descripcion: null, AreaId: 2, Activo: true, SAMPorPieza: '0.7', SAMPorConfirmar: true },
    { OperacionId: 3, Codigo: 'PT-003', Nombre: 'SOBREHILAR COSTADOS', Descripcion: null, AreaId: 1, Activo: false, SAMPorPieza: '0.6', SAMPorConfirmar: false }
  ];
  records.operarios = [
    { OperarioId: 1, NumeroEmpleado: '00014637', Nombre: 'María Fernanda', ApellidoPaterno: 'Navarrete', ApellidoMaterno: 'Gómez', Activo: true },
    { OperarioId: 2, NumeroEmpleado: '00014638', Nombre: 'Alejandra', ApellidoPaterno: 'Martínez', ApellidoMaterno: 'Pérez', Activo: true }
  ];
  records.estilos = [{ EstiloId: 1, Codigo: 'CAB-001', Nombre: 'CABALLERO', Marca: 'Marca de prueba', Descripcion: null, Activo: true }];
  const users = [
    { id: '101', name: 'María Hernández', username: 'maria.prueba', role: 'admin', roleName: 'Administrador', active: true },
    { id: '102', name: 'Alejandra Martínez', username: 'alejandra.prueba', role: 'ingenieria', roleName: 'Ingeniería', active: true },
    { id: '103', name: 'María Hernández', username: 'maria.eliminada', role: 'admin', roleName: 'Administrador', active: false, deletedAt: '2026-12-10T12:00:00.000Z' }
  ];
  const file = page === 'usuarios.html' ? 'src/views/usuarios.html' : 'public/' + page;
  const dom = new JSDOM(fs.readFileSync(file, 'utf8'), { url: 'http://localhost:3000/' + page, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const { window } = dom, { document } = window;
  window.setInterval = () => 1; window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.fetch = async (url, options = {}) => {
    const path = new URL(url, window.location.href).pathname; requests.push({ path, method: options.method || 'GET' }); let data;
    if (path === '/api/auth/session') data = { user: users[0], serverTime: '2026-12-16T15:00:00.000Z', csrfToken: 'a'.repeat(64) };
    else if (path === '/api/notifications') data = { feeds: {}, unavailable: [] };
    else if (path === '/api/auth/users') data = users;
    else if (path === '/api/catalogs/meta') data = catalogs.metadata();
    else if (path === '/api/admin/data') data = records;
    else if (path === '/api/admin/styles/1/operations') data = {
      style: records.estilos[0], summary: { metrics: { totalSam: '0.5' } },
      rows: [{ OperacionId: 1, Secuencia: 1, EjecucionesPorPrenda: 1, Activo: true, operation: records.operaciones[0] }]
    };
    else throw Error('Solicitud inesperada: ' + path);
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  for (const script of ['common', 'ui', 'operation-personnel', page === 'usuarios.html' ? 'users' : 'admin']) window.eval(fs.readFileSync('public/js/' + script + '.js', 'utf8'));
  await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  const enter = (id, value, event = 'input') => { const control = document.getElementById(id); control.value = value; control.dispatchEvent(new window.Event(event, { bubbles: true })); return control; };
  return { window, document, records, requests, enter };
}

test('el catálogo busca palabras, errores y nombres de módulo sin saltarse los filtros', async t => {
  const f = await browser(t);
  f.enter('admin-search', 'trasrea bolsa');
  assert.equal(f.document.querySelectorAll('#admin-list [data-edit]').length, 1);
  assert.ok(f.document.querySelector('#admin-list [data-edit="1"]'));
  f.enter('area-filter', '2', 'change'); assert.equal(f.document.querySelectorAll('#admin-list [data-edit]').length, 0);
  f.enter('admin-search', 'delantera preparacion'); assert.ok(f.document.querySelector('#admin-list [data-edit="2"]'));
  f.enter('area-filter', '', 'change'); f.enter('status-filter', 'inactive', 'change'); f.enter('admin-search', 'costdos');
  assert.ok(f.document.querySelector('#admin-list [data-edit="3"]'));
  assert.equal(f.requests.every(request => request.method === 'GET'), true, 'buscar no escribe datos');
});

test('la búsqueda de operarios acepta apellidos antes del nombre y conserva números distintos', async t => {
  const f = await browser(t, 'operarios.html');
  f.enter('admin-search', 'navarrete maria'); assert.ok(f.document.querySelector('[data-worker-skills="1"]'));
  assert.equal(f.document.querySelectorAll('[data-worker-skills]').length, 1);
  f.enter('admin-search', '00014638'); assert.ok(f.document.querySelector('[data-worker-skills="2"]'));
  assert.equal(f.document.querySelector('[data-worker-skills="1"]'), null);
});

test('buscar en el estilo mantiene la selección pendiente y solo muestra su ruta', async t => {
  const f = await browser(t, 'estilo-operaciones.html');
  f.enter('operation-search', 'delantra bolsa');
  const pick = f.document.querySelector('[data-pick="2"]'); assert.ok(pick);
  pick.checked = true; pick.dispatchEvent(new f.window.Event('change', { bubbles: true }));
  f.enter('operation-search', 'inexistente'); assert.equal(f.document.querySelector('[data-pick="2"]'), null);
  f.enter('operation-search', ''); assert.equal(f.document.querySelector('[data-pick="2"]').checked, true);
  f.document.getElementById('add-style-operations').click();
  f.enter('style-search', 'delantera pegar');
  assert.ok(f.document.querySelector('#style-rows [data-sequence="2"]'));
  assert.equal(f.document.querySelector('#style-rows [data-sequence="1"]'), null);
  f.enter('style-search', ''); assert.equal(f.document.querySelectorAll('#style-rows [data-sequence]').length, 2);
  assert.equal(f.requests.every(request => request.method === 'GET'), true, 'los cambios siguen pendientes de guardar');
});

test('las tres tablas de personal comparten la búsqueda y conservan clasificación y eficiencia', async t => {
  const f = await browser(t), host = f.document.createElement('div'); f.document.body.append(host);
  const personnel = f.window.SACOP.operationPersonnel.mount(host, f.records.operarios, [{ OperarioId: 1, EficienciaActual: '85', EsNatural: true, Activa: true }]);
  f.enter('personnel-search-natural', 'navarrete maria'); assert.ok(host.querySelector('[data-personnel-rows="natural"] [data-personnel-worker="1"]'));
  f.enter('personnel-search-available', 'martienz alejandra'); assert.ok(host.querySelector('[data-personnel-add="additional"][data-worker-id="2"]'));
  host.querySelector('[data-personnel-add="additional"][data-worker-id="2"]').click();
  host.querySelector('[data-personnel-efficiency="2"]').value = '70';
  f.enter('personnel-search-additional', 'inexistente'); f.enter('personnel-search-additional', '14638');
  assert.equal(host.querySelector('[data-personnel-efficiency="2"]').value, '70');
  const values = JSON.parse(JSON.stringify(personnel.skills()));
  assert.deepEqual(values.map(row => [String(row.OperarioId), String(row.EficienciaActual), row.EsNatural]).sort(), [['1', '85', true], ['2', '70', false]]);
});

test('buscar usuarios por nombre o rol conserva los filtros de rol y cuentas eliminadas', async t => {
  const f = await browser(t, 'usuarios.html');
  f.enter('user-search', 'hernandez maria'); assert.ok(f.document.querySelector('[data-edit-user="101"]'));
  assert.equal(f.document.querySelector('[data-restore-user="103"]'), null);
  f.enter('user-role-filter', 'ingenieria', 'change'); assert.equal(f.document.querySelector('[data-edit-user="101"]'), null);
  f.enter('user-search', 'ingenieria alejandra'); assert.ok(f.document.querySelector('[data-edit-user="102"]'));
  f.enter('user-role-filter', '', 'change'); f.enter('user-status-filter', 'deleted', 'change'); f.enter('user-search', 'maria hernandez');
  assert.ok(f.document.querySelector('[data-restore-user="103"]'));
  assert.equal(f.document.querySelector('[data-edit-user="101"]'), null);
});
