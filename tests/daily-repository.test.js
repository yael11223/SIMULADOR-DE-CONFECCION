const test=require('node:test'),assert=require('node:assert/strict');
const database=require('../src/config/database'),repository=require('../src/repositories/daily.repository');
const{fixture}=require('./daily-fixtures.cjs'),{analyze}=require('../src/services/daily-engine'),{fakeSql,exercise}=require('./daily-sql.cjs');
function setup(t){const fake=fakeSql();t.mock.method(database,'getSql',()=>fake.sql);t.mock.method(database,'getPool',async()=>fake.pool);return fake;}
test('La jornada bloquea las escrituras concurrentes y revierte toda la transacción al fallar',async t=>{
 const fake=setup(t);await assert.rejects(repository.transaction('99',async()=>{throw Error('Fallo controlado');}),/controlado/);
 assert.equal(fake.status.commits,0);assert.equal(fake.status.rollbacks,1);assert.equal(fake.calls[0].values.resource,'SACOP:day:99');assert.match(fake.calls[0].query,/sp_getapplock/);
});
test('Órdenes, distribuciones y resultados usan parámetros y conservan filas anteriores',async t=>{
 const fake=setup(t),{snapshot,request}=fixture(),result=analyze(snapshot,request);
 await exercise(repository,snapshot,result);assert.equal(fake.status.commits,1);
 assert.ok(fake.calls.every(c=>!/\b(DELETE|DROP|TRUNCATE)\b/i.test(c.query)));
 assert.ok(fake.calls.every(c=>!c.query.includes("Nombre en memoria');--")));
 const available=fake.calls.find(c=>c.query.startsWith('UPDATE dbo.DisponibilidadIndividual'));
 assert.equal(available.values.minutes,'675.0001');assert.match(available.query,/CONVERT\(decimal\(12,4\),@minutes\)/);
 const assignment=fake.calls.find(c=>c.values.units==='1000');assert.equal(assignment.values.minutes,'200.0001');assert.match(assignment.query,/CONVERT\(bigint,@units\)/);
 const saved=fake.calls.find(c=>c.query.startsWith('INSERT dbo.AnalisisJornada('));assert.deepEqual(JSON.parse(saved.values.input).snapshot,snapshot);assert.deepEqual(JSON.parse(saved.values.result),result);
 assert.equal(fake.calls.filter(c=>c.query.startsWith('INSERT dbo.AnalisisJornadaOrden')).length,2);
 assert.equal(fake.calls.filter(c=>c.query.startsWith('INSERT dbo.ResultadoJornadaOperario')).length,1);
 assert.ok(fake.calls.filter(c=>/^(UPDATE|INSERT) /.test(c.query)).every(c=>c.scope));
});

test('Concluir actualiza únicamente Activa con parámetros exactos y conserva cantidades, líneas e historial',async t=>{
 const fake=setup(t),scope={},id='9223372036854775807';await repository.concludeOrder(scope,'7',id);
 assert.equal(fake.calls.length,1);const{query,values,types}=fake.calls[0];assert.equal(fake.calls[0].scope,scope);assert.deepEqual(values,{day:'7',order:id});assert.equal(types.order,'varchar(20)');assert.ok(!query.includes(id));
 assert.match(query,/UPDATE dbo\.OrdenDiaria SET Activa=0 OUTPUT/);assert.match(query,/WHERE OrdenDiariaId=@order AND JornadaId=@day;/);assert.ok(!/DELETE|INSERT INTO|CantidadPrendas|OrdenDiariaModulo|AnalisisJornada|AsignacionDiaria/.test(query));
});

test('El borrado usa parámetros exactos y limita las dependencias a una orden sin tocar el historial',async t=>{
 const fake=setup(t),scope={},original=fake.sql.Request.prototype.query;
 t.mock.method(fake.sql.Request.prototype,'query',async function(query){await original.call(this,query);return{recordset:[{changed:1,used:0}]};});
 assert.deepEqual(await repository.removeOrder(scope,'7','9223372036854775807'),{changed:1,used:0});
 const{query,values,types}=fake.calls[0];assert.deepEqual(values,{day:'7',order:'9223372036854775807'});assert.equal(types.order,'varchar(20)');assert.equal(fake.calls[0].scope,scope);assert.ok(!query.includes(values.order));
 assert.match(query,/WITH \(XLOCK,HOLDLOCK\)/);assert.ok(query.indexOf('dbo.AnalisisJornadaOrden')<query.indexOf('DELETE a'));
 assert.ok(query.indexOf('dbo.ResultadoJornadaOperacion')<query.indexOf('DELETE a'));assert.match(query,/WHERE r\.OrdenDiariaId=@order;/);
 assert.ok(query.indexOf('DELETE a')<query.indexOf('DELETE FROM dbo.RutaOperacionDiaria'));
 assert.ok(query.indexOf('DELETE FROM dbo.RutaOperacionDiaria')<query.indexOf('DELETE FROM dbo.OrdenDiariaModulo'));
 assert.ok(query.indexOf('DELETE FROM dbo.DistribucionManoObra')<query.indexOf('DELETE FROM dbo.OrdenDiariaModulo'));
 assert.match(query,/DELETE FROM dbo.OrdenDiaria WHERE OrdenDiariaId=@order AND JornadaId=@day;/);
 assert.ok(!/DELETE FROM dbo\.(?:Analisis\w*|Resultado\w*|JornadaProduccion|Estilo|Operacion|Operario|DisponibilidadIndividual|AutorizacionApoyo)\b/.test(query));
});

test('El historial y los fallos de borrado revierten la transacción completa de la jornada',async t=>{
 const fake=setup(t),original=fake.sql.Request.prototype.query,service=require('../src/services/daily.service');let mode='history';
 t.mock.method(repository,'orderDay',async()=> '7');
 t.mock.method(fake.sql.Request.prototype,'query',async function(query){
  if(!query.includes('DECLARE @present'))return original.call(this,query);
  if(mode==='history')return{recordset:[{changed:0,used:1}]};
  throw Object.assign(new Error('detalle SQL privado'),{number:mode==='reference'?547:50000});
 });
 for(const value of ['history','reference','sql']){
  mode=value;await assert.rejects(service.removeOrder('2'),error=>value==='sql'?error.number===50000:error.status===409&&!error.message.includes('privado'));
 }
 assert.equal(fake.status.commits,0);assert.equal(fake.status.rollbacks,3);assert.ok(fake.calls.every(call=>call.values.resource==='SACOP:day:7'));
});
