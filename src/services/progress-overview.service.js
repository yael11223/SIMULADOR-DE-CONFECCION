const { R, sum, metrics } = require('../utils/fraction');
const clock = require('../utils/production-clock');
const shift = require('./shift-calendar.service');

// Module totals measure completed operation work, not distinct finished garments.
// A missing report is unknown; it must never become zero or a later interval.
function series(operations, periods, minutes, now, percentage) {
  const goal = sum(operations.map(row => row.goal));
  const scale = percentage && goal.compare(0) > 0 ? R(100).div(goal) : R(1);
  const start = periods.length ? clock.startOfWork(clock.today(new Date(periods[0].opensAt))) : 0;
  const elapsed = period => period.workedMinutes == null ? R(Date.parse(period.opensAt) - start).div(60000) : R(period.workedMinutes);
  const offset = row => R(row.startWorkedMinutes || 0);
  const target = (row, end) => {
    const available = R(minutes).sub(offset(row)), used = end.sub(offset(row));
    return available.compare(0) <= 0 || used.compare(0) <= 0 ? R(0) : R(row.goal).mul(used.compare(available) > 0 ? available : used).div(available);
  };
  let previous = null, previousElapsed = R(0), previousRate = null;
  return periods.map((period, index) => {
    const active = operations.filter(row => !row.startedAt || Date.parse(row.startedAt) < Date.parse(period.closesAt));
    const reports = active.map(row => row.reports.find(report => report.periodNumber === period.number));
    const reported = reports.filter(Boolean).length, complete = active.length > 0 && reported === active.length;
    const end = elapsed(period), duration = end.sub(previousElapsed);
    const accumulated = complete ? sum(reports.map(row => row.quantity)).mul(scale) : null;
    const newPO = index === 0 || active.length > 0 && active.every(row => row.startedAt && Date.parse(row.startedAt) >= Date.parse(periods[index - 1].closesAt));
    const produced = accumulated == null || !newPO && previous == null ? null : accumulated.sub(previous || 0);
    const reference = active.length > 0 && period.referenceAvailable !== false && active.every(row => !row.startReferenceMissing);
    const expectedAccumulated = reference ? sum(active.map(row => target(row, end))).mul(scale) : null;
    const expectedProduced = reference ? sum(active.map(row => target(row, end).sub(target(row, previousElapsed)))).mul(scale) : null;
    const rate = produced == null || duration.compare(0) <= 0 ? null : produced.div(duration);
    const rateChangePct = rate != null && previousRate?.compare(0) > 0 ? rate.sub(previousRate).div(previousRate).mul(100) : null;
    const state = clock.state(period, now);
    const status = !active.length ? 'SIN_OPERACIONES' : state === 'PENDIENTE' ? 'PENDIENTE' : !reported ? 'SIN_CAPTURA' : !complete ? 'PARCIAL' : produced == null ? 'SIN_CORTE_ANTERIOR' : 'COMPLETO';
    previous = accumulated; previousElapsed = end; previousRate = rate;
    const progressPct = accumulated == null || goal.compare(0) <= 0 ? null : accumulated.div(goal.mul(scale)).mul(100);
    const expectedProgressPct = expectedAccumulated == null || goal.compare(0) <= 0 ? null : expectedAccumulated.div(goal.mul(scale)).mul(100);
    return { number: period.number, final: period.final, opensAt: period.opensAt, closesAt: period.closesAt, state, status,
      expected: active.length, reported, minutes: duration.decimal(),
      metrics: metrics({ accumulated, produced, expectedAccumulated, expectedProduced,
        gap: produced == null || expectedProduced == null ? null : produced.sub(expectedProduced),
        accumulatedGap: accumulated == null || expectedAccumulated == null ? null : accumulated.sub(expectedAccumulated), rateChangePct,
        progressPct, expectedProgressPct }) };
  });
}

function build(operations, periods, minutes, now, calendar = null) {
  const date = periods.length ? clock.today(new Date(periods[0].opensAt)) : null;
  operations = operations.map(row => {
    if (!date || !row.startedAt || Date.parse(row.startedAt) <= clock.startOfWork(date)) return row;
    const startWorkedMinutes = calendar ? shift.worked(date, row.startedAt, calendar, row.moduleId) : null;
    return { ...row, startWorkedMinutes, startReferenceMissing: startWorkedMinutes == null };
  });
  const details = operations.map(row => ({ orderId: row.orderId, poNumber: row.poNumber || null, styleOperationId: row.styleOperationId, code: row.code,
      name: row.name, styleCode: row.styleCode, goal: row.goal, workers: row.workers,
      series: series([row], periods, minutes, now, false) }));
  for (const operation of details) for (const cut of operation.series) {
    // Compare accumulated production with the same cut, even if an earlier
    // capture is missing. Never interpret missing quantities as zero.
    cut.production = {
      lateOperations: cut.metrics.accumulatedGap != null && R(cut.metrics.accumulatedGap).compare(0) < 0 ? 1 : 0,
      goalReached: cut.metrics.progressPct != null && R(cut.metrics.progressPct).compare(100) >= 0
    };
    cut.production.status = productionStatus(cut);
  }
  const totals = series(operations, periods, minutes, now, true);
  for (const cut of totals) {
    const children = details.map(operation => operation.series.find(row => row.number === cut.number));
    cut.production = {
      lateOperations: children.filter(row => row.production.lateOperations > 0).length,
      goalReached: children.length > 0 && children.every(row => row.production.goalReached)
    };
    cut.production.status = productionStatus(cut);
  }
  return { operationCount: operations.length, series: totals, operations: details };
}

function productionStatus(cut) {
  if (!cut.expected) return 'SIN_OPERACIONES';
  if (cut.state === 'PENDIENTE') return 'PENDIENTE';
  if (cut.metrics.expectedAccumulated == null) return 'SIN_REFERENCIA';
  if (cut.production.lateOperations > 0) return 'CON_RETRASO';
  if (!cut.reported) return 'SIN_CAPTURA';
  if (cut.reported < cut.expected) return 'CAPTURA_PARCIAL';
  return cut.production.goalReached ? 'META_CUMPLIDA' : 'EN_META';
}

module.exports = { build };
