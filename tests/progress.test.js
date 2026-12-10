const test = require('node:test'), assert = require('node:assert/strict');
const { once } = require('node:events');
const clock = require('../src/utils/production-clock');
const service = require('../src/services/progress.service');
const repository = require('../src/repositories/progress.repository');
const { fixture } = require('./progress-fixture.cjs');
const input = { dayId: '1', date: '2026-12-09', moduleId: '1', lineId: '1' };
const request = (data, rows, number = 1) => ({ ...input, lineId: data.lineId, periodId: data.periods.find(row => row.number === number).id, revision: data.revision,
  operations: rows.map(([orderId, styleOperationId, quantity]) => ({ orderId, styleOperationId, quantity, version: data.operations.find(row => row.orderId === orderId && row.styleOperationId === styleOperationId)?.reports.find(row => row.periodNumber === number)?.version ?? null })) });

test('680 minutos desde las 07:00 generan cinco bihorarios y el cierre de las 18:20 con diez minutos cada uno', () => {
  const rows = clock.periods('2026-12-09', '680');
  assert.deepEqual(rows.map(row => row.opensAt), ['2026-12-09T15:00:00.000Z', '2026-12-09T17:00:00.000Z', '2026-12-09T19:00:00.000Z', '2026-12-09T21:00:00.000Z', '2026-12-09T23:00:00.000Z', '2026-12-10T00:20:00.000Z']);
  assert.deepEqual(rows.map(row => row.final), [false, false, false, false, false, true]);
  assert.ok(rows.every(row => Date.parse(row.closesAt) - Date.parse(row.opensAt) === 600000));
  assert.equal(clock.periods('2026-12-09', '600').length, 5); // No duplicate closing cut.
  assert.equal(clock.state(rows[0], new Date('2026-12-09T14:59:59.999Z')), 'PENDIENTE');
  assert.equal(clock.state(rows[0], new Date('2026-12-09T15:00:00.000Z')), 'ABIERTO');
  assert.equal(clock.state(rows[0], new Date('2026-12-09T15:09:59.999Z')), 'ABIERTO');
  assert.equal(clock.state(rows[0], new Date('2026-12-09T15:10:00.000Z')), 'CERRADO');
  assert.equal(clock.today(new Date(rows.at(-1).opensAt)), '2026-12-09');
});

test('La captura muestra solo operaciones activas del estilo y del módulo asignado', async t => {
  const f = fixture(); f.install(t);
  f.snapshot.operations.find(row => row.id === '12').active = false;
  f.snapshot.orders.find(row => row.id === '2').active = false;
  const data = await service.context(input, f.actors.leader);
  assert.equal(data.operations.length, 1); assert.equal(data.operations[0].styleOperationId, '11');
  assert.equal(data.operations[0].workers[0].name, 'Persona de prueba');
  assert.equal(data.operations[0].goal, '1000'); assert.equal(data.operations[0].responsibilitySource, 'ASIGNACION_ORDEN');
  assert.equal(data.periods.length, 6); assert.equal(f.state.captures.length, 0);
  await assert.rejects(service.context({ ...input, moduleId: '2' }, f.actors.leader), { status: 403 });
  assert.deepEqual((await service.metadata(f.actors.leader)).modules.map(row => row.id), ['1']);
  f.snapshot.styles[0].active = false;
  assert.equal((await service.context(input, f.actors.leader)).operations.length, 0);
  f.setTime('2026-12-09T15:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 0);
});

test('Los responsables habituales se muestran sin guardar asignaciones ni cantidades de producción ficticias', async t => {
  const f = fixture(); f.install(t); f.snapshot.routes = []; f.snapshot.assignments = [];
  const data = await service.context(input, f.actors.leader);
  assert.equal(data.operations.length, 4); assert.ok(data.operations.every(row => row.responsibilitySource === 'DISTRIBUCION_HABITUAL'));
  assert.ok(data.operations.every(row => row.workers[0].id === '1'));
  assert.equal(f.snapshot.routes.length, 0); assert.equal(f.snapshot.assignments.length, 0); assert.equal(f.state.captures.length, 0);
});

test('Guardar un acumulado de cero cuenta como reporte y permite corregirlo dentro de la ventana', async t => {
  const f = fixture(); f.install(t); const data = await service.context(input, f.actors.leader);
  const saved = await service.save(request(data, [['1', '11', '0']]), f.actors.leader);
  assert.equal(saved.context.periods[0].reported, 1); assert.equal(saved.context.periods[0].complete, false);
  assert.equal(f.state.captures[0].quantity, '0'); assert.equal(f.state.captures[0].version, '1');
  const corrected = await service.save(request(saved.context, [['1', '11', '75']]), f.actors.leader);
  assert.equal(corrected.context.operations[0].reports[0].quantity, '75'); assert.equal(f.state.captures.length, 1);
  assert.equal(f.state.captures[0].version, '2'); assert.equal(JSON.parse(f.state.captures[0].workersJSON)[0].id, '1');
});

test('El segundo corte guarda el acumulado y rechaza cantidades inferiores al corte anterior', async t => {
  const f = fixture(); f.install(t); let data = await service.context(input, f.actors.leader);
  await service.save(request(data, [['1', '11', '200']]), f.actors.leader);
  f.setTime('2026-12-09T17:00:00.000Z'); data = await service.context(input, f.actors.leader);
  await assert.rejects(service.save(request(data, [['1', '11', '150']], 2), f.actors.leader), { status: 422 });
  const saved = await service.save(request(data, [['1', '11', '250']], 2), f.actors.leader);
  assert.deepEqual(saved.context.operations[0].reports.map(row => row.quantity), ['200', '250']);
  assert.equal(f.snapshot.orders[0].quantity, '1000');
});

test('Antes de abrir y desde el minuto diez el servidor rechaza capturas sin depender del reloj del cliente', async t => {
  const f = fixture(); f.install(t); const data = await service.context(input, f.actors.leader), value = request(data, [['1', '11', '5']]);
  f.setTime('2026-12-09T14:59:59.999Z'); await assert.rejects(service.save(value, f.actors.leader), { status: 409 });
  f.setTime('2026-12-09T15:10:00.000Z'); await assert.rejects(service.save(value, f.actors.leader), { status: 409 });
  assert.equal(f.state.captures.length, 0);
  f.setTime('2026-12-09T15:00:00.000Z');
  await assert.rejects(service.save({ ...value, clientTime: '2026-12-09T15:00:00Z' }, f.actors.leader), { status: 422 });
});

test('Si la ventana termina durante el guardado se revierte toda la captura', async t => {
  const f = fixture(); f.install(t); const data = await service.context(input, f.actors.leader);
  t.mock.method(repository, 'saveCapture', async (...args) => { await f.methods.saveCapture(...args); f.setTime('2026-12-09T15:10:00.000Z'); });
  await assert.rejects(service.save(request(data, [['1', '11', '20']]), f.actors.leader), { status: 409 });
  assert.equal(f.state.captures.length, 0);
});

test('Una operación ajena o desactivada invalida la petición completa y no deja guardados parciales', async t => {
  const f = fixture(); f.install(t); const data = await service.context(input, f.actors.leader);
  await assert.rejects(service.save(request(data, [['1', '11', '10'], ['1', '999', '10']]), f.actors.leader), { status: 403 });
  assert.equal(f.state.captures.length, 0);
  f.snapshot.operations[0].active = false;
  await assert.rejects(service.save(request(data, [['1', '11', '10']]), f.actors.leader), { status: 409 });
  assert.equal(f.state.captures.length, 0);
});

test('Dos envíos desde ventanas diferentes no duplican ni sobrescriben una captura sin actualizar', async t => {
  const f = fixture(); f.install(t); const data = await service.context(input, f.actors.leader), value = request(data, [['1', '11', '25']]);
  const results = await Promise.allSettled([service.save(value, f.actors.leader), service.save(value, f.actors.leader)]);
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(results.find(row => row.status === 'rejected').reason.status, 409); assert.equal(f.state.captures.length, 1);
});

test('El cierre de las 18:20 acepta captura y el siguiente día reinicia el acumulado', async t => {
  const f = fixture(); f.install(t); let data = await service.context(input, f.actors.leader);
  f.setTime('2026-12-10T00:20:00.000Z');
  const closed = await service.save(request(data, [['1', '11', '500']], 6), f.actors.leader);
  assert.equal(closed.context.periods[5].state, 'ABIERTO');
  f.setTime('2026-12-10T15:00:00.000Z');
  data = await service.context({ ...input, date: '2026-12-10' }, f.actors.leader);
  assert.equal(data.operations[0].reports.length, 0);
  const value = { ...request(data, [['1', '11', '0']]), date: '2026-12-10' };
  await service.save(value, f.actors.leader);
  const history = await service.context(input, f.actors.leader);
  assert.equal(history.canCapture, false); assert.equal(history.operations[0].reports[0].quantity, '500');
  assert.equal(f.state.periods.length, 12); assert.equal(f.state.captures.length, 2);
});

test('Las primeras dos faltas notifican solo a Administrativos y la tercera también al Administrador', async t => {
  const f = fixture(); f.install(t);
  f.setTime('2026-12-09T15:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 1);
  assert.equal((await service.alerts(input.date, f.actors.office)).rows.length, 1); assert.equal((await service.alerts(input.date, f.actors.admin)).rows.length, 0);
  f.setTime('2026-12-09T17:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 1);
  assert.equal((await service.alerts(input.date, f.actors.admin)).rows.length, 0);
  f.setTime('2026-12-09T19:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 1);
  const office = await service.alerts(input.date, f.actors.office), admin = await service.alerts(input.date, f.actors.admin);
  assert.equal(office.rows.length, 3); assert.equal(admin.rows.length, 1); assert.equal(admin.rows[0].ordinal, 3);
  assert.equal(admin.rows[0].missing.length, 4); // Multiple operations/orders are one missed cut.
  assert.equal((await service.scanAlerts()).created, 0); assert.equal(f.state.alerts.length, 3);
  await service.readAlerts({ ids: office.rows.map(row => row.id) }, f.actors.office);
  assert.equal((await service.alerts(input.date, f.actors.office)).unread, 0); assert.equal((await service.alerts(input.date, f.actors.admin)).unread, 1);
  await assert.rejects(service.readAlerts({ ids: [office.rows[0].id] }, f.actors.admin), { status: 403 });
  await assert.rejects(service.alerts(input.date, f.actors.leader), { status: 403 });
});

test('Un corte completo con ceros no genera alerta y una captura parcial identifica las operaciones faltantes', async t => {
  const f = fixture(); f.install(t); let data = await service.context(input, f.actors.leader);
  const all = data.operations.map(row => [row.orderId, row.styleOperationId, '0']);
  await service.save(request(data, all), f.actors.leader);
  f.setTime('2026-12-09T15:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 0);
  f.setTime('2026-12-09T17:00:00.000Z'); data = await service.context(input, f.actors.leader);
  await service.save(request(data, [['1', '11', '25']], 2), f.actors.leader);
  f.setTime('2026-12-09T17:10:00.000Z'); await service.scanAlerts();
  const alerts = await service.alerts(input.date, f.actors.office);
  assert.equal(alerts.rows.length, 1); assert.equal(alerts.rows[0].missing.length, 3); assert.equal(alerts.rows[0].ordinal, 1);
});

test('No se culpa a un líder por cortes anteriores a su asignación y las faltas se reinician al cambiar el día', async t => {
  const f = fixture(); f.install(t); f.state.mappings[0].assignedAt = '2026-12-09T15:11:00.000Z';
  f.setTime('2026-12-09T15:20:00.000Z'); assert.equal((await service.scanAlerts()).created, 0);
  f.setTime('2026-12-09T17:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 1);
  assert.equal(f.state.alerts[0].ordinal, 1);
  f.setTime('2026-12-10T15:10:00.000Z'); await service.scanAlerts();
  assert.equal(f.state.alerts.find(row => row.date === '2026-12-10').ordinal, 1);
});

test('El administrador asigna módulos activos y un cambio de módulo invalida de inmediato el permiso anterior', async t => {
  const f = fixture(); f.install(t);
  await assert.rejects(service.saveModule(f.actors.leader.id, { moduleId: '2' }, f.actors.engineer), { status: 403 });
  await assert.rejects(service.saveModule(f.actors.leader.id, { moduleId: '99' }, f.actors.admin), { status: 422 });
  await service.saveModule(f.actors.leader.id, { moduleId: '2' }, f.actors.admin);
  await assert.rejects(service.context(input, f.actors.leader), { status: 403 });
  assert.deepEqual((await service.metadata(f.actors.leader)).modules.map(row => row.id), ['2']);
  await service.saveModule(f.actors.leader.id, { moduleId: null }, f.actors.admin);
  assert.equal((await service.metadata(f.actors.leader)).assigned, false);
});

test('La API aplica sesión, módulo, rol, CSRF y horario a las capturas y protege las asignaciones de líderes', async t => {
  const f = fixture(); f.install(t);
  const actors = new Map(Object.values(f.actors).map(actor => [actor.role + actor.id, actor]));
  t.mock.method(require('../src/services/auth.service'), 'session', async token => actors.has(token) ? { user: actors.get(token), csrfToken: 'a'.repeat(64) } : null);
  const app = require('../src/app'), server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = actor => ({ Cookie: 'sacop_session=' + actor.role + actor.id, 'X-CSRF-Token': 'a'.repeat(64), 'Content-Type': 'application/json', Origin: base });
  const url = '/api/progress/context?' + new URLSearchParams(input);
  assert.equal((await fetch(base + url)).status, 401);
  const response = await fetch(base + url, { headers: headers(f.actors.leader) }); assert.equal(response.status, 200);
  const data = (await response.json()).data, body = JSON.stringify(request(data, [['1', '11', '10']]));
  assert.equal((await fetch(base + '/api/progress/captures', { method: 'POST', headers: { ...headers(f.actors.leader), 'X-CSRF-Token': '' }, body })).status, 403);
  assert.equal((await fetch(base + '/api/progress/captures', { method: 'POST', headers: headers(f.actors.engineer), body })).status, 403);
  assert.equal((await fetch(base + '/api/progress/captures', { method: 'POST', headers: { ...headers(f.actors.leader), Origin: 'http://ajeno.invalid' }, body })).status, 403);
  assert.equal((await fetch(base + '/api/progress/captures', { method: 'POST', headers: headers(f.actors.leader), body })).status, 200);
  assert.equal((await fetch(base + '/api/auth/users/104/module', { headers: headers(f.actors.engineer) })).status, 403);
  assert.equal((await fetch(base + '/api/auth/users/104/module', { headers: headers(f.actors.admin) })).status, 200);
  assert.equal((await fetch(base + '/api/catalogs/operaciones', { method: 'PUT', headers: headers(f.actors.leader), body: '{}' })).status, 403);
  assert.equal((await fetch(base + '/avances.html', { headers: headers(f.actors.leader) })).status, 200);
  const restricted = await fetch(base + '/ordenes.html', { headers: headers(f.actors.leader), redirect: 'manual' }); assert.equal(restricted.status, 302); assert.equal(restricted.headers.get('location'), '/avances.html');
  f.setTime('2026-12-09T15:10:00.000Z');
  assert.equal((await fetch(base + '/api/progress/captures', { method: 'POST', headers: headers(f.actors.leader), body })).status, 409);
});

test('El revisor no solapa tareas y al detenerse espera la revisión en curso', async t => {
  let resolve, calls = 0;
  const pending = new Promise(done => { resolve = done; });
  t.mock.method(service, 'scanAlerts', async () => { calls++; return pending; });
  const stop = require('../src/services/progress-scheduler').start({ interval: 5 });
  t.after(async () => { resolve(); await stop(); });
  await new Promise(done => setTimeout(done, 20)); assert.equal(calls, 1);
  let stopped = false; const closing = stop().then(() => { stopped = true; });
  await Promise.resolve(); assert.equal(stopped, false);
  resolve({ created: 0 }); await closing; assert.equal(stopped, true);
  await new Promise(done => setTimeout(done, 10)); assert.equal(calls, 1);
});

test('Línea 1 y Línea 2 conservan órdenes, acumulados y cortes completos independientes', async t => {
  const f = fixture(); f.useTwoLines(); f.install(t);
  let first = await service.context(input, f.actors.leader), second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  assert.deepEqual((await service.metadata(f.actors.leader)).lines.map(row => row.name), ['Línea 1', 'Línea 2']);
  assert.deepEqual(first.operations.map(row => row.orderId), ['1', '1']); assert.deepEqual(second.operations.map(row => row.orderId), ['2', '2']);
  assert.equal(first.operations[0].goal, '1000'); assert.equal(second.operations[0].goal, '200'); assert.notEqual(first.revision, second.revision);
  const saved = await service.save(request(first, [['1', '11', '100'], ['1', '12', '100']]), f.actors.leader);
  assert.equal(saved.context.periods[0].complete, true);
  second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  assert.equal(second.periods[0].reported, 0); assert.equal(second.periods[0].complete, false); assert.equal(second.operations[0].reports.length, 0);
  await service.save(request(second, [['2', '21', '40']]), f.actors.leader);
  first = await service.context(input, f.actors.leader); assert.equal(first.operations[0].reports[0].quantity, '100');
  f.setTime('2026-12-09T17:00:00.000Z'); second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  const next = await service.save(request(second, [['2', '21', '45']], 2), f.actors.leader);
  assert.deepEqual(next.context.operations[0].reports.map(row => row.quantity), ['40', '45']);
});

test('El servidor rechaza filas de otra línea y exige una línea explícita para guardar', async t => {
  const f = fixture(); f.useTwoLines(); f.install(t);
  const first = await service.context(input, f.actors.leader), second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  await assert.rejects(service.save(request(second, [['1', '11', '25']]), f.actors.leader), { status: 403 });
  await assert.rejects(service.save({ ...request(first, [['1', '11', '25']]), lineId: '2' }, f.actors.leader), { status: 409 });
  const missing = request(first, [['1', '11', '25']]); delete missing.lineId;
  await assert.rejects(service.save(missing, f.actors.leader), { status: 422 });
  await assert.rejects(service.context({ ...input, lineId: '999' }, f.actors.leader), { status: 422 });
  assert.equal(f.state.captures.length, 0);
});

test('Una operación trasladada de línea conserva el reporte anterior sin imponer su acumulado a la otra línea', async t => {
  const f = fixture(); f.useTwoLines(); f.install(t);
  const first = await service.context(input, f.actors.leader);
  await service.save(request(first, [['1', '11', '100']]), f.actors.leader);
  f.snapshot.orders[0].moduleIds = ['1', '2']; f.snapshot.routes.find(row => row.orderId === '1' && row.styleOperationId === '11').moduleId = '2';
  let second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  assert.equal(second.operations.find(row => row.orderId === '1' && row.styleOperationId === '11').reports.length, 0);
  await service.save(request(second, [['1', '11', '30']]), f.actors.leader);
  second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  await service.save(request(second, [['1', '11', '35']]), f.actors.leader);
  const captures = f.state.captures.filter(row => row.orderId === '1' && row.styleOperationId === '11');
  assert.deepEqual(captures.map(row => [row.lineId, row.quantity, row.version]), [['1', '100', '1'], ['2', '35', '2']]);
});

test('Reportar Línea 1 no oculta los faltantes de Línea 2 ni duplica la alerta del mismo corte', async t => {
  const f = fixture(); f.useTwoLines(); f.install(t);
  const first = await service.context(input, f.actors.leader);
  await service.save(request(first, [['1', '11', '100'], ['1', '12', '100']]), f.actors.leader);
  f.setTime('2026-12-09T15:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 1);
  const alerts = await service.alerts(input.date, f.actors.office);
  assert.equal(alerts.rows[0].ordinal, 1); assert.equal(alerts.rows[0].missing.length, 2);
  assert.ok(alerts.rows[0].missing.every(row => row.lineId === '2' && row.lineName === 'Línea 2'));
  assert.equal((await service.scanAlerts()).created, 0);
});

test('Las operaciones sin línea definida no se duplican entre pestañas ni se cuentan como una falta del líder', async t => {
  const f = fixture(); f.useTwoLines(); f.install(t);
  f.snapshot.orders[0].moduleIds = ['1', '2']; f.snapshot.orders[1].active = false; f.snapshot.routes = []; f.snapshot.assignments = [];
  f.records['operarios-lineas'].push({ OperarioId: 1, ModuloId: 2, Activa: true });
  for (const ModuloId of [1, 2]) for (const OperacionId of [1, 2]) f.records['operaciones-linea'].push({ ModuloId, OperacionId, OperarioId: 1, Activa: true });
  const first = await service.context(input, f.actors.leader), second = await service.context({ ...input, lineId: '2' }, f.actors.leader);
  assert.equal(first.unassignedLineCount, 2); assert.equal(first.operations.length, 0); assert.equal(second.operations.length, 0);
  f.setTime('2026-12-09T15:10:00.000Z'); assert.equal((await service.scanAlerts()).created, 0);
});
