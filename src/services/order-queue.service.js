const repository = require('../repositories/daily.repository');
const progress = require('../repositories/progress.repository');
const clock = require('../utils/production-clock');
const { createHash } = require('node:crypto');
const { object, integer, failure } = require('../validators/input');
const { big } = require('../validators/daily');
const fail = (status, message) => Object.assign(Error(message), { status });

function revision(rows) {
  const value = rows.map(row => ({ orderId: row.orderId, moduleId: row.moduleId, sequence: row.sequence,
    active: Boolean(row.active), waiting: Boolean(row.waiting), dayActive: Boolean(row.dayActive), styleActive: Boolean(row.styleActive), lineActive: Boolean(row.lineActive) }))
    .sort((a, b) => a.orderId.localeCompare(b.orderId) || a.moduleId.localeCompare(b.moduleId));
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// All admissions, removals and completions take these locks in the same order.
// The registration lock covers every day: a line cannot run two PO at once.
function transaction(dayId, action) {
  return progress.transaction(dayId, async scope => {
    await repository.lockOrderRegistration(scope);
    return action(scope);
  });
}

function positions(rows) {
  const byLine = new Map();
  for (const row of rows) {
    if (!byLine.has(row.moduleId)) byLine.set(row.moduleId, []);
    byLine.get(row.moduleId).push(row);
  }
  return [...byLine.values()].flatMap(line => {
    line.sort((a, b) => Number(b.active) - Number(a.active) || (BigInt(a.sequence) < BigInt(b.sequence) ? -1 : BigInt(a.sequence) > BigInt(b.sequence) ? 1 : 0));
    let waiting = 0;
    return line.map(row => ({ ...row, position: row.active ? 0 : ++waiting }));
  });
}

async function schedule(scope) {
  const rows = await repository.scheduledLineOrders(scope), version = revision(rows);
  return positions(rows).map(row => ({ ...row, revision: version }));
}

async function move(orderId, input, actor) {
  if (!['admin', 'administrativos'].includes(actor?.role)) throw fail(403, 'Solo el Administrador y el Coordinador de área pueden reorganizar la cola de PO.');
  object(input, ['lineId', 'position', 'revision', 'allowShared']);
  const lineId = integer(input.lineId, 'Línea'), position = Number(integer(input.position, 'Posición', { max: 100000n }));
  if (typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/.test(input.revision)) throw failure('Actualiza la secuencia antes de mover una PO.');
  if (input.allowShared != null && typeof input.allowShared !== 'boolean') throw failure('Confirma explícitamente el cambio de una PO compartida.');
  orderId = big(orderId);
  const dayId = await repository.orderDay(orderId);
  if (!dayId) throw fail(404, 'La PO ya no existe.');
  return transaction(dayId, async scope => {
    const account = await progress.user(actor.id, scope);
    if (!account?.active || !['admin', 'administrativos'].includes(account.role)) throw fail(403, 'Tu cuenta ya no puede reorganizar las PO.');
    const rows = await repository.scheduledLineOrders(scope);
    if (revision(rows) !== input.revision) throw fail(409, 'La cola de PO cambió. Actualiza la jornada antes de reorganizarla.');
    const grouped = new Map();
    for (const row of rows.filter(row => row.waiting && !row.active)) {
      if (!grouped.has(row.orderId)) grouped.set(row.orderId, { ...row, lineIds: [] });
      grouped.get(row.orderId).lineIds.push(row.moduleId);
    }
    const pending = [...grouped.values()].sort((a, b) => BigInt(a.sequence) < BigInt(b.sequence) ? -1 : 1);
    const own = pending.filter(row => row.lineIds.includes(lineId)), source = own.find(row => row.orderId === orderId);
    if (!source) throw fail(409, 'Solo puedes mover una PO que siga en espera en la línea seleccionada. La PO en producción conserva su lugar.');
    if (position > own.length) throw failure('Selecciona una posición entre 1 y ' + own.length + '.');
    if (source.lineIds.length > 1 && !input.allowShared) throw failure('Esta PO comparte varias líneas. Confirma su prioridad compartida antes de moverla.');
    const from = own.indexOf(source) + 1;
    if (from === position) return { moved: false, orderId, lineId, position, schedule: await schedule(scope), message: 'La PO ya estaba en esa posición.' };
    // Insert the selected PO, preserving the relative order of every other PO.
    // Swapping two global ranks would unexpectedly reorder an unrelated line.
    const target = own[position - 1], reordered = pending.filter(row => row.orderId !== orderId);
    reordered.splice(reordered.findIndex(row => row.orderId === target.orderId) + (position > from ? 1 : 0), 0, source);
    const placements = reordered.flatMap((row, index) => row.sequence === pending[index].sequence ? [] : [{ orderId: row.orderId, sequence: pending[index].sequence }]);
    const affectedLineIds = [...new Set(pending.flatMap(row => row.lineIds))].filter(id =>
      pending.filter(row => row.lineIds.includes(id)).map(row => row.orderId).join(',') !== reordered.filter(row => row.lineIds.includes(id)).map(row => row.orderId).join(','));
    if (await repository.reorderWaiting(scope, placements) !== placements.length) throw fail(409, 'Una PO dejó de estar en espera. No se guardaron cambios; actualiza la jornada.');
    const activated = await activateAvailable(scope);
    return { moved: true, orderId, lineId, position, affectedLineIds, activated, schedule: await schedule(scope), message: activated.length ? 'Prioridad actualizada. Se activó automáticamente la siguiente PO con sus líneas disponibles.' : position === 1 ? 'PO colocada como siguiente. Iniciará cuando concluya la que está en producción.' : 'PO movida a la posición ' + position + ' de la cola. Las asignaciones preparadas se conservaron.' };
  });
}

async function activateAvailable(scope) {
  const rows = await repository.scheduledLineOrders(scope), orders = new Map();
  const occupied = new Set(rows.filter(row => row.active).map(row => row.moduleId));
  for (const row of rows.filter(row => row.waiting)) {
    if (!orders.has(row.orderId)) orders.set(row.orderId, { ...row, lines: [] });
    orders.get(row.orderId).lines.push(row);
  }
  const activated = [], blocked = new Set();
  const pending = [...orders.values()].sort((a, b) => BigInt(a.sequence) < BigInt(b.sequence) ? -1 : BigInt(a.sequence) > BigInt(b.sequence) ? 1 : 0);
  for (const order of pending) {
    // Older shared-line PO retain their place even if another of their lines
    // is busy. Invalid/inactive catalog entries require an explicit correction.
    const available = order.dayActive && order.styleActive && order.lines.every(line => line.lineActive && !occupied.has(line.moduleId) && !blocked.has(line.moduleId));
    if (available) {
      const startedAt = clock.now().toISOString();
      if (!await repository.activateOrder(scope, order.orderId, startedAt)) throw Object.assign(Error('La secuencia de PO cambió. Actualiza e intenta nuevamente.'), { status: 409 });
      activated.push({ id: order.orderId, dayId: order.dayId, moduleIds: order.lines.map(line => line.moduleId), startedAt });
      order.lines.forEach(line => occupied.add(line.moduleId));
    } else order.lines.forEach(line => blocked.add(line.moduleId));
  }
  return activated;
}

module.exports = { transaction, schedule, activateAvailable, positions, move };
