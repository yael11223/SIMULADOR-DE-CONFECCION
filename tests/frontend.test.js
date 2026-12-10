const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { metadata } = require('../src/config/catalogs');
const { fixture } = require('./fixtures.cjs');
const { analyze } = require('../src/services/production-engine');
const { fixture: dailyFixture } = require('./daily-fixtures.cjs');
const dailyEngine = require('../src/services/daily-engine');
const dailyService = require('../src/services/daily.service');
const dailyRepository = require('../src/repositories/daily.repository');
const workerLoads=require('../src/services/worker-load.service');
function projection(snapshot,input={}){const records={operarios:snapshot.workers.map(w=>({OperarioId:Number(w.id),Activo:w.active})),modulos:snapshot.modules.map(m=>({ModuloId:Number(m.id),Activo:m.active})),habilidades:[], 'operarios-lineas':[],'operaciones-linea':[]};return workerLoads.build(snapshot,records,input);}
const root = path.join(__dirname, '..', 'public');
const wait = async check => { const limit = Date.now() + 4000; while (!check()) { if (Date.now() > limit) assert.fail('La interfaz no terminó la acción'); await new Promise(resolve => setTimeout(resolve, 10)); } };
async function page(t, filename, handler, search = '') {
  const errors = [], requests = [], console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync(path.join(root, filename), 'utf8'), { url: 'http://localhost:3000/' + filename + search, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  t.after(() => dom.window.close()); const w = dom.window;
  w.addEventListener('error', event => errors.push(event.error?.message || event.message));
  w.fetch = async (input, options = {}) => { const url = new URL(input, w.location.href); const body = options.body ? JSON.parse(options.body) : undefined; requests.push({ path: url.pathname, method: options.method || 'GET', body }); if(url.pathname==='/api/auth/session')return Response.json({data:require('./auth-fixture.cjs').session()}); const result = await handler(url.pathname, options.method || 'GET', body); return result instanceof Response ? result : Response.json({ data: result }); };
  for (const script of w.document.querySelectorAll('script[src]')) w.eval(fs.readFileSync(path.join(root, script.getAttribute('src')), 'utf8'));
  await w.SACOP.ready; return { window: w, document: w.document, errors, requests };
}
function details(snapshot) {
  return { style: snapshot.style, operations: snapshot.operations.map(op => ({ ...op, naturalWorkers: snapshot.workers.filter(worker => snapshot.skills.some(skill => skill.active && skill.natural && skill.workerId === worker.id && skill.operationId === op.operationId)).map(worker => ({ ...worker })) })) };
}
test('La pantalla principal ofrece estilos reales en la creación de la orden y escapa sus nombres', async t => {
 const rows=[{id:'1',code:'CAB',name:'Pantalón caballero',active:true},{id:'2',code:'DAMA',name:'<img src=x onerror=alert(1)>',active:true}];
 const {document:d,errors}=await page(t,'ordenes.html',async path=>path==='/api/styles'?rows:[]);
 assert.equal(d.getElementById('order-style').options.length,3);assert.match(d.getElementById('order-style').textContent,/CAB/);assert.equal(d.querySelector('#order-style img'),null);assert.equal(d.getElementById('saved-history').open,false);assert.deepEqual(errors,[]);
});
test('Una base vacía guía a crear la jornada y no presenta órdenes ficticias',async t=>{
 const empty=await page(t,'ordenes.html',async()=>[]);assert.match(empty.document.getElementById('orders-list').textContent,/Todavía no tienes órdenes/);assert.equal(empty.document.getElementById('day-editor').open,true);
 const offline=await page(t,'ordenes.html',async()=>Response.json({message:'Conexión no disponible'},{status:503}));assert.match(offline.document.getElementById('feedback').textContent,/no disponible/);assert.equal(offline.document.querySelectorAll('[data-order-card]').length,0);
});
async function orderDetails(t,snapshot,orderId='1'){
  t.mock.method(dailyRepository,'snapshot',async()=>snapshot);
  t.mock.method(dailyRepository,'orderDay',async()=>snapshot.day.id);
  return dailyService.orderDetails(orderId);
}
test('La captura exige cantidad incluso al único natural y conserva minutos opcionales sin inventarlos',async t=>{
  const {snapshot}=dailyFixture();snapshot.assignments=[];
  const value=await orderDetails(t,snapshot);let sent;
  const {document,window,errors}=await page(t,'estilo.html',async(path,method,body)=>{
    if(path==='/api/daily-orders/1')return value;
    if(path.endsWith('/analyses'))return [];
    if(path.endsWith('/allocations')){sent=body;return {saved:true};}
    throw Error(path);
  },'?id=1&orderId=1');
  const inputs=[...document.querySelectorAll('[data-units]')];assert.equal(inputs.length,2);assert.ok(inputs.every(input=>input.value===''));
  assert.ok([...document.querySelectorAll('[data-time]')].every(input=>input.value===''));
  inputs[0].value='400';inputs[1].value='1000';
  document.getElementById('assignment-form').dispatchEvent(new window.Event('submit',{cancelable:true}));
  await wait(()=>sent&&!document.getElementById('save-assignments').disabled);
  assert.deepEqual(sent.operations.map(op=>op.workers[0].units),['400','1000']);
  assert.ok(sent.operations.every(op=>op.workers[0].assignedMinutes===null));assert.deepEqual(errors,[]);
});
test('La distribución compartida solo envía cantidades explícitas y deja disponibles las demás actividades',async t=>{
  const {snapshot}=dailyFixture();snapshot.assignments=[];
  snapshot.workers.push({...snapshot.workers[0],id:'2',fullName:'Segunda persona'});
  snapshot.skills.push({...snapshot.skills[0],workerId:'2'});
  snapshot.availability.push({workerId:'2',minutes:'680',absent:false});
  const value=await orderDetails(t,snapshot);let sent;
  const {document,window,errors}=await page(t,'estilo.html',async(path,method,body)=>{
    if(path==='/api/daily-orders/1')return value;
    if(path.endsWith('/analyses'))return [];
    if(path.endsWith('/allocations')){sent=body;return {saved:true};}
    throw Error(path);
  },'?orderId=1');
  const section=document.querySelector('[data-operation="11"]'),inputs=[...section.querySelectorAll('[data-units]')];
  assert.equal(inputs.length,2);inputs[0].value='400';inputs[1].value='600';
  document.getElementById('assignment-form').dispatchEvent(new window.Event('submit',{cancelable:true}));
  await wait(()=>sent&&!document.getElementById('save-assignments').disabled);
  assert.deepEqual(sent.operations[0].workers.map(w=>w.units),['400','600']);assert.deepEqual(sent.operations[1].workers,[]);assert.deepEqual(errors,[]);
});
test('Las órdenes se editan y calculan sin guardar análisis hasta pulsar Guardar análisis',async t=>{
 const {snapshot}=dailyFixture();let written,saved;
 const {document:d,window:w,requests,errors}=await page(t,'ordenes.html',async(path,method,body)=>{
  if(path==='/api/styles')return snapshot.styles;if(path==='/api/days')return[{...snapshot.day,orderCount:2}];if(path==='/api/days/1')return snapshot;
  if(path==='/api/admin/worker-loads/preview')return projection(snapshot,body);
  if(path.startsWith('/api/admin/styles/'))return {summary:{operationCount:2,metrics:{totalSam:'0.4888'}}};
  if(path==='/api/daily-orders/2'){written=body;snapshot.orders[1].quantity=body.quantity;return{id:'2'};}
  if(path==='/api/admin/worker-loads/save'){saved=body;return{id:'8'};}if(path.endsWith('/analyses'))return[];throw Error(path);
 });
 assert.equal(d.querySelectorAll('[data-order-card]').length,2);assert.equal(requests.filter(r=>r.path.endsWith('/save')).length,0);
 d.querySelector('[data-edit-order="2"]').click();d.getElementById('order-quantity').value='400';d.getElementById('order-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>written&&d.getElementById('order-save').textContent==='Crear orden');
 assert.equal(written.quantity,'400');assert.deepEqual(written.moduleIds,['1']);assert.equal(saved,undefined);d.getElementById('save-analysis').click();await wait(()=>saved&&d.getElementById('save-status').textContent.includes('#8'));
 assert.equal(saved.confirmed,true);assert.equal(saved.input.dayId,'1');assert.ok(saved.revision);assert.deepEqual(errors,[]);
});

test('Borrar una orden pide confirmación y actualiza lista, conteo y edición conservando las demás órdenes',async t=>{
 const{snapshot}=dailyFixture(),styles=snapshot.styles.map(s=>({...s,operationCount:2})),removed=[];
 const{document:d,errors}=await page(t,'ordenes.html',async(path,method)=>{
  if(path==='/api/styles')return styles;if(path==='/api/days')return[{...snapshot.day,orderCount:snapshot.orders.filter(o=>o.active).length}];if(path==='/api/days/1')return snapshot;if(path.endsWith('/analyses'))return[];
  if(path==='/api/admin/worker-loads/preview')return projection(snapshot);if(path.startsWith('/api/admin/styles/'))return{style:{Codigo:'CAB'},rows:[],summary:{operationCount:0,metrics:{totalSam:'0'}}};
  if(path.startsWith('/api/daily-orders/')&&method==='DELETE'){const id=path.split('/').at(-1);removed.push(id);snapshot.orders=snapshot.orders.filter(o=>o.id!==id);return{id,dayId:'1',message:'Orden eliminada.'};}throw Error(path);
 });
 d.querySelector('[data-edit-order="2"]').click();d.getElementById('order-quantity').value='999';
 d.querySelector('[data-delete-order="2"] i').click();assert.match(d.querySelector('dialog').textContent,/#2.*200 prendas/);
 d.querySelector('[data-modal-close]').click();assert.equal(removed.length,0);assert.equal(d.getElementById('order-quantity').value,'999');assert.equal(d.querySelectorAll('[data-order-card]').length,2);
 d.querySelector('[data-delete-order="2"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&d.querySelectorAll('[data-order-card]').length===1);
 assert.deepEqual(removed,['2']);assert.equal(d.querySelector('[data-delete-order="2"]'),null);assert.ok(d.querySelector('[data-delete-order="1"]'));assert.match(d.getElementById('order-stats').textContent,/Órdenes activas1/);assert.equal(d.getElementById('order-save').textContent,'Crear orden');assert.equal(d.getElementById('order-style').disabled,false);assert.equal(d.getElementById('day').value,'1');assert.equal(styles.length,2);
 // Deleting the last order leaves a usable empty state and disables analysis.
 d.querySelector('[data-delete-order="1"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&snapshot.orders.length===0);
 assert.deepEqual(removed,['2','1']);assert.equal(d.querySelectorAll('[data-order-card]').length,0);assert.equal(d.getElementById('save-analysis').disabled,true);assert.equal(d.getElementById('order-fields').disabled,false);assert.match(d.getElementById('orders-list').textContent,/Todavía no tienes órdenes/);assert.deepEqual(errors,[]);
});

test('Un análisis guardado impide borrar la orden y conserva su edición e historial',async t=>{
 const{snapshot}=dailyFixture(),saved={id:'8',type:'BASE',state:'PARCIAL',createdAt:'2026-12-07'};let deletes=0;
 const{document:d,errors}=await page(t,'ordenes.html',async(path,method)=>{
  if(path==='/api/styles')return snapshot.styles;if(path==='/api/days')return[{...snapshot.day,orderCount:2}];if(path==='/api/days/1')return snapshot;if(path.endsWith('/analyses'))return[saved];
  if(path==='/api/admin/worker-loads/preview')return projection(snapshot);if(path==='/api/daily-orders/1'&&method==='DELETE'){deletes++;return Response.json({message:'La orden tiene análisis guardados. Desactívala desde Editar.'},{status:409});}throw Error(path);
 });
 d.querySelector('[data-delete-order="1"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.getElementById('modal-feedback').hidden);
 assert.equal(deletes,1);assert.match(d.getElementById('modal-feedback').textContent,/Desactívala/);assert.equal(d.querySelectorAll('[data-order-card]').length,2);assert.equal(snapshot.orders.length,2);d.querySelector('[data-modal-close]').click();d.getElementById('saved-history').open=true;await wait(()=>d.querySelector('#history a[href="/analisis.html?id=8"]'));assert.equal(d.querySelector('dialog'),null);assert.deepEqual(errors,[]);
});
test('El informe muestra sobrecarga más allá de 100 %, minutos negativos y otras órdenes al filtrar módulo',async t=>{
  const {snapshot,request}=dailyFixture();snapshot.orders[1].quantity='1400';snapshot.assignments.filter(a=>a.routeId.startsWith('2')).forEach(a=>a.units='1400');
  snapshot.orders.forEach(o=>o.moduleIds=['1','2']);snapshot.operations.filter(o=>o.operationId==='2').forEach(o=>o.areaId='2');snapshot.routes.filter(r=>r.styleOperationId.endsWith('2')).forEach(r=>r.moduleId='2');
  const result=dailyEngine.analyze(snapshot,request);
  const {document,window,errors}=await page(t,'analisis.html',async()=>({id:'8',createdAt:'2026-12-07',result}),'?id=8');
  assert.equal(document.querySelectorAll('.worker-card').length,1);assert.equal(document.querySelectorAll('#workers tbody tr').length,4);
  assert.match(document.getElementById('modules').textContent,/EFICIENCIA GLOBAL ESTIMADA/);assert.match(document.getElementById('modules').textContent,/No calculable/);
  assert.match(document.getElementById('workers').textContent,/Sobrecarga/);assert.match(document.getElementById('workers').textContent,/-545/);
  const line=document.querySelector('.load-graph line');assert.ok(Number(line.getAttribute('x1'))<1000);assert.match(document.querySelector('.load-graph').textContent,/100 %/);
  document.getElementById('module-filter').value='2';document.getElementById('module-filter').dispatchEvent(new window.Event('change'));
  assert.equal(document.querySelectorAll('#modules [data-module]').length,1);assert.equal(document.querySelectorAll('#workers tbody tr').length,4);assert.deepEqual(errors,[]);
});
test('La configuración captura una disponibilidad por persona y exige autorización explícita',async t=>{
  const {snapshot}=dailyFixture();let authorization;
  const {document,window,errors}=await page(t,'jornada.html',async(path,method,body)=>{
    if(method==='GET')return snapshot;authorization=body;return{saved:true};
  },'?id=1');
  assert.equal(document.querySelectorAll('[data-minutes]').length,1);assert.equal(document.getElementById('auth-approved').checked,false);
  document.getElementById('auth-worker').value='1';document.getElementById('auth-module').value='2';document.getElementById('auth-approved').checked=true;
  document.getElementById('authorization-form').dispatchEvent(new window.Event('submit',{cancelable:true}));
  await wait(()=>authorization&&document.getElementById('feedback').textContent==='Autorización guardada.');
  assert.deepEqual(authorization,[{workerId:'1',moduleId:'2',authorized:true}]);assert.deepEqual(errors,[]);
});
test('El formulario del catálogo conserva decimales y las habilidades adicionales comienzan sin marcarse naturales', async t => {
  const definitions = metadata(), records = Object.fromEntries(definitions.map(item => [item.key, []])); let written;
  records.operarios = [{ OperarioId: 1, NumeroEmpleado: '0001', Nombre: 'Persona', ApellidoPaterno: 'Prueba', ApellidoMaterno: null, ModuloId: null, Activo: true }];
  records.operaciones = [{ OperacionId: 1, Codigo: 'OP1', Nombre: 'Operación', SAMPorPieza: '0.2508', ModuloId: null, Activo: true }];
  const { document, window, errors } = await page(t, 'catalogos.html', async (path, method, body) => {
    if (path.endsWith('/meta')) return definitions;
    const entity = path.split('/').pop();
    if (method === 'POST') { written = body; records[entity].push(body.values); return { saved: true }; }
    return records[entity];
  }, '?entity=habilidades');
  assert.equal(document.getElementById('field-EsNatural').checked, false);
  document.getElementById('field-OperarioId').value = '1'; document.getElementById('field-OperacionId').value = '1'; document.getElementById('field-EficienciaActual').value = '80.123456';
  document.getElementById('catalog-form').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await wait(() => written && !document.getElementById('catalog-save').disabled);
  assert.equal(written.values.EsNatural, false); assert.equal(written.values.EficienciaActual, '80.123456'); assert.deepEqual(errors, []);
});
test('El redondeo ocurre en la presentación y conserva números mayores al límite de Number', async t => {
  const { window } = await page(t, 'ordenes.html', async () => []);
  assert.equal(window.SACOP.number('9007199254740993.123456'), '9,007,199,254,740,993.1235');
  assert.equal(window.SACOP.percent('89.852941176470588235294117647'), '89.8529 %');
});

test('El saldo se presenta en minutos y segundos sin confundir sobrecarga, cero o datos pendientes',async t=>{
  const{window}=await page(t,'ordenes.html',async()=>[]),format=window.SACOP.timeBalance;
  assert.equal(format({remainingMinutes:'92.24'}).value,'92 min 14 s');
  assert.equal(format({remainingMinutes:'13.999'}).value,'14 min 00 s');
  assert.equal(format({remainingMinutes:'0.0083333333333333333333333333333333333333',exact:{remainingMinutes:{numerator:'1',denominator:'120'}}}).value,'0 min 01 s');
  assert.equal(format({remainingMinutes:'-1.025'}).label,'Tiempo excedido');assert.equal(format({remainingMinutes:'-1.025'}).value,'1 min 02 s');
  assert.equal(format({remainingMinutes:'0'}).label,'Tiempo por asignar');assert.equal(format({remainingMinutes:'0'}).value,'0 min 00 s');
  assert.equal(format({remainingMinutes:null}).value,'Por definir');assert.equal(format({remainingMinutes:'Infinity'}).value,'Por definir');
});
