const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
const codes=require('../src/services/operation-code.service'),admin=require('../src/services/admin.service'),catalog=require('../src/services/catalog.service'),{fixture}=require('./style-tools-fixture.cjs');
const actor={id:'1',role:'ingenieria'},values={Nombre:'DESHEBRAR Y REVISAR PRENDA COMPLETA',Descripcion:null,SAMPorPieza:null,AreaId:2,Activo:true};

test('El código usa módulo e iniciales del nombre, omite acentos y evita códigos activos o inactivos ya existentes',()=>{
 assert.equal(codes.nextCode(values.Nombre,'Ensamble',[]),'ENS-DRPC-001');assert.equal(codes.nextCode('Marcar vista','Preparación delantero',[]),'PD-MV-001');assert.equal(codes.nextCode('Marcar vista','Preparación trasero',[]),'PT-MV-001');
 assert.equal(codes.nextCode('Marcar vista',null,[]),'GEN-MV-001');assert.equal(codes.nextCode('...','Módulo externo',[]),'ME-OP-001');
 assert.equal(codes.nextCode(values.Nombre,'Ensamble',[{Codigo:'ens-drpc-001',Activo:false},{Codigo:'ENS-DRPC-002',Activo:true}]),'ENS-DRPC-003');
 const used=Array.from({length:999},(_,i)=>({Codigo:'ENS-DRPC-'+String(i+1).padStart(3,'0')}));assert.equal(codes.nextCode(values.Nombre,'Ensamble',used),'ENS-DRPC-1000');
});

test('Crear sin código asigna un código único y un ID interno automático conservando habilidades, SAM y códigos anteriores',async t=>{
 const{data}=fixture(t),before=structuredClone(data.operaciones),skills=[{OperarioId:1,EficienciaActual:'80',EsNatural:true}];
 const result=await admin.createOperation({values,skills},actor);assert.equal(result.operation.Codigo,'ENS-DRPC-001');assert.equal(result.operation.OperacionId,3);assert.equal(result.operation.SAMPorPieza,null);assert.equal(result.skills[0].OperacionId,3);
 await admin.renameOperation('3',{name:'Nuevo nombre',previousName:values.Nombre},actor);await admin.changeOperationModule('3',{moduleId:1,previousModuleId:2},actor);
 assert.equal(data.operaciones[2].Codigo,'ENS-DRPC-001');assert.equal(data.operaciones[2].OperacionId,3);assert.deepEqual(data.operaciones.slice(0,2),before);
});

test('La propuesta no reserva el código y las altas simultáneas por estilo y catálogo reciben códigos distintos',async t=>{
 const{data,writes}=fixture(t);assert.equal((await codes.preview({name:values.Nombre,moduleId:2})).code,'ENS-DRPC-001');assert.equal(writes.length,0);assert.equal(data.operaciones.length,2);
 const results=await Promise.all([admin.createOperation({values},actor),admin.createOperation({values:{...values,Codigo:''}},actor),catalog.save('operaciones',{values:{...values,Codigo:null}})]);
 assert.deepEqual(results.map(row=>row.operation?.Codigo||row.code),['ENS-DRPC-001','ENS-DRPC-002','ENS-DRPC-003']);assert.equal(new Set(data.operaciones.map(row=>row.Codigo)).size,5);assert.equal(new Set(data.operaciones.map(row=>row.OperacionId)).size,5);
});

test('El catálogo genera código con módulo pendiente y conserva códigos explícitos usados por integraciones',async t=>{
 const{data}=fixture(t);await catalog.save('operaciones',{values:{...values,AreaId:null,Codigo:'  '}});assert.equal(data.operaciones[2].Codigo,'GEN-DRPC-001');
 const explicit=await admin.createOperation({values:{...values,Codigo:'EXTERNO-025'}},actor);assert.equal(explicit.operation.Codigo,'EXTERNO-025');
 for(const input of [{Nombre:''},{AreaId:999},{Codigo:42},{OperacionId:44}])await assert.rejects(admin.createOperation({values:{...values,...input}},actor),{status:422});
 for(const input of [{name:''},{name:'A'.repeat(201)},{name:'Algo',moduleId:'invalido'},{name:'Algo',moduleId:999}])await assert.rejects(codes.preview(input),{status:422});
});

test('Las API permiten consultar el código y crear sin código ni ID enviado por el cliente',async t=>{
 fixture(t);t.mock.method(require('../src/services/auth.service'),'session',async token=>token==='E'?{user:actor,csrfToken:'a'.repeat(64)}:null);
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));const base='http://127.0.0.1:'+server.address().port,headers={Cookie:'sacop_session=E'};
 const query='/api/admin/operations/code?'+new URLSearchParams({name:values.Nombre,moduleId:'2'});assert.equal((await fetch(base+query)).status,401);const preview=await fetch(base+query,{headers});assert.equal(preview.status,200);assert.equal((await preview.json()).data.code,'ENS-DRPC-001');
 const created=await fetch(base+'/api/admin/operations',{method:'POST',headers:{...headers,'Content-Type':'application/json',Origin:base,'X-CSRF-Token':'a'.repeat(64)},body:JSON.stringify({values})});assert.equal(created.status,201);const row=(await created.json()).data.operation;assert.equal(row.Codigo,'ENS-DRPC-001');assert.equal(row.OperacionId,3);
});
