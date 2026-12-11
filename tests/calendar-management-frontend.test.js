const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const drain = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
async function browser(changes = {}) {
  const dom = new JSDOM('<title>Inicio · SACOP</title><header></header><main><button id="calendar-origin">Jornada y bihorarios</button><div id="feedback"></div></main>', { url: 'http://localhost:3000/ordenes.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const state = { calls: [], failure: false, settings: { dayId: '1', date: '2026-12-10', today: '2026-12-10', canManage: true, hasSchedule: true, canDelete: true, deleteReason: '', readOnlyReason: '', protectedPeriods: [], version: 1,
    modules: [{ id: '1', name: 'Ensamble' }], config: { breakTime: '17:30', meals: [{ moduleId: '1', time: '13:00' }], cuts: ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00'] }, ...changes } };
  const { window } = dom;
  window.SACOP = { escape: value => String(value ?? '').replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]),
    sessionReady: Promise.resolve({ user: { id: '101', role: 'admin', name: 'Administración de prueba', roleName: 'Administrador' }, serverTime: '2026-12-10T16:00:00.000Z' }),
    message: message => { window.document.getElementById('feedback').textContent = message; }, api: async (url, options) => {
      const method = options?.method || 'GET', input = options?.body ? JSON.parse(options.body) : null; state.calls.push({ url, method, input });
      if (url === '/api/notifications') return { feeds: {}, unavailable: [] };
      if (!options) return structuredClone(state.settings);
      if (state.failure) throw Error('El horario ya tiene capturas y debe conservarse.');
      if (method === 'DELETE') return { deleted: true, message: 'Horario eliminado. Las órdenes y sus asignaciones se conservaron.' };
      return { saved: true };
    } };
  for (const file of ['ui', 'shift-tools']) window.eval(fs.readFileSync('public/js/' + file + '.js', 'utf8'));
  window.document.getElementById('calendar-origin').focus();
  await window.SACOP.shiftTools.openCalendar('1', state.settings.date); await drain();
  const submit = async () => { window.document.getElementById('modal-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await drain(); };
  return { dom, window, document: window.document, state, submit };
}
test('los cortes sin registros se pueden modificar o quitar y se envía el horario actualizado', async () => {
  const f = await browser();
  try {
    const first = f.document.querySelector('[data-shift-cut]'); assert.equal(first.readOnly, false);
    f.document.querySelector('[data-remove-cut]').click(); assert.equal(f.document.querySelectorAll('[data-shift-cut]').length, 5);
    await f.submit(); const saved = f.state.calls.find(row => row.method === 'PUT');
    assert.deepEqual(saved.input.cuts, ['11:00', '13:00', '15:00', '17:00', '19:00']); assert.equal(f.document.querySelector('dialog'), null);
  } finally { f.dom.window.close(); }
});
test('los cortes protegidos explican el bloqueo y añadir un corte lo coloca antes del cierre', async () => {
  const f = await browser({ canDelete: false, deleteReason: 'Hay capturas registradas.', protectedPeriods: [{ number: 1, reason: 'Tiene capturas registradas' }] });
  try {
    assert.equal(f.document.querySelector('[data-shift-cut]').readOnly, true); assert.equal(f.document.querySelector('[data-remove-cut]').disabled, true);
    assert.match(f.document.querySelector('.shift-cut-lock').textContent, /capturas registradas/); assert.equal(f.document.querySelector('[data-delete-calendar]').disabled, true);
    f.document.querySelector('[data-add-cut]').click(); const cuts = [...f.document.querySelectorAll('[data-shift-cut]')];
    assert.equal(cuts.length, 7); assert.equal(cuts[0].value, '09:00'); assert.equal(cuts[5].value, ''); assert.equal(cuts[6].value, '19:00');
  } finally { f.dom.window.close(); }
});
test('eliminar requiere confirmar; cancelar conserva las ediciones y confirmar usa la fecha y versión exactas', async () => {
  const f = await browser();
  try {
    f.document.getElementById('shift-break').value = '17:15'; f.document.querySelector('[data-delete-calendar]').click();
    assert.equal(f.document.getElementById('shift-delete-confirmation').hidden, false); assert.equal(f.document.getElementById('modal-submit').hidden, true);
    assert.equal(f.document.querySelector('.modal-footer').hidden, true);
    f.document.querySelector('[data-confirm-delete-calendar]').focus();f.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(f.document.activeElement,f.document.querySelector('.modal-header [data-modal-close]'));
    assert.equal(f.state.calls.some(row => row.method === 'DELETE'), false);
    f.document.querySelector('[data-keep-calendar]').click(); assert.equal(f.document.getElementById('shift-break').value, '17:15');
    f.document.querySelector('[data-delete-calendar]').click(); f.document.querySelector('[data-confirm-delete-calendar]').click(); await drain();
    const removed = f.state.calls.find(row => row.method === 'DELETE'); assert.deepEqual(removed.input, { dayId: '1', date: '2026-12-10', version: 1 });
    assert.equal(f.document.querySelector('dialog'), null); assert.match(f.document.getElementById('feedback').textContent, /Horario eliminado/);
  } finally { f.dom.window.close(); }
});
test('el rechazo de una eliminación conserva la ventana y muestra el motivo sin perder el horario', async () => {
  const f = await browser();
  try {
    f.state.failure = true; f.document.querySelector('[data-delete-calendar]').click(); f.document.querySelector('[data-confirm-delete-calendar]').click(); await drain();
    assert.ok(f.document.querySelector('dialog')); assert.match(f.document.getElementById('modal-feedback').textContent, /capturas/);
    f.document.querySelector('[data-keep-calendar]').click(); assert.equal(f.document.querySelector('[data-shift-cut]').value, '09:00');
    assert.equal(f.document.getElementById('shift-break').value, '17:30'); assert.equal(f.document.getElementById('modal-submit').disabled, false);
  } finally { f.dom.window.close(); }
});
test('un horario histórico se identifica como consulta y mantiene la fecha disponible para elegir otro día', async () => {
  const f = await browser({ canDelete: false, readOnlyReason: 'Los horarios de días anteriores son de consulta.', deleteReason: 'Los horarios de días anteriores son de consulta.' });
  try {
    assert.equal(f.document.getElementById('modal-submit').disabled, true); assert.equal(f.document.querySelector('[data-delete-calendar]').disabled, true);
    assert.equal(f.document.getElementById('shift-date').disabled, false); assert.equal(f.document.getElementById('shift-break').disabled, true);
    assert.equal(f.document.querySelector('[data-add-cut]').disabled, true); assert.ok([...f.document.querySelectorAll('[data-shift-cut]')].every(input => input.readOnly));
  } finally { f.dom.window.close(); }
});
