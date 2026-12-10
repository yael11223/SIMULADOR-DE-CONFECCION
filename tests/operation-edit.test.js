const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events'),{fixture}=require('./style-tools-fixture.cjs');
const catalog=require('../src/services/catalog.service'),admin=require('../src/services/admin.service'),repository=require('../src/repositories/catalog.repository');
const actor={id:'1',role:'ingenieria'};
function setup(t){const f=fixture(t);for(const id of [2,3])f.data.operarios.push({...f.data.operarios[0],OperarioId:id,NumeroEmpleado:'000'+id,Nombre:'Persona '+id});f.data.habilidades.push({OperarioId:2,OperacionId:1,EficienciaActual:'80',EsNatural:false,Activa:true},{OperarioId:2,OperacionId:2,EficienciaActual:'60',EsNatural:true,Activa:true});f.data['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:2,Activa:true});return f;}
const snapshot=data=>({operation:structuredClone(data.operaciones[0]),skills:structuredClone(data.habilidades.filter(row=>row.OperacionId===1))});
const skill=(id,eff,natural)=>({OperarioId:id,EficienciaActual:eff,EsNatural:natural});
const save=(values,previous,skills)=>catalog.save('operaciones',{key:{OperacionId:1},values,previous,...(skills===undefined?{}:{skills})},true,actor);

test('Editar actualiza catálogo y habilidades con los mismos IDs y retira habilidades conservando referencias',async t=>{
 const{data}=setup(t);data.estilos.push({EstiloId:2,Codigo:'OTRO',Nombre:'Otro estilo',Activo:true});data['operaciones-estilo'].push({EstiloOperacionId:3,EstiloId:2,OperacionId:1,Secuencia:1,EjecucionesPorPrenda:1,Activo:true});const before=structuredClone(data);
 await save({Nombre:'Nombre compartido',AreaId:2,SAMPorPieza:'0.5'},snapshot(data),[skill(1,'85',false),skill(3,'75',true)]);
 assert.equal(data.operaciones[0].OperacionId,1);assert.equal(data.operaciones[0].Codigo,'OP-1');assert.equal(data.operaciones[0].AreaId,2);assert.equal(data.operaciones[0].SAMPorPieza,'0.5');assert.equal(data.habilidades.find(row=>row.OperarioId===1&&row.OperacionId===1).EficienciaActual,'85');assert.equal(data.habilidades.find(row=>row.OperarioId===2&&row.OperacionId===1).Activa,false);assert.equal(data['operaciones-linea'][0].Activa,false);assert.equal(data.habilidades.find(row=>row.OperarioId===3).EsNatural,true);
 assert.equal((await admin.style('1')).rows[0].operation.Nombre,'Nombre compartido');assert.equal((await admin.style('2')).rows[0].operation.AreaId,2);assert.deepEqual(data['operaciones-estilo'],before['operaciones-estilo']);assert.deepEqual(data.operarios,before.operarios);assert.deepEqual(data.habilidades.filter(row=>row.OperacionId!==1),before.habilidades.filter(row=>row.OperacionId!==1));assert.deepEqual(data['operarios-lineas'],before['operarios-lineas']);
});

test('Una descripción no sobrescribe módulos ni habilidades modificados externamente; los conflictos reales devuelven 409',async t=>{
 const{data}=setup(t),old=snapshot(data);await admin.changeOperationModule('1',{moduleId:2,previousModuleId:1},actor);data.habilidades[0].EficienciaActual='90';await save({Descripcion:'Descripción nueva'},old);assert.equal(data.operaciones[0].AreaId,2);assert.equal(data.habilidades[0].EficienciaActual,'90');
 await assert.rejects(save({AreaId:1},old),{status:409});await assert.rejects(save({Nombre:'No guardar'},old,[skill(1,'95',true),skill(2,'80',false)]),{status:409});assert.equal(data.operaciones[0].Nombre,old.operation.Nombre);assert.equal(data.habilidades[0].EficienciaActual,'90');
 const fresh=snapshot(data);data.operaciones[0].Nombre='Nombre externo';await assert.rejects(save({Nombre:'Edición antigua'},fresh),{status:409});assert.equal(data.operaciones[0].Nombre,'Nombre externo');
});

test('Reactivar una habilidad conserva su clave y los datos faltantes existentes permanecen pendientes',async t=>{
 const{data}=setup(t);data.habilidades[0].EficienciaActual=null;data.habilidades[1].Activa=false;
 await save({},snapshot(data),[skill(1,null,true),skill(2,'80',true)]);assert.equal(data.habilidades.length,3);assert.equal(data.habilidades[0].EficienciaActual,null);assert.equal(data.habilidades[1].Activa,true);assert.equal(data.habilidades[1].EsNatural,true);
 const before=structuredClone(data);for(const skills of [[skill(1,null,true),skill(3,null,false)],[skill(1,null,true),skill(2,null,false)],[skill(1,'80',true),skill('01','42',false)]]){await assert.rejects(save({},snapshot(data),skills),{status:422});assert.deepEqual(data,before);}
});

test('El personal inactivo conserva sus habilidades sin cambios y puede retirarse sin borrar el registro',async t=>{
 const{data}=setup(t);data.operarios.find(row=>row.OperarioId===2).Activo=false;await save({Descripcion:'Actualizada'},snapshot(data),[skill(1,'42',true),skill(2,'80',false)]);assert.equal(data.habilidades[1].Activa,true);
 await assert.rejects(save({},snapshot(data),[skill(1,'42',true),skill(2,'90',false)]),{status:422});await save({},snapshot(data),[skill(1,'42',true)]);assert.equal(data.habilidades[1].Activa,false);assert.equal(data.habilidades[1].EficienciaActual,'80');assert.equal(data['operaciones-linea'][0].Activa,false);
});

test('Un error al guardar habilidades revierte también nombre, módulo y porcentajes de la operación',async t=>{
 for(const type of ['throw','false'])await t.test(type,async t=>{const{data}=setup(t),before=structuredClone(data),original=repository.save;t.mock.method(repository,'save',async(...args)=>{if(args[0]==='habilidades'){if(type==='throw')throw Error('Fallo');return false;}return original(...args);});await assert.rejects(save({Nombre:'No debe guardarse',AreaId:2},snapshot(data),[skill(1,'90',true)]));assert.deepEqual(data,before);});
});

test('El API de edición completa mantiene permisos, CSRF y el guardado global',async t=>{
 const{data}=setup(t),actors={E:actor,O:{id:'2',role:'administrativos'},L:{id:'3',role:'lideres-linea'}};t.mock.method(require('../src/services/auth.service'),'session',async token=>actors[token]?{user:actors[token],csrfToken:'a'.repeat(64)}:null);
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));const base='http://127.0.0.1:'+server.address().port,body={key:{OperacionId:1},values:{Nombre:'Operación editada'},previous:snapshot(data),skills:[skill(1,'80',true),skill(2,'60',false)]};
 const send=(token,csrf='a'.repeat(64))=>fetch(base+'/api/catalogs/operaciones',{method:'PUT',headers:{'Content-Type':'application/json',Origin:base,...(token?{Cookie:'sacop_session='+token,'X-CSRF-Token':csrf}:{})},body:JSON.stringify(body)});
 assert.equal((await send()).status,401);assert.equal((await send('O')).status,403);assert.equal((await send('L')).status,403);assert.equal((await send('E','')).status,403);assert.equal((await send('E')).status,200);assert.equal(data.operaciones[0].Nombre,'Operación editada');assert.equal(data.habilidades[0].EficienciaActual,'80');
});
