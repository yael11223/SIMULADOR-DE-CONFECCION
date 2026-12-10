const test=require('node:test'),assert=require('node:assert/strict'),{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs');
const admin=require('../src/services/admin.service'),catalog=require('../src/services/catalog.service'),structure=require('../src/services/structure.service');
function setup(t){
 const f=fixture(t),actor={id:'1',role:'ingenieria',name:'Ingeniería'},context={user:{...actor,roleName:'Ingeniería'},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 f.data.areas.push({AreaId:3,Nombre:'Otro módulo',Activo:true});f.data.operaciones.push({...f.data.operaciones[0],OperacionId:3,Codigo:'OP-3',Nombre:'Operación disponible',AreaId:3});
 f.data.estilos.push({EstiloId:2,Codigo:'SEGUNDO',Nombre:'Segundo estilo',Activo:true});f.data['operaciones-estilo'].push(...f.data['operaciones-estilo'].map((row,i)=>({...row,EstiloOperacionId:i+3,EstiloId:2})));
 const api=async(url,method,body)=>{
  if(url.pathname==='/api/admin/data'){const value=await admin.data();if(f.holdNextRead){const hold=f.holdNextRead;f.holdNextRead=null;return hold(structuredClone(value));}return value;}
  if(url.pathname==='/api/catalogs/meta')return catalog.metadata();
  if(url.pathname.startsWith('/api/catalogs/'))return method==='PUT'?catalog.save(url.pathname.split('/').at(-1),body,true,actor):catalog.list(url.pathname.split('/').at(-1));
  if(/^\/api\/admin\/styles\/\d+\/operations$/.test(url.pathname))return admin.style(url.pathname.split('/')[4]);
  if(/^\/api\/admin\/operations\/\d+\/module$/.test(url.pathname))return admin.changeOperationModule(url.pathname.split('/')[4],body,actor);
  if(/^\/api\/admin\/areas\/\d+\/operations$/.test(url.pathname))return structure.areaOperations(url.pathname.split('/')[4]);
  throw Error('Petición inesperada: '+url.pathname);
 };
 f.open=(file,search='')=>page(t,file,async(...args)=>{try{return await api(...args);}catch(error){return Response.json({message:error.message},{status:error.status||503});}},search,context);return f;
}
const event=p=>p.window.dispatchEvent(new p.window.Event('sacop-data-changed'));
const submit=p=>p.document.querySelector('dialog form').dispatchEvent(new p.window.Event('submit',{cancelable:true}));
const close=p=>p.document.querySelector('dialog [data-modal-close]').click();
const moduleOf=p=>p.document.querySelector('[data-edit="1"]').closest('tr').cells[3].textContent;
const moduleCount=p=>p.document.querySelector('#admin-stats .stat-card:last-child strong').textContent;
async function move(p,id){p.document.querySelector('#style-rows [data-operation-module="1"]').click();p.document.getElementById('operation-new-module').value=String(id);submit(p);await wait(()=>!p.document.querySelector('dialog'));}

test('Cambiar desde un estilo actualiza su contador, los demás estilos y las operaciones de cada módulo',async t=>{
 const f=setup(t),source=await f.open('estilo-operaciones.html','?id=1'),other=await f.open('estilo-operaciones.html','?id=2'),modules=await f.open('areas-modulos.html');
 const repeats=other.document.querySelector('[data-repeat="1"]');repeats.value='7';repeats.dispatchEvent(new other.window.Event('change',{bubbles:true}));other.document.querySelector('[data-pick="3"]').click();
 other.document.querySelector('[data-rename-operation="1"]').click();other.document.getElementById('operation-new-name').value='Nombre pendiente';const reads=other.requests.length;
 await move(source,2);assert.equal(moduleCount(source),'1');event(other);event(other);event(modules);
 await wait(()=>modules.document.querySelector('[data-area-operations="2"]').closest('tr').cells[1].textContent==='2');assert.equal(other.requests.length,reads);assert.equal(other.document.getElementById('operation-new-name').value,'Nombre pendiente');
 close(other);await wait(()=>other.document.querySelector('[data-operation-module="1"]').textContent.includes('Ensamble'));
 assert.equal(moduleCount(other),'1');assert.equal(other.document.querySelector('[data-repeat="1"]').value,'7');assert.equal(other.document.querySelector('[data-pick="3"]').checked,true);assert.match(other.document.getElementById('draft-state').textContent,/Cambios pendientes/);
 assert.equal(other.requests.slice(reads).filter(row=>row.path==='/api/admin/data').length,1);assert.equal(modules.document.querySelector('[data-area-operations="1"]').closest('tr').cells[1].textContent,'0');assert.deepEqual([...source.errors,...other.errors,...modules.errors],[]);
});

test('Cerrar una edición aplica el aviso pendiente y reemplazarla por otra ventana espera a que esta también cierre',async t=>{
 const f=setup(t),p=await f.open('operaciones.html');p.document.querySelector('[data-edit="1"]').click();const reads=p.requests.length;
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},{role:'ingenieria'});event(p);assert.notEqual(moduleOf(p),'Ensamble');
 p.window.SACOP.ui.modal({title:'Otra ventana',body:'<input id="pending-field" value="Sin perder">',onSubmit:async()=>{}});await new Promise(resolve=>setTimeout(resolve,20));assert.equal(p.requests.length,reads);assert.equal(p.document.getElementById('pending-field').value,'Sin perder');
 close(p);await wait(()=>moduleOf(p)==='Ensamble');assert.deepEqual(p.errors,[]);
});

test('Guardar solo una descripción desde una edición antigua conserva el módulo nuevo y envía solo ese campo',async t=>{
 const f=setup(t),p=await f.open('operaciones.html');p.document.querySelector('[data-edit="1"]').click();p.document.getElementById('edit-Descripcion').value='Descripción pendiente';
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},{role:'ingenieria'});event(p);submit(p);await wait(()=>!p.document.querySelector('dialog'));await wait(()=>moduleOf(p)==='Ensamble');
 assert.equal(f.data.operaciones[0].AreaId,2);assert.equal(f.data.operaciones[0].Descripcion,'Descripción pendiente');const sent=p.requests.find(row=>row.method==='PUT').body;assert.deepEqual(sent.key,{OperacionId:1});assert.deepEqual(sent.values,{Descripcion:'Descripción pendiente'});assert.equal(sent.previous.operation.AreaId,1);assert.equal(Object.hasOwn(sent,'skills'),false);assert.deepEqual(p.errors,[]);
});

test('Un cambio de módulo en conflicto mantiene abierto el formulario y conserva sus datos para revisarlos',async t=>{
 const f=setup(t),p=await f.open('operaciones.html'),before=f.data.operaciones[0].Descripcion;p.document.querySelector('[data-edit="1"]').click();p.document.getElementById('edit-AreaId').value='3';p.document.getElementById('edit-Descripcion').value='Pendiente de revisión';
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},{role:'ingenieria'});event(p);submit(p);await wait(()=>!p.document.getElementById('modal-feedback').hidden);
 assert.match(p.document.getElementById('modal-feedback').textContent,/Otro usuario cambió el módulo/);assert.equal(p.document.getElementById('edit-AreaId').value,'3');assert.equal(p.document.getElementById('edit-Descripcion').value,'Pendiente de revisión');assert.equal(f.data.operaciones[0].AreaId,2);assert.equal(f.data.operaciones[0].Descripcion,before);
 assert.equal(p.requests.find(row=>row.method==='PUT').body.previous.operation.AreaId,1);close(p);await wait(()=>moduleOf(p)==='Ensamble');
 p.document.querySelector('[data-edit="1"]').click();p.document.getElementById('edit-AreaId').value='3';submit(p);await wait(()=>!p.document.querySelector('dialog'));assert.equal(f.data.operaciones[0].AreaId,3);assert.deepEqual(p.errors,[]);
});

test('Los avisos recibidos durante una consulta en curso se aplican después de terminarla',async t=>{
 const f=setup(t),p=await f.open('operaciones.html');let release;f.holdNextRead=value=>new Promise(resolve=>{release=()=>resolve(value);});
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},{role:'ingenieria'});event(p);await wait(()=>release);
 await admin.changeOperationModule('1',{moduleId:'3',previousModuleId:2},{role:'ingenieria'});event(p);release();await wait(()=>moduleOf(p)==='Otro módulo');assert.equal(f.data.operaciones[0].AreaId,3);assert.deepEqual(p.errors,[]);
});

test('Una edición que empieza mientras se consulta la actualización conserva su formulario y refresca al cerrar',async t=>{
 const f=setup(t),p=await f.open('operaciones.html');let release;f.holdNextRead=value=>new Promise(resolve=>{release=()=>resolve(value);});
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},{role:'ingenieria'});event(p);await wait(()=>release);p.document.querySelector('[data-edit="1"]').click();p.document.getElementById('edit-Descripcion').value='Conservar este texto';release();await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(p.document.getElementById('edit-Descripcion').value,'Conservar este texto');close(p);await wait(()=>moduleOf(p)==='Ensamble');assert.deepEqual(p.errors,[]);
});

test('El editor compatible de catálogos tampoco reenvía el módulo sin modificar',async t=>{
 const f=setup(t),p=await f.open('catalogos.html','?entity=operaciones');p.document.querySelector('[data-edit="0"]').click();p.document.getElementById('field-Descripcion').value='Descripción del catálogo';
 await admin.changeOperationModule('1',{moduleId:'2',previousModuleId:1},{role:'ingenieria'});p.document.getElementById('catalog-form').dispatchEvent(new p.window.Event('submit',{cancelable:true}));await wait(()=>f.data.operaciones[0].Descripcion==='Descripción del catálogo'&&!p.document.getElementById('catalog-save').disabled);
 assert.equal(f.data.operaciones[0].AreaId,2);assert.deepEqual(p.requests.find(row=>row.method==='PUT').body.values,{Descripcion:'Descripción del catálogo'});
 p.document.querySelector('[data-edit="0"]').click();p.document.getElementById('field-AreaId').value='3';p.document.getElementById('catalog-form').dispatchEvent(new p.window.Event('submit',{cancelable:true}));await wait(()=>f.data.operaciones[0].AreaId===3);assert.equal(p.requests.filter(row=>row.method==='PUT').at(-1).body.previousModuleId,2);assert.deepEqual(p.errors,[]);
});
