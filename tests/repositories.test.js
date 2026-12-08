const test = require('node:test');
const assert = require('node:assert/strict');
const database = require('../src/config/database');
const repository = require('../src/repositories/production.repository');
const catalogRepository = require('../src/repositories/catalog.repository');
const { analyze } = require('../src/services/production-engine');
const { fixture } = require('./fixtures.cjs');

function fakeSql() {
  const calls = [], status = { commits: 0, rollbacks: 0 };
  const sql = { Int: 'int', Bit: 'bit', BigInt: 'bigint', Date: 'date', MAX: 'max', NVarChar: n => ['nvarchar', n], VarChar: n => ['varchar', n], Char: n => ['char', n], ISOLATION_LEVEL: { SERIALIZABLE: 4 },
    Transaction: class { async begin() {} async commit() { status.commits++; } async rollback() { status.rollbacks++; } },
    Request: class {
      constructor(scope) { this.scope = scope; this.values = {}; }
      input(name, type, value) { this.values[name] = value; return this; }
      async query(query) {
        calls.push({ query, values: this.values, scope: this.scope });
        if (query.startsWith('INSERT INTO dbo.TareaProduccion')) return { recordset: [{ Id: '21' }] };
        if (query.startsWith('INSERT INTO dbo.AnalisisProduccion')) return { recordset: [{ Id: '22', CreadoEn: '2026-12-07' }] };
        return { recordset: [{ Changed: 1 }] };
      }
    },
  };
  const pool = { request: () => new sql.Request() };
  return { sql, pool, calls, status };
}
test('Un fallo revierte toda la transacción y evita tareas o resultados parciales', async t => {
  const fake = fakeSql(); t.mock.method(database, 'getSql', () => fake.sql); t.mock.method(database, 'getPool', async () => fake.pool);
  await assert.rejects(repository.transaction(async () => { throw Error('Prueba de rollback'); }), /rollback/);
  assert.equal(fake.status.commits, 0); assert.equal(fake.status.rollbacks, 1);
});
test('El guardado usa parámetros, conserva snapshots y no escribe habilidades ni SAM', async t => {
  const fake = fakeSql(); t.mock.method(database, 'getSql', () => fake.sql); t.mock.method(database, 'getPool', async () => fake.pool);
  const { snapshot, request } = fixture(); const result = analyze(snapshot, request); const scope = {};
  const saved = await repository.save(scope, { snapshot, request }, result, 'a'.repeat(64));
  assert.equal(saved.id, '22');
  const task = fake.calls.find(call => call.query.startsWith('INSERT INTO dbo.TareaProduccion'));
  assert.equal(task.values.minutes, '680'); assert.ok(task.query.includes('CONVERT(decimal(12,4),@minutes)'));
  const analysis = fake.calls.find(call => call.query.startsWith('INSERT INTO dbo.AnalisisProduccion'));
  assert.deepEqual(JSON.parse(analysis.values.result), result); assert.deepEqual(JSON.parse(analysis.values.input).snapshot, snapshot);
  const assignments = fake.calls.filter(call => call.query.startsWith('INSERT INTO dbo.AsignacionOperacion'));
  assert.equal(assignments.length, 2); assert.ok(assignments.every(call => call.values.units === '1000'));
  assert.ok(fake.calls.every(call => call.scope === scope));
  assert.ok(fake.calls.every(call => !/UPDATE|DELETE|DROP/i.test(call.query)));
});
test('Los valores decimales y textos del catálogo no se interpolan en SQL', async t => {
  const fake = fakeSql(); t.mock.method(database, 'getSql', () => fake.sql); t.mock.method(database, 'getPool', async () => fake.pool);
  const name = "Nombre'); DROP TABLE Estilo;--";
  await catalogRepository.save('operaciones', { Codigo: 'MEM', Nombre: name, Descripcion: null, SAMPorPieza: '0.25080001', ModuloId: null, Activo: true });
  const call = fake.calls[0]; assert.equal(call.values.v_Nombre, name); assert.ok(!call.query.includes(name));
  assert.equal(call.values.v_SAMPorPieza, '0.25080001'); assert.ok(call.query.includes('CONVERT(decimal(18,8),@v_SAMPorPieza)'));
});
