const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
const service=require('../src/services/admin.service'),catalog=require('../src/repositories/catalog.repository');
const {fixture}=require('./style-tools-fixture.cjs');
const admin={id:'1',name:'Administrador',role:'admin'},engineer={id:'2',name:'Ingeniería',role:'ingenieria'},office={id:'3',role:'administrativos'};
const values={Codigo:'NUEVO',Nombre:'Estilo nuevo',Descripcion:null,Activo:true};
const operationValues={Codigo:'OP-NUEVA',Nombre:'Nueva operación',Descripcion:null,SAMPorPieza:null,AreaId:'2',Activo:true};

test('Crear una operación valida el módulo, admite SAM pendiente y no crea habilidades ni rutas automáticamente',async t=>{
 const{data}=fixture(t),before=structuredClone(data);const{operation}=await service.createOperation({values:operationValues},engineer);
 assert.equal(operation.OperacionId,3);assert.equal(operation.AreaId,2);assert.equal(operation.SAMPorPieza,null);assert.equal(operation.ModuloId,null);assert.equal(operation.Activo,true);
 assert.deepEqual(data.operaciones.slice(0,2),before.operaciones);assert.deepEqual(data.habilidades,before.habilidades);assert.deepEqual(data['operaciones-estilo'],before['operaciones-estilo']);assert.deepEqual(data['operaciones-linea'],before['operaciones-linea']);
 const withSam=await service.createOperation({values:{...operationValues,Codigo:'OP-SAM',SAMPorPieza:'0.12345678'}},admin);assert.equal(withSam.operation.SAMPorPieza,'0.12345678');
 const unchanged=structuredClone(data);
 for(const input of [{AreaId:null},{AreaId:'999'},{Codigo:42},{Nombre:''},{SAMPorPieza:'-1'},{Activo:false},{ModuloId:1}])await assert.rejects(service.createOperation({values:{...operationValues,...input}},engineer),{status:422});
 data.areas[1].Activo=false;await assert.rejects(service.createOperation({values:operationValues},admin),{status:422});data.areas[1].Activo=true;
 for(const actor of [office,{role:'lideres-linea'},undefined])await assert.rejects(service.createOperation({values:operationValues},actor),{status:403});
 await assert.rejects(service.createOperation({values:operationValues},admin),{number:2627});assert.deepEqual(data,unchanged);
});

test('El módulo se cambia globalmente sin alterar habilidades, SAM, rutas ni responsables de línea',async t=>{
 const{data,writes}=fixture(t),before=structuredClone(data);data.estilos.push({EstiloId:2,Codigo:'SEGUNDO',Nombre:'Segundo',Activo:true});data['operaciones-estilo'].push({EstiloOperacionId:3,EstiloId:2,OperacionId:1,Secuencia:1,EjecucionesPorPrenda:1,Activo:true});
 const routes=structuredClone(data['operaciones-estilo']);const result=await service.changeOperationModule('1',{moduleId:'2',previousModuleId:1},engineer);
 assert.deepEqual(result.operation,{...before.operaciones[0],AreaId:2});assert.deepEqual(data.operaciones[0],result.operation);assert.deepEqual(data.habilidades,before.habilidades);assert.deepEqual(data['operaciones-estilo'],routes);assert.deepEqual(data['operaciones-linea'],before['operaciones-linea']);
 assert.deepEqual(writes,[{entity:'operaciones',values:{AreaId:2},key:{OperacionId:1}}]);assert.equal((await service.style('1')).rows[0].operation.AreaId,2);assert.equal((await service.style('2')).rows[0].operation.AreaId,2);
 await assert.rejects(service.changeOperationModule('1',{moduleId:'1',previousModuleId:1},admin),{status:409});
 await assert.rejects(service.changeOperationModule('1',{moduleId:'1'},admin),{status:422});
 await assert.rejects(service.changeOperationModule('1',{moduleId:'999',previousModuleId:2},admin),{status:422});
 data.areas[0].Activo=false;await assert.rejects(service.changeOperationModule('1',{moduleId:'1',previousModuleId:2},admin),{status:422});data.areas[0].Activo=true;
 await assert.rejects(service.changeOperationModule('999',{moduleId:'1',previousModuleId:null},admin),{status:404});
 for(const actor of [office,{role:'lideres-linea'},undefined])await assert.rejects(service.changeOperationModule('1',{moduleId:'1',previousModuleId:2},actor),{status:403});
 data.operaciones[1].AreaId=null;await service.changeOperationModule('2',{moduleId:'1',previousModuleId:null},admin);assert.equal(data.operaciones[1].AreaId,1);
});
test('Cambiar el nombre conserva el ID, el SAM y las habilidades y actualiza todos los estilos que lo usan',async t=>{
 const{data}=fixture(t);data.estilos.push({EstiloId:2,Codigo:'SEGUNDO',Nombre:'Segundo',Activo:true});data['operaciones-estilo'].push({EstiloOperacionId:3,EstiloId:2,OperacionId:1,Secuencia:1,EjecucionesPorPrenda:1,Activo:true});
 const before=structuredClone(data.operaciones[0]),skills=JSON.stringify(data.habilidades);const result=await service.renameOperation('1',{name:'Nombre corregido',previousName:before.Nombre},engineer);
 assert.equal(result.name,'Nombre corregido');assert.deepEqual(data.operaciones[0],{...before,Nombre:'Nombre corregido'});assert.equal(JSON.stringify(data.habilidades),skills);
 assert.equal((await service.style('1')).rows[0].operation.Nombre,'Nombre corregido');assert.equal((await service.style('2')).rows[0].operation.Nombre,'Nombre corregido');
 await assert.rejects(service.renameOperation('1',{name:'Otro',previousName:before.Nombre},admin),{status:409});
 await assert.rejects(service.renameOperation('1',{name:'No permitido',previousName:'Nombre corregido'},office),{status:403});
 for(const name of ['', ' '.repeat(2),'x'.repeat(201),'Invalido\u0000'])await assert.rejects(service.renameOperation('1',{name,previousName:'Nombre corregido'},admin),{status:422});
});
test('Copiar un estilo crea relaciones nuevas y editar su ruta no altera las relaciones originales',async t=>{
 const{data}=fixture(t),source=structuredClone(data['operaciones-estilo']),skills=JSON.stringify(data.habilidades),operations=JSON.stringify(data.operaciones);
 const copied=await service.copyStyle({sourceStyleId:'1',values});assert.equal(copied.copied,2);
 const rows=data['operaciones-estilo'].filter(row=>row.EstiloId===Number(copied.id));assert.deepEqual(rows.map(row=>[row.OperacionId,row.Secuencia,row.EjecucionesPorPrenda]),source.map(row=>[row.OperacionId,row.Secuencia,row.EjecucionesPorPrenda]));
 assert.ok(rows.every(row=>!source.some(value=>value.EstiloOperacionId===row.EstiloOperacionId)));
 await service.saveStyle(copied.id,{operations:[{OperacionId:1,Secuencia:1,EjecucionesPorPrenda:7,Activo:false}]});
 assert.deepEqual(data['operaciones-estilo'].filter(row=>row.EstiloId===1),source);assert.equal(rows[0].EjecucionesPorPrenda,7);assert.equal(rows[0].Activo,false);
 assert.equal(JSON.stringify(data.habilidades),skills);assert.equal(JSON.stringify(data.operaciones),operations);
});
test('Un fallo al copiar revierte el estilo nuevo y todas las relaciones que ya se habían insertado',async t=>{
 const{data}=fixture(t),before=structuredClone(data),save=catalog.save;let count=0;
 t.mock.method(catalog,'save',async(...args)=>{if(++count===2)throw Error('Fallo de copia');return save(...args);});
 await assert.rejects(service.copyStyle({sourceStyleId:'1',values}),/Fallo de copia/);assert.deepEqual(data,before);
});
test('La copia no arrastra operaciones desactivadas y valida el estilo de origen y los campos del nuevo',async t=>{
 const{data}=fixture(t);data['operaciones-estilo'][1].Activo=false;
 assert.equal((await service.copyStyle({sourceStyleId:'1',values})).copied,1);
 await assert.rejects(service.copyStyle({sourceStyleId:'999',values}),{status:422});
 await assert.rejects(service.copyStyle({sourceStyleId:'1',values:{...values,EstiloId:8}}),{status:422});
});
test('Las API exigen Ingeniería o Administrador para renombrar, incluso por el catálogo genérico',async t=>{
 const{data}=fixture(t),actors=new Map([['A',admin],['E',engineer],['O',office]]);
 t.mock.method(require('../src/services/auth.service'),'session',async token=>actors.has(token)?{user:actors.get(token),csrfToken:'a'.repeat(64)}:null);
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));const base='http://127.0.0.1:'+server.address().port;
 const send=(path,body,token,extra={},method='PUT')=>fetch(base+path,{method,headers:{'Content-Type':'application/json',Origin:base,...(token?{Cookie:'sacop_session='+token,'X-CSRF-Token':'a'.repeat(64)}:{}),...extra},body:JSON.stringify(body)});
 const original=data.operaciones[0].Nombre,input={name:'Corregida',previousName:original};
 assert.equal((await send('/api/admin/operations/1/name',input)).status,401);assert.equal((await send('/api/admin/operations/1/name',input,'O')).status,403);
 assert.equal((await send('/api/catalogs/operaciones',{key:{OperacionId:1},values:{Nombre:'Invasion'}},'O')).status,403);
 assert.equal((await send('/api/admin/operations/1/name',input,'E',{'X-CSRF-Token':''})).status,403);
 assert.equal((await send('/api/admin/operations/1/name',input,'E',{Origin:'http://ajeno.invalid'})).status,403);
 assert.equal((await send('/api/admin/operations/1/name',input,'E')).status,200);assert.equal(data.operaciones[0].Nombre,'Corregida');
 const copied=await send('/api/admin/styles/copy',{sourceStyleId:'1',values},'A',{},'POST');assert.equal(copied.status,200);assert.equal((await copied.json()).data.copied,2);
 const creation={values:operationValues},creationPath='/api/admin/operations';
 assert.equal((await send(creationPath,creation,undefined,{},'POST')).status,401);assert.equal((await send(creationPath,creation,'O',{},'POST')).status,403);
 assert.equal((await send(creationPath,creation,'E',{'X-CSRF-Token':''},'POST')).status,403);assert.equal((await send(creationPath,creation,'E',{Origin:'http://ajeno.invalid'},'POST')).status,403);
 const created=await send(creationPath,creation,'E',{},'POST');assert.equal(created.status,201);assert.equal((await created.json()).data.operation.AreaId,2);assert.equal((await send(creationPath,creation,'A',{},'POST')).status,409);
 const modulePath='/api/admin/operations/1/module',moduleInput={moduleId:'2',previousModuleId:1};
 assert.equal((await send(modulePath,moduleInput)).status,401);assert.equal((await send(modulePath,moduleInput,'O')).status,403);assert.equal((await send(modulePath,moduleInput,'E',{'X-CSRF-Token':''})).status,403);assert.equal((await send(modulePath,moduleInput,'E',{Origin:'http://ajeno.invalid'})).status,403);
 assert.equal((await send(modulePath,moduleInput,'A')).status,200);assert.equal((await send(modulePath,{moduleId:'1',previousModuleId:1},'E')).status,409);assert.equal(data.operaciones[0].AreaId,2);
});
