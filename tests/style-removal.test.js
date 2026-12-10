const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
const service=require('../src/services/admin.service'),catalog=require('../src/repositories/catalog.repository'),{fixture}=require('./style-tools-fixture.cjs');
const step=(id,sequence,repeats=1)=>({OperacionId:id,Secuencia:sequence,EjecucionesPorPrenda:repeats,Activo:true});

test('Quitar del estilo conserva el ID de la relación, el catálogo, las habilidades y los demás estilos',async t=>{
 const{data}=fixture(t);data.estilos.push({EstiloId:2,Codigo:'OTRO',Nombre:'Otro estilo',Activo:true});data['operaciones-estilo'].push({EstiloOperacionId:3,EstiloId:2,OperacionId:1,Secuencia:1,EjecucionesPorPrenda:2,Activo:true});const before=structuredClone(data);
 const result=await service.saveStyle('1',{operations:[step(2,1)],removedOperationIds:[1]});assert.equal(result.removed,1);
 const removed=data['operaciones-estilo'].find(row=>row.EstiloOperacionId===1);assert.equal(removed.Activo,false);assert.equal(removed.OperacionId,1);assert.equal(removed.EjecucionesPorPrenda,2);assert.equal(removed.Secuencia,2);assert.equal(data['operaciones-estilo'].find(row=>row.EstiloOperacionId===2).Secuencia,1);
 assert.deepEqual(data.operaciones,before.operaciones);assert.deepEqual(data.habilidades,before.habilidades);assert.deepEqual(data['operaciones-linea'],before['operaciones-linea']);assert.deepEqual(data['operarios-lineas'],before['operarios-lineas']);assert.deepEqual(data['operaciones-estilo'].filter(row=>row.EstiloId===2),before['operaciones-estilo'].filter(row=>row.EstiloId===2));assert.equal((await service.style('1')).summary.operationCount,1);
});

test('Una secuencia liberada admite una operación nueva y la retirada puede reactivarse con su mismo ID',async t=>{
 const{data}=fixture(t);data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OTRA',Nombre:'Otra operación'});
 await service.saveStyle('1',{operations:[step(3,1),step(2,2)],removedOperationIds:[1]});assert.equal(data['operaciones-estilo'].length,3);const old=data['operaciones-estilo'].find(row=>row.OperacionId===1);assert.equal(old.EstiloOperacionId,1);assert.equal(old.Secuencia,3);assert.equal(old.Activo,false);
 await service.saveStyle('1',{operations:[step(1,3,2)]});assert.equal(data['operaciones-estilo'].length,3);assert.equal(data['operaciones-estilo'].find(row=>row.OperacionId===1).EstiloOperacionId,1);assert.equal(data['operaciones-estilo'].find(row=>row.OperacionId===1).Activo,true);assert.equal((await service.style('1')).summary.operationCount,3);
});

test('Quitar toda la ruta es válido e idempotente, y omitir relaciones sin pedir su retiro conserva las otras',async t=>{
 const{data,writes}=fixture(t);await service.saveStyle('1',{operations:[]});assert.ok(data['operaciones-estilo'].every(row=>row.Activo));
 await service.saveStyle('1',{operations:[],removedOperationIds:[1,2]});assert.ok(data['operaciones-estilo'].every(row=>!row.Activo));assert.equal(data['operaciones-estilo'].length,2);assert.equal((await service.style('1')).summary.operationCount,0);const count=writes.length;
 await service.saveStyle('1',{operations:[],removedOperationIds:[1,2]});assert.equal(writes.length,count);
});

test('El retiro valida pertenencia, duplicados y contradicciones antes de cambiar la ruta',async t=>{
 const{data}=fixture(t),before=structuredClone(data);
 for(const removedOperationIds of [[999],[1,'01'],[-1],{},Array(5001).fill(1)]){await assert.rejects(service.saveStyle('1',{operations:[],removedOperationIds}),{status:422});assert.deepEqual(data,before);}
 await assert.rejects(service.saveStyle('1',{operations:[step(1,1)],removedOperationIds:[1]}),{status:422});assert.deepEqual(data,before);
 await assert.rejects(service.saveStyle('999',{operations:[],removedOperationIds:[1]}),{status:404});assert.deepEqual(data,before);
});

test('Un fallo al guardar revierte la desactivación y todas las secuencias temporales',async t=>{
 for(const failure of ['throw','false'])await t.test(failure,async t=>{
  const{data}=fixture(t),before=structuredClone(data),save=catalog.save;let count=0;
  t.mock.method(catalog,'save',async(...args)=>{if(++count===2){if(failure==='throw')throw Error('Fallo al guardar');return false;}return save(...args);});
  await assert.rejects(service.saveStyle('1',{operations:[step(2,1)],removedOperationIds:[1]}));assert.deepEqual(data,before);
 });
});

test('La API guarda retiros explícitos y conserva autenticación, CSRF y restricciones de los líderes',async t=>{
 const{data}=fixture(t),actors={E:{id:'1',role:'ingenieria'},L:{id:'2',role:'lideres-linea'}};t.mock.method(require('../src/services/auth.service'),'session',async token=>actors[token]?{user:actors[token],csrfToken:'a'.repeat(64)}:null);
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));const base='http://127.0.0.1:'+server.address().port;
 const send=(token,csrf='a'.repeat(64))=>fetch(base+'/api/admin/styles/1/operations',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base,...(token?{Cookie:'sacop_session='+token,'X-CSRF-Token':csrf}:{})},body:JSON.stringify({operations:[step(2,1)],removedOperationIds:[1]})});
 assert.equal((await send()).status,401);assert.equal((await send('L')).status,403);assert.equal((await send('E','')).status,403);const saved=await send('E');assert.equal(saved.status,200);assert.equal((await saved.json()).data.removed,1);assert.equal(data['operaciones-estilo'][0].Activo,false);assert.equal(data.operaciones[0].Activo,true);
});
