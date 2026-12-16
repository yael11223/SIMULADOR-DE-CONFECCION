const { object, integer, date, failure } = require('./input');
const { big } = require('./daily');
function selection(value) {
  object(value, ['dayId', 'date', 'moduleId', 'lineId']);
  return { dayId: big(value.dayId), date: date(value.date), moduleId: value.moduleId == null || value.moduleId === '' ? null : integer(value.moduleId), lineId: value.lineId == null || value.lineId === '' ? null : integer(value.lineId) };
}
function moduleAssignment(value) {
  object(value, ['moduleId','lineId']);
  const moduleId=value.moduleId==null||value.moduleId===''?null:integer(value.moduleId),lineId=value.lineId==null||value.lineId===''?null:integer(value.lineId);
  if(lineId&&!moduleId)throw failure('Selecciona un módulo antes de asignar la línea.');
  return {moduleId,lineId};
}
function overview(value) {
  object(value, ['dayId', 'lineId']);
  return { dayId: big(value.dayId), lineId: value.lineId == null || value.lineId === '' ? null : integer(value.lineId) };
}
function capture(value) {
  object(value, ['dayId', 'date', 'moduleId', 'lineId', 'periodId', 'revision', 'operations']);
  if (value.lineId == null || value.lineId === '') throw failure('Selecciona la línea de producción antes de capturar.');
  if (typeof value.revision !== 'string' || !/^[a-f0-9]{64}$/.test(value.revision)) throw failure('Actualiza las operaciones antes de capturar.');
  if (!Array.isArray(value.operations) || !value.operations.length || value.operations.length > 5000) throw failure('Captura al menos una operación.');
  const seen = new Set();
  const operations = value.operations.map(row => {
    object(row, ['orderId', 'styleOperationId', 'quantity', 'version']);
    const result = { orderId: big(row.orderId), styleOperationId: integer(row.styleOperationId), quantity: integer(row.quantity, 'Prendas acumuladas', { zero: true }), version: row.version == null ? null : integer(row.version, 'Versión') };
    const key = result.orderId + ':' + result.styleOperationId;
    if (seen.has(key)) throw failure('No repitas una operación de la orden.'); seen.add(key); return result;
  });
  return { ...selection({ dayId: value.dayId, date: value.date, moduleId: value.moduleId, lineId: value.lineId }), periodId: big(value.periodId), revision: value.revision, operations };
}
function readAlerts(value) {
  object(value, ['ids']);
  if (!Array.isArray(value.ids) || value.ids.length > 1000) throw failure('Selecciona las alertas que deseas marcar como leídas.');
  return [...new Set(value.ids.map(value => big(value)))];
}
function lateCapture(value) {
  object(value, ['dayId', 'date', 'moduleId', 'lineId', 'periodId', 'revision', 'reason']);
  if (!value.moduleId || !value.lineId) throw failure('Selecciona el módulo y la línea que deseas autorizar.');
  if (typeof value.revision !== 'string' || !/^[a-f0-9]{64}$/.test(value.revision)) throw failure('Actualiza las operaciones antes de autorizar.');
  if (typeof value.reason !== 'string' || value.reason.trim().length < 3 || value.reason.trim().length > 500) throw failure('Indica un motivo de autorización de 3 a 500 caracteres.');
  return { ...selection({ dayId: value.dayId, date: value.date, moduleId: value.moduleId, lineId: value.lineId }), periodId: big(value.periodId), revision: value.revision, reason: value.reason.trim() };
}
module.exports = { selection, overview, moduleAssignment, capture, readAlerts, lateCapture };
