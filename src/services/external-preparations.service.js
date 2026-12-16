const { createHash } = require('node:crypto');
const repository = require('../repositories/external-preparations.repository');
const daily = require('../repositories/daily.repository');
const progress = require('../repositories/progress.repository');
const admin = require('./admin.service');
const workloads = require('./worker-load.service');
const { object, integer, failure } = require('../validators/input');
const { big } = require('../validators/daily');
const external = require('../utils/external-preparations');
const fail = (status, message) => Object.assign(Error(message), { status });
const authorize = actor => { if (!external.canManage(actor)) throw fail(403, 'Solo Ingeniería, el Administrador y el Coordinador de área pueden asignar Preparaciones externas.'); };
async function state(dayId, scope) {
  const snapshot = await daily.snapshot(dayId, scope);
  if (!snapshot) throw fail(404, 'La jornada ya no existe.');
  const records = await admin.data(scope), plan = snapshot.day.active && snapshot.orders.some(row => row.active)
    ? workloads.build(snapshot, records, { dayId }) : { operations: [], revision: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex') };
  const leaders = await repository.leaders(scope), responsibilities = await repository.responsibilities(dayId, scope);
  const revision = createHash('sha256').update(JSON.stringify({ plan: plan.revision, leaders, responsibilities })).digest('hex');
  const styles = new Set(snapshot.styles.filter(row => row.active).map(row => row.id));
  const rows = snapshot.day.active ? plan.operations.filter(row => external.isExternal(snapshot.areas, snapshot.operations.find(step => step.id === row.styleOperationId)?.areaId)
    && snapshot.areas.some(area => area.external && area.active && area.id === snapshot.operations.find(step => step.id === row.styleOperationId)?.areaId)
    && snapshot.orders.some(order => order.id === row.orderId && order.active && styles.has(order.styleId))
    && snapshot.operations.some(step => step.id === row.styleOperationId && step.active)).map(row => {
      const assigned = responsibilities.find(value => value.orderId === row.orderId && value.styleOperationId === row.styleOperationId && value.lineId === row.moduleId);
      return { ...row, lineId: row.moduleId, lineName: row.moduleName, leaderId: assigned?.leaderName ? assigned.leaderId : null,
        leaderName: assigned?.leaderName || null, allowedLines: snapshot.modules.filter(line => line.active && snapshot.orders.find(order => order.id === row.orderId).moduleIds.includes(line.id)).map(line => ({ id: line.id, name: line.name })) };
    }) : [];
  return { snapshot, records, plan, rows, leaders, revision };
}
async function context(input, actor) {
  authorize(actor); object(input, ['dayId']); const dayId = big(input.dayId);
  return progress.transaction(dayId, async scope => {
    const value = await state(dayId, scope);
    return { dayId, revision: value.revision, rows: value.rows, leaders: value.leaders, canManage: true, canManageUsers: actor.role === 'admin' };
  });
}
async function save(input, actor) {
  authorize(actor); object(input, ['dayId', 'orderId', 'styleOperationId', 'lineId', 'leaderId', 'workers', 'revision']);
  const dayId = big(input.dayId), orderId = big(input.orderId), styleOperationId = integer(input.styleOperationId), lineId = integer(input.lineId);
  const leaderId = input.leaderId == null || input.leaderId === '' ? null : integer(input.leaderId);
  if (typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/.test(input.revision)) throw failure('Actualiza Preparaciones externas antes de guardar.');
  return progress.transaction(dayId, async scope => {
    const value = await state(dayId, scope);
    if (value.revision !== input.revision) throw fail(409, 'Las operaciones, habilidades o responsables cambiaron. Cierra y vuelve a abrir la asignación.');
    const row = value.rows.find(row => row.orderId === orderId && row.styleOperationId === styleOperationId);
    if (!row || !row.allowedLines.some(line => line.id === lineId)) throw failure('Selecciona una preparación externa activa del estilo y una línea de su orden.');
    if (leaderId && !value.leaders.some(leader => leader.userId === leaderId)) throw failure('Selecciona una cuenta activa de Líderes de línea.');
    const draft = workloads.build(value.snapshot, value.records, { dayId, operationsDraft: [{ orderId, styleOperationId, moduleId: lineId, workers: input.workers }] });
    const selected = draft.operations.find(operation => operation.orderId === orderId && operation.styleOperationId === styleOperationId);
    if (selected.assigned.some(person => !(Number(person.efficiency) > 0))) throw failure('Completa la eficiencia medida de los operarios antes de asignarlos.');
    const previous = value.snapshot.routes.find(route => route.active && route.orderId === orderId && route.styleOperationId === styleOperationId);
    const old = previous ? value.snapshot.assignments.filter(person => person.active && person.routeId === previous.id) : [];
    const workers = selected.assigned.map(person => ({ workerId: person.workerId, units: person.units, assignedMinutes: old.find(value => value.workerId === person.workerId)?.assignedMinutes ?? null, active: true }));
    workers.push(...old.filter(person => !workers.some(value => value.workerId === person.workerId)).map(person => ({ workerId: person.workerId, active: false })));
    await daily.saveAssignments(scope, orderId, [{ styleOperationId, operationId: row.operationId, moduleId: lineId, routeId: previous?.id, newRoute: !previous || previous.moduleId !== lineId, workers }]);
    await repository.save(scope, { orderId, styleOperationId, lineId, leaderId }, actor.id);
    return { saved: true, message: 'Responsables de Preparaciones externas guardados para esta orden y línea.' };
  });
}
async function saveLineLeader(input, actor) {
  authorize(actor); object(input, ['dayId', 'lineId', 'leaderId', 'revision']);
  const dayId = big(input.dayId), lineId = integer(input.lineId), leaderId = integer(input.leaderId);
  if (typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/.test(input.revision)) throw failure('Actualiza Preparaciones externas antes de asignar al líder.');
  return progress.transaction(dayId, async scope => {
    const value = await state(dayId, scope);
    if (value.revision !== input.revision) throw fail(409, 'Las operaciones o los responsables cambiaron. Cierra y vuelve a abrir la asignación de la línea.');
    if (!value.leaders.some(leader => leader.userId === leaderId)) throw failure('Selecciona una cuenta activa de Líderes de línea. El Administrador puede activar o restaurar la cuenta desde Usuarios y accesos.');
    if (!value.snapshot.modules.some(line => line.id === lineId && line.active)) throw failure('Selecciona una línea de producción activa.');
    const rows = value.rows.filter(row => row.lineId === lineId);
    if (!rows.length) throw failure('Esta línea no tiene Preparaciones externas activas para asignar.');
    for (const row of rows) {
      const routes = value.snapshot.routes.filter(route => route.orderId === row.orderId && route.styleOperationId === row.styleOperationId);
      const current = routes.find(route => route.active && route.moduleId === lineId);
      if (!row.allowedLines.some(line => line.id === lineId) || !current && routes.length) throw failure('Define y guarda la línea de '+row.name+' en Asignar responsables antes de asignar al líder de toda la línea.');
    }
    // Capture responsibility is separate from the workers and their workload.
    // In particular, do not materialize an empty route: it would replace the
    // habitual worker projection with an intentionally empty distribution.
    for (const row of rows) await repository.save(scope, { orderId: row.orderId, styleOperationId: row.styleOperationId, lineId, leaderId }, actor.id);
    return { saved: true, lineId, leaderId, count: rows.length, message: 'Líder asignado a '+(rows.length === 1?'la operación externa activa':'las '+rows.length+' operaciones externas activas')+' de esta línea.' };
  });
}
module.exports = { context, save, saveLineLeader };
