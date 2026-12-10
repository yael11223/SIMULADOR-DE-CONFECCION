const test=require('node:test'),assert=require('node:assert/strict'),{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs');
const admin=require('../src/services/admin.service'),catalog=require('../src/services/catalog.service'),codes=require('../src/services/operation-code.service');
function setup(t){
 const f=fixture(t),context={user:{id:'1',role:'ingenieria',roleName:'Ingeniería',name:'Persona de prueba'},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 f.open=(file,search='')=>page(t,file,async(url,method,body)=>{
  if(url.pathname==='/api/admin/data')return admin.data();if(url.pathname==='/api/catalogs/meta')return catalog.metadata();
  if(url.pathname==='/api/admin/operations/code'){const result=await codes.preview({name:url.searchParams.get('name'),moduleId:url.searchParams.get('moduleId')});if(f.holdPreview){const hold=f.holdPreview;f.holdPreview=null;return hold(result);}return result;}
  if(url.pathname==='/api/admin/operations')return admin.createOperation(body,context.user);
  if(url.pathname.startsWith('/api/catalogs/'))return method==='POST'?catalog.save(url.pathname.split('/').at(-1),body):catalog.list(url.pathname.split('/').at(-1));
  if(url.pathname==='/api/admin/styles/1/operations')return admin.style('1');throw Error('Petición inesperada: '+url.pathname);
 },search,context);return f;
}
function type(p,id,value,event='input'){const node=p.document.getElementById(id);node.value=value;node.dispatchEvent(new p.window.Event(event,{bubbles:true}));}
const submit=p=>p.document.querySelector('dialog form').dispatchEvent(new p.window.Event('submit',{cancelable:true}));

test('Crear desde el estilo muestra código automático según nombre y módulo y confirma el definitivo sin pedir ID',async t=>{
 const f=setup(t),p=await f.open('estilo-operaciones.html','?id=1'),d=p.document;d.getElementById('new-style-operation').click();assert.equal(d.getElementById('edit-Codigo').readOnly,true);assert.equal(d.getElementById('edit-Codigo').required,false);
 type(p,'edit-Nombre','DESHEBRAR Y REVISAR PRENDA COMPLETA');type(p,'edit-AreaId','2','change');await wait(()=>d.getElementById('edit-Codigo').value==='ENS-DRPC-001');assert.equal(d.getElementById('edit-OperacionId'),null);
 d.querySelector('[data-personnel-add="natural"][data-worker-id="1"]').click();const efficiency=d.querySelector('[data-personnel-efficiency="1"]');efficiency.value='80';efficiency.dispatchEvent(new p.window.Event('input',{bubbles:true}));
 f.data.operaciones.push({...f.data.operaciones[0],OperacionId:3,Codigo:'ENS-DRPC-001',Nombre:'Registro concurrente'});submit(p);await wait(()=>!d.querySelector('dialog'));
 const created=f.data.operaciones.find(row=>row.Nombre==='DESHEBRAR Y REVISAR PRENDA COMPLETA');assert.equal(created.Codigo,'ENS-DRPC-002');assert.equal(created.OperacionId,4);assert.equal(f.data.habilidades.find(row=>row.OperacionId===4).EficienciaActual,'80');assert.match(d.getElementById('feedback').textContent,/ENS-DRPC-002/);
 const request=p.requests.find(row=>row.method==='POST');assert.equal(Object.hasOwn(request.body.values,'Codigo'),false);assert.equal(Object.hasOwn(request.body.values,'OperacionId'),false);assert.deepEqual(p.errors,[]);
});

test('Las propuestas antiguas no reemplazan el código de los datos actuales y cancelar no guarda',async t=>{
 const f=setup(t),p=await f.open('estilo-operaciones.html','?id=1');p.document.getElementById('new-style-operation').click();let release;f.holdPreview=result=>new Promise(resolve=>{release=()=>resolve(result);});
 type(p,'edit-Nombre','Marcar vista');type(p,'edit-AreaId','1','change');await wait(()=>release);type(p,'edit-Nombre','Pegar bolsa');await wait(()=>p.document.getElementById('edit-Codigo').value==='PD-PB-001');release();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(p.document.getElementById('edit-Codigo').value,'PD-PB-001');
 type(p,'edit-Nombre','');assert.equal(p.document.getElementById('edit-Codigo').value,'');assert.doesNotMatch(p.document.getElementById('edit-Codigo-help').textContent,/Generando/);p.document.querySelector('[data-modal-close]').click();assert.equal(f.data.operaciones.length,2);assert.equal(p.requests.some(row=>row.method==='POST'),false);assert.deepEqual(p.errors,[]);
});

test('Nueva operación del catálogo genera código al guardar incluso antes de terminar la propuesta',async t=>{
 const f=setup(t),p=await f.open('operaciones.html');p.document.getElementById('new-record').click();type(p,'edit-Nombre','Marcar vista');type(p,'edit-AreaId','1','change');submit(p);await wait(()=>!p.document.querySelector('dialog'));
 assert.equal(f.data.operaciones[2].Codigo,'PD-MV-001');assert.equal(f.data.operaciones[2].OperacionId,3);assert.equal(Object.hasOwn(p.requests.find(row=>row.method==='POST').body.values,'Codigo'),false);assert.deepEqual(p.errors,[]);
});

test('El editor compatible también propone código automático y conserva editable el código existente',async t=>{
 const f=setup(t),p=await f.open('catalogos.html','?entity=operaciones');assert.equal(p.document.getElementById('field-Codigo').readOnly,true);type(p,'field-Nombre','Marcar vista');type(p,'field-AreaId','2','change');await wait(()=>p.document.getElementById('field-Codigo').value==='ENS-MV-001');
 p.document.getElementById('catalog-form').dispatchEvent(new p.window.Event('submit',{cancelable:true}));await wait(()=>f.data.operaciones.length===3&&!p.document.getElementById('catalog-save').disabled);assert.equal(f.data.operaciones[2].Codigo,'ENS-MV-001');
 p.document.querySelector('[data-edit="0"]').click();assert.equal(p.document.getElementById('field-Codigo').readOnly,false);assert.equal(p.document.getElementById('field-Codigo').value,'OP-1');assert.deepEqual(p.errors,[]);
});
