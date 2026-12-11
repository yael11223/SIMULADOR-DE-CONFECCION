const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const repository = require('../src/repositories/notification.repository');
const progress = require('../src/services/progress.service');
const lifecycle = require('../src/services/order-lifecycle.service');
const service = require('../src/services/notification.service');
const admin = { id: '101', role: 'admin', name: 'Administración', roleName: 'Administrador' };
const office = { id: '102', role: 'administrativos', name: 'Coordinación' };
function sources(t) {
  const notices = [{ id: '1', userId: admin.id, name: 'Persona conectada', role: 'ingenieria', createdAt: '2026-12-11T15:00:00.000Z', seen: false, passwordHash: 'SECRETO' }];
  t.mock.method(repository, 'forUser', async userId => ({ rows: notices.filter(row => row.userId === userId), unread: notices.filter(row => row.userId === userId && !row.seen).length, lastId: String(Math.max(0, ...notices.filter(row => row.userId === userId).map(row => Number(row.id)))) }));
  t.mock.method(repository, 'read', async (userId, id, through) => {
    const rows = notices.filter(row => row.userId === userId && (!id || row.id === id) && (!through || BigInt(row.id) <= BigInt(through)));
    rows.forEach(row => { row.seen = true; }); return !id || Boolean(rows.length);
  });
  t.mock.method(progress, 'alerts', async () => ({ rows: [], unread: 0 }));
  t.mock.method(lifecycle, 'reports', async () => ({ rows: [], unread: 0 }));
  return notices;
}
test('el centro reúne conexiones y producción sin exponer datos de autenticación', async t => {
  sources(t);
  t.mock.method(progress, 'alerts', async () => ({ rows: [{ id: '12', seen: false, leaderName: 'Líder', moduleName: 'Ensamble', periodNumber: 2, date: '2026-12-11', closesAt: '2026-12-11T17:10:00.000Z' }], unread: 1 }));
  const data = await service.list(admin);
  assert.equal(data.feeds.access.positiveUnread, 1); assert.equal(data.feeds.captures.criticalUnread, 1);
  assert.match(data.feeds.access.rows[0].message, /Persona conectada inició sesión · Ingeniería/);
  assert.equal(JSON.stringify(data).includes('SECRETO'), false); assert.deepEqual(data.unavailable, []);
});
test('leer una conexión solo afecta al destinatario y es idempotente', async t => {
  const notices = sources(t);
  await assert.rejects(service.read({ kind: 'access', id: '1' }, office), { status: 404 });
  assert.equal(notices[0].seen, false);
  await service.read({ kind: 'access', id: '1' }, admin); await service.read({ kind: 'access', id: '1' }, admin);
  assert.equal((await service.list(admin)).feeds.access.unread, 0);
  await assert.rejects(service.read({ kind: 'invalid', id: '1' }, admin), { status: 422 });
  await assert.rejects(service.read({ kind: 'access', id: '1 OR 1=1' }, admin), { status: 422 });
});
test('marcar todas no consume una conexión que llega después de iniciar la acción', async t => {
  const notices = sources(t), original = repository.read;
  t.mock.method(repository, 'read', async (...args) => {
    notices.push({ ...notices[0], id: '2', seen: false }); return original(...args);
  });
  await service.readAll({}, admin);
  assert.equal(notices[0].seen, true); assert.equal(notices[1].seen, false);
});
test('el coordinador no recibe informes exclusivos del administrador y conserva la escalada existente', async t => {
  sources(t); let reports = 0, capturesActor;
  t.mock.method(lifecycle, 'reports', async () => { reports++; return { rows: [], unread: 0 }; });
  t.mock.method(progress, 'alerts', async (_date, actor) => { capturesActor = actor; return { rows: [], unread: 0 }; });
  const result = await service.list(office);
  assert.equal(reports, 0); assert.equal(capturesActor, office); assert.equal(result.feeds.reports, undefined);
});
test('una fuente fallida conserva las demás y una caída total devuelve un error controlado', async t => {
  sources(t);
  t.mock.method(progress, 'alerts', async () => { throw Error('servidor interno SECRETO'); });
  assert.deepEqual((await service.list(admin)).unavailable, ['captures']);
  for (const [object, method] of [[repository, 'forUser'], [lifecycle, 'reports']]) t.mock.method(object, method, async () => { throw Error('SECRETO'); });
  await assert.rejects(service.list(admin), error => error.status === 503 && !error.message.includes('SECRETO'));
});
test('el resumen usa rojo para pendientes o retrasos y verde para un cierre sin ellos', async t => {
  sources(t);
  t.mock.method(lifecycle, 'reports', async () => ({ rows: [
    { id: '1', dayName: 'Jornada', date: '2026-12-11', seen: false, summary: { completed: 2 } },
    { id: '2', dayName: 'Jornada anterior', date: '2026-12-10', seen: false, summary: { notCompleted: 1 } }
  ] }));
  const { feeds } = await service.list(admin);
  assert.equal(feeds.reports.positiveUnread, 1); assert.equal(feeds.reports.criticalUnread, 1);
});
test('la API exige sesión, rol autorizado y CSRF para marcar avisos', async t => {
  sources(t);
  const auth = require('../src/services/auth.service');
  t.mock.method(auth, 'session', async token => token ? { user: { ...admin, role: ({ A: 'admin', O: 'administrativos', E: 'ingenieria', L: 'lideres-linea' })[token[0]] }, csrfToken: 'a'.repeat(64) } : null);
  const server = require('../src/app').listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/notifications';
  const request = (role, path = '', body, csrf = true) => fetch(url + path, { method: body ? 'POST' : 'GET', headers: { ...(role ? { Cookie: 'sacop_session=' + role.repeat(43) } : {}), 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': 'a'.repeat(64) } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    assert.equal((await request()).status, 401);
    for (const role of ['E', 'L']) for (const [path, body] of [['', null], ['/read', { kind: 'access', id: '1' }], ['/read-all', {}]]) assert.equal((await request(role, path, body)).status, 403);
    assert.equal((await request('A')).status, 200); assert.equal((await request('O')).status, 200);
    assert.equal((await request('A', '/read', { kind: 'access', id: '1' }, false)).status, 403);
    assert.equal((await request('A', '/read', { kind: 'access', id: '1' })).status, 200);
  } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
});
test('solo un inicio de sesión válido crea la sesión que origina los avisos; el latido no la repite', async t => {
  const auth = require('../src/services/auth.service'), authRepo = require('../src/repositories/auth.repository'), passwords = require('../src/services/password.service');
  let created = 0;
  t.mock.method(authRepo, 'findUser', async () => ({ ...admin, username: 'admin.prueba', active: true, passwordHash: 'hash privado' }));
  t.mock.method(passwords, 'verify', async password => password === 'clave correcta');
  t.mock.method(authRepo, 'createSession', async () => { created++; });
  t.mock.method(authRepo, 'findSession', async () => ({ ...admin, active: true }));
  await assert.rejects(auth.login({ username: 'admin.prueba', password: 'incorrecta', role: 'admin' }), { status: 401 });
  await assert.rejects(auth.login({ username: 'admin.prueba', password: 'clave correcta', role: 'ingenieria' }), { status: 401 });
  assert.equal(created, 0);
  const result = await auth.login({ username: 'admin.prueba', password: 'clave correcta', role: 'admin' });
  await auth.session(result.token); await auth.session(result.token); assert.equal(created, 1);
});

const drain = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
function positive(id) { return { id: String(id), kind: 'access', title: 'Usuario conectado', message: 'Persona ' + id + ' inició sesión · Ingeniería', createdAt: '2026-12-11T15:00:00.000Z', severity: 'positive', seen: false, href: null }; }
async function browser(role = 'admin', starting = []) {
  const dom = new JSDOM('<!doctype html><title>Inicio · SACOP</title><header></header><main><div id="feedback"></div></main>', { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom, state = { notices: starting, calls: [], unavailable: [], failing: false, tones: 0 };
  class Audio {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
    createOscillator() { return { type: '', frequency: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() { state.tones++; }, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    async close() {} async resume() { this.state = 'running'; }
  }
  window.AudioContext = Audio;
  window.SACOP = {
    escape: value => String(value ?? '').replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]),
    sessionReady: Promise.resolve({ user: { ...admin, role }, serverTime: '2026-12-11T15:00:00.000Z' }),
    api: async (url, options) => {
      state.calls.push({ url, ...(options ? { body: JSON.parse(options.body) } : {}) });
      if (state.failing) throw Error('Sin conexión');
      if (options && state.writeFailure) throw Error('No se pudo guardar la lectura.');
      if (url.endsWith('/read-all')) state.notices.filter(row => !state.unavailable.includes(row.kind)).forEach(row => { row.seen = true; });
      else if (url.endsWith('/read')) { const input = JSON.parse(options.body); state.notices.find(row => row.kind === input.kind && row.id === input.id).seen = true; }
      if (options) return { read: true, unavailable: state.unavailable };
      const feeds = {};
      for (const kind of ['captures', 'reports', 'access']) if (!state.unavailable.includes(kind)) {
        const rows = state.notices.filter(row => row.kind === kind), unread = rows.filter(row => !row.seen);
        feeds[kind] = { rows: structuredClone(rows), unread: unread.length, criticalUnread: unread.filter(row => row.severity === 'critical').length, positiveUnread: unread.filter(row => row.severity === 'positive').length };
      }
      return { feeds, unavailable: state.unavailable };
    }
  };
  window.eval(fs.readFileSync('public/js/ui.js', 'utf8')); await drain();
  const refresh = async () => { window.dispatchEvent(new window.Event('sacop-alerts-updated')); await drain(); };
  return { dom, window, document: window.document, state, refresh };
}
test('la campana abre el estado vacío sin navegar y permite cerrar con Escape o fuera del panel', async () => {
  const f = await browser();
  try {
    const bell = f.document.getElementById('notification-bell'), panel = f.document.getElementById('notifications-panel');
    assert.equal(bell.tagName, 'BUTTON'); assert.equal(panel.hidden, true);
    bell.click(); await drain(); assert.equal(panel.hidden, false);
    assert.equal(f.document.querySelector('[data-notification-empty]').hidden, false); assert.match(panel.textContent, /No tienes notificaciones/);
    assert.equal(f.window.location.pathname, '/ordenes.html'); assert.equal(f.document.querySelector('.session-alert-count').hidden, true);
    f.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(panel.hidden, true); assert.equal(f.document.activeElement, bell);
    bell.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'ArrowDown' })); assert.equal(panel.hidden, false);
    f.document.querySelector('main').dispatchEvent(new f.window.Event('pointerdown', { bubbles: true })); assert.equal(panel.hidden, true);
  } finally { f.dom.window.close(); }
});
test('dos conexiones dan contador verde; una alerta lo vuelve rojo y leerla recupera el verde', async () => {
  const f = await browser('admin', [positive(1), positive(2)]);
  try {
    const bell = f.document.getElementById('notification-bell');
    assert.equal(bell.dataset.severity, 'positive'); assert.equal(bell.querySelector('.session-alert-count').textContent, '2');
    f.state.notices.push({ ...positive(3), kind: 'captures', title: 'Bihorario sin completar', severity: 'critical' }); await f.refresh();
    assert.equal(bell.dataset.severity, 'critical'); assert.equal(bell.querySelector('.session-alert-count').textContent, '3');
    bell.click(); await drain(); f.document.querySelector('[data-notification-read][data-notification-key="captures:3"]').click(); await drain();
    assert.equal(bell.dataset.severity, 'positive'); assert.equal(bell.querySelector('.session-alert-count').textContent, '2');
    assert.equal(f.document.getElementById('notifications-panel').hidden, false);
    f.document.querySelector('[data-notification-read-all]').click(); await drain();
    assert.equal(bell.querySelector('.session-alert-count').hidden, true); assert.equal(bell.dataset.severity, 'none');
    assert.equal(f.document.querySelector('[data-notification-read-all]').hidden, true);
  } finally { f.dom.window.close(); }
});
test('los avisos escapan nombres, conservan el estado si falla una fuente y no muestran un vacío falso', async () => {
  const f = await browser('admin', [{ ...positive(1), message: '<img src=x onerror=alert(1)> inició sesión' }]);
  try {
    assert.equal(f.document.querySelector('.notification-copy img'), null); assert.match(f.document.querySelector('.notification-copy').textContent, /<img src=x/);
    f.state.unavailable = ['access']; await f.refresh();
    assert.equal(f.document.querySelector('.session-alert-count').textContent, '1');
    assert.match(f.document.querySelector('[data-notification-status]').textContent, /Algunos avisos/);
    f.state.failing = true; await f.refresh(); assert.equal(f.document.querySelector('[data-notification-empty]').hidden, true);
    assert.match(f.document.querySelector('[data-notification-status]').textContent, /No fue posible/);
  } finally { f.dom.window.close(); }
});
test('las conexiones nuevas conservan el sonido y las actualizaciones o lecturas no lo repiten', async () => {
  const f = await browser();
  try {
    assert.equal(f.state.tones, 0);
    f.document.dispatchEvent(new f.window.Event('pointerdown', { bubbles: true })); await drain();
    f.state.notices.push(positive(1), positive(2)); await f.refresh(); assert.equal(f.state.tones, 2);
    await f.refresh(); assert.equal(f.state.tones, 2);
    f.document.querySelector('[data-notification-read-all]').click(); await drain(); assert.equal(f.state.tones, 2);
    f.document.getElementById('notification-sound').click(); await drain();
    f.state.notices.push(positive(3)); await f.refresh(); assert.equal(f.state.tones, 2);
  } finally { f.dom.window.close(); }
});
test('una lectura fallida mantiene el aviso pendiente y marcar todas respeta las fuentes no disponibles', async () => {
  const f = await browser('admin', [positive(1), { ...positive(2), kind: 'captures', severity: 'critical' }]);
  try {
    f.state.writeFailure = true;
    f.document.querySelector('[data-notification-read][data-notification-key="access:1"]').click(); await drain();
    assert.equal(f.document.querySelector('.session-alert-count').textContent, '2');
    assert.match(f.document.querySelector('[data-notification-status]').textContent, /No se pudo guardar la lectura/);
    f.state.writeFailure = false; f.state.unavailable = ['access']; await f.refresh();
    f.document.querySelector('[data-notification-read-all]').click(); await drain();
    assert.equal(f.document.querySelector('.session-alert-count').textContent, '1');
    assert.equal(f.document.getElementById('notification-bell').dataset.severity, 'positive');
    assert.equal(f.state.notices[0].seen, false); assert.equal(f.state.notices[1].seen, true);
  } finally { f.dom.window.close(); }
});
test('Ingeniería y líderes conservan su navegación sin recibir avisos de otros usuarios', async () => {
  for (const role of ['ingenieria', 'lideres-linea']) {
    const f = await browser(role);
    try { assert.equal(f.document.getElementById('notification-bell'), null); assert.equal(f.state.calls.length, 0); } finally { f.dom.window.close(); }
  }
});
