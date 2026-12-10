const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const app = require('../src/app');
const repository = require('../src/repositories/production.repository');
const catalogs = require('../src/repositories/catalog.repository');
const database = require('../src/config/database');
const engine = require('../src/services/production-engine');
const service = require('../src/services/production.service');
const { fixture } = require('./fixtures.cjs');
const dailyRepository = require('../src/repositories/daily.repository');
const dailyService = require('../src/services/daily.service');
const dailyEngine = require('../src/services/daily-engine');
const { fixture: dailyFixture } = require('./daily-fixtures.cjs');

test('Las rutas conservan salud, sirven las pantallas y controlan los errores', async t => {
  require('./auth-fixture.cjs').authorize(t);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, payload, headers = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload) });
  await t.test('Salud y archivos estáticos funcionan sin abrir SQL', async t => {
    t.mock.method(database, 'getPool', async () => { throw Error('No se debe abrir SQL'); });
    const response = await fetch(base + '/api/health'); assert.deepEqual(await response.json(), { status: 'ok' });
    for (const path of ['/', '/login.html', '/login/admin', '/login/administrativos', '/login/ingenieria', '/login/lideres-linea', '/estilo.html', '/catalogos.html', '/css/app.css', '/js/detail.js', '/vendor/bootstrap/css/bootstrap.min.css']) assert.equal((await fetch(base + path)).status, 200);
    assert.equal((await fetch(base + '/.env')).status, 404);
    for(const route of ['/', '/index.html']){const response=await fetch(base+route,{redirect:'manual'});assert.equal(response.status,302);assert.equal(response.headers.get('location'),'/login.html');}
    for(const route of ['/dashboard.html', '/cargas-operarios.html']){const response=await fetch(base+route+'?dayId=1&orderId=2',{redirect:'manual'});assert.equal(response.status,302);assert.equal(response.headers.get('location'),'/ordenes.html?dayId=1&orderId=2');}
  });
  await t.test('Los estilos consultan el repositorio y exponen solo sus operaciones naturales', async t => {
    const { snapshot } = fixture({ shared: true }); snapshot.skills.find(row => row.workerId === '2').natural = false;
    t.mock.method(repository, 'styles', async () => [snapshot.style]);
    t.mock.method(repository, 'snapshot', async () => snapshot);
    const details = await fetch(base + '/api/styles/1').then(response => response.json());
    assert.equal(details.data.operations[0].naturalWorkers.length, 1);
    assert.equal(details.data.operations[0].naturalWorkers[0].id, '1');
    assert.equal((await fetch(base + '/api/styles/invalido')).status, 422);
    // styles is exported as a reference by the service; mock that reference.
    t.mock.method(service, 'styles', async () => []);
    assert.deepEqual((await fetch(base + '/api/styles').then(response => response.json())).data, []);
  });
  await t.test('Un análisis conjunto acumula todas las órdenes y guarda el mismo resultado', async t => {
    const { snapshot, request } = dailyFixture(); let written;
    t.mock.method(dailyRepository, 'transaction', async (dayId, action) => { assert.equal(dayId,'1'); return action({scope:'memoria'}); });
    t.mock.method(dailyRepository, 'snapshot', async () => snapshot);
    t.mock.method(dailyRepository, 'existing', async () => null);
    t.mock.method(dailyRepository, 'saveAnalysis', async (scope,input,result,hash) => {written={scope,input,result,hash};return {id:'1',result,reused:false};});
    const response=await post('/api/daily-analyses',request),body=await response.json();
    assert.equal(response.status,200);assert.equal(body.data.result.state,'COMPLETO');
    assert.equal(Number(body.data.result.workers[0].summary.accumulatedLoad).toFixed(4),'90.1074');
    assert.deepEqual(body.data.result,written.result);assert.equal(written.hash.length,64);assert.equal(written.input.snapshot.orders.length,2);
  });
  await t.test('La misma entrada reutiliza el análisis y una eficiencia nueva genera otra huella', async t => {
    const {snapshot,request}=dailyFixture();const saved=new Map();let writes=0;
    t.mock.method(dailyRepository,'transaction',async (_id,action)=>action({}));
    t.mock.method(dailyRepository,'snapshot',async()=>snapshot);
    t.mock.method(dailyRepository,'existing',async (_scope,hash)=>saved.has(hash)?{...saved.get(hash),reused:true}:null);
    t.mock.method(dailyRepository,'saveAnalysis',async (_scope,input,result,hash)=>{const value={id:String(++writes),result:structuredClone(result),reused:false};saved.set(hash,value);return value;});
    const one=await post('/api/daily-analyses',request).then(r=>r.json());
    const two=await post('/api/daily-analyses',request).then(r=>r.json());
    assert.equal(two.data.reused,true);assert.equal(writes,1);
    snapshot.skills[0].efficiency='80';
    const three=await post('/api/daily-analyses',request).then(r=>r.json());
    assert.equal(writes,2);assert.notEqual(three.data.result.workers[0].summary.accumulatedLoad,one.data.result.workers[0].summary.accumulatedLoad);
    assert.equal(Number(one.data.result.workers[0].summary.accumulatedLoad).toFixed(4),'90.1074');
  });
  await t.test('El historial conserva la captura original al cambiar el catálogo actual', async t => {
    const { snapshot, request } = fixture(); const historical = engine.analyze(snapshot, request);
    snapshot.operations[0].sam = '9'; snapshot.skills[0].efficiency = '1';
    t.mock.method(repository, 'stored', async () => ({ id: '2', result: historical }));
    const result = (await fetch(base + '/api/analyses/2').then(response => response.json())).data.result;
    assert.equal(result.operations[0].metrics.sam, '0.2508'); assert.equal(result.workers[0].operations[0].metrics.efficiency, '80');
  });
  await t.test('Entradas inválidas y sitios ajenos no llegan a la base de datos', async t => {
    let touched = false; t.mock.method(dailyRepository, 'transaction', async () => { touched = true; });
    const payload = dailyFixture().request;
    assert.equal((await post('/api/daily-analyses', { ...payload, dayId: '0' })).status, 422);
    assert.equal((await post('/api/daily-analyses', payload, { Origin: 'https://ajeno.invalid' })).status, 403);
    assert.equal((await fetch(base + '/api/daily-analyses', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
    assert.equal((await post('/api/analyses', fixture().request)).status, 409);
    assert.equal(touched, false);
  });
  await t.test('La API acepta el origen de la PC en modo LAN y mantiene el bloqueo de otros sitios y puertos',async t=>{
    const os=require('node:os'),previous=process.env.HOST;let address='192.168.10.20',calls=0;process.env.HOST='0.0.0.0';t.after(()=>{if(previous===undefined)delete process.env.HOST;else process.env.HOST=previous;});
    t.mock.method(os,'networkInterfaces',()=>({'Wi-Fi':[{address,internal:false,family:'IPv4'}]}));t.mock.method(dailyService,'calculate',async()=>{calls++;return{id:'red-local'};});
    const port=server.address().port,payload=dailyFixture().request,origin='http://'+address+':'+port,headers={Host:address+':'+port,Origin:origin};
    // Native HTTP preserves the explicit Host used to emulate a phone's LAN URL.
    const send=headers=>new Promise((resolve,reject)=>{const req=require('node:http').request(base+'/api/daily-analyses',{method:'POST',headers:{'Content-Type':'application/json',...headers}},res=>{res.resume();res.once('end',()=>resolve({status:res.statusCode}));});req.once('error',reject);req.end(JSON.stringify(payload));});
    assert.equal((await send(headers)).status,200);assert.equal(calls,1);
    for(const value of ['http://ajeno.invalid:'+port,'http://192.168.10.21:'+port,'https://'+address+':'+port,origin+'/ruta',origin+'?extra=1','http://usuario:clave@'+address+':'+port,'null'])assert.equal((await send({...headers,Origin:value})).status,403);
    assert.equal((await send({Host:'ajeno.invalid:'+port,Origin:'http://ajeno.invalid:'+port})).status,403);assert.equal((await send({Host:address+':1',Origin:'http://'+address+':1'})).status,403);assert.equal((await send({...headers,'Sec-Fetch-Site':'cross-site'})).status,403);assert.equal(calls,1);
    process.env.HOST='127.0.0.1';assert.equal((await send(headers)).status,403);assert.equal((await send({Origin:base})).status,200);
    process.env.HOST='0.0.0.0';address='192.168.137.2';assert.equal((await send(headers)).status,403);assert.equal((await send({Host:address+':'+port,Origin:'http://'+address+':'+port})).status,200);assert.equal(calls,3);
  });
  await t.test('Catálogos admiten datos reales, rechazan claves extra y no tienen borrado', async t => {
    let received;
    t.mock.method(catalogs, 'save', async (name, values) => { received = { name, values }; return true; });
    const result = await post('/api/catalogs/operaciones', { values: { Codigo: 'PRUEBA-EN-MEMORIA', Nombre: "Nombre'); DROP TABLE NoEjecutar;--", Descripcion: null, SAMPorPieza: '0.2508', ModuloId: null, Activo: true } });
    assert.equal(result.status, 201); assert.equal(received.values.SAMPorPieza, '0.2508');
    assert.equal((await post('/api/catalogs/estilos', { values: { Codigo: 'X', Nombre: 'X', Activo: true, SQL: 'oculto' } })).status, 422);
    assert.equal((await fetch(base + '/api/catalogs/estilos', { method: 'DELETE' })).status, 404);
    const meta = await fetch(base + '/api/catalogs/meta').then(response => response.json());
    assert.equal(meta.data.find(row => row.key === 'habilidades').fields.find(row => row.name === 'EsNatural').defaultValue, false);
  });
  await t.test('Eliminar órdenes exige JSON y origen permitido, protege el historial y devuelve errores controlados', async t => {
    const deleted=[];t.mock.method(dailyRepository,'orderDay',async id=>id==='99'?null:'1');
    t.mock.method(dailyRepository,'transaction',async(day,action)=>{assert.equal(day,'1');return action({memory:true});});
    t.mock.method(dailyRepository,'removeOrder',async(scope,day,id)=>{
      assert.ok(scope.memory);assert.equal(day,'1');deleted.push(id);
      if(id==='3')throw Object.assign(Error('detalle privado'),{number:547});
      if(id==='4')throw Error('Password=secreto; Server=privado');
      return{changed:id==='2'?1:0,used:id==='1'?1:0};
    });
    const remove=(id,headers={'Content-Type':'application/json'})=>fetch(base+'/api/daily-orders/'+id,{method:'DELETE',headers,body:'{}'});
    assert.equal((await remove('2',{})).status,415);
    assert.equal((await remove('2',{'Content-Type':'application/json',Origin:'http://ajeno.example'})).status,403);
    assert.equal((await remove('invalido')).status,422);assert.deepEqual(deleted,[]);
    assert.equal((await remove('1')).status,409);assert.equal((await remove('99')).status,404);
    const success=await remove('2');assert.equal(success.status,200);assert.equal((await success.json()).data.id,'2');
    assert.equal((await remove('3')).status,409);
    const failure=await remove('4'),text=await failure.text();assert.equal(failure.status,503);assert.ok(!/secreto|privado/.test(text));
  });
  await t.test('Concluir una orden exige JSON y origen permitido y devuelve errores controlados sin modificar otros campos',async t=>{
    const closed=[],f=require('./progress-fixture.cjs').fixture();f.install(t);f.snapshot.orders.push({...f.snapshot.orders[1],id:'4'});f.state.deadlines.set('2','2026-12-09');f.state.deadlines.set('4','2026-12-09');
    const close=f.shiftMethods.closeOrder;t.mock.method(require('../src/repositories/shift.repository'),'closeOrder',async(...args)=>{closed.push(args[0]);if(args[0]==='4')throw Error('Password=secreto; Server=privado');return close(...args);});
    const route='/api/daily-orders/2/conclude';assert.equal((await fetch(base+route,{method:'POST',body:'{}'})).status,415);assert.equal((await post(route,{}, {Origin:'https://ajeno.invalid'})).status,403);assert.equal((await post('/api/daily-orders/invalido/conclude',{})).status,422);assert.equal((await post(route,{quantity:'1'})).status,422);assert.deepEqual(closed,[]);
    const response=await post(route,{});assert.equal(response.status,200);assert.equal((await response.json()).data.active,false);assert.equal((await post(route,{})).status,200);assert.equal((await post('/api/daily-orders/99/conclude',{})).status,404);assert.equal((await post('/api/daily-orders/3/conclude',{})).status,404);
    const failed=await post('/api/daily-orders/4/conclude',{});assert.equal(failed.status,503);assert.ok(!/secreto|privado/.test(await failed.text()));assert.deepEqual(closed,['2','4']);
  });
  await t.test('Los errores de SQL nunca exponen credenciales o detalles del servidor', async t => {
    t.mock.method(dailyService, 'calculate', async () => { throw Error('Password=secreto; Server=privado'); });
    const response = await post('/api/daily-analyses', dailyFixture().request), text = await response.text();
    assert.equal(response.status, 503); assert.ok(!text.includes('secreto') && !text.includes('privado'));
  });
});
