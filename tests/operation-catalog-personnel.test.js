const test=require('node:test'),assert=require('node:assert/strict'),{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs');
const admin=require('../src/services/admin.service'),structure=require('../src/services/structure.service'),catalog=require('../src/services/catalog.service'),repository=require('../src/repositories/catalog.repository');
async function setup(t,role='ingenieria'){
 const f=fixture(t);f.data.operarios.push({...f.data.operarios[0],OperarioId:2,NumeroEmpleado:'0028',Nombre:'María Fernanda',ApellidoPaterno:'Hernández'});
 const actor={id:'1',name:'Persona de prueba',role},context={user:{...actor,roleName:require('../src/config/roles').roles[role]},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 const save=repository.save;let skillWrites=0;t.mock.method(repository,'save',async(...args)=>{if(args[0]==='habilidades'&&++skillWrites===2&&f.failSkills){f.failSkills=false;throw Error('Fallo controlado');}return save(...args);});
 const handler=async(url,method,body)=>{
  try{
   if(url.pathname==='/api/admin/data')return admin.data();if(url.pathname==='/api/catalogs/meta')return catalog.metadata();
   if(url.pathname==='/api/admin/operations/code')return require('../src/services/operation-code.service').preview({name:url.searchParams.get('name'),moduleId:url.searchParams.get('moduleId')});
   if(url.pathname==='/api/admin/operations'&&method==='POST')return await admin.createOperation(body,actor);
   if(url.pathname==='/api/admin/styles/1/operations')return method==='PUT'?admin.saveStyle('1',body):admin.style('1');
   if(url.pathname==='/api/catalogs/operaciones'&&method==='POST')return catalog.save('operaciones',body);
   if(url.pathname==='/api/progress/alerts'||url.pathname==='/api/progress/day-reports')return{unread:0,rows:[]};
   throw Error('Petición inesperada: '+url.pathname);
  }catch(error){return Response.json({message:error.status?error.message:'No se pudo guardar la operación.'},{status:error.status||503});}
 };
 f.open=(file='operaciones.html',search='')=>page(t,file,handler,search,context);return{...f,open:f.open,browser:await f.open(),shared:f};
}
function fill(p){p.document.getElementById('edit-Nombre').value='Operación compartida';p.document.getElementById('edit-Descripcion').value='Nueva operación del catálogo';p.document.getElementById('edit-SAMPorPieza').value='0.5';p.document.getElementById('edit-AreaId').value='2';}
function assign(p,id,type,efficiency){p.document.querySelector('[data-personnel-add="'+type+'"][data-worker-id="'+id+'"]').click();const field=p.document.querySelector('[data-personnel-efficiency="'+id+'"]');field.value=efficiency;field.dispatchEvent(new p.window.Event('input',{bubbles:true}));}
const submit=p=>p.document.querySelector('dialog form').dispatchEvent(new p.window.Event('submit',{cancelable:true}));

test('Nueva operación de Operaciones usa el formulario completo para Ingeniería y Administrador',async t=>{
 for(const role of ['ingenieria','admin'])await t.test(role,async t=>{
  const{browser:p}=await setup(t,role);p.document.getElementById('new-record').click();assert.equal(p.document.querySelector('#modal-title').textContent,'Crear operación');assert.equal(p.document.querySelectorAll('.personnel-panel').length,3);assert.ok(p.document.querySelector('dialog.operation-create-dialog'));assert.equal(p.document.getElementById('edit-AreaId').required,true);assert.equal(p.document.getElementById('edit-Codigo').readOnly,true);assert.equal(p.document.getElementById('edit-Activo').closest('label').hidden,true);assert.doesNotMatch(p.document.querySelector('dialog .note').textContent,/Guardar ruta del estilo/);assert.deepEqual(p.errors,[]);
 });
});

test('El alta guarda módulo y eficiencias en el catálogo compartido, en los perfiles y al usarla en un estilo',async t=>{
 const{data,browser:p,open}=await setup(t),before=structuredClone(data);p.document.getElementById('new-record').click();fill(p);assign(p,1,'natural','80');assign(p,2,'additional','42.5');submit(p);await wait(()=>!p.document.querySelector('dialog'));
 const operation=data.operaciones.find(row=>row.Nombre==='Operación compartida');assert.equal(operation.Codigo,'ENS-OC-001');assert.equal(operation.AreaId,2);assert.equal(operation.SAMPorPieza,'0.5');assert.equal(operation.OperacionId,3);assert.equal(data.operaciones.length,3);assert.equal(data.operarios.length,before.operarios.length);assert.deepEqual(data['operaciones-estilo'],before['operaciones-estilo']);assert.deepEqual(data['operarios-lineas'],before['operarios-lineas']);
 const natural=(await admin.worker('1')).skills.find(row=>row.OperacionId===3),additional=(await admin.worker('2')).skills.find(row=>row.OperacionId===3);assert.equal(natural.EsNatural,true);assert.equal(natural.EficienciaActual,'80');assert.equal(natural.operation.AreaId,2);assert.equal(additional.EsNatural,false);assert.equal(additional.EficienciaActual,'42.5');assert.ok((await structure.areaOperations('2')).operationIds.includes(3));assert.deepEqual(data.habilidades.filter(row=>row.OperacionId!==3),before.habilidades);assert.match(p.document.getElementById('feedback').textContent,/ENS-OC-001.*2 habilidades/);assert.match(p.document.getElementById('admin-list').textContent,/Operación compartida/);
 const creation=p.requests.find(row=>row.method==='POST');assert.equal(creation.path,'/api/admin/operations');assert.equal(creation.headers['X-CSRF-Token'],'a'.repeat(64));assert.equal(creation.body.skills.length,2);
 const style=await open('estilo-operaciones.html','?id=1');style.document.querySelector('[data-pick="3"]').click();style.document.getElementById('add-style-operations').click();style.document.getElementById('save-style').click();await wait(()=>style.document.getElementById('draft-state').textContent==='Ruta guardada');const linked=(await admin.style('1')).rows.find(row=>row.OperacionId===3);assert.equal(linked.operation.OperacionId,operation.OperacionId);assert.equal(linked.operation.AreaId,2);assert.equal(data.operaciones.length,3);assert.equal(data.habilidades.filter(row=>row.OperacionId===3).length,2);assert.deepEqual([...p.errors,...style.errors],[]);
});

test('Un fallo al guardar personal conserva el formulario y revierte la operación completa para permitir reintentar',async t=>{
 const f=await setup(t),p=f.browser,before=structuredClone(f.data);f.shared.failSkills=true;p.document.getElementById('new-record').click();fill(p);assign(p,1,'natural','80');assign(p,2,'additional','42.5');submit(p);await wait(()=>!p.document.getElementById('modal-feedback').hidden);
 assert.deepEqual(f.data,before);assert.equal(p.document.getElementById('edit-Nombre').value,'Operación compartida');assert.equal(p.document.getElementById('edit-AreaId').value,'2');assert.equal(p.document.querySelector('[data-personnel-efficiency="1"]').value,'80');assert.equal(p.document.querySelector('[data-personnel-efficiency="2"]').value,'42.5');assert.equal(p.document.getElementById('modal-submit').disabled,false);
 submit(p);await wait(()=>!p.document.querySelector('dialog'));assert.equal(f.data.operaciones.length,3);assert.equal(f.data.habilidades.filter(row=>row.OperacionId===3).length,2);assert.equal(p.requests.filter(row=>row.path==='/api/admin/operations'&&row.method==='POST').length,2);assert.deepEqual(p.errors,[]);
});

test('Cancelar o no capturar eficiencia no crea registros',async t=>{
 const{data,browser:p}=await setup(t),before=structuredClone(data);p.document.getElementById('new-record').click();fill(p);p.document.querySelector('[data-personnel-add="natural"][data-worker-id="1"]').click();p.document.getElementById('personnel-search-natural').value='Ocultar selección';p.document.getElementById('personnel-search-natural').dispatchEvent(new p.window.Event('input',{bubbles:true}));submit(p);await wait(()=>!p.document.getElementById('modal-feedback').hidden);assert.equal(p.requests.some(row=>row.method==='POST'),false);p.document.querySelector('[data-modal-close]').click();assert.deepEqual(data,before);assert.deepEqual(p.errors,[]);
});

test('El coordinador conserva los permisos de alta existentes sin exponer acciones reservadas a Ingeniería y Administrador',async t=>{
 const{browser:p}=await setup(t,'administrativos');p.document.getElementById('new-record').click();assert.equal(p.document.querySelector('.operation-personnel'),null);assert.equal(p.document.getElementById('edit-Codigo').readOnly,true);assert.deepEqual(p.errors,[]);
});
