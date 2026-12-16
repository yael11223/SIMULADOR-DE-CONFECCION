const repository = require('../repositories/production.repository');
const { integer } = require('../validators/input');
const missing = () => Object.assign(new Error('Registro no encontrado.'), { status: 404 });
async function details(id) {
  id = integer(id, 'Estilo');
  const snapshot = await repository.snapshot(id);
  if (!snapshot) throw missing();
  return { style: snapshot.style, operations: snapshot.operations.map(op => ({ ...op, naturalWorkers: snapshot.workers.filter(worker => worker.active && snapshot.skills.some(skill => skill.active && skill.natural && skill.workerId === worker.id && skill.operationId === op.operationId)).map(worker => ({ ...worker, efficiency: snapshot.skills.find(skill => skill.workerId === worker.id && skill.operationId === op.operationId).efficiency })) })) };
}
async function stored(id) { const result = await repository.stored(integer(id, 'Análisis', { max: 9223372036854775807n })); if (!result) throw missing(); return result; }
module.exports = { styles: repository.styles, details, stored, history: id => repository.history(integer(id, 'Estilo')) };
