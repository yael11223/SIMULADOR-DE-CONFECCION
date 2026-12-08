const test=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
const app=require('../src/app'),catalogRepository=require('../src/repositories/catalog.repository'),adminRepository=require('../src/repositories/admin.repository'),{definition}=require('../src/config/catalogs'),{fixture}=require('./admin-fixtures.cjs'),{page,wait}=require('./browser-fixture.cjs');
const dailyService=require('../src/services/daily.service'),dailyEngine=require('../src/services/daily-engine'),{fixture:dailyFixture}=require('./daily-fixtures.cjs');
async function setup(t){
 const data=fixture(),writes=[],imports=new Map();
 t.mock.method(catalogRepository,'list',async entity=>structuredClone(data[entity]));
 t.mock.method(catalogRepository,'save',async(entity,values,key)=>{
  writes.push({entity,values,key});if(key){const row=data[entity].find(row=>Object.entries(key).every(([k,v])=>String(row[k])===String(v)));if(!row)return false;Object.assign(row,values);}
  else{const row={...values},schema=definition(entity);if(schema.keys.length===1&&!Object.hasOwn(row,schema.keys[0]))row[schema.keys[0]]=data[entity].reduce((max,r)=>Math.max(max,r[schema.keys[0]]),0)+1;data[entity].push(row);}return true;
 });
 t.mock.method(adminRepository,'transaction',async action=>action({memory:true}));
 t.mock.method(adminRepository,'styleSequences',async(_s,id,rows)=>{for(const row of rows)Object.assign(data['operaciones-estilo'].find(r=>r.EstiloOperacionId===row.EstiloOperacionId),{Secuencia:row.Secuencia});});
 t.mock.method(adminRepository,'orderList',async()=>[]);t.mock.method(adminRepository,'analyses',async()=>[]);
 t.mock.method(adminRepository,'importRecord',async hash=>imports.get(hash)||null);t.mock.method(adminRepository,'saveImport',async(_s,_kind,hash,summary)=>{imports.set(hash,{id:'1',summary:JSON.stringify(summary)});return{id:'1'};});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const handler=(url,method,body)=>fetch('http://127.0.0.1:'+server.address().port+url.pathname+url.search,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
 return{data,writes,handler,base:'http://127.0.0.1:'+server.address().port};
}
test('Órdenes abre la línea, muestra naturales y permite elegir una habilidad con carga global sin guardar automáticamente',async t=>{
 const{data,writes,handler}=await setup(t),{snapshot}=dailyFixture(),production=require('../src/services/production.service'),loads=require('../src/services/worker-load.service');let saved;
 snapshot.routes=[];snapshot.assignments=[];snapshot.availability=[];snapshot.skills[0].efficiency='42';snapshot.skills[1].natural=false;snapshot.workers.push({...snapshot.workers[0],id:'2',employeeNumber:'0002',fullName:'Operario alternativo'});snapshot.skills.push({workerId:'2',operationId:'2',efficiency:'80',natural:false,active:true});
 data.operarios.push({...data.operarios[0],OperarioId:2,NumeroEmpleado:'0002',Nombre:'Operario alternativo'});data.habilidades.push({OperarioId:2,OperacionId:2,EficienciaActual:'80',EsNatural:false,Activa:true});data['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true});
 t.mock.method(production,'styles',async()=>snapshot.styles);t.mock.method(dailyService,'days',async()=>[{...snapshot.day,orderCount:2}]);t.mock.method(dailyService,'day',async()=>structuredClone(snapshot));t.mock.method(loads,'save',async body=>{saved=body;return{id:'9'};});
 const value=await page(t,'ordenes.html',handler),d=value.document;assert.equal(d.querySelectorAll('[data-order-card]').length,2);assert.equal(d.getElementById('saved-history').open,false);assert.equal(value.requests.some(r=>r.path.endsWith('/save')),false);
 d.querySelector('[data-open-order="1"]').click();assert.equal(d.querySelectorAll('[data-plan-step]').length,2);assert.equal(d.querySelectorAll('[data-plan-step="11"] .assigned-person').length,1);assert.equal(d.querySelectorAll('[data-plan-step="12"] .assigned-person').length,0);
 d.querySelector('[data-show-candidates="12"]').click();assert.match(d.querySelector('.candidate-panel').textContent,/Operario alternativo/);assert.match(d.querySelector('.candidate-panel').textContent,/80 %/);assert.match(d.querySelector('.candidate-panel').textContent,/Libre 100 %/);
 d.querySelector('[data-pick-worker="2"]').click();await wait(()=>d.querySelector('[data-plan-step="12"] .assigned-person'));assert.match(d.querySelector('[data-plan-step="12"] .capacity-label').textContent,/43.75 %/);assert.equal(saved,undefined);assert.equal(data.habilidades.find(s=>s.OperarioId===2).EsNatural,false);assert.deepEqual(writes,[]);
 d.querySelector('[data-worker-chart="2"]').click();await wait(()=>d.querySelector('#order-worker-charts svg'));assert.equal(d.getElementById('workers-panel').hidden,false);assert.equal(d.querySelectorAll('#order-worker-charts [data-worker]').length,1);assert.equal(d.querySelectorAll('#order-worker-charts tbody tr').length,1);
 d.getElementById('save-analysis').click();await wait(()=>saved&&d.getElementById('save-status').textContent.includes('#9'));assert.equal(saved.confirmed,true);assert.equal(saved.input.operationsDraft[0].workers[0].workerId,'2');assert.equal(value.requests.filter(r=>r.path.endsWith('/save')).length,1);assert.deepEqual(value.errors,[]);
});
test('Crear una orden de 500 prendas en Línea 1 abre sus operaciones en la misma pantalla',async t=>{
 const{data,handler}=await setup(t),{snapshot}=dailyFixture(),production=require('../src/services/production.service');let created;snapshot.routes=[];snapshot.assignments=[];data['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true});t.mock.method(production,'styles',async()=>snapshot.styles);t.mock.method(dailyService,'days',async()=>[{...snapshot.day,orderCount:snapshot.orders.length}]);t.mock.method(dailyService,'day',async()=>structuredClone(snapshot));t.mock.method(dailyService,'saveOrder',async body=>{created=body;snapshot.orders.push({id:'3',styleId:body.styleId,quantity:body.quantity,moduleIds:body.moduleIds,active:true});return{id:'3'};});
 const value=await page(t,'ordenes.html',handler),d=value.document,w=value.window;d.getElementById('new-order').click();assert.equal(d.getElementById('order-editor').hidden,false);d.getElementById('order-style').value='1';d.getElementById('order-quantity').value='500';d.querySelector('[name="modules"][value="1"]').click();d.getElementById('order-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>d.querySelector('[data-order-card="3"]')&&!d.getElementById('order-workspace').hidden);assert.equal(created.quantity,'500');assert.deepEqual(created.moduleIds,['1']);assert.match(d.getElementById('workspace-title').textContent,/Orden #3/);assert.match(d.getElementById('workspace-description').textContent,/500 prendas/);assert.equal(d.querySelectorAll('[data-plan-step]').length,2);assert.equal(value.requests.filter(r=>r.path.endsWith('/save')).length,0);assert.deepEqual(value.errors,[]);
});
test('Cada línea muestra sus responsables y permite definirlos sin copiar actividades naturales de la otra',async t=>{
 const{data,handler}=await setup(t);data['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});data['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true});
 const skills=structuredClone(data.habilidades),line=await page(t,'linea.html',handler,'?id=2'),d=line.document,w=line.window;
 assert.match(d.getElementById('line-stats').textContent,/Con responsables0/);assert.match(d.getElementById('line-operations').textContent,/Operario por definir/);
 d.querySelector('[data-define-operation="1"]').click();await wait(()=>d.querySelector('[data-responsible="1"]'));assert.equal(d.querySelector('[data-responsible="1"]').checked,false);
 const pick=d.querySelector('[data-responsible="1"]');pick.checked=true;pick.dispatchEvent(new w.Event('change',{bubbles:true}));d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&data['operaciones-linea'].length===2);
 assert.match(d.getElementById('line-operations').textContent,/Persona Prueba/);assert.equal(data['operaciones-linea'][0].Activa,true);assert.deepEqual(data.habilidades,skills);
 d.getElementById('line-style').value='1';d.getElementById('line-style').dispatchEvent(new w.Event('change'));await wait(()=>d.querySelector('#line-operations tbody tr td')?.textContent==='1');
 assert.deepEqual(Array.from(d.querySelectorAll('#line-operations tbody tr'),tr=>tr.cells[0].textContent),['1','2']);
 d.querySelector('[data-define-operation="1"]').click();await wait(()=>d.querySelector('[data-responsible="1"]'));const clear=d.querySelector('[data-responsible="1"]');assert.equal(clear.checked,true);clear.checked=false;clear.dispatchEvent(new w.Event('change',{bubbles:true}));d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&!data['operaciones-linea'][1].Activa);
 assert.equal(data['operaciones-linea'][0].Activa,true);assert.equal(data['operarios-lineas'].filter(r=>r.Activa).length,2);assert.deepEqual(data.habilidades,skills);assert.deepEqual(line.errors,[]);
});
test('Carga por operario muestra gráficas solo con operaciones del estilo y recalcula minutos sin guardar trabajo',async t=>{
 const{data,writes,handler}=await setup(t),{snapshot}=dailyFixture();snapshot.routes=[];snapshot.assignments=[];snapshot.availability=[];snapshot.orders=snapshot.orders.slice(0,1);snapshot.operations=snapshot.operations.filter(op=>op.styleId==='1');snapshot.styles=snapshot.styles.slice(0,1);snapshot.skills[0].efficiency='42';snapshot.skills[1].natural=false;
 data['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true});data.operaciones.push({...data.operaciones[0],OperacionId:99,Nombre:'Fuera del estilo'});data.habilidades.push({...data.habilidades[0],OperacionId:99});
 t.mock.method(dailyService,'days',async()=>[{...snapshot.day,orderCount:1}]);t.mock.method(dailyService,'day',async()=>structuredClone(snapshot));
 const before=JSON.stringify({data,snapshot}),value=await page(t,'cargas-operarios.html',handler),d=value.document;
 assert.equal(d.querySelectorAll('[data-worker]').length,1);assert.equal(d.querySelectorAll('[data-worker] svg').length,1);assert.equal(d.querySelectorAll('[data-worker] tbody tr').length,1);assert.match(d.querySelector('[data-worker]').textContent,/Operación 1/);assert.doesNotMatch(d.querySelector('[data-worker]').textContent,/Fuera del estilo|Operación 2/);assert.match(d.getElementById('load-pending').textContent,/Operación 2/);
 const first=d.querySelector('[data-worker]').textContent;d.querySelector('[data-worker-minutes]').value='500';d.querySelector('[data-recalculate]').click();await wait(()=>value.requests.some(r=>r.path==='/api/admin/worker-loads/preview')&&d.querySelector('[data-worker]').textContent!==first);
 assert.equal(d.querySelector('[data-worker-minutes]').value,'500');assert.match(d.querySelector('[data-worker]').textContent,/solo en esta proyección/);assert.match(d.querySelector('[data-worker] .text-danger').textContent,/Sobrecarga/);assert.equal(JSON.stringify({data,snapshot}),before);assert.deepEqual(writes,[]);assert.deepEqual(value.errors,[]);
});
test('La línea abre el estilo activo y oculta las operaciones ajenas a su ruta',async t=>{
 const{data,handler}=await setup(t);data.operaciones.push({...data.operaciones[0],OperacionId:99,Codigo:'OTRA',Nombre:'No es de este estilo'});
 const value=await page(t,'linea.html',handler,'?id=1');assert.equal(value.document.getElementById('line-style').value,'1');assert.doesNotMatch(value.document.getElementById('line-operations').textContent,/No es de este estilo/);assert.equal(value.document.getElementById('worker-load-link').getAttribute('href'),'/ordenes.html');assert.deepEqual(value.errors,[]);
});
test('Registrar una operación la hace aparecer en habilidades y estilos usando el mismo ID',async t=>{
 const{data,writes,handler}=await setup(t),operations=await page(t,'operaciones.html',handler),{document:d,window:w}=operations;
 d.getElementById('new-record').click();d.getElementById('edit-Codigo').value='OP-3';d.getElementById('edit-Nombre').value='Operación nueva';d.getElementById('edit-Descripcion').value='Descripción nueva';d.getElementById('edit-SAMPorPieza').value='0.125';d.getElementById('edit-AreaId').value='1';
 d.getElementById('modal-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>data.operaciones.length===3&&!d.querySelector('dialog'));
 assert.equal(data.operaciones[2].OperacionId,3);assert.match(d.getElementById('admin-list').textContent,/Operación nueva/);
 const worker=await page(t,'operario.html',handler,'?id=1');assert.ok(worker.document.querySelector('[data-pick="3"]'));
 const control=worker.document.querySelector('[data-pick="3"]');control.checked=true;control.dispatchEvent(new worker.window.Event('change',{bubbles:true}));worker.document.getElementById('add-skills').click();
 assert.equal(worker.document.querySelector('[data-natural]').checked,false);assert.match(worker.document.querySelector('dialog').textContent,/SAM 0.125/);
 worker.document.querySelector('[data-eff]').value='85.25';worker.document.querySelector('[data-natural]').checked=true;worker.document.getElementById('modal-form').dispatchEvent(new worker.window.Event('submit',{cancelable:true}));
 await wait(()=>data.habilidades.some(h=>h.OperacionId===3)&&!worker.document.querySelector('dialog'));assert.equal(data.habilidades.find(h=>h.OperacionId===3).EficienciaActual,'85.25');
 const style=await page(t,'estilo-operaciones.html',handler,'?id=1');assert.ok(style.document.querySelector('[data-pick="3"]'));const pick=style.document.querySelector('[data-pick="3"]');pick.checked=true;pick.dispatchEvent(new style.window.Event('change',{bubbles:true}));style.document.getElementById('add-style-operations').click();
 const repeats=style.document.querySelector('[data-repeat="3"]');repeats.value='2';repeats.dispatchEvent(new style.window.Event('change',{bubbles:true}));style.document.getElementById('save-style').click();
 await wait(()=>data['operaciones-estilo'].length===3&&!style.document.getElementById('save-style').disabled);assert.match(style.document.getElementById('admin-stats').textContent,/0.9896/);assert.equal(data.operaciones.length,3);assert.equal(writes.filter(r=>r.entity==='operaciones').length,1);
 assert.deepEqual([...operations.errors,...worker.errors,...style.errors],[]);
});
test('Los filtros, paginación, modal de edición y menú contraíble conservan datos reales',async t=>{
 const{data,handler}=await setup(t);for(let id=3;id<=35;id++)data.operaciones.push({...data.operaciones[0],OperacionId:id,Codigo:'OP-'+id,Nombre:'Operación '+id});
 const{document:d,window:w,errors}=await page(t,'operaciones.html',handler);assert.equal(d.querySelectorAll('#admin-list tbody tr').length,15);
 d.querySelector('#admin-list [data-grid-page="1"]').click();assert.match(d.querySelector('#admin-list tbody').textContent,/OP-16/);
 d.getElementById('admin-search').value='OP-35';d.getElementById('admin-search').dispatchEvent(new w.Event('input'));assert.equal(d.querySelectorAll('#admin-list tbody tr').length,1);
 d.querySelector('[data-edit="35"]').click();assert.equal(d.getElementById('edit-Codigo').value,'OP-35');d.querySelector('[data-modal-close]').click();
 d.getElementById('nav-toggle').click();assert.equal(d.body.classList.contains('nav-collapsed'),true);assert.equal(d.querySelectorAll('.sidebar .nav-item').length,6);assert.deepEqual(errors,[]);
 const target=d.createElement('div');d.body.append(target);const options={columns:[{label:'Registro',render:r=>String(r)}],rows:Array.from({length:35},(_,i)=>i+1),caption:'Control',preservePage:true};w.SACOP.ui.grid(target,options);target.querySelector('[data-grid-page="1"]').click();w.SACOP.ui.grid(target,options);assert.match(target.querySelector('tbody').textContent,/16/);assert.equal(target.dataset.gridPage,'2');
});
test('La importación completa exige vista previa, confirmación y autorización individual de cambios',async t=>{
 const{data,handler}=await setup(t),{document:d,window:w,errors}=await page(t,'integracion.html',handler);
 const csv='Codigo,Nombre,SAM,Area\nOP-1,Nombre sobrescrito,0.5,1\nOP-3,Operación importada,0.1,2',bytes=Buffer.from(csv,'utf8');
 Object.defineProperty(d.getElementById('import-file'),'files',{value:[{name:'solo-memoria.csv',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}]});
 d.getElementById('inspect-file').click();await wait(()=>!d.getElementById('preview-import').disabled);d.getElementById('preview-import').click();await wait(()=>d.querySelector('[data-update]'));
 assert.equal(d.querySelector('[data-update]').checked,false);assert.equal(d.getElementById('commit-import').disabled,true);
 d.getElementById('import-confirmed').checked=true;d.getElementById('import-confirmed').dispatchEvent(new w.Event('change'));d.getElementById('commit-import').click();assert.ok(d.querySelector('dialog'));
 d.getElementById('modal-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>data.operaciones.length===3&&!d.querySelector('dialog'));
 assert.equal(data.operaciones[0].Nombre,'Operación uno');assert.equal(data.operaciones[2].Nombre,'Operación importada');assert.match(d.getElementById('import-result').textContent,/1 registros creados, 0 actualizados/);assert.deepEqual(errors,[]);
});
test('Inicio muestra indicadores SQL y permite llegar a todos los módulos administrativos',async t=>{
 const{handler}=await setup(t),{document:d,errors}=await page(t,'index.html',handler);assert.match(d.getElementById('home-stats').textContent,/2Operaciones activas/);assert.equal(d.querySelectorAll('.quick-link').length,3);assert.match(d.getElementById('recent-analyses').textContent,/Aún no hay análisis/);assert.deepEqual(errors,[]);
});
test('Dashboard y análisis por módulo consultan una captura conjunta sin volver a calcular fórmulas en frontend',async t=>{
 const{handler}=await setup(t),{snapshot,request}=dailyFixture(),result=dailyEngine.analyze(snapshot,request),entries=[{id:'8',dayId:'1',date:'2026-12-07',dayName:snapshot.day.name,type:'BASE',state:result.state,createdAt:'2026-12-07'}];
 t.mock.method(adminRepository,'analyses',async()=>entries);t.mock.method(dailyService,'days',async()=>[snapshot.day]);t.mock.method(dailyService,'day',async()=>snapshot);t.mock.method(dailyService,'stored',async()=>({id:'8',result}));
 const dashboard=await page(t,'dashboard.html',handler);assert.match(dashboard.document.getElementById('home-stats').textContent,/1,200Producción final estimada/);
 const report=await page(t,'produccion.html',handler,'?view=modulos');assert.equal(report.document.querySelectorAll('[data-module]').length,1);assert.match(report.document.getElementById('report-content').textContent,/EFICIENCIA GLOBAL ESTIMADA/);
 const support=await page(t,'produccion.html',handler,'?view=recomendaciones');assert.match(support.document.getElementById('report-content').textContent,/Administrar autorizaciones/);assert.deepEqual([...dashboard.errors,...report.errors,...support.errors],[]);
});
test('La pantalla de casos extraordinarios guarda una ausencia independiente conservando minutos reales',async t=>{
 const{handler}=await setup(t),{snapshot}=dailyFixture(),source=JSON.stringify(snapshot);let received;const entries=[];
 t.mock.method(adminRepository,'analyses',async()=>entries);t.mock.method(dailyService,'days',async()=>[snapshot.day]);t.mock.method(dailyService,'day',async()=>snapshot);
 t.mock.method(dailyService,'calculate',async payload=>{received=payload;const result=dailyEngine.analyze(snapshot,payload);entries.push({id:'9',dayId:'1',date:'2026-12-07',dayName:snapshot.day.name,type:'ESCENARIO',scenarioName:payload.scenario.name,state:result.state,createdAt:'2026-12-07'});return{id:'9',result};});
 const{document:d,window:w,errors}=await page(t,'produccion.html',handler,'?view=escenarios');assert.equal(d.getElementById('scenario-create').hidden,false);d.getElementById('scenario-name').value='Ausencia de prueba';d.querySelector('[data-absence="1"]').checked=true;d.getElementById('scenario-create-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 await wait(()=>received&&d.querySelector('#scenario-link a'));assert.deepEqual(received.scenario.absentWorkerIds,['1']);assert.equal(JSON.stringify(snapshot),source);assert.match(d.getElementById('report-content').textContent,/Ausencia de prueba/);assert.deepEqual(errors,[]);
});
test('La ruta permite seleccionar estilo sin ID y conserva cambios si se cancela cambiar de estilo',async t=>{
 const{data,handler}=await setup(t);data.estilos.push({EstiloId:2,Codigo:'OTRO',Nombre:'Otro estilo',Descripcion:null,Activo:true});data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OP-3',Nombre:'Tercera operación'});
 const{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler);
 assert.equal(d.getElementById('save-style').disabled,true);assert.equal(d.getElementById('style-select').options.length,3);assert.ok(!requests.some(r=>r.path.includes('/styles/null/')));
 d.getElementById('style-select').value='1';d.getElementById('style-select').dispatchEvent(new w.Event('change'));await wait(()=>!d.getElementById('save-style').disabled);
 assert.match(w.location.search,/id=1/);const pick=d.querySelector('[data-pick="3"]');pick.checked=true;pick.dispatchEvent(new w.Event('change',{bubbles:true}));d.getElementById('add-style-operations').click();
 d.getElementById('style-select').value='2';d.getElementById('style-select').dispatchEvent(new w.Event('change'));assert.ok(d.querySelector('dialog'));assert.equal(d.getElementById('style-select').value,'1');d.querySelector('[data-modal-close]').click();assert.ok(d.querySelector('[data-repeat="3"]'));
 d.getElementById('save-style').click();await wait(()=>data['operaciones-estilo'].length===3&&!d.getElementById('save-style').disabled);assert.equal(data['operaciones-estilo'].at(-1).EstiloId,1);assert.deepEqual(errors,[]);
});

test('El único estilo activo abre sus casillas sin ID y permite buscar y guardar nombres con espacios del Excel',async t=>{
 const{data,handler}=await setup(t);data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OP-3',Nombre:'CERRAR   MANTA\u00a0DE BOLSA DELANTERA'});
 const{document:d,window:w,errors}=await page(t,'estilo-operaciones.html',handler);
 assert.equal(d.getElementById('style-select').value,'1');assert.equal(d.getElementById('add-style-operations').disabled,false);assert.match(w.location.search,/id=1/);
 d.getElementById('operation-search').value='  cerrar manta de bolsa delantera  ';d.getElementById('operation-search').dispatchEvent(new w.Event('input'));
 const control=d.querySelector('[data-pick="3"]');assert.ok(control);assert.equal(control.disabled,false);control.click();d.getElementById('add-style-operations').click();
 assert.match(d.getElementById('feedback').textContent,/Pulsa Guardar ruta del estilo/);assert.ok(d.querySelector('[data-repeat="3"]'));
 d.getElementById('save-style').click();await wait(()=>data['operaciones-estilo'].length===3&&!d.getElementById('save-style').disabled);
 assert.equal(data['operaciones-estilo'].at(-1).OperacionId,3);assert.equal(data['operaciones-estilo'].at(-1).EjecucionesPorPrenda,1);assert.deepEqual(errors,[]);
});

test('Volver a una ruta sin cambios carga las operaciones añadidas externamente y conserva las ediciones pendientes',async t=>{
 const{data,handler}=await setup(t);data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OP-3',Nombre:'Tercera operación'});
 const{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler,'?id=1');
 data['operaciones-estilo'].push({EstiloOperacionId:3,EstiloId:1,OperacionId:3,Secuencia:3,EjecucionesPorPrenda:1,Activo:true});
 d.dispatchEvent(new w.Event('visibilitychange'));await wait(()=>d.querySelector('[data-repeat="3"]'));
 const repeat=d.querySelector('[data-repeat="3"]');repeat.value='2';repeat.dispatchEvent(new w.Event('change',{bubbles:true}));const reads=requests.length;
 d.dispatchEvent(new w.Event('visibilitychange'));await wait(()=>requests.length>reads);await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal(d.querySelector('[data-repeat="3"]').value,'2');assert.equal(data['operaciones-estilo'].at(-1).EjecucionesPorPrenda,1);assert.match(d.getElementById('draft-state').textContent,/Cambios pendientes/);assert.deepEqual(errors,[]);
});
test('El catálogo permite elegir un estilo y añadir la operación conservando el resto de su ruta',async t=>{
 const{data,handler}=await setup(t);data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OP-3',Nombre:'Tercera operación'});
 const{document:d,window:w,errors}=await page(t,'operaciones.html',handler);d.querySelector('[data-assign-style="3"]').click();assert.equal(d.getElementById('modal-submit').disabled,true);
 d.getElementById('assignment-style').value='1';d.getElementById('assignment-style').dispatchEvent(new w.Event('change'));await wait(()=>!d.getElementById('modal-submit').disabled);assert.equal(d.getElementById('assignment-sequence').value,'3');
 d.getElementById('assignment-repeats').value='2';d.getElementById('modal-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>data['operaciones-estilo'].length===3&&!d.querySelector('dialog'));
 assert.equal(data.operaciones.length,3);assert.deepEqual(data['operaciones-estilo'].map(r=>r.OperacionId),[1,2,3]);assert.equal(data['operaciones-estilo'][2].EjecucionesPorPrenda,2);assert.deepEqual(errors,[]);
});
test('Añadir desde catálogo impide duplicados y reactiva una relación desactivada con el mismo ID',async t=>{
 const{data,handler,writes}=await setup(t),{document:d,window:w,errors}=await page(t,'operaciones.html',handler);
 d.querySelector('[data-assign-style="1"]').click();d.getElementById('assignment-style').value='1';d.getElementById('assignment-style').dispatchEvent(new w.Event('change'));await wait(()=>/ya pertenece/.test(d.getElementById('assignment-note').textContent));assert.equal(d.getElementById('modal-submit').disabled,true);d.querySelector('[data-modal-close]').click();
 data['operaciones-estilo'][0].Activo=false;d.querySelector('[data-assign-style="1"]').click();d.getElementById('assignment-style').value='1';d.getElementById('assignment-style').dispatchEvent(new w.Event('change'));await wait(()=>!d.getElementById('modal-submit').disabled);assert.match(d.getElementById('modal-submit').textContent,/Reactivar/);
 d.getElementById('modal-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>data['operaciones-estilo'][0].Activo&&!d.querySelector('dialog'));assert.equal(data['operaciones-estilo'].length,2);assert.equal(data['operaciones-estilo'][0].EstiloOperacionId,1);assert.deepEqual(writes[0].key,{EstiloOperacionId:1});assert.deepEqual(errors,[]);
});
test('Sin estilos, la ruta guía a registrar uno y mantiene deshabilitado el guardado',async t=>{
 const{data,handler}=await setup(t);data.estilos=[];data['operaciones-estilo']=[];
 const{document:d,errors,requests}=await page(t,'estilo-operaciones.html',handler);assert.equal(d.getElementById('style-select').disabled,true);assert.equal(d.getElementById('save-style').disabled,true);assert.equal(d.getElementById('add-style-operations').disabled,true);
 assert.match(d.getElementById('style-select-note').textContent,/no hay estilos/);assert.ok(d.querySelector('a[href="/estilos.html"]'));assert.ok(!requests.some(r=>r.path.startsWith('/api/admin/styles/')));assert.deepEqual(errors,[]);
});
test('Los clics reales en casillas y controles no se confunden con la paginación ni se pierden al enfocar',async t=>{
 const{data,handler}=await setup(t);for(let id=3;id<=35;id++)data.operaciones.push({...data.operaciones[0],OperacionId:id,Codigo:'OP-'+id,Nombre:'Operación '+id});
 const{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler,'?id=1');
 const first=d.querySelector('[data-pick="3"]');first.click();assert.equal(first.checked,true);assert.match(d.getElementById('selected-count').textContent,/1 seleccionadas/);assert.equal(d.getElementById('operation-picker').dataset.gridPage,'1');
 const reads=requests.length;w.dispatchEvent(new w.Event('focus'));await new Promise(resolve=>setTimeout(resolve,20));assert.equal(requests.length,reads);assert.equal(d.querySelector('[data-pick="3"]').checked,true);
 d.dispatchEvent(new w.Event('visibilitychange'));await wait(()=>requests.length>reads);await new Promise(resolve=>setTimeout(resolve,20));assert.equal(d.querySelector('[data-pick="3"]').checked,true);assert.match(d.getElementById('selected-count').textContent,/1 seleccionadas/);
 d.querySelector('#operation-picker button[data-grid-page="1"]').click();const second=d.querySelector('[data-pick]');second.click();assert.equal(second.checked,true);assert.match(d.getElementById('selected-count').textContent,/2 seleccionadas/);assert.equal(d.getElementById('operation-picker').dataset.gridPage,'2');
 d.getElementById('add-style-operations').click();const repeat=d.querySelector('[data-repeat="3"]');repeat.click();assert.equal(d.querySelector('[data-repeat="3"]'),repeat);repeat.value='2';repeat.dispatchEvent(new w.Event('change',{bubbles:true}));d.getElementById('save-style').click();await wait(()=>data['operaciones-estilo'].length===4&&!d.getElementById('save-style').disabled);assert.deepEqual(errors,[]);
});
test('Dos módulos generales se muestran separados de las áreas y sirven a operarios de cualquier área',async t=>{
 const{data,handler}=await setup(t);data.modulos.forEach((m,i)=>{m.AreaId=null;m.Nombre='Módulo '+(i+1);});
 const modules=await page(t,'areas-modulos.html',handler);assert.equal(modules.document.querySelectorAll('#admin-list tbody tr').length,2);assert.match(modules.document.getElementById('admin-list').textContent,/Todos los módulos/);
 const workers=await page(t,'operarios.html',handler);workers.document.getElementById('new-record').click();assert.equal(workers.document.getElementById('edit-AreaId'),null);assert.equal(workers.document.getElementById('edit-ModuloId'),null);assert.match(workers.document.querySelector('dialog').textContent,/Asignar líneas/);assert.deepEqual([...modules.errors,...workers.errors],[]);
});

test('Asignar operaciones a un módulo conserva casillas entre páginas y búsquedas y guarda solo su clasificación',async t=>{
 const{data,handler}=await setup(t);for(let id=3;id<=35;id++)data.operaciones.push({...data.operaciones[0],OperacionId:id,Codigo:'OP-'+id,Nombre:'Operación '+id,AreaId:null});
 const before=structuredClone(data),{document:d,window:w,errors}=await page(t,'areas-modulos.html',handler);
 d.querySelector('[data-area-operations="1"]').click();await wait(()=>d.querySelector('[data-structure-pick="3"]'));
 d.querySelector('[data-structure-pick="3"]').click();d.querySelector('#structure-list button[data-grid-page="1"]').click();d.querySelector('[data-structure-pick="20"]').click();
 const search=d.getElementById('structure-search');search.value='OP-35';search.dispatchEvent(new w.Event('input'));d.querySelector('[data-structure-pick="35"]').click();assert.equal(d.getElementById('structure-count').textContent,'4 seleccionados');
 d.querySelector('[data-modal-close]').click();assert.equal(data.operaciones.find(op=>op.OperacionId===3).AreaId,null);
 d.querySelector('[data-area-operations="1"]').click();await wait(()=>d.querySelector('[data-structure-pick="3"]'));d.querySelector('[data-structure-pick="3"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&data.operaciones.find(op=>op.OperacionId===3).AreaId===1);
 assert.equal(data.operaciones[1].AreaId,2);assert.equal(data.operaciones[2].SAMPorPieza,before.operaciones[2].SAMPorPieza);assert.deepEqual(data.habilidades,before.habilidades);assert.deepEqual(data['operaciones-estilo'],before['operaciones-estilo']);assert.deepEqual(errors,[]);
});

test('Lista, perfil y líneas permiten compartir el mismo operario entre ambas líneas y retirar solo una',async t=>{
 const{data,handler}=await setup(t),list=await page(t,'operarios.html',handler),d=list.document,w=list.window;
 d.querySelector('[data-worker-lines="1"]').click();await wait(()=>d.querySelector('[data-structure-pick="2"]'));d.querySelector('[data-structure-pick="2"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&data['operarios-lineas'].filter(r=>r.Activa).length===2);
 assert.equal(data.operarios.length,1);assert.equal(data.operarios[0].ModuloId,null);assert.equal(data.habilidades.length,1);
 for(const id of ['1','2']){d.getElementById('module-filter').value=id;d.getElementById('module-filter').dispatchEvent(new w.Event('change'));assert.equal(d.querySelectorAll('#admin-list tbody tr').length,1);}
 const profile=await page(t,'operario.html',handler,'?id=1'),pd=profile.document;assert.match(pd.getElementById('profile').textContent,/Delantero 1, Ensamble 1/);
 pd.getElementById('assign-worker-lines').click();await wait(()=>pd.querySelector('[data-structure-pick="1"]'));pd.querySelector('[data-structure-pick="1"]').click();pd.getElementById('modal-submit').click();await wait(()=>!pd.querySelector('dialog')&&data.operarios[0].ModuloId===2);assert.deepEqual(data['operarios-lineas'].filter(r=>r.Activa).map(r=>r.ModuloId),[2]);
 const lines=await page(t,'areas-modulos.html',handler),ld=lines.document;ld.querySelector('[data-line-workers="1"]').click();await wait(()=>ld.querySelector('[data-structure-pick="1"]'));ld.querySelector('[data-structure-pick="1"]').click();ld.getElementById('modal-submit').click();await wait(()=>!ld.querySelector('dialog')&&data['operarios-lineas'].filter(r=>r.Activa).length===2);
 assert.equal(data.operarios.length,1);assert.equal(data['operarios-lineas'].length,2);assert.equal(data.habilidades.length,1);assert.deepEqual([...list.errors,...profile.errors,...lines.errors],[]);
});

test('La ventana de asignación conserva la selección si otro usuario cambia la configuración',async t=>{
 const{data,handler}=await setup(t),{document:d,errors}=await page(t,'areas-modulos.html',handler);
 d.querySelector('[data-area-operations="1"]').click();await wait(()=>d.querySelector('[data-structure-pick="2"]'));d.querySelector('[data-structure-pick="2"]').click();data.operaciones[0].AreaId=2;
 d.getElementById('modal-submit').click();await wait(()=>!d.getElementById('modal-feedback').hidden);assert.match(d.getElementById('modal-feedback').textContent,/configuración cambió/);assert.equal(d.querySelector('[data-structure-pick="2"]').checked,true);assert.equal(data.operaciones[1].AreaId,2);assert.deepEqual(errors,[]);
});

test('Eliminar un operario exige confirmar y retira solo ese perfil y sus habilidades',async t=>{
 const{data,handler}=await setup(t),removed=[];
 data.operarios.push({...data.operarios[0],OperarioId:2,NumeroEmpleado:'0002',Nombre:'Otra persona'});
 data.habilidades.push({...data.habilidades[0],OperarioId:2});
 t.mock.method(adminRepository,'removeWorker',async(scope,id)=>{
  assert.ok(scope.memory);removed.push(id);data.operarios=data.operarios.filter(row=>String(row.OperarioId)!==id);data.habilidades=data.habilidades.filter(row=>String(row.OperarioId)!==id);return{changed:1,used:0};
 });
 const{document:d,window:w,errors}=await page(t,'operarios.html',handler);
 d.querySelector('[data-delete-worker="1"] i').click();assert.match(d.querySelector('dialog').textContent,/Persona Prueba.*0001/);
 d.querySelector('[data-modal-close]').click();assert.equal(removed.length,0);assert.equal(data.operarios.length,2);
 d.querySelector('[data-delete-worker="1"]').click();d.getElementById('modal-submit').click();
 await wait(()=>!d.querySelector('dialog')&&data.operarios.length===1);
 assert.deepEqual(removed,['1']);assert.equal(data.operarios[0].OperarioId,2);assert.deepEqual(data.habilidades.map(h=>h.OperarioId),[2]);assert.equal(data.operaciones.length,2);
 assert.equal(d.querySelector('[data-delete-worker="1"]'),null);assert.ok(d.querySelector('[data-delete-worker="2"]'));assert.match(d.getElementById('feedback').textContent,/Operario eliminado/);assert.deepEqual(errors,[]);
});

test('Un trabajador con historial conserva sus datos, muestra el motivo y se puede desactivar',async t=>{
 const{data,handler}=await setup(t);t.mock.method(adminRepository,'removeWorker',async()=>({changed:0,used:1}));
 const list=await page(t,'operarios.html',handler),d=list.document;
 d.querySelector('[data-delete-worker="1"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.getElementById('modal-feedback').hidden);
 assert.match(d.getElementById('modal-feedback').textContent,/Desactívalo/);assert.equal(data.operarios.length,1);assert.equal(data.habilidades.length,1);assert.equal(data.operarios[0].Activo,true);
 d.querySelector('[data-modal-close]').click();d.querySelector('[data-toggle="1"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&!data.operarios[0].Activo);
 const profile=await page(t,'operario.html',handler,'?id=1');profile.document.getElementById('delete-worker').click();assert.match(profile.document.querySelector('dialog').textContent,/Persona Prueba/);
 profile.document.getElementById('modal-submit').click();await wait(()=>!profile.document.getElementById('modal-feedback').hidden);
 assert.match(profile.document.getElementById('modal-feedback').textContent,/Desactívalo/);assert.equal(data.habilidades.length,1);assert.deepEqual([...list.errors,...profile.errors],[]);
});

test('La ruta de borrado conserva validación, control de origen y errores sin detalles sensibles',async t=>{
 const{base}=await setup(t),calls=[];
 t.mock.method(adminRepository,'removeWorker',async(_scope,id)=>{calls.push(id);if(id==='2')return{changed:0,used:0};if(id==='3')throw Error('Password=privado; Server=secreto');return{changed:0,used:1};});
 const remove=(id,headers={'Content-Type':'application/json'},body='{}')=>fetch(base+'/api/admin/workers/'+id,{method:'DELETE',headers,body});
 assert.equal((await remove('1',{},undefined)).status,415);
 assert.equal((await remove('1',{'Content-Type':'application/json',Origin:'http://ajeno.example'})).status,403);
 assert.equal((await remove('invalido')).status,422);assert.deepEqual(calls,[]);
 assert.equal((await remove('1')).status,409);assert.equal((await remove('2')).status,404);
 const failure=await remove('3'),text=await failure.text();assert.equal(failure.status,503);assert.ok(!/privado|secreto/.test(text));
});
