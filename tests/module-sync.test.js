const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
const admin=require('../src/services/admin.service'),catalog=require('../src/services/catalog.service'),repository=require('../src/repositories/catalog.repository'),{fixture}=require('./style-tools-fixture.cjs');
const engineer={id:'1',role:'ingenieria'};
function setup(t){const f=fixture(t);f.data.areas.push({AreaId:3,Nombre:'Otro módulo',Activo:true});return f;}

test('El catálogo rechaza el módulo antiguo y no guarda los otros campos de una edición en conflicto',async t=>{
 const{data,writes}=setup(t),before=structuredClone(data.operaciones[0]);
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},engineer);const count=writes.length;
 await assert.rejects(catalog.save('operaciones',{key:{OperacionId:1},values:{AreaId:1,Descripcion:'Edición antigua'},previousModuleId:1},true,engineer),{status:409});
 assert.deepEqual(data.operaciones[0],{...before,AreaId:2});assert.equal(writes.length,count);
 await catalog.save('operaciones',{key:{OperacionId:1},values:{Descripcion:'Descripción actualizada'}},true,engineer);
 assert.equal(data.operaciones[0].AreaId,2);assert.equal(data.operaciones[0].Descripcion,'Descripción actualizada');
});

test('La comprobación y el guardado comparten transacción y dos cambios concurrentes no se sobrescriben',async t=>{
 const{data}=setup(t),save=repository.save;let scopedWrites=0;
 t.mock.method(repository,'save',async(...args)=>{assert.equal(args[3]?.memory,true);scopedWrites++;return save(...args);});
 const results=await Promise.allSettled([2,3].map(AreaId=>catalog.save('operaciones',{key:{OperacionId:1},values:{AreaId},previousModuleId:1},true,engineer)));
 assert.equal(results.filter(row=>row.status==='fulfilled').length,1);assert.equal(results.find(row=>row.status==='rejected').reason.status,409);assert.equal(scopedWrites,1);assert.equal(data.operaciones[0].AreaId,2);
});

test('Los cambios de módulo exigen el valor anterior y admiten asignar o retirar un módulo pendiente',async t=>{
 const{data}=setup(t),before=structuredClone(data);
 for(const previous of [undefined,-1,'no válido']){
  const payload={key:{OperacionId:1},values:{AreaId:2}};if(previous!==undefined)payload.previousModuleId=previous;
  await assert.rejects(catalog.save('operaciones',payload,true,engineer),{status:422});assert.deepEqual(data,before);
 }
 await assert.rejects(catalog.save('operaciones',{key:{OperacionId:999},values:{AreaId:2},previousModuleId:null},true,engineer),{status:404});
 data.operaciones[0].AreaId=null;
 await catalog.save('operaciones',{key:{OperacionId:1},values:{AreaId:2},previousModuleId:null},true,engineer);assert.equal(data.operaciones[0].AreaId,2);
 await catalog.save('operaciones',{key:{OperacionId:1},values:{AreaId:null},previousModuleId:'2'},true,engineer);assert.equal(data.operaciones[0].AreaId,null);
});

test('La API del catálogo devuelve 409 al formulario antiguo y conserva el módulo global nuevo',async t=>{
 const{data}=setup(t);t.mock.method(require('../src/services/auth.service'),'session',async()=>({user:engineer,csrfToken:'a'.repeat(64)}));
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));const base='http://127.0.0.1:'+server.address().port;
 const send=body=>fetch(base+'/api/catalogs/operaciones',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base,Cookie:'sacop_session=E','X-CSRF-Token':'a'.repeat(64)},body:JSON.stringify(body)});
 const body={key:{OperacionId:1},values:{AreaId:2},previousModuleId:1};assert.equal((await send(body)).status,200);
 const stale=await send({...body,values:{AreaId:1}});assert.equal(stale.status,409);assert.match((await stale.json()).message,/Otro usuario/);assert.equal(data.operaciones[0].AreaId,2);
 assert.equal((await send({key:{OperacionId:1},values:{AreaId:1}})).status,422);
});
