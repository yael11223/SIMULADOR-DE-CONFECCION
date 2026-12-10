const test=require('node:test'),assert=require('node:assert/strict'),{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs'),service=require('../src/services/admin.service');
async function setup(t){
 const f=fixture(t);for(let id=3;id<=165;id++){f.data.operaciones.push({...f.data.operaciones[0],OperacionId:id,Codigo:'OP-'+id,Nombre:'Operación '+id});if(id<=85)f.data['operaciones-estilo'].push({EstiloOperacionId:id,EstiloId:1,OperacionId:id,Secuencia:id,EjecucionesPorPrenda:1,Activo:true});}
 const context={user:{id:'1',name:'Ingeniería',role:'ingenieria',roleName:'Ingeniería'},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 const p=await page(t,'estilo-operaciones.html',async(url,method,body)=>{
  if(url.pathname==='/api/admin/data')return service.data();if(url.pathname==='/api/catalogs/meta')return require('../src/config/catalogs').metadata();if(url.pathname==='/api/admin/styles/1/operations')return method==='PUT'?service.saveStyle('1',body):service.style('1');throw Error('Petición inesperada: '+url.pathname);
 },'?id=1',context);return{...f,...p};
}
const size=(p,id,value)=>{const select=p.document.querySelector('#'+id+' [data-grid-size]');select.value=String(value);select.dispatchEvent(new p.window.Event('change',{bubbles:true}));return select;};
const shown=(p,id)=>p.document.querySelectorAll('#'+id+' tbody tr').length;

test('El selector permanece en el DOM al elegir 60 y la tabla conserva cantidad y página al mover operaciones',async t=>{
 const p=await setup(t),select=size(p,'style-rows',60);assert.equal(p.document.querySelector('#style-rows [data-grid-size]'),select);assert.equal(shown(p,'style-rows'),60);
 p.document.querySelector('[data-move="30"][data-direction="1"]').click();assert.equal(p.document.querySelector('#style-rows [data-grid-size]'),select);assert.equal(select.value,'60');assert.equal(shown(p,'style-rows'),60);assert.equal(p.document.querySelector('[data-sequence="30"]').value,'31');
 p.document.querySelector('#style-rows [data-grid-page="1"]').click();assert.equal(p.document.getElementById('style-rows').dataset.gridPage,'2');p.document.querySelector('[data-move="70"][data-direction="1"]').click();assert.equal(select.value,'60');assert.equal(p.document.getElementById('style-rows').dataset.gridPage,'2');assert.equal(shown(p,'style-rows'),25);assert.equal(p.requests.some(row=>row.method==='PUT'),false);assert.deepEqual(p.errors,[]);
});

test('Buscar reinicia la página conservando 60 registros y guardar la ruta conserva la cantidad elegida',async t=>{
 const p=await setup(t);size(p,'style-rows',60);p.document.querySelector('#style-rows [data-grid-page="1"]').click();const input=p.document.getElementById('style-search');input.value='Operación 7';input.dispatchEvent(new p.window.Event('input'));assert.equal(p.document.getElementById('style-rows').dataset.gridPage,'1');assert.equal(p.document.querySelector('#style-rows [data-grid-size]').value,'60');
 input.value='';input.dispatchEvent(new p.window.Event('input'));assert.equal(shown(p,'style-rows'),60);p.document.querySelector('[data-move="10"][data-direction="1"]').click();p.document.getElementById('save-style').click();await wait(()=>p.document.getElementById('draft-state').textContent==='Ruta guardada'&&!p.document.getElementById('save-style').disabled);assert.equal(p.document.querySelector('#style-rows [data-grid-size]').value,'60');assert.equal(shown(p,'style-rows'),60);assert.deepEqual(p.errors,[]);
});

test('Una actualización externa conserva el mismo selector, la página y el borrador de la secuencia',async t=>{
 const p=await setup(t),select=size(p,'style-rows',60);p.document.querySelector('#style-rows [data-grid-page="1"]').click();const repeat=p.document.querySelector('[data-repeat="70"]');repeat.value='4';repeat.dispatchEvent(new p.window.Event('change',{bubbles:true}));select.focus();
 p.window.dispatchEvent(new p.window.Event('sacop-data-changed'));await wait(()=>p.requests.filter(row=>row.path==='/api/admin/data').length===2);await new Promise(resolve=>setTimeout(resolve,20));assert.equal(p.document.querySelector('#style-rows [data-grid-size]'),select);assert.equal(p.document.activeElement,select);assert.equal(select.value,'60');assert.equal(p.document.getElementById('style-rows').dataset.gridPage,'2');assert.equal(p.document.querySelector('[data-repeat="70"]').value,'4');assert.deepEqual(p.errors,[]);
});

test('Cada tabla conserva su propia cantidad y un contenedor nuevo recupera la preferencia guardada',async t=>{
 const p=await setup(t);size(p,'style-rows',60);size(p,'operation-picker',30);p.document.querySelector('[data-move="5"][data-direction="1"]').click();assert.equal(p.document.querySelector('#style-rows [data-grid-size]').value,'60');assert.equal(p.document.querySelector('#operation-picker [data-grid-size]').value,'30');
 const grid=p.window.SACOP.ui.grid,options={columns:[{label:'Registro',render:row=>String(row)}],rows:Array.from({length:90},(_,i)=>i+1),caption:'Preferencia'};
 let target=p.document.createElement('div');target.id='preference-check';p.document.body.append(target);grid(target,options);size(p,'preference-check',60);target.remove();target=p.document.createElement('div');target.id='preference-check';p.document.body.append(target);grid(target,options);assert.equal(target.querySelector('[data-grid-size]').value,'60');assert.equal(target.querySelectorAll('tbody tr').length,60);assert.deepEqual(p.errors,[]);
});

test('Elegir tamaño sigue funcionando cuando el navegador no permite guardar preferencias',async t=>{
 const p=await setup(t),storage=Object.getPrototypeOf(p.window.localStorage);t.mock.method(storage,'getItem',()=>{throw Error('Sin almacenamiento');});t.mock.method(storage,'setItem',()=>{throw Error('Sin almacenamiento');});
 size(p,'style-rows',60);p.document.querySelector('[data-move="5"][data-direction="1"]').click();assert.equal(p.document.querySelector('#style-rows [data-grid-size]').value,'60');assert.equal(shown(p,'style-rows'),60);assert.deepEqual(p.errors,[]);
});
