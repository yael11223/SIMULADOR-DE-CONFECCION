const test=require('node:test'),assert=require('node:assert/strict'),{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs'),service=require('../src/services/admin.service');
function setup(t){
 const f=fixture(t);f.data.operaciones.push({...f.data.operaciones[0],OperacionId:3,Codigo:'OP-3',Nombre:'Operación disponible'});
 const context={user:{id:'1',name:'Ingeniería',role:'ingenieria',roleName:'Ingeniería'},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 f.open=()=>page(t,'estilo-operaciones.html',async(url,method,body)=>{
  if(url.pathname==='/api/admin/data')return service.data();if(url.pathname==='/api/catalogs/meta')return require('../src/config/catalogs').metadata();
  if(url.pathname==='/api/admin/styles/1/operations'){if(method==='PUT'){if(f.failNextSave){f.failNextSave=false;return Response.json({message:'No se pudo guardar la ruta.'},{status:503});}return service.saveStyle('1',body);}return service.style('1');}throw Error('Petición inesperada: '+url.pathname);
 },'?id=1',context);return f;
}
async function save(p){p.document.getElementById('save-style').click();await wait(()=>p.document.getElementById('draft-state').textContent==='Ruta guardada'&&!p.document.getElementById('save-style').disabled);}
function repeat(p,id,value){const input=p.document.querySelector('[data-repeat="'+id+'"]');input.value=String(value);input.dispatchEvent(new p.window.Event('change',{bubbles:true}));}
function add(p,id){p.document.querySelector('[data-pick="'+id+'"]').click();p.document.getElementById('add-style-operations').click();}

test('Desmarcar quita inmediatamente de la ruta pendiente y guardar mantiene el retiro tras volver a abrir',async t=>{
 const f=setup(t),p=await f.open();p.document.querySelector('[data-step-active="1"]').click();
 assert.equal(p.document.querySelector('[data-step-active="1"]'),null);assert.ok(p.document.querySelector('[data-pick="1"]'));assert.equal(f.data['operaciones-estilo'][0].Activo,true);assert.equal(p.document.querySelector('#admin-stats .stat-card strong').textContent,'1');assert.match(p.document.getElementById('feedback').textContent,/Guardar ruta del estilo/);
 await save(p);assert.equal(f.data['operaciones-estilo'][0].Activo,false);assert.equal(f.data.operaciones[0].Activo,true);assert.equal(p.document.querySelector('[data-step-active="1"]'),null);assert.ok(p.document.querySelector('[data-pick="1"]'));const body=p.requests.find(row=>row.method==='PUT').body;assert.deepEqual(body.removedOperationIds,[1]);assert.deepEqual(body.operations.map(row=>row.OperacionId),[2]);
 const reopened=await f.open();assert.equal(reopened.document.querySelector('[data-step-active="1"]'),null);assert.ok(reopened.document.querySelector('[data-pick="1"]'));assert.deepEqual([...p.errors,...reopened.errors],[]);
});

test('Quitar y volver a añadir antes de guardar conserva repeticiones, evita duplicados y permite reordenar',async t=>{
 const f=setup(t),p=await f.open();repeat(p,1,5);repeat(p,2,4);p.document.querySelector('[data-remove-style-operation="1"]').click();add(p,1);assert.equal(p.document.querySelector('[data-repeat="1"]').value,'5');assert.equal(p.document.querySelector('[data-repeat="2"]').value,'4');assert.equal(p.document.querySelectorAll('[data-repeat="1"]').length,1);
 p.document.querySelector('[data-move="1"][data-direction="-1"]').click();await save(p);assert.equal(f.data['operaciones-estilo'].length,2);assert.equal(f.data['operaciones-estilo'][0].EstiloOperacionId,1);assert.equal(f.data['operaciones-estilo'][0].Activo,true);assert.equal(f.data['operaciones-estilo'][0].EjecucionesPorPrenda,5);assert.deepEqual(p.requests.find(row=>row.method==='PUT').body.removedOperationIds,[]);assert.deepEqual(p.errors,[]);
});

test('Las relaciones antiguas inactivas aparecen disponibles y se reactivan usando el mismo ID',async t=>{
 const f=setup(t);f.data['operaciones-estilo'][0].Activo=false;const p=await f.open();assert.equal(p.document.querySelector('[data-step-active="1"]'),null);assert.ok(p.document.querySelector('[data-pick="1"]'));add(p,1);await save(p);
 assert.equal(f.data['operaciones-estilo'].length,2);assert.equal(f.data['operaciones-estilo'][0].EstiloOperacionId,1);assert.equal(f.data['operaciones-estilo'][0].Activo,true);assert.equal(f.data['operaciones-estilo'][0].EjecucionesPorPrenda,2);assert.deepEqual(p.errors,[]);
});

test('Quitar una operación recién añadida no crea una relación inactiva y se puede guardar una ruta vacía',async t=>{
 const f=setup(t),p=await f.open();add(p,3);p.document.querySelector('[data-remove-style-operation="3"]').click();await save(p);assert.equal(f.data['operaciones-estilo'].length,2);assert.ok(!f.data['operaciones-estilo'].some(row=>row.OperacionId===3));
 p.document.querySelector('[data-remove-style-operation="1"]').click();p.document.querySelector('[data-remove-style-operation="2"]').click();assert.equal(p.document.querySelectorAll('[data-step-active]').length,0);await save(p);assert.ok(f.data['operaciones-estilo'].every(row=>!row.Activo));assert.equal(p.document.querySelectorAll('[data-step-active]').length,0);assert.ok(p.document.querySelector('[data-pick="1"]'));assert.deepEqual(p.errors,[]);
});

test('Un error al guardar conserva el retiro pendiente y permite reintentarlo',async t=>{
 const f=setup(t),p=await f.open();p.document.querySelector('[data-remove-style-operation="1"]').click();f.failNextSave=true;p.document.getElementById('save-style').click();await wait(()=>p.document.getElementById('feedback').textContent.includes('No se pudo guardar'));
 assert.equal(f.data['operaciones-estilo'][0].Activo,true);assert.equal(p.document.querySelector('[data-step-active="1"]'),null);assert.equal(p.document.getElementById('save-style').disabled,false);await save(p);assert.equal(f.data['operaciones-estilo'][0].Activo,false);assert.deepEqual(p.requests.filter(row=>row.method==='PUT').map(row=>row.body.removedOperationIds),[[1],[1]]);assert.deepEqual(p.errors,[]);
});

test('Actualizar el catálogo desde otra pestaña conserva los retiros pendientes',async t=>{
 const f=setup(t),p=await f.open();p.document.querySelector('[data-remove-style-operation="1"]').click();await service.renameOperation('2',{name:'Nombre actualizado',previousName:f.data.operaciones[1].Nombre},{role:'ingenieria'});p.window.dispatchEvent(new p.window.Event('sacop-data-changed'));await wait(()=>p.document.querySelector('[data-rename-operation="2"]').textContent.includes('Nombre actualizado'));
 assert.equal(p.document.querySelector('[data-step-active="1"]'),null);assert.ok(p.document.querySelector('[data-pick="1"]'));await save(p);assert.equal(f.data['operaciones-estilo'][0].Activo,false);assert.deepEqual(p.errors,[]);
});

test('Quitar desde una página posterior conserva la paginación y elimina únicamente esa operación',async t=>{
 const f=setup(t);for(let id=4;id<=21;id++){f.data.operaciones.push({...f.data.operaciones[0],OperacionId:id,Codigo:'OP-'+id,Nombre:'Operación '+id});f.data['operaciones-estilo'].push({EstiloOperacionId:id,EstiloId:1,OperacionId:id,Secuencia:id,EjecucionesPorPrenda:1,Activo:true});}
 const p=await f.open();p.document.querySelector('#style-rows [data-grid-page="1"]').click();p.document.querySelector('[data-remove-style-operation="20"]').click();assert.equal(p.document.getElementById('style-rows').dataset.gridPage,'2');assert.equal(p.document.querySelector('[data-remove-style-operation="20"]'),null);assert.ok(p.document.querySelector('[data-remove-style-operation="21"]'));await save(p);assert.equal(f.data['operaciones-estilo'].find(row=>row.OperacionId===20).Activo,false);assert.ok(f.data['operaciones-estilo'].find(row=>row.OperacionId===21).Activo);assert.deepEqual(p.errors,[]);
});
