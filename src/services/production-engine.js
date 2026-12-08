const { Fraction, R, sum, nonnegative, metrics } = require('../utils/fraction');
const { failure, analysisInput } = require('../validators/input');
const VERSION = 'natural-load-1';
const same = (a, b) => String(a) === String(b);
const number = (value, zero = false) => { try { const r = R(value); return r.compare(0) >= (zero ? 0 : 1) ? r : null; } catch { return null; } };

function analyze(snapshot, request) {
  request = analysisInput(request);
  const minutes = number(request.minutes), quantity = number(request.quantity);
  if (!minutes || !quantity) throw failure('La cantidad y los minutos deben ser positivos.');
  if (!snapshot.style?.active || !same(snapshot.style.id, request.styleId)) throw failure('Selecciona un estilo activo.');
  const selected = snapshot.operations.filter(op => !request.moduleId || same(op.moduleId, request.moduleId));
  if (!selected.length) throw failure('El estilo no tiene operaciones para el módulo seleccionado.');
  const issues = [], internalRows = [], operations = [];
  const add = (code, message, details) => issues.push({ code, message, ...details });
  const candidatesFor = op => snapshot.workers.filter(worker => worker.active && snapshot.skills.some(skill => skill.active && skill.natural && same(skill.workerId, worker.id) && same(skill.operationId, op.operationId)));
  for (const assignment of request.allocations) {
    const operation = selected.find(op => same(op.id, assignment.styleOperationId));
    if (!operation || !candidatesFor(operation).some(worker => same(worker.id, assignment.workerId))) throw failure('Solo puedes distribuir unidades entre los operarios naturales de las operaciones seleccionadas.');
  }
  for (const op of selected) {
    const info = { styleOperationId: String(op.id), operationId: String(op.operationId), moduleId: op.moduleId == null ? null : String(op.moduleId) };
    const sam = number(op.sam), repeats = number(op.repeats), required = repeats ? quantity.mul(repeats) : null;
    const active = op.active !== false && op.moduleId != null && op.moduleActive !== false;
    if (!sam) add('SAM_INVALIDO', 'Falta un SAM positivo para ' + op.name + '.', info);
    if (!active) add('OPERACION_INCOMPLETA', 'Revisa el estado y el módulo de ' + op.name + '.', info);
    if (!repeats) add('REPETICIONES_INVALIDAS', 'Revisa las ejecuciones por prenda de ' + op.name + '.', info);
    const candidates = candidatesFor(op);
    const allocation = candidates.map(worker => {
      const saved = request.allocations.find(row => same(row.styleOperationId, op.id) && same(row.workerId, worker.id));
      return { worker, units: saved ? saved.units == null ? null : R(saved.units) : candidates.length === 1 ? required : null };
    });
    const assigned = sum(allocation.filter(row => row.units != null).map(row => row.units));
    if (required && assigned.compare(required) > 0) throw failure('La distribución de ' + op.name + ' excede las unidades requeridas.');
    const covered = required != null && assigned.compare(required) === 0;
    if (covered) for (const row of allocation) if (row.units == null) row.units = R(0);
    const coverage = !candidates.length ? 'SIN_COBERTURA' : covered ? 'CUBIERTA' : 'DISTRIBUCION_PENDIENTE';
    if (!candidates.length) add('SIN_COBERTURA', 'No hay operario natural activo para ' + op.name + '.', info);
    else if (!covered) add('DISTRIBUCION_PENDIENTE', 'Registra la distribución completa de unidades para ' + op.name + '.', info);
    const opRows = [];
    for (const { worker, units } of allocation) {
      const skill = snapshot.skills.find(row => row.active && row.natural && same(row.workerId, worker.id) && same(row.operationId, op.operationId));
      const efficiency = number(skill.efficiency, true), workerInfo = { ...info, workerId: String(worker.id) };
      if (efficiency == null) add('EFICIENCIA_FALTANTE', 'Falta la eficiencia de ' + worker.fullName + ' en ' + op.name + '.', workerInfo);
      const standardTask = sam ? minutes.div(sam) : null;
      const standardMinutes = sam && units != null ? units.mul(sam) : null;
      const adjustedSam = sam && efficiency && efficiency.compare(0) > 0 ? sam.div(efficiency.div(100)) : null;
      const impossible = units != null && units.compare(0) > 0 && efficiency?.compare(0) === 0;
      if (impossible) add('EFICIENCIA_CERO', worker.fullName + ' tiene eficiencia 0 % para ' + op.name + '; no hay capacidad para sus unidades asignadas.', workerInfo);
      const estimatedMinutes = units?.compare(0) === 0 && sam && efficiency ? R(0) : adjustedSam && units != null ? units.mul(adjustedSam) : null;
      const standardIncomplete = !sam || units == null || !covered || !active || !repeats;
      const incomplete = standardIncomplete || efficiency == null;
      const values = { quantity: units, sam, efficiency, efficiencyGap: efficiency ? nonnegative(R(100).sub(efficiency)) : null, standardTask, estimatedTask: standardTask && efficiency ? standardTask.mul(efficiency.div(100)) : null, standardMinutes, standardPct: standardMinutes?.div(minutes).mul(100) ?? null, adjustedSam, estimatedMinutes, adjustedPct: estimatedMinutes?.div(minutes).mul(100) ?? null };
      const row = { ...workerInfo, operationName: op.name, operationCode: op.code, moduleName: op.moduleName, sequence: op.sequence, incomplete, standardIncomplete, impossible, values };
      internalRows.push(row); opRows.push(row);
    }
    const estimated = covered && active && sam && opRows.length && opRows.every(row => !row.incomplete && !row.impossible) ? sum(opRows.map(row => row.values.estimatedMinutes)) : null;
    operations.push({ ...info, code: op.code, name: op.name, sequence: op.sequence, repeats: String(op.repeats), moduleName: op.moduleName, coverage, complete: Boolean(estimated != null), naturalWorkers: candidates.map(worker => ({ id: String(worker.id), name: worker.fullName })), metrics: metrics({ sam, standardTask: sam ? minutes.div(sam) : null, requiredUnits: required, assignedUnits: assigned, unassignedUnits: required ? required.sub(assigned) : null, standardMinutes: sam && required ? required.mul(sam) : null, standardPct: sam && required ? required.mul(sam).div(minutes).mul(100) : null, estimatedMinutes: estimated }) });
  }
  const workerIds = [...new Set(internalRows.map(row => row.workerId))];
  const workers = workerIds.map(id => {
    const person = snapshot.workers.find(worker => same(worker.id, id));
    const rows = internalRows.filter(row => row.workerId === id);
    const incomplete = rows.some(row => row.incomplete), impossible = rows.some(row => row.impossible);
    const knownStandard = sum(rows.map(row => row.values.standardMinutes).filter(value => value != null));
    const knownAdjusted = sum(rows.map(row => row.values.estimatedMinutes).filter(value => value != null));
    const standard = rows.some(row => row.standardIncomplete) ? null : knownStandard, adjusted = incomplete || impossible ? null : knownAdjusted;
    const load = adjusted?.div(minutes).mul(100) ?? null;
    const state = impossible ? 'SIN_CAPACIDAD' : incomplete ? 'DATOS_INCOMPLETOS' : load.compare(100) > 0 ? 'SOBRECARGA' : load.compare(100) === 0 ? 'JORNADA_COMPLETA' : 'CAPACIDAD_DISPONIBLE';
    return { id, employeeNumber: person.employeeNumber, fullName: person.fullName, moduleName: person.moduleName, state, incomplete, impossible, operations: rows.map(row => { const { values, ...data } = row; return { ...data, metrics: metrics(values) }; }), summary: metrics({ availableMinutes: minutes, knownStandardMinutes: knownStandard, knownEstimatedMinutes: knownAdjusted, standardMinutes: standard, estimatedMinutes: adjusted, standardLoad: standard?.div(minutes).mul(100) ?? null, adjustedLoad: load, remainingMinutes: adjusted ? nonnegative(minutes.sub(adjusted)) : null, availablePct: impossible ? R(0) : load ? nonnegative(R(100).sub(load)) : null, overloadPct: load ? nonnegative(load.sub(100)) : null, excessMinutes: adjusted ? nonnegative(adjusted.sub(minutes)) : null }) };
  });
  const modules = [...new Set(operations.map(op => op.moduleId))].map(id => {
    const own = operations.filter(op => op.moduleId === id);
    const participating = workers.filter(worker => worker.operations.some(op => op.moduleId === id));
    const total = field => own.every(op => op.metrics[field] != null) ? sum(own.map(op => new Fraction(BigInt(op.metrics.exact[field].numerator), BigInt(op.metrics.exact[field].denominator)))) : null;
    return { id, name: own[0].moduleName || 'Sin módulo', workerIds: participating.map(worker => worker.id), operationCount: own.length, uncoveredOperations: own.filter(op => op.coverage === 'SIN_COBERTURA').length, incompleteOperations: own.filter(op => !op.complete).length, overloadedWorkerIds: participating.filter(worker => worker.state === 'SOBRECARGA' || worker.state === 'SIN_CAPACIDAD').map(worker => worker.id), metrics: metrics({ standardMinutes: total('standardMinutes'), estimatedMinutes: total('estimatedMinutes') }) };
  });
  const complete = operations.every(op => op.complete);
  const bottlenecks = [ ...workers.filter(worker => worker.state === 'SOBRECARGA' || worker.state === 'SIN_CAPACIDAD').map(worker => ({ type: worker.state, workerId: worker.id, message: worker.fullName + ': ' + (worker.impossible ? 'sin capacidad en una actividad asignada.' : 'la carga de sus actividades naturales supera la jornada.') })), ...operations.filter(op => op.coverage === 'SIN_COBERTURA').map(op => ({ type: 'SIN_COBERTURA', styleOperationId: op.styleOperationId, message: op.name + ': sin operario natural.' })) ];
  return { version: VERSION, style: { ...snapshot.style }, request: structuredClone(request), complete, state: complete ? 'COMPLETO' : 'PARCIAL', operations, workers, modules, issues, bottlenecks, summary: { workerCount: workers.length, operationCount: operations.length, uncoveredOperations: operations.filter(op => op.coverage === 'SIN_COBERTURA').length, overloadedWorkers: workers.filter(worker => worker.state === 'SOBRECARGA').length, zeroCapacityWorkers: workers.filter(worker => worker.impossible).length, metrics: metrics({ requestedGarments: quantity, availableMinutes: minutes.mul(workers.length), estimatedMinutes: complete ? sum(internalRows.map(row => row.values.estimatedMinutes)) : null }) } };
}
module.exports = { VERSION, analyze };
