const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
const service=require('../src/services/admin.service'),catalog=require('../src/repositories/catalog.repository'),{fixture}=require('./style-tools-fixture.cjs');
const engineer={id:'1',role:'ingenieria'},values={Codigo:'NUEVA-PERSONAL',Nombre:'Operación con personal',Descripcion:null,SAMPorPieza:null,AreaId:'2',Activo:true};
function setup(t){const f=fixture(t);for(const id of [2,3])f.data.operarios.push({...f.data.operarios[0],OperarioId:id,NumeroEmpleado:'000'+id,Nombre:'Persona '+id});return f;}

test('Crear con personal guarda habilidades naturales y adicionales con porcentajes individuales sin alterar otras operaciones o líneas',async t=>{
 const{data}=setup(t),before=structuredClone(data),skills=[{OperarioId:'1',EficienciaActual:'80.123456',EsNatural:true},{OperarioId:'2',EficienciaActual:'42',EsNatural:false},{OperarioId:'3',EficienciaActual:'110',EsNatural:false}];
 const result=await service.createOperation({values,skills},engineer);assert.equal(result.operation.OperacionId,3);assert.equal(result.skills.length,3);
 assert.deepEqual(result.skills.map(row=>[row.OperarioId,row.EficienciaActual,row.EsNatural,row.Activa,row.OperacionId]),[[1,'80.123456',true,true,3],[2,'42',false,true,3],[3,'110',false,true,3]]);
 assert.deepEqual(data.habilidades.filter(row=>row.OperacionId!==3),before.habilidades);assert.deepEqual(data['operaciones-estilo'],before['operaciones-estilo']);assert.deepEqual(data['operaciones-linea'],before['operaciones-linea']);assert.deepEqual(data['operarios-lineas'],before['operarios-lineas']);assert.deepEqual(data.operarios,before.operarios);
 const profile=await service.worker('1'),skill=profile.skills.find(row=>row.OperacionId===3);assert.equal(skill.EsNatural,true);assert.equal(skill.EficienciaActual,'80.123456');assert.equal(skill.operation.Nombre,values.Nombre);
});

test('El alta exige eficiencia capturada, personal activo y una sola clasificación por persona antes de escribir',async t=>{
 const{data}=setup(t);data.operarios[2].Activo=false;const before=structuredClone(data),valid={OperarioId:1,EficienciaActual:'80',EsNatural:true};
 const invalid=[null,{},[valid,{...valid,OperarioId:'01',EsNatural:false}],[{...valid,EficienciaActual:''}],[{...valid,EficienciaActual:null}],[{...valid,EficienciaActual:'-1'}],[{...valid,EficienciaActual:'1000000'}],[{...valid,EficienciaActual:'80.1234567'}],[{...valid,EsNatural:'true'}],[{...valid,OperarioId:999}],[{...valid,OperarioId:3}],[{...valid,Activa:true}],Array(5001).fill(valid)];
 for(const skills of invalid){await assert.rejects(service.createOperation({values,skills},engineer),{status:422});assert.deepEqual(data,before);}
 const zero=await service.createOperation({values,skills:[{...valid,EficienciaActual:'0'}]},engineer);assert.equal(zero.skills[0].EficienciaActual,'0');
});

test('Un error al guardar cualquier habilidad revierte tanto la operación como las habilidades anteriores de esa alta',async t=>{
 for(const failure of ['throw','false'])await t.test(failure,async t=>{
  const{data}=setup(t),before=structuredClone(data),save=catalog.save;let count=0;
  t.mock.method(catalog,'save',async(...args)=>{if(args[0]==='habilidades'&&++count===2){if(failure==='throw')throw Error('Fallo de guardado');return false;}return save(...args);});
  await assert.rejects(service.createOperation({values,skills:[{OperarioId:1,EficienciaActual:'80',EsNatural:true},{OperarioId:2,EficienciaActual:'42',EsNatural:false}]},engineer));assert.deepEqual(data,before);
 });
});

test('La API devuelve las habilidades guardadas y rechaza una eficiencia faltante sin crear la operación',async t=>{
 const{data}=setup(t);t.mock.method(require('../src/services/auth.service'),'session',async()=>({user:engineer,csrfToken:'a'.repeat(64)}));
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));const base='http://127.0.0.1:'+server.address().port;
 const send=skills=>fetch(base+'/api/admin/operations',{method:'POST',headers:{'Content-Type':'application/json',Origin:base,Cookie:'sacop_session=E','X-CSRF-Token':'a'.repeat(64)},body:JSON.stringify({values,skills})});
 const invalid=await send([{OperarioId:1,EficienciaActual:'',EsNatural:true}]);assert.equal(invalid.status,422);assert.equal(data.operaciones.length,2);
 const response=await send([{OperarioId:1,EficienciaActual:'80.5',EsNatural:true},{OperarioId:2,EficienciaActual:'42',EsNatural:false}]);assert.equal(response.status,201);const result=(await response.json()).data;assert.equal(result.skills.length,2);assert.equal(result.skills[0].EficienciaActual,'80.5');assert.equal(result.skills[1].EsNatural,false);
});
