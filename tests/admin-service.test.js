const test=require('node:test'),assert=require('node:assert/strict');
const service=require('../src/services/admin.service'),repository=require('../src/repositories/catalog.repository'),admin=require('../src/repositories/admin.repository'),database=require('../src/config/database');
const{fixture}=require('./admin-fixtures.cjs'),{fakeSql}=require('./daily-sql.cjs');
function setup(t){const data=fixture(),writes=[],scope={memory:true};t.mock.method(repository,'list',async name=>data[name]);t.mock.method(admin,'transaction',async action=>action(scope));t.mock.method(repository,'save',async(...args)=>{writes.push(args);return true;});return{data,writes,scope};}
test('La lectura paralela y transaccional producen la misma huella aunque SQL termine en otro orden',async t=>{
 const data=fixture(),keys=require('../src/config/catalogs').metadata().map(item=>item.key);
 t.mock.method(repository,'list',async(name,scope)=>{if(!scope&&name==='areas')await new Promise(resolve=>setTimeout(resolve,20));return data[name];});
 const parallel=await service.data(),transactional=await service.data({memory:true});assert.deepEqual(Object.keys(parallel),keys);assert.equal(JSON.stringify(parallel),JSON.stringify(transactional));
});
test('El estilo obtiene SAM del catálogo y suma las repeticiones con precisión',async t=>{
 const{data}=setup(t);data['operaciones-estilo'].reverse();const before=JSON.stringify(data),result=await service.style('1');
 assert.equal(result.summary.metrics.totalSam,'0.7396');assert.equal(result.summary.operationCount,2);assert.equal(result.rows[0].operation.OperacionId,1);assert.equal(JSON.stringify(data),before);
 data.operaciones[1].SAMPorPieza=null;assert.equal((await service.style('1')).summary.metrics.totalSam,null);
});
test('Habilidades múltiples usan una operación existente y guardan su propia eficiencia',async t=>{
 const{writes,scope}=setup(t);await service.saveSkills('1',{skills:[{OperacionId:'1',EficienciaActual:'42',EsNatural:true,Activa:true},{OperacionId:'2',EficienciaActual:'92.5',EsNatural:false,Activa:true}]});
 assert.equal(writes.length,2);assert.ok(writes.every(([entity,_v,_k,s])=>entity==='habilidades'&&s===scope));assert.equal(writes[0][1].EficienciaActual,'42');assert.equal(writes[1][1].EficienciaActual,'92.5');assert.deepEqual(writes[0][2],{OperarioId:1,OperacionId:1});
 await assert.rejects(service.saveSkills('1',{skills:[{OperacionId:1,EficienciaActual:'42'},{OperacionId:1,EficienciaActual:'92'}]}),/repetida/);
});
test('Reordenar estilo usa secuencias temporales en la misma transacción y conserva relaciones',async t=>{
 const{writes,scope}=setup(t);let staged;t.mock.method(admin,'styleSequences',async(s,id,rows)=>{assert.equal(s,scope);staged=rows;});
 await service.saveStyle('1',{operations:[{OperacionId:1,Secuencia:2,EjecucionesPorPrenda:3,Activo:true},{OperacionId:2,Secuencia:1,EjecucionesPorPrenda:1,Activo:true}]});
 assert.deepEqual(staged.map(row=>row.Secuencia),[3,4]);assert.deepEqual(writes.map(row=>row[2]),[{EstiloOperacionId:1},{EstiloOperacionId:2}]);assert.equal(writes[0][1].EjecucionesPorPrenda,3);
 await assert.rejects(service.saveStyle('1',{operations:[{OperacionId:1,Secuencia:1},{OperacionId:1,Secuencia:2}]}),/ejecuciones por prenda/);
 await assert.rejects(service.saveStyle('1',{operations:[{OperacionId:1,Secuencia:2}]}),/otro paso/);
});
test('El área del operario se deriva del módulo conocido y rechaza inconsistencias',async()=>{
 const data=fixture(),values={ModuloId:1};service.workerReferences(values,data);assert.equal(values.AreaId,1);
 assert.throws(()=>service.workerReferences({AreaId:2,ModuloId:1},data),/pertenecer al módulo/);
});
test('La tarea estándar administrativa se calcula en backend sin alterar el SAM',async t=>{
 const{data}=setup(t);const result=await service.operations('680');assert.equal(Number(result[0].metrics.standardTask).toFixed(4),'2711.3238');assert.equal(data.operaciones[0].SAMPorPieza,'0.25080000');
 await assert.rejects(service.operations('0'),/fuera de rango/);
});
test('Las transacciones administrativas revierten al fallar',async t=>{
 const fake=fakeSql();t.mock.method(database,'getSql',()=>fake.sql);t.mock.method(database,'getPool',async()=>fake.pool);
 await assert.rejects(admin.transaction(async()=>{throw Error('fallo de lote');}),/fallo de lote/);assert.equal(fake.status.rollbacks,1);assert.equal(fake.status.commits,0);
});
test('Retirar una habilidad histórica la desactiva y nunca borra el catálogo de operaciones',async t=>{
 const calls=[],sql={Int:'int',Request:class{input(){return this;}async query(query){calls.push(query);return query.includes(' AS used')?{recordset:[{used:1}]}:{recordset:[{changed:1}]};}}};
 t.mock.method(database,'getSql',()=>sql);const result=await admin.removeSkill({},'1','2');assert.equal(result.mode,'DEACTIVATED');assert.match(calls[1],/UPDATE dbo.HabilidadOperario/);assert.match(calls[1],/UPDATE dbo.OperacionLineaOperario/);assert.ok(calls.every(query=>!query.includes('DELETE')));
});
test('Una habilidad sin uso puede retirarse sin eliminar la operación',async t=>{
 const calls=[],sql={Int:'int',Request:class{input(){return this;}async query(query){calls.push(query);return query.includes(' AS used')?{recordset:[{used:0}]}:{recordset:[{changed:1}]};}}};
 t.mock.method(database,'getSql',()=>sql);const result=await admin.removeSkill({},'1','2');assert.equal(result.mode,'DELETED');assert.match(calls[1],/DELETE FROM dbo.HabilidadOperario/);assert.ok(calls[1].indexOf('DELETE FROM dbo.OperacionLineaOperario')<calls[1].indexOf('DELETE FROM dbo.HabilidadOperario'));assert.ok(!/dbo\.Operacion\b/.test(calls[1]));
});

test('Eliminar un trabajador valida el ID y utiliza la misma transacción',async t=>{
 const{scope}=setup(t),ids=[];let missing=false;
 t.mock.method(admin,'removeWorker',async(s,id)=>{assert.equal(s,scope);ids.push(id);return{changed:missing?0:1,used:0};});
 assert.equal((await service.removeWorker('1')).mode,'DELETED');assert.deepEqual(ids,['1']);
 for(const id of ['0','1 OR 1=1','2147483648'])await assert.rejects(service.removeWorker(id),{status:422});
 assert.deepEqual(ids,['1']);
 missing=true;await assert.rejects(service.removeWorker('99'),{status:404});
});

test('El borrado parametrizado bloquea referencias y elimina solo las habilidades y el perfil elegidos',async t=>{
 const calls=[],scope={},sql={Int:'int',Request:class{
  constructor(s){assert.equal(s,scope);this.values={};}
  input(name,type,value){assert.equal(type,'int');this.values[name]=value;return this;}
  async query(query){calls.push({query,values:this.values});return{recordset:[{changed:1,used:0}]};}
 }};
 t.mock.method(database,'getSql',()=>sql);assert.deepEqual(await admin.removeWorker(scope,'23'),{changed:1,used:0});
 const{query,values}=calls[0];assert.deepEqual(values,{worker:23});assert.ok(!query.includes('23'));
 assert.match(query,/Operario WITH \(XLOCK,HOLDLOCK\)/);assert.match(query,/HabilidadOperario WITH \(XLOCK,HOLDLOCK\)/);
 for(const table of ['AsignacionOperacion','AsignacionDiaria','DisponibilidadIndividual','DistribucionManoObra','AutorizacionApoyo','ResultadoOperario','ResultadoJornadaOperario'])assert.ok(query.indexOf('FROM dbo.'+table)<query.indexOf('DELETE FROM'));
 assert.deepEqual(query.match(/DELETE FROM dbo\.\w+ WHERE OperarioId=@worker;/g),['DELETE FROM dbo.OperacionLineaOperario WHERE OperarioId=@worker;','DELETE FROM dbo.OperarioLinea WHERE OperarioId=@worker;','DELETE FROM dbo.HabilidadOperario WHERE OperarioId=@worker;','DELETE FROM dbo.Operario WHERE OperarioId=@worker;']);
});

test('Historial, referencias nuevas y fallos de SQL revierten todo el borrado sin confirmar cambios',async t=>{
 const fake=fakeSql(),original=fake.sql.Request.prototype.query;let mode='history';
 t.mock.method(database,'getSql',()=>fake.sql);t.mock.method(database,'getPool',async()=>fake.pool);
 t.mock.method(fake.sql.Request.prototype,'query',async function(query){
  if(!query.includes('DECLARE @present'))return original.call(this,query);
  if(mode==='history')return{recordset:[{changed:0,used:1}]};
  throw Object.assign(new Error('detalle SQL privado'),{number:mode==='reference'?547:50000});
 });
 for(const value of ['history','reference','sql']){
  mode=value;await assert.rejects(service.removeWorker('1'),error=>value==='sql'?error.number===50000:error.status===409&&/Desactívalo/.test(error.message)&&!error.message.includes('privado'));
 }
 assert.equal(fake.status.commits,0);assert.equal(fake.status.rollbacks,3);
});
