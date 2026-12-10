const test=require('node:test'),assert=require('node:assert/strict');
const{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs'),service=require('../src/services/admin.service');
function setup(t,role='ingenieria'){
 const f=fixture(t),actor={id:'1',name:'Persona de prueba',role},context={user:{...actor,roleName:require('../src/config/roles').roles[role]},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 const handler=async(url,method,body)=>{
  if(url.pathname==='/api/admin/data')return service.data();
  if(url.pathname==='/api/catalogs/meta')return require('../src/config/catalogs').metadata();
  if(url.pathname==='/api/admin/styles/copy')return service.copyStyle(body);
  if(url.pathname==='/api/admin/operations'&&method==='POST')return service.createOperation(body,actor);
  if(url.pathname.endsWith('/module'))return service.changeOperationModule(url.pathname.split('/')[4],body,actor);
  if(/^\/api\/admin\/styles\/\d+\/operations$/.test(url.pathname))return method==='PUT'?service.saveStyle(url.pathname.split('/')[4],body):service.style(url.pathname.split('/')[4]);
  if(url.pathname.endsWith('/name'))return service.renameOperation(url.pathname.split('/')[4],body,actor);
  if(url.pathname==='/api/progress/alerts')return{unread:0,rows:[]};
  if(url.pathname==='/api/progress/day-reports')return{unread:0,rows:[]};
  throw Error('Peticion inesperada: '+url.pathname);
 };return{...f,context,handler};
}
test('Pulsar el nombre abre la edición global y conserva repeticiones y selecciones pendientes del estilo',async t=>{
 const{data,context,handler}=setup(t),originalRepeats=data['operaciones-estilo'][0].EjecucionesPorPrenda;data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OTRA',Nombre:'Otra operación'});
 const{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler,'?id=1',context);
 const repeats=d.querySelector('[data-repeat="1"]');repeats.value='5';repeats.dispatchEvent(new w.Event('change',{bubbles:true}));d.querySelector('[data-pick="3"]').click();
 d.querySelector('#style-rows [data-rename-operation="1"]').click();assert.match(d.querySelector('dialog').textContent,/todos los estilos/);
 d.getElementById('operation-new-name').value='Nombre corregido desde estilo';d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>!d.querySelector('dialog'));
 assert.equal(data.operaciones[0].Nombre,'Nombre corregido desde estilo');assert.match(d.querySelector('[data-rename-operation="1"]').textContent,/Nombre corregido/);
 assert.equal(d.querySelector('[data-repeat="1"]').value,'5');assert.equal(d.querySelector('[data-pick="3"]').checked,true);assert.match(d.getElementById('draft-state').textContent,/Cambios pendientes/);
 assert.equal(data['operaciones-estilo'][0].EjecucionesPorPrenda,originalRepeats);assert.equal(requests.find(row=>row.path.endsWith('/name')).headers['X-CSRF-Token'],context.csrfToken);assert.deepEqual(errors,[]);
});
test('El coordinador consulta las operaciones sin acciones de renombrar y el botón Ir arriba conserva la búsqueda',async t=>{
 const{context,handler}=setup(t,'administrativos'),{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler,'?id=1',context);
 assert.equal(d.querySelector('[data-rename-operation]'),null);assert.equal(d.querySelectorAll('.style-editor-toolbar').length,2);
 assert.equal(d.querySelector('[data-operation-module]'),null);assert.equal(d.getElementById('new-style-operation').hidden,true);
 d.getElementById('style-search').value='operación';d.getElementById('style-search').dispatchEvent(new w.Event('input'));let scrolled;t.mock.method(w,'scrollTo',value=>{scrolled=value;});const count=requests.length;
 d.querySelector('.style-editor-top').click();assert.equal(scrolled.top,0);assert.equal(d.activeElement.id,'page-title');assert.equal(d.getElementById('style-search').value,'operación');assert.equal(requests.length,count);assert.deepEqual(errors,[]);
});

test('Crear una operación desde el estilo exige módulo, permite SAM pendiente y conserva la ruta sin guardar',async t=>{
 const{data,context,handler}=setup(t),before=structuredClone(data['operaciones-estilo']),skills=structuredClone(data.habilidades);data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OTRA',Nombre:'Otra operación'});
 const{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler,'?id=1',context);
 const repeats=d.querySelector('[data-repeat="1"]');repeats.value='4';repeats.dispatchEvent(new w.Event('change',{bubbles:true}));d.querySelector('[data-pick="3"]').click();
 d.getElementById('new-style-operation').click();assert.equal(d.getElementById('edit-AreaId').required,true);assert.equal(d.getElementById('edit-Activo').closest('label').hidden,true);assert.match(d.querySelector('dialog').textContent,/Guardar ruta del estilo/);
 d.getElementById('edit-Codigo').value='NUEVA';d.getElementById('edit-Nombre').value='Operación creada en estilo';d.getElementById('edit-AreaId').value='2';
 d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>!d.querySelector('dialog'));
 const operation=data.operaciones.find(row=>row.Nombre==='Operación creada en estilo');assert.equal(operation.Codigo,'ENS-OCE-001');assert.equal(operation.AreaId,2);assert.equal(operation.SAMPorPieza,null);assert.equal(operation.ModuloId,null);assert.equal(data.operaciones.length,4);
 assert.ok(d.querySelector('#style-rows [data-operation-module="4"]'));assert.equal(d.querySelector('[data-repeat="1"]').value,'4');assert.equal(d.querySelector('[data-pick="3"]').checked,true);assert.match(d.getElementById('draft-state').textContent,/Cambios pendientes/);
 assert.deepEqual(data['operaciones-estilo'],before);assert.deepEqual(data.habilidades,skills);const creation=requests.find(row=>row.path==='/api/admin/operations');assert.equal(creation.method,'POST');assert.equal(creation.headers['X-CSRF-Token'],context.csrfToken);
 d.getElementById('save-style').click();await wait(()=>data['operaciones-estilo'].length===3&&/Ruta guardada/.test(d.getElementById('draft-state').textContent));
 assert.equal(data['operaciones-estilo'].find(row=>row.OperacionId===4).Secuencia,3);assert.equal(data['operaciones-estilo'][0].EjecucionesPorPrenda,4);assert.deepEqual(errors,[]);
});

test('Cambiar el módulo desde la ruta o catálogo conserva borradores, filtros y selecciones',async t=>{
 const{data,context,handler}=setup(t,'admin'),skills=structuredClone(data.habilidades);data.operaciones.push({...data.operaciones[0],OperacionId:3,Codigo:'OTRA',Nombre:'Otra operación',AreaId:null});
 const{document:d,window:w,requests,errors}=await page(t,'estilo-operaciones.html',handler,'?id=1',context);
 const repeats=d.querySelector('[data-repeat="1"]');repeats.value='6';repeats.dispatchEvent(new w.Event('change',{bubbles:true}));d.querySelector('[data-pick="3"]').click();
 d.querySelector('#style-rows [data-operation-module="1"]').click();assert.match(d.querySelector('dialog').textContent,/todos los estilos/);assert.equal(d.getElementById('operation-new-module').value,'1');d.getElementById('operation-new-module').value='2';d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>!d.querySelector('dialog'));
 assert.equal(data.operaciones[0].AreaId,2);assert.match(d.querySelector('#style-rows [data-operation-module="1"]').textContent,/Ensamble/);assert.equal(d.querySelector('[data-repeat="1"]').value,'6');assert.equal(d.querySelector('[data-pick="3"]').checked,true);assert.match(d.getElementById('draft-state').textContent,/Cambios pendientes/);
 d.getElementById('operation-search').value='OTRA';d.getElementById('operation-search').dispatchEvent(new w.Event('input'));d.querySelector('#operation-picker [data-operation-module="3"]').click();assert.equal(d.getElementById('operation-new-module').value,'');d.getElementById('operation-new-module').value='1';d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>!d.querySelector('dialog'));
 assert.equal(data.operaciones[2].AreaId,1);assert.equal(d.getElementById('operation-search').value,'OTRA');assert.equal(d.querySelector('[data-pick="3"]').checked,true);assert.deepEqual(data.habilidades,skills);
 assert.deepEqual(requests.filter(row=>row.path.endsWith('/module')).map(row=>row.body),[{moduleId:'2',previousModuleId:1},{moduleId:'1',previousModuleId:null}]);assert.deepEqual(errors,[]);
});
test('Registrar un estilo permite elegir una ruta de origen y abre un enlace para editar la copia independiente',async t=>{
 const{data,context,handler}=setup(t),before=structuredClone(data['operaciones-estilo']);
 const{document:d,window:w,requests,errors}=await page(t,'estilos.html',handler,'',context);d.getElementById('new-record').click();
 d.getElementById('edit-Codigo').value='COPIA';d.getElementById('edit-Nombre').value='Estilo copiado';d.getElementById('copy-style-from').value='1';
 d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>!d.querySelector('dialog'));
 assert.equal(data.estilos.length,2);assert.equal(data['operaciones-estilo'].length,4);assert.deepEqual(data['operaciones-estilo'].filter(row=>row.EstiloId===1),before);
 assert.ok(d.querySelector('#feedback a[href="/estilo-operaciones.html?id=2"]'));assert.match(d.getElementById('feedback').textContent,/2 operaciones copiadas/);assert.equal(requests.filter(row=>row.path==='/api/admin/styles/copy').length,1);assert.deepEqual(errors,[]);
});
test('El diálogo de asignación del administrador guarda módulo y línea del líder',async t=>{
 const context={user:{id:'1',name:'Administrador',role:'admin',roleName:'Administrador'},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()},leader={id:'2',name:'Líder Ensamble',username:'lider.ensamble',role:'lideres-linea',roleName:'Líderes de línea',active:true};let saved;
 const{document:d,window:w,errors}=await page(t,'usuarios.html',async(url,method,body)=>{
  if(url.pathname==='/api/auth/users')return[context.user,leader];if(url.pathname.endsWith('/module')){if(method==='PUT'){saved=body;return{saved:true};}return{user:{...leader,moduleId:'3',lineId:'1'},modules:[{id:'3',name:'Ensamble'}],lines:[{id:'1',name:'Línea 1'},{id:'2',name:'Línea 2'}]};}return{rows:[],unread:0};
 },'',context);
 d.querySelector('[data-leader-module="2"]').click();await wait(()=>d.getElementById('leader-line'));assert.equal(d.getElementById('leader-line').value,'1');d.getElementById('leader-line').value='2';d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait(()=>!d.querySelector('dialog'));assert.deepEqual(saved,{moduleId:'3',lineId:'2'});assert.deepEqual(errors,[]);
});
