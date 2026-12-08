const test=require('node:test'),assert=require('node:assert/strict');
const service=require('../src/services/structure.service'),admin=require('../src/services/admin.service'),transactions=require('../src/repositories/admin.repository'),catalog=require('../src/repositories/catalog.repository'),database=require('../src/config/database');
const {fixture}=require('./admin-fixtures.cjs'),{fakeSql}=require('./daily-sql.cjs');
function setup(t){
 const records=fixture(),writes=[],scope={memory:true};
 t.mock.method(catalog,'list',async()=>{throw Error('Use the transaction snapshot');});
 t.mock.method(admin,'data',async()=>structuredClone(records));
 t.mock.method(transactions,'transaction',async action=>action(scope));
 t.mock.method(catalog,'save',async(entity,values,key,s)=>{
  assert.equal(s,scope);writes.push({entity,values,key});
  if(key)Object.assign(records[entity].find(row=>Object.entries(key).every(([k,v])=>row[k]===v)),values);
  else records[entity].push({...values});return true;
 });
 return{records,writes};
}
test('Clasificar operaciones mueve solo las elegidas y conserva sus SAM, estilos y habilidades',async t=>{
 const{records,writes}=setup(t),before=structuredClone(records);records.operaciones.push({...records.operaciones[0],OperacionId:3,Codigo:'EXT',AreaId:null});
 const value=await service.areaOperations('1');await service.saveAreaOperations('1',{operationIds:['1','2'],revision:value.revision});
 assert.equal(records.operaciones[1].AreaId,1);assert.equal(records.operaciones[2].AreaId,null);assert.equal(records.operaciones[1].SAMPorPieza,before.operaciones[1].SAMPorPieza);
 assert.deepEqual(records.habilidades,before.habilidades);assert.deepEqual(records['operaciones-estilo'],before['operaciones-estilo']);assert.deepEqual(writes.map(w=>w.values),[{AreaId:1}]);
 const next=await service.areaOperations('1');await service.saveAreaOperations('1',{operationIds:['2'],revision:next.revision});assert.equal(records.operaciones[0].AreaId,null);assert.equal(records.operaciones[1].AreaId,1);
});
test('La clasificación rechaza cambios simultáneos, operaciones inexistentes e inactivas antes de escribir',async t=>{
 const{records,writes}=setup(t),value=await service.areaOperations('1');
 for(const operationIds of [['1','1'],['999'],null])await assert.rejects(service.saveAreaOperations('1',{operationIds,revision:value.revision}),{status:422});
 records.operaciones[1].Activo=false;const current=await service.areaOperations('1');await assert.rejects(service.saveAreaOperations('1',{operationIds:['2'],revision:current.revision}),{status:422});
 await assert.rejects(service.saveAreaOperations('1',{operationIds:['1'],revision:value.revision}),{status:409});await assert.rejects(service.areaOperations('999'),{status:404});assert.equal(writes.length,0);
});
test('Un operario puede estar en dos líneas con un solo perfil y las mismas habilidades',async t=>{
 const{records}=setup(t),before=structuredClone(records),value=await service.workerLines('1');
 await service.saveWorkerLines('1',{lineIds:['1','2'],revision:value.revision});
 assert.deepEqual((await service.workerLines('1')).lineIds,[1,2]);assert.deepEqual((await service.lineWorkers('1')).workerIds,[1]);assert.deepEqual((await service.lineWorkers('2')).workerIds,[1]);
 assert.equal(records.operarios.length,1);assert.equal(records.operarios[0].ModuloId,null);assert.deepEqual(records.habilidades,before.habilidades);assert.deepEqual(records.operaciones,before.operaciones);
});
test('Editar una línea conserva las demás participaciones y editar un operario conserva a sus compañeros',async t=>{
 const{records}=setup(t);records.operarios.push({...records.operarios[0],OperarioId:2,NumeroEmpleado:'0002'});records['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true},{OperarioId:2,ModuloId:2,Activa:true});
 const value=await service.lineWorkers('1');await service.saveLineWorkers('1',{workerIds:['2'],revision:value.revision});
 assert.deepEqual((await service.workerLines('1')).lineIds,[2]);assert.equal(records.operarios[0].ModuloId,2);assert.deepEqual((await service.workerLines('2')).lineIds.sort(),[1,2]);
 const next=await service.workerLines('1');await service.saveWorkerLines('1',{lineIds:[],revision:next.revision});assert.deepEqual((await service.workerLines('1')).lineIds,[]);assert.deepEqual((await service.workerLines('2')).lineIds.sort(),[1,2]);assert.equal(records.operarios.length,2);
});
test('Las líneas validan duplicados, estados y revisiones para no sobrescribir cambios ajenos',async t=>{
 const{records,writes}=setup(t),value=await service.workerLines('1');
 for(const lineIds of [['1','1'],['999'],null])await assert.rejects(service.saveWorkerLines('1',{lineIds,revision:value.revision}),{status:422});
 records.modulos[1].Activo=false;const next=await service.workerLines('1');await assert.rejects(service.saveWorkerLines('1',{lineIds:['2'],revision:next.revision}),{status:422});
 await assert.rejects(service.saveWorkerLines('1',{lineIds:[],revision:value.revision}),{status:409});await assert.rejects(service.workerLines('999'),{status:404});assert.equal(writes.length,0);
});
test('Un fallo al sincronizar la referencia anterior revierte las membresías de la misma transacción',async t=>{
 const fake=fakeSql(),records=fixture(),original=fake.sql.Request.prototype.query;
 t.mock.method(database,'getSql',()=>fake.sql);t.mock.method(database,'getPool',async()=>fake.pool);t.mock.method(admin,'data',async()=>structuredClone(records));
 t.mock.method(fake.sql.Request.prototype,'query',async function(query){if(query.startsWith('UPDATE dbo.[Operario]'))throw Error('fallo después de insertar la segunda línea');return original.call(this,query);});
 const value=await service.workerLines('1');await assert.rejects(service.saveWorkerLines('1',{lineIds:['1','2'],revision:value.revision}),/segunda línea/);assert.equal(fake.status.rollbacks,1);assert.equal(fake.status.commits,0);assert.ok(fake.calls.some(call=>call.query.startsWith('INSERT INTO dbo.[OperarioLinea]')));
});

test('Una habilidad natural y participar en ambas líneas no copian automáticamente al responsable',async t=>{
 const{records}=setup(t);records['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});records['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true});
 assert.equal((await service.lineOperations('1')).operations[0].responsibles.length,1);assert.equal((await service.lineOperations('2')).operations[0].responsibles.length,0);
 const second=await service.lineOperationWorkers('2','1');assert.equal(second.workers.length,1);assert.deepEqual(second.workerIds,[]);assert.equal(records.operarios.length,1);
});

test('Definir responsables usa la eficiencia de la habilidad y conserva la naturaleza y las otras líneas',async t=>{
 const{records}=setup(t);records['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});records.habilidades.push({OperarioId:1,OperacionId:2,EficienciaActual:'65.000000',EsNatural:false,Activa:true});
 const value=await service.lineOperationWorkers('2','2');await service.saveLineOperationWorkers('2','2',{workerIds:['1'],revision:value.revision});
 const row=(await service.lineOperations('2')).operations.find(op=>op.OperacionId===2);assert.equal(row.responsibles[0].EficienciaActual,'65.000000');assert.equal(row.responsibles[0].EsNatural,false);assert.equal((await service.lineOperations('1')).operations.find(op=>op.OperacionId===2).responsibles.length,0);assert.equal(records.operarios.length,1);
 const clear=await service.lineOperationWorkers('2','2');await service.saveLineOperationWorkers('2','2',{workerIds:[],revision:clear.revision});assert.equal((await service.lineOperations('2')).operations.find(op=>op.OperacionId===2).responsibles.length,0);assert.equal(records['operarios-lineas'].filter(l=>l.Activa).length,2);
});

test('Asignar una operación rechaza personas fuera de la línea, habilidades ausentes y eficiencias no medidas',async t=>{
 const{records,writes}=setup(t);let value=await service.lineOperationWorkers('2','1');await assert.rejects(service.saveLineOperationWorkers('2','1',{workerIds:['1'],revision:value.revision}),{status:422});
 value=await service.lineOperationWorkers('1','2');await assert.rejects(service.saveLineOperationWorkers('1','2',{workerIds:['1'],revision:value.revision}),{status:422});
 records.habilidades[0].EficienciaActual=null;value=await service.lineOperationWorkers('1','1');await assert.rejects(service.saveLineOperationWorkers('1','1',{workerIds:['1'],revision:value.revision}),{status:422});assert.equal(writes.length,0);
});

test('Retirar una línea desactiva solo sus responsables y conserva la distribución de la otra',async t=>{
 const{records}=setup(t);records['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});records['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true},{ModuloId:2,OperacionId:1,OperarioId:1,Activa:true});
 const value=await service.workerLines('1');await service.saveWorkerLines('1',{lineIds:['2'],revision:value.revision});assert.equal(records['operaciones-linea'][0].Activa,false);assert.equal(records['operaciones-linea'][1].Activa,true);assert.equal(records.habilidades[0].Activa,true);
});
