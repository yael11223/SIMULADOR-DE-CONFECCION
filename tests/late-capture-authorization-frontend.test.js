const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { fixture } = require('./external-preparations.fixture.cjs');
const service = require('../src/services/progress.service');
const clock = require('../src/utils/production-clock');
const drain = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
const selection = { dayId: '1', date: '2026-12-10', moduleId: '1', lineId: '1' };

async function browser(t, { role = 'admin', closed = true, mobile = false } = {}) {
  const f = fixture(t), actor = f.actors[role], intervals = [], calls = [];
  await service.context(selection, f.actors.admin);
  if (closed) f.setTime('2026-12-10T15:12:00.000Z');
  const dom = new JSDOM(fs.readFileSync('public/avances.html', 'utf8'), { url: 'http://localhost:3000/avances.html?dayId=1&moduleId=1', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const { window } = dom, { document } = window;
  window.Date.now = () => clock.now().getTime();
  window.setInterval = (callback, delay) => { intervals.push({ callback, delay }); return intervals.length; };
  window.matchMedia = () => ({ matches: mobile, addEventListener() {} });
  window.fetch = async (url, options = {}) => {
    const request = new URL(url, window.location.href), input = options.body ? JSON.parse(options.body) : null;
    calls.push({ path: request.pathname, method: options.method || 'GET', input });
    try {
      let data;
      if (request.pathname === '/api/auth/session') data = { user: { ...actor, roleName: role }, serverTime: clock.now().toISOString(), csrfToken: 'a'.repeat(64) };
      else if (request.pathname === '/api/notifications') data = { feeds: {}, unavailable: [] };
      else if (request.pathname === '/api/progress/meta') data = await service.metadata(actor);
      else if (request.pathname === '/api/progress/context') data = await service.context(Object.fromEntries(request.searchParams), actor);
      else if (request.pathname === '/api/progress/late-capture-authorizations') data = await service.authorizeLateCapture(input, actor);
      else if (request.pathname === '/api/progress/captures') data = await service.save(input, actor);
      else throw Error('Solicitud no prevista: ' + request.pathname);
      return { ok: true, status: 200, json: async () => ({ data }) };
    } catch (error) { return { ok: false, status: error.status || 503, json: async () => ({ message: error.message }) }; }
  };
  for (const file of ['common', 'ui', 'shift-tools', 'production-progress', 'progress']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  await window.SACOP.ready; await drain();
  assert.equal(document.getElementById('feedback').hidden, true, document.getElementById('feedback').textContent);
  const tick = () => { intervals.filter(row => row.delay === 1000).forEach(row => row.callback()); };
  const poll = async () => { await Promise.all(intervals.filter(row => row.delay === 30000).map(row => row.callback())); await drain(); };
  const submit = async reason => { document.getElementById('late-capture-reason').value = reason; document.getElementById('modal-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  const authorize = async () => {
    const context = await service.context(selection, f.actors.admin);
    return service.authorizeLateCapture({ ...selection, periodId: context.periods[0].id, revision: context.revision, reason: 'Incidencia documentada para prueba' }, f.actors.admin);
  };
  return { ...f, window, document, calls, tick, poll, submit, authorize };
}

test('el Administrador confirma el motivo y ve diez minutos, el horario original y el responsable de la autorización', async t => {
  const f = await browser(t), button = f.document.getElementById('authorize-late-capture');
  assert.equal(button.hidden, false); assert.equal(f.document.getElementById('capture-fields').disabled, true);
  const original = f.document.getElementById('capture-window').textContent;
  button.click(); assert.match(f.document.querySelector('dialog').textContent, /únicamente para este bihorario, módulo y línea/);
  await f.submit('Falla de red atendida');
  assert.equal(f.document.querySelector('dialog'), null); assert.equal(f.document.getElementById('capture-fields').disabled, false);
  assert.match(f.document.getElementById('capture-timer').textContent, /10:00/);
  assert.match(f.document.getElementById('late-capture-notice').textContent, /Administración de prueba/);
  assert.match(f.document.getElementById('late-capture-notice').textContent, /Falla de red atendida/);
  assert.equal(f.document.getElementById('capture-window').textContent, original); assert.equal(button.disabled, true);
  assert.equal(f.calls.find(row => row.path.endsWith('/late-capture-authorizations')).input.lineId, '1');
  f.setTime('2026-12-10T15:22:00.000Z'); f.tick();
  assert.equal(f.document.getElementById('capture-fields').disabled, true); assert.equal(button.disabled, false);
  assert.match(f.document.getElementById('late-capture-notice').textContent, /venció/);
});

for (const role of ['office', 'engineer', 'leader']) test(role + ' no tiene botón de autorización', async t => {
  const f = await browser(t, { role });
  assert.equal(f.document.getElementById('authorize-late-capture').hidden, true);
});

test('un error conserva el motivo y la ventana; cancelar no autoriza nada', async t => {
  const f = await browser(t);
  f.document.getElementById('authorize-late-capture').click(); await f.submit('a');
  assert.ok(f.document.querySelector('dialog')); assert.match(f.document.getElementById('modal-feedback').textContent, /3 a 500/);
  assert.equal(f.document.getElementById('late-capture-reason').value, 'a');
  f.document.querySelector('[data-modal-close]').click(); assert.equal(f.state.authorizations.length, 0);
  assert.equal(f.document.getElementById('capture-fields').disabled, true);
});

test('el aviso escapa el motivo y los segundos del contador no reemplazan su contenido', async t => {
  const f = await browser(t);
  f.document.getElementById('authorize-late-capture').click();
  const reason = 'Conexión del líder: "error" & <img src=x onerror=alert(1)>; revisión de O\'Brien';
  await f.submit(reason);
  const notice = f.document.getElementById('late-capture-notice'), content = notice.firstElementChild;
  assert.ok(notice.textContent.includes(reason)); assert.equal(notice.querySelector('img'), null);
  f.setTime('2026-12-10T15:12:01.000Z'); f.tick();
  assert.equal(notice.firstElementChild, content);
});

test('el líder recibe la autorización con borrador sin perder el campo, la cantidad, el foco ni el desplazamiento', async t => {
  const f = await browser(t, { role: 'leader', closed: false });
  const input = f.document.querySelector('[data-progress-quantity]'), scroller = f.document.querySelector('#progress-operations .table-responsive');
  input.value = '18'; input.focus(); input.dispatchEvent(new f.window.Event('input', { bubbles: true })); scroller.scrollLeft = 81;
  f.setTime('2026-12-10T15:12:00.000Z'); f.tick(); assert.equal(f.document.getElementById('capture-fields').disabled, true);
  await f.authorize(); await f.poll();
  assert.equal(f.document.querySelector('[data-progress-quantity]'), input); assert.equal(input.value, '18');
  assert.equal(f.document.activeElement, input); assert.equal(scroller.scrollLeft, 81);
  assert.equal(f.document.getElementById('capture-fields').disabled, false);
  assert.equal(f.document.getElementById('authorize-late-capture').hidden, true);
  f.document.getElementById('progress-form').dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true })); await drain();
  assert.equal(f.state.captures[0].quantity, '18'); assert.ok(f.state.captures[0].authorizationId);
  assert.match(f.document.getElementById('progress-operations').textContent, /Fuera de horario/);
});

test('en móvil la autorización no pasa a otra línea ni quita el botón de guardar de la línea autorizada', async t => {
  const f = await browser(t, { mobile: true }); await f.authorize(); await f.poll();
  assert.equal(f.document.getElementById('capture-fields').disabled, false);
  assert.ok(f.document.querySelector('.progress-operation-card'));
  f.document.querySelector('[data-progress-line="2"]').click(); await drain();
  assert.equal(f.document.getElementById('capture-fields').disabled, true);
  assert.equal(f.document.getElementById('late-capture-notice').hidden, true);
  f.document.querySelector('[data-progress-line="1"]').click(); await drain();
  assert.equal(f.document.getElementById('capture-fields').disabled, false);
});
