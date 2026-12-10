const test=require('node:test'),assert=require('node:assert/strict'),{page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./style-tools-fixture.cjs'),service=require('../src/services/admin.service');
async function setup(t){
 const f=fixture(t);f.data.operarios.push({...f.data.operarios[0],OperarioId:2,NumeroEmpleado:'0028',Nombre:'María Fernanda',ApellidoPaterno:'Hernández'},{...f.data.operarios[0],OperarioId:3,NumeroEmpleado:'0032',Nombre:'Silvia',ApellidoPaterno:'Pérez'},{...f.data.operarios[0],OperarioId:4,NumeroEmpleado:'0040',Nombre:'Persona inactiva',Activo:false});
 const context={user:{id:'1',role:'ingenieria',roleName:'Ingeniería',name:'Persona de prueba'},csrfToken:'a'.repeat(64),serverTime:new Date().toISOString()};
 const browser=await page(t,'estilo-operaciones.html',async(url,method,body)=>{
  if(url.pathname==='/api/admin/data')return service.data();if(url.pathname==='/api/catalogs/meta')return require('../src/config/catalogs').metadata();
  if(url.pathname==='/api/admin/operations')return service.createOperation(body,context.user);
  if(url.pathname==='/api/admin/styles/1/operations')return service.style('1');throw Error('Petición inesperada: '+url.pathname);
 },'?id=1',context);
 return{...f,...browser};
}
const fire=(w,node,value)=>{node.value=value;node.dispatchEvent(new w.Event('input',{bubbles:true}));};
const submit=(d,w)=>d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));
function fill(d){d.getElementById('edit-Codigo').value='OP-PERSONAL';d.getElementById('edit-Nombre').value='Operación con personal';d.getElementById('edit-AreaId').value='2';}

test('Las tres tablas buscan por nombre y empleado, reclasifican sin duplicar y conservan la eficiencia entre búsquedas',async t=>{
 const{document:d,window:w,errors}=await setup(t);d.getElementById('new-style-operation').click();
 assert.equal(d.querySelectorAll('.personnel-panel').length,3);assert.equal(d.querySelectorAll('[data-personnel-rows="available"] [data-personnel-worker]').length,3);assert.equal(d.querySelector('[data-personnel-worker="4"]'),null);
 fire(w,d.getElementById('personnel-search-available'),'maria hernandez');assert.equal(d.querySelectorAll('[data-personnel-rows="available"] [data-personnel-worker]').length,1);assert.ok(d.querySelector('[data-personnel-worker="2"]'));
 d.querySelector('[data-personnel-add="natural"][data-worker-id="2"]').click();const efficiency=d.querySelector('[data-personnel-efficiency="2"]');assert.equal(efficiency.value,'');assert.equal(efficiency.required,true);fire(w,efficiency,'80.25');
 d.querySelector('[data-personnel-move="additional"][data-worker-id="2"]').click();assert.equal(d.querySelector('[data-personnel-rows="additional"] [data-personnel-efficiency="2"]').value,'80.25');assert.equal(d.querySelectorAll('[data-personnel-worker="2"]').length,1);
 fire(w,d.getElementById('personnel-search-additional'),'sin coincidencias');assert.equal(d.querySelector('[data-personnel-efficiency="2"]'),null);fire(w,d.getElementById('personnel-search-additional'),'');assert.equal(d.querySelector('[data-personnel-efficiency="2"]').value,'80.25');
 d.querySelector('[data-personnel-remove="2"]').click();fire(w,d.getElementById('personnel-search-available'),'0028');assert.ok(d.querySelector('[data-personnel-add="natural"][data-worker-id="2"]'));assert.equal(d.querySelector('[data-personnel-total]').textContent,'0 seleccionados');assert.deepEqual(errors,[]);
});

test('Guardar desde el estilo registra porcentajes por operación y conserva habilidades previas y cambios pendientes de la ruta',async t=>{
 const{data,document:d,window:w,requests,errors}=await setup(t),before=structuredClone(data.habilidades),routes=structuredClone(data['operaciones-estilo']);
 const repeats=d.querySelector('[data-repeat="1"]');repeats.value='5';repeats.dispatchEvent(new w.Event('change',{bubbles:true}));d.getElementById('new-style-operation').click();fill(d);
 d.querySelector('[data-personnel-add="natural"][data-worker-id="1"]').click();fire(w,d.querySelector('[data-personnel-efficiency="1"]'),'80');d.querySelector('[data-personnel-add="additional"][data-worker-id="2"]').click();fire(w,d.querySelector('[data-personnel-efficiency="2"]'),'42.5');
 fire(w,d.getElementById('personnel-search-additional'),'ocultar selección');submit(d,w);await wait(()=>!d.querySelector('dialog'));
 const creation=requests.find(row=>row.path==='/api/admin/operations');assert.deepEqual(creation.body.skills,[{OperarioId:1,EficienciaActual:'80',EsNatural:true},{OperarioId:2,EficienciaActual:'42.5',EsNatural:false}]);
 assert.deepEqual(data.habilidades.filter(row=>row.OperacionId!==3),before);assert.equal(data.habilidades.find(row=>row.OperarioId===1&&row.OperacionId===3).EsNatural,true);assert.equal(data.habilidades.find(row=>row.OperarioId===2&&row.OperacionId===3).EficienciaActual,'42.5');assert.deepEqual(data['operaciones-estilo'],routes);
 assert.equal(d.querySelector('[data-repeat="1"]').value,'5');assert.ok(d.querySelector('[data-repeat="3"]'));assert.match(d.getElementById('feedback').textContent,/2 habilidades/);assert.deepEqual(errors,[]);
});

test('Una selección oculta por el buscador también exige porcentaje y cancelar no escribe datos',async t=>{
 const{data,document:d,window:w,requests,errors}=await setup(t),before=structuredClone(data);d.getElementById('new-style-operation').click();fill(d);
 d.querySelector('[data-personnel-add="natural"][data-worker-id="1"]').click();fire(w,d.getElementById('personnel-search-natural'),'sin coincidencias');submit(d,w);await wait(()=>!d.getElementById('modal-feedback').hidden);
 assert.match(d.getElementById('modal-feedback').textContent,/eficiencia válida/);assert.equal(d.querySelector('[data-personnel-efficiency="1"]').value,'');assert.equal(requests.filter(row=>row.method==='POST').length,0);
 d.querySelector('dialog [data-modal-close]').click();assert.deepEqual(data,before);assert.equal(requests.filter(row=>row.method==='POST').length,0);assert.deepEqual(errors,[]);
});
