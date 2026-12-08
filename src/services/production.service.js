const { createHash } = require('node:crypto');
const repository = require('../repositories/production.repository');
const engine = require('./production-engine');
const { integer, analysisInput } = require('../validators/input');
const missing = () => Object.assign(new Error('Registro no encontrado.'), { status: 404 });
async function details(id) {
  id = integer(id, 'Estilo');
  const snapshot = await repository.snapshot(id);
  if (!snapshot) throw missing();
  return { style: snapshot.style, operations: snapshot.operations.map(op => ({ ...op, naturalWorkers: snapshot.workers.filter(worker => worker.active && snapshot.skills.some(skill => skill.active && skill.natural && skill.workerId === worker.id && skill.operationId === op.operationId)).map(worker => ({ ...worker, efficiency: snapshot.skills.find(skill => skill.workerId === worker.id && skill.operationId === op.operationId).efficiency })) })) };
}
async function calculate(payload) {
  const request = analysisInput(payload);
  return repository.transaction(async scope => {
    const snapshot = await repository.snapshot(request.styleId, scope);
    if (!snapshot) throw missing();
    const input = { version: engine.VERSION, snapshot, request };
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const previous = await repository.existing(scope, hash);
    if (previous) return previous;
    const result = engine.analyze(snapshot, request);
    return repository.save(scope, input, result, hash);
  });
}
async function stored(id) { const result = await repository.stored(integer(id, 'Análisis', { max: 9223372036854775807n })); if (!result) throw missing(); return result; }
module.exports = { styles: repository.styles, details, calculate, stored, history: id => repository.history(integer(id, 'Estilo')) };
