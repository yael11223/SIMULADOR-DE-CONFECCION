const { R, Fraction, sum, metrics } = require('../utils/fraction');

const waitingOrders = snapshot => snapshot.orders.filter(order => order.waiting && !order.active && !order.closed);
function planningSnapshot(snapshot) {
  const value = structuredClone(snapshot), pending = new Set(waitingOrders(snapshot).map(order => order.id));
  // Activation happens only inside this in-memory scenario. Queue state is never written here.
  for (const order of value.orders) if (pending.has(order.id)) { order.active = true; order.startedAt = null; }
  for (const assignment of value.assignments) if (value.routes.some(route => route.id === assignment.routeId && pending.has(route.orderId))) assignment.assignedMinutes = null;
  return value;
}
function exact(values, key) {
  const value = values?.exact?.[key];
  return value ? new Fraction(BigInt(value.numerator), BigInt(value.denominator)) : null;
}
function decorate(active, projected, snapshot) {
  const pending = new Map(waitingOrders(snapshot).map(order => [order.id, order]));
  const nextSequence = row => BigInt(pending.get(row.orderId)?.sequence || 0);
  const byQueue = (left, right) => Number(left.isNext) - Number(right.isNext) || (nextSequence(left) < nextSequence(right) ? -1 : nextSequence(left) > nextSequence(right) ? 1 : 0);
  for (const worker of active.result.workers) {
    const forecast = projected.result.workers.find(row => row.id === worker.id);
    // These are presentation annotations on the combined scenario. The active
    // result, captured production and each person's single availability stay intact.
    for (const row of forecast.operations) row.isNext = pending.has(row.orderId);
    forecast.operations.sort(byQueue);
    const positions = new Map(forecast.operations.filter(row => row.metrics.quantity == null || Number(row.metrics.quantity) > 0).map((row, index) => [row.orderId + ':' + row.styleOperationId, index + 1]));
    const annotate = row => { row.isNext = pending.has(row.orderId); if (positions.has(row.key)) row.position = positions.get(row.key); };
    forecast.improvement.operations.forEach(annotate);
    forecast.improvement.operations.sort(byQueue);
    forecast.lineLoads.forEach(annotate);
    forecast.lineLoads.sort(byQueue);
    forecast.chart.segments.forEach(annotate);
    for (const line of forecast.capacity.lines) {
      line.operations.forEach(annotate);
      line.operations.sort(byQueue);
      const next = line.operations.filter(row => row.isNext), available = exact(forecast.summary, 'availableMinutes');
      const known = sum(next.map(row => exact(row.metrics, 'requiredMinutes')).filter(value => value != null));
      line.nextCount = next.length;
      line.nextComplete = next.every(row => row.complete);
      const extra = metrics({ nextPct: line.nextComplete && available?.compare(0) > 0 ? known.div(available).mul(100) : null, knownNextPct: available?.compare(0) > 0 ? known.div(available).mul(100) : null });
      line.metrics = { ...line.metrics, ...extra, exact: { ...line.metrics.exact, ...extra.exact } };
    }
    const rows = forecast.operations.filter(row => pending.has(row.orderId));
    if (!rows.length) continue;
    forecast.improvement.note = forecast.improvement.note.replace('órdenes activas', 'órdenes actuales y siguientes');
    const available = exact(worker.summary, 'availableMinutes'), activeMinutes = exact(worker.summary, 'adjustedMinutes');
    const knownActive = exact(worker.summary, 'knownAdjustedMinutes') || R(0);
    const knownQueued = sum(rows.map(row => exact(row.metrics, 'adjustedMinutes')).filter(value => value != null));
    const complete = rows.every(row => row.metrics.adjustedMinutes != null && !row.incomplete && !row.impossible);
    const queuedMinutes = complete ? knownQueued : null, total = activeMinutes != null && queuedMinutes != null ? activeMinutes.add(queuedMinutes) : null;
    const pct = value => value != null && available?.compare(0) > 0 ? value.div(available).mul(100) : null;
    const planned = {
      complete: total != null, orderCount: new Set(rows.map(row => row.orderId)).size,
      operations: rows.map(row => ({ orderId: row.orderId, poNumber: pending.get(row.orderId).poNumber || null, styleOperationId: row.styleOperationId, moduleId: row.moduleId, moduleName: row.moduleName,
        styleCode: row.styleCode, name: row.operationName || row.name, samPending: row.samPending, quantity: row.metrics.quantity, minutes: row.metrics.adjustedMinutes, efficiency: row.metrics.efficiency })),
      metrics: metrics({ availableMinutes: available, activeMinutes, queuedMinutes, knownQueuedMinutes: knownQueued, totalMinutes: total,
        knownTotalMinutes: knownActive.add(knownQueued), activePct: pct(activeMinutes), queuedPct: pct(queuedMinutes), knownQueuedPct: pct(knownQueued),
        knownActivePct: pct(knownActive), totalPct: pct(total), remainingMinutes: total != null && available != null ? available.sub(total) : null }),
      // Deliberately exclude `planned` to keep the shared view serializable.
      view: Object.fromEntries(['summary', 'capacity', 'improvement', 'operations', 'lineLoads', 'chart', 'state', 'absent', 'hasActivities'].map(key => [key, forecast[key]]))
    };
    worker.planned = planned; forecast.planned = planned;
  }
  for (const order of projected.result.orders) {
    const original = snapshot.orders.find(row => row.id === order.id);
    order.active = original.active; order.waiting = Boolean(original.waiting); order.planned = pending.has(order.id);
  }
  for (const operation of [...projected.operations, ...projected.result.operations]) operation.planned = pending.has(operation.orderId);
  projected.queuedOrderIds = [...pending.keys()];
  projected.note = 'Carga prevista de las PO activas y en espera. Cada persona conserva una sola jornada; las PO pendientes mantienen su secuencia.';
}
module.exports = { waitingOrders, planningSnapshot, decorate };
