const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { wait } = require('./browser-fixture.cjs');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function setup(t, options = {}) {
  const errors = [], requests = [], intervals = [], audio = { instances: [], tones: [], allowed: options.allowed !== false };
  const console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM('<!doctype html><html><head><title>Prueba · SACOP</title></head><body><header></header><main><div id="feedback" hidden></div></main></body></html>', { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const w = dom.window, d = w.document; t.after(() => w.close());
  w.addEventListener('error', event => errors.push(event.error?.message || event.message));
  w.setInterval = (callback, milliseconds) => { intervals.push({ callback, milliseconds }); return intervals.length; };
  for (const [key, value] of Object.entries(options.storage || {})) w.localStorage.setItem(key, value);
  if (options.storageUnavailable) {
    w.Storage.prototype.getItem = () => { throw Error('Storage disabled'); };
    w.Storage.prototype.setItem = () => { throw Error('Storage disabled'); };
  }
  if (options.supported !== false) w.AudioContext = class {
    constructor() { this.state = 'suspended'; this.currentTime = 10; this.destination = {}; audio.instances.push(this); }
    resume() { if (!audio.allowed) return Promise.reject(Error('Gesture required')); this.state = 'running'; this.onstatechange?.(); return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    createOscillator() {
      const tone = { frequency: { setValueAtTime(value) { tone.hertz = value; } }, connect() {}, disconnect() {}, start(at) { tone.start = at; audio.tones.push(tone); }, stop() {} };
      return tone;
    }
  };
  const state = { captures: options.captures || [], reports: options.reports || [], failCaptures: false, failReports: false };
  const role = options.role || 'admin';
  w.fetch = async input => {
    const url = new URL(input, w.location.href); requests.push(url.pathname);
    if (url.pathname === '/api/auth/session') return Response.json({ data: { user: { id: '1', name: 'Persona de prueba', role, roleName: role }, csrfToken: 'a'.repeat(64), serverTime: '2026-12-10T15:00:00.000Z' } });
    const report = url.pathname.endsWith('day-reports'), rows = report ? state.reports : state.captures;
    if (report ? state.failReports : state.failCaptures) return Response.json({ message: 'Temporalmente no disponible' }, { status: 503 });
    return Response.json({ data: { rows, unread: rows.filter(row => !row.seen).length } });
  };
  for (const name of ['common.js', 'ui.js']) w.eval(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', name), 'utf8'));
  await w.SACOP.sessionReady;
  if (['admin', 'administrativos'].includes(role)) await wait(() => d.querySelector('.session-alerts')?.dataset.state === 'ready');
  else await tick();
  const refresh = async () => { w.dispatchEvent(new w.Event('sacop-alerts-updated')); await tick(); await tick(); };
  const button = () => d.getElementById('notification-sound');
  const activate = async () => { button().click(); await tick(); };
  const snapshot = () => Object.fromEntries(Object.keys(w.localStorage).map(key => [key, w.localStorage.getItem(key)]));
  return { w, d, errors, requests, intervals, state, audio, refresh, activate, button, snapshot };
}

test('Una notificación nueva suena una vez, aunque el número de pendientes no cambie', async t => {
  const f = await setup(t, { captures: [{ id: '1', seen: false }] });
  assert.equal(f.audio.instances.length, 0); assert.equal(f.button().dataset.state, 'pending');
  await f.activate(); assert.equal(f.audio.tones.length, 2); assert.equal(f.button().dataset.state, 'ready');
  assert.equal(f.button().getAttribute('aria-pressed'), 'true');
  await f.refresh(); assert.equal(f.audio.tones.length, 2);
  f.state.captures = [{ id: '1', seen: true }, { id: '2', seen: false }];
  await f.refresh(); assert.equal(f.audio.tones.length, 4);
  assert.equal(f.d.querySelector('.session-alert-count').textContent, '1');
  await f.refresh(); f.state.captures[1].seen = true; await f.refresh();
  assert.equal(f.audio.tones.length, 4); assert.equal(f.d.querySelector('.session-alert-count').hidden, true);
  assert.deepEqual(f.audio.tones.slice(0, 2).map(row => row.hertz), [880, 1174.66]);
  assert.deepEqual(f.errors, []);
});

test('Varias alertas y un informe de cierre en la misma consulta generan un solo aviso sonoro', async t => {
  const f = await setup(t); await f.activate();
  f.state.captures = [{ id: '9007199254740993', seen: false }, { id: '9007199254740994', seen: false }];
  f.state.reports = [{ id: '1', seen: false, date: '2026-12-10' }];
  await f.refresh(); assert.equal(f.audio.tones.length, 4);
  assert.equal(f.d.querySelector('.session-alert-count').textContent, '3');
  await f.refresh(); assert.equal(f.audio.tones.length, 4);
  f.state.captures.forEach(row => { row.seen = true; });
  await f.refresh(); assert.match(f.d.querySelector('.session-alerts').href, /date=2026-12-10/);
  f.state.reports.push({ id: '2', seen: false, date: '2026-12-10' });
  await f.refresh(); assert.equal(f.audio.tones.length, 6); assert.deepEqual(f.errors, []);
});

test('Recargar conserva las notificaciones conocidas y una llegada pendiente suena tras la primera interacción', async t => {
  const original = await setup(t, { captures: [{ id: '4', seen: false }] });
  const f = await setup(t, { storage: original.snapshot(), captures: [{ id: '4', seen: false }] });
  assert.equal(f.audio.instances.length, 0);
  f.state.captures.push({ id: '5', seen: false }); await f.refresh();
  assert.equal(f.audio.tones.length, 0);
  f.d.body.dispatchEvent(new f.w.Event('pointerdown', { bubbles: true })); await tick();
  assert.equal(f.audio.tones.length, 2); assert.equal(f.button().dataset.state, 'ready');
  f.d.body.dispatchEvent(new f.w.Event('keydown', { bubbles: true })); await f.refresh();
  assert.equal(f.audio.tones.length, 2); assert.deepEqual(f.errors, []);
});

test('Silenciar se conserva por usuario y las alertas recibidas en silencio no vuelven a sonar al activarlo', async t => {
  const f = await setup(t); await f.activate(); await f.activate();
  assert.equal(f.button().dataset.state, 'muted'); assert.equal(f.button().getAttribute('aria-pressed'), 'false');
  f.state.captures.push({ id: '1', seen: false }); await f.refresh();
  assert.equal(f.audio.tones.length, 2);
  const reloaded = await setup(t, { storage: f.snapshot(), captures: f.state.captures });
  assert.equal(reloaded.button().dataset.state, 'muted');
  reloaded.d.body.dispatchEvent(new reloaded.w.Event('pointerdown', { bubbles: true })); await tick();
  assert.equal(reloaded.audio.instances.length, 0);
  await reloaded.activate(); assert.equal(reloaded.audio.tones.length, 2);
  await reloaded.refresh(); assert.equal(reloaded.audio.tones.length, 2);
  reloaded.state.captures.push({ id: '2', seen: false }); await reloaded.refresh();
  assert.equal(reloaded.audio.tones.length, 4); assert.deepEqual(reloaded.errors, []);
});

test('El bloqueo de audio del navegador no rompe la campana y permite habilitarlo después', async t => {
  const f = await setup(t, { allowed: false }); await f.activate();
  assert.equal(f.button().dataset.state, 'pending'); assert.equal(f.audio.tones.length, 0);
  f.state.captures.push({ id: '1', seen: false }); await f.refresh();
  assert.equal(f.d.querySelector('.session-alert-count').textContent, '1');
  f.audio.allowed = true; f.d.body.dispatchEvent(new f.w.Event('pointerdown', { bubbles: true })); await tick();
  assert.equal(f.button().dataset.state, 'ready'); assert.equal(f.audio.tones.length, 2);
  await f.refresh(); assert.equal(f.audio.tones.length, 2); assert.deepEqual(f.errors, []);
});

test('Sin soporte de audio se conservan las notificaciones visuales', async t => {
  const f = await setup(t, { supported: false });
  assert.equal(f.button().dataset.state, 'unsupported'); assert.equal(f.button().disabled, true);
  f.state.captures.push({ id: '1', seen: false }); await f.refresh();
  assert.equal(f.d.querySelector('.session-alert-count').textContent, '1'); assert.deepEqual(f.errors, []);
});

test('Un error temporal no genera sonidos falsos ni repite avisos al recuperarse', async t => {
  const f = await setup(t); await f.activate();
  f.state.failCaptures = true; f.state.failReports = true; await f.refresh();
  assert.equal(f.d.querySelector('.session-alerts').dataset.state, 'unavailable'); assert.equal(f.audio.tones.length, 2);
  f.state.failReports = false; f.state.reports.push({ id: '1', seen: false }); await f.refresh();
  assert.equal(f.audio.tones.length, 4);
  f.state.failCaptures = false; await f.refresh(); assert.equal(f.audio.tones.length, 4); assert.deepEqual(f.errors, []);
});

test('El coordinador recibe sonido solo de sus alertas y el sondeo continúa en una pestaña oculta', async t => {
  const f = await setup(t, { role: 'administrativos' }); await f.activate();
  Object.defineProperty(f.d, 'hidden', { configurable: true, value: true });
  f.state.captures.push({ id: '1', seen: false });
  f.intervals.find(row => row.milliseconds === 30000).callback(); await tick(); await tick();
  assert.equal(f.audio.tones.length, 4); assert.equal(f.requests.includes('/api/progress/day-reports'), false);
  assert.deepEqual(f.errors, []);
});

test('Ingeniería y Líderes conservan su alcance sin obtener notificaciones de otros perfiles', async t => {
  for (const role of ['ingenieria', 'lideres-linea']) await t.test(role, async t => {
    const f = await setup(t, { role });
    assert.equal(f.button(), null); assert.equal(f.d.querySelector('.session-alerts'), null);
    assert.equal(f.requests.some(path => path.startsWith('/api/progress/')), false); assert.deepEqual(f.errors, []);
  });
});

test('El sonido funciona sin almacenamiento y libera el audio al salir de la página', async t => {
  const f = await setup(t, { storageUnavailable: true }); await f.activate();
  f.state.captures.push({ id: '1', seen: false }); await f.refresh(); await f.refresh();
  assert.equal(f.audio.tones.length, 4);
  f.w.dispatchEvent(new f.w.Event('pagehide')); assert.equal(f.audio.instances[0].state, 'closed');
  assert.deepEqual(f.errors, []);
});
