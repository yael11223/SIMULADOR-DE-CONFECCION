const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const { fixture } = require('./external-preparations.fixture.cjs');
const service = require('../src/services/progress.service');

test('el líder recibe solo los módulos y líneas de sus operaciones activas, incluidas sus preparaciones externas', async t => {
  const f = fixture(t); f.assign('2'); f.setTime('2026-12-10T14:50:00.000Z');
  const result = await service.reminders(f.actors.leader);
  assert.equal(result.leadMinutes, 10); assert.equal(result.date, '2026-12-10');
  assert.deepEqual([...new Set(result.rows.map(row => row.moduleId + ':' + row.lineId))].sort(), ['1:1', '9:2']);
  assert.ok(result.rows.some(row => row.final && row.opensAt === '2026-12-11T01:00:00.000Z'));
  assert.equal(result.rows.some(row => row.moduleId === '1' && row.lineId === '2'), false);
  assert.equal(f.state.periods.length, 0); assert.equal(f.state.captures.length, 0);
});
test('las líneas se mantienen independientes aunque un líder tenga ambas a cargo', async t => {
  const f = fixture(t); f.state.mappings[0].lineId = null;
  const result = await service.reminders(f.actors.leader);
  assert.deepEqual([...new Set(result.rows.map(row => row.lineId))].sort(), ['1', '2']);
  assert.equal(new Set(result.rows.map(row => row.key)).size, result.rows.length);
});
test('el horario publicado se respeta y no se crean avisos con un horario supuesto', async t => {
  const f = fixture(t); f.state.calendar = null;
  assert.deepEqual((await service.reminders(f.actors.leader)).rows, []);
  f.state.calendar = { config: { cuts: ['09:30', '11:30', '19:00'] } };
  const result = await service.reminders(f.actors.leader);
  assert.equal(result.rows[0].opensAt, '2026-12-10T15:30:00.000Z');
  assert.equal(f.state.periods.length, 0);
});
test('órdenes concluidas, estilos inactivos y asignaciones retiradas dejan de generar recordatorios', async t => {
  const f = fixture(t); f.assign('2');
  f.snapshot.styles[0].active = false;
  assert.ok((await service.reminders(f.actors.leader)).rows.every(row => row.moduleId === '9' && row.lineId === '2'));
  f.state.responsibilities = []; assert.deepEqual((await service.reminders(f.actors.leader)).rows, []);
  f.snapshot.styles[0].active = true; f.snapshot.orders.forEach(row => { row.active = false; });
  assert.deepEqual((await service.reminders(f.actors.leader)).rows, []);
});
test('el corte completo de una línea no completa el de otra y los cortes cerrados se excluyen', async t => {
  const f = fixture(t); f.state.mappings[0].lineId = null; f.setTime('2026-12-10T15:03:00.000Z');
  const context = await service.context({ dayId: '1', date: '2026-12-10', moduleId: '1', lineId: '1' }, f.actors.leader);
  f.state.captures.push({ orderId: '1', styleOperationId: '11', moduleId: '1', lineId: '1', periodId: context.periods[0].id });
  const rows = (await service.reminders(f.actors.leader)).rows;
  assert.equal(rows.find(row => row.number === 1 && row.lineId === '1').complete, true);
  assert.equal(rows.find(row => row.number === 1 && row.lineId === '2').complete, false);
  f.setTime('2026-12-10T15:10:00.000Z');
  assert.equal((await service.reminders(f.actors.leader)).rows.some(row => row.number === 1), false);
});
test('la API exige sesión de líder y no permite consultar los recordatorios de otra persona', async t => {
  const f = fixture(t), auth = require('../src/services/auth.service'); f.setTime('2026-12-10T14:50:00.000Z');
  t.mock.method(auth, 'session', async token => { const actor = ({ L: f.actors.leader, A: f.actors.admin, E: f.actors.engineer, O: f.actors.office })[token?.[0]]; return actor ? { user: actor, csrfToken: 'a'.repeat(64) } : null; });
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/progress/reminders';
  const request = (letter, query = '') => fetch(url + query, { headers: letter ? { Cookie: 'sacop_session=' + letter.repeat(43) } : {} });
  try {
    assert.equal((await request()).status, 401);
    for (const letter of ['A', 'E', 'O']) assert.equal((await request(letter)).status, 403);
    const response = await request('L', '?userId=' + f.actors.other.id); assert.equal(response.status, 200);
    const result = (await response.json()).data; assert.ok(result.rows.every(row => row.moduleId === '1' && row.lineId === '1'));
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});

const base = '2026-12-10T14:49:59.000Z';
const reminder = (key = 'line1') => ({ key, dayId: '1', dayName: 'Plan de trabajo', date: '2026-12-10', moduleId: '1', moduleName: 'Ensamble', lineId: '1', lineName: 'Línea 1', number: 1, final: false, opensAt: '2026-12-10T15:00:00.000Z', closesAt: '2026-12-10T15:10:00.000Z', operationCount: 2, reported: 0, complete: false });
async function browser(role = 'lideres-linea') {
  const dom = new JSDOM('<div id="capture-reminder-announcement"></div><aside id="capture-reminders" hidden><div id="capture-reminder-list"></div><p id="capture-reminder-status" hidden></p></aside><button id="progress-refresh">Actualizar</button><input id="quantity" value="12">', { url: 'http://localhost:3000/avances.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom, timers = new Map(), state = { elapsed: 0, rows: [reminder()], calls: 0, failing: false };
  window.setInterval = (callback, ms) => { timers.set(ms, callback); return ms; }; window.clearInterval = ms => timers.delete(ms);
  window.performance.now = () => state.elapsed; window.Date.now = () => Date.parse('2001-01-01T00:00:00Z');
  window.SACOP = { escape: value => String(value ?? '').replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]), lineName: value => value,
    sessionReady: Promise.resolve({ user: { id: '104', role } }), api: async () => { state.calls++; if (state.failing) throw Error('sin conexión'); return { rows: structuredClone(state.rows), serverTime: new Date(Date.parse(base) + state.elapsed).toISOString(), date: '2026-12-10', leadMinutes: 10 }; } };
  window.eval(fs.readFileSync('public/js/capture-reminders.js', 'utf8')); const ready = window.SACOP.captureReminders.ready; await ready;
  return { dom, window, document: window.document, state, timers, advance(ms) { state.elapsed += ms; timers.get(1000)?.(); }, refresh: () => window.SACOP.captureReminders.refresh() };
}
test('el aviso aparece exactamente diez minutos antes usando hora del servidor y conserva la captura en edición', async () => {
  const f = await browser();
  try {
    const input = f.document.getElementById('quantity'); input.focus();
    assert.equal(f.document.getElementById('capture-reminders').hidden, true);
    f.advance(1000); assert.equal(f.document.getElementById('capture-reminders').hidden, false);
    assert.equal(f.document.querySelector('[data-reminder-countdown]').textContent, 'Abre en 10 min 00 s');
    assert.match(f.document.querySelector('.capture-reminder-copy').textContent, /Primer bihorario · Ensamble · Línea 1/);
    assert.equal(f.document.activeElement, input); assert.equal(input.value, '12');
    const message = f.document.getElementById('capture-reminder-announcement').textContent;
    f.advance(1000); assert.equal(f.document.querySelector('[data-reminder-countdown]').textContent, 'Abre en 9 min 59 s');
    assert.equal(f.document.getElementById('capture-reminder-announcement').textContent, message);
  } finally { f.dom.window.close(); }
});
test('el aviso se vuelve verde al abrir y desaparece al cerrar la ventana de diez minutos', async () => {
  const f = await browser();
  try {
    f.advance(600000); assert.equal(f.document.querySelector('.capture-reminder').dataset.state, 'upcoming');
    f.advance(1000); assert.equal(f.document.querySelector('.capture-reminder').dataset.state, 'open');
    assert.match(f.document.querySelector('.capture-reminder-copy').textContent, /ya está abierto/);
    assert.equal(f.document.querySelector('[data-reminder-countdown]').textContent, 'Cierra en 10 min 00 s');
    f.advance(600000); assert.equal(f.document.getElementById('capture-reminders').hidden, true);
  } finally { f.dom.window.close(); }
});
test('cada módulo y línea mantiene su propio aviso y el botón solicita abrir el bihorario correcto', async () => {
  const f = await browser();
  try {
    f.state.rows.push({ ...reminder('external-line2'), moduleId: '9', moduleName: 'Preparaciones externas', lineId: '2', lineName: 'Línea 2' }); await f.refresh(); f.advance(1000);
    assert.equal(f.document.querySelectorAll('.capture-reminder').length, 2);
    let target; f.window.addEventListener('sacop-open-capture', event => { target = event.detail; });
    f.document.querySelector('[data-reminder-open="external-line2"]').click();
    assert.equal(target.moduleId, '9'); assert.equal(target.lineId, '2'); assert.equal(target.number, 1);
    f.state.rows[0].complete = true; await f.refresh(); assert.equal(f.document.querySelectorAll('.capture-reminder').length, 1);
    f.state.rows = []; await f.refresh(); assert.equal(f.document.getElementById('capture-reminders').hidden, true);
  } finally { f.dom.window.close(); }
});
test('republicar el horario retira el aviso anterior y activa el nuevo a su hora', async () => {
  const f = await browser();
  try {
    f.advance(1000); assert.equal(f.document.getElementById('capture-reminders').hidden, false);
    f.state.rows[0] = { ...reminder('new-time'), opensAt: '2026-12-10T15:30:00.000Z', closesAt: '2026-12-10T15:40:00.000Z' }; await f.refresh();
    assert.equal(f.document.getElementById('capture-reminders').hidden, true); f.advance(1800000);
    assert.equal(f.document.querySelector('[data-reminder-countdown]').textContent, 'Abre en 10 min 00 s');
    assert.match(f.document.querySelector('.capture-reminder-copy').textContent, /09:30/);
  } finally { f.dom.window.close(); }
});
test('un fallo muestra un aviso controlado y deja de anunciar horarios que ya no puede verificar', async () => {
  const f = await browser();
  try {
    f.advance(1000); f.state.failing = true; await f.refresh();
    assert.match(f.document.getElementById('capture-reminder-status').textContent, /No fue posible comprobar/);
    f.advance(91000); assert.equal(f.document.querySelectorAll('.capture-reminder').length, 0);
    assert.equal(f.document.getElementById('quantity').value, '12');
    f.state.failing = false; await f.refresh(); assert.equal(f.document.querySelectorAll('.capture-reminder').length, 1);
  } finally { f.dom.window.close(); }
});
test('los demás perfiles no consultan recordatorios y el cierre de página detiene el sondeo del líder', async () => {
  for (const role of ['admin', 'ingenieria', 'administrativos']) {
    const f = await browser(role); try { assert.equal(f.state.calls, 0); assert.equal(f.timers.size, 0); assert.equal(f.document.getElementById('capture-reminders').hidden, true); } finally { f.dom.window.close(); }
  }
  const f = await browser();
  try { const calls = f.state.calls; f.window.dispatchEvent(new f.window.Event('pagehide')); await f.refresh(); assert.equal(f.state.calls, calls); assert.equal(f.timers.size, 0); } finally { f.dom.window.close(); }
});
