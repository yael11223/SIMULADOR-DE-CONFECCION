const test = require('node:test'), assert = require('node:assert/strict');
const { fixture } = require('./progress-fixture.cjs');
const calendar = require('../src/services/shift-calendar.service'), lifecycle = require('../src/services/order-lifecycle.service');
const progress = require('../src/services/progress.service'), repository = require('../src/repositories/shift.repository');
const input = { dayId:'1',date:'2026-12-09',version:null,breakTime:'17:30',meals:[{moduleId:'1',time:'13:00'},{moduleId:'2',time:'14:00'}],cuts:['09:00','11:00','13:00','15:00','17:00','19:00'] };

test('La jornada termina a las 19:00 y descuenta comida por módulo y descanso común sin duplicar minutos',()=>{
  const config=calendar.validate(input).config,rows=calendar.periods(input.date,config);
  assert.equal(rows.length,6);assert.equal(rows[5].opensAt,'2026-12-10T01:00:00.000Z');assert.equal(rows[5].closesAt,'2026-12-10T01:10:00.000Z');
  assert.equal(calendar.worked(input.date,rows[5].opensAt,config,'1'),'675');assert.equal(calendar.worked(input.date,rows[5].opensAt,config,'2'),'675');
  const at1330='2026-12-09T19:30:00.000Z';assert.equal(calendar.worked(input.date,at1330,config,'1'),'360');assert.equal(calendar.worked(input.date,at1330,config,'2'),'390');
  assert.equal(calendar.worked(input.date,'2026-12-09T23:45:00.000Z',config,'1'),'600');
});
test('Los horarios rechazan descansos superpuestos, módulos repetidos y cortes sin cierre de las 19:00',()=>{
  for(const change of [{breakTime:'19:00'},{breakTime:'13:15'},{meals:[...input.meals,input.meals[0]]},{cuts:['09:00','09:05','19:00']},{cuts:['09:00','18:20']},{cuts:['19:00','17:00']},{cuts:['25:00']},{extra:true}])assert.throws(()=>calendar.validate({...input,...change}),{status:422});
});
test('Solo el coordinador o administrador publica horarios; conserva capturas previas y ajusta la jornada completa a 675',async t=>{
  const f=fixture();f.install(t);f.setTime('2026-12-09T14:00:00.000Z');
  f.snapshot.availability.push({workerId:'2',minutes:'300',absent:false},{workerId:'3',minutes:'0',absent:true});
  await assert.rejects(calendar.save(input,f.actors.leader),{status:403});await assert.rejects(calendar.save(input,f.actors.engineer),{status:403});
  const ids=f.state.periods.map(row=>row.id);await calendar.save(input,f.actors.office);
  assert.equal(f.snapshot.day.minutes,'675');assert.deepEqual(f.snapshot.availability.map(row=>row.minutes),['675','300','0']);
  assert.deepEqual(f.state.periods.map(row=>row.id),ids);assert.equal(f.state.periods[5].opensAt,'2026-12-10T01:00:00.000Z');
  await assert.rejects(calendar.save(input,f.actors.admin),{status:409});
  f.setTime('2026-12-09T16:00:00.000Z');await assert.rejects(calendar.save({...input,version:1,cuts:['10:00','11:00','13:00','15:00','17:00','19:00']},f.actors.office),{status:409});
  assert.equal((await repository.calendar('1',input.date)).version,1);assert.equal(f.state.periods[0].opensAt,'2026-12-09T15:00:00.000Z');
});
test('Sin horario publicado no se habilitan capturas ni se generan alertas por cortes que nadie pudo llenar',async t=>{
  const f=fixture();f.install(t);f.state.periods=[];f.setTime('2026-12-09T17:20:00.000Z');
  const data=await progress.context({dayId:'1',date:input.date,moduleId:'1',lineId:'1'},f.actors.leader);
  assert.equal(data.scheduleReady,false);assert.ok(data.periods.every(row=>row.id===null));assert.equal(data.periods.at(-1).opensAt,'2026-12-10T01:00:00.000Z');
  assert.equal((await progress.scanAlerts()).created,0);assert.equal(f.state.alerts.length,0);
});
test('La referencia de la gráfica usa el tiempo neto del módulo y llega al 100% al cierre',async t=>{
  const f=fixture();f.install(t);f.setTime('2026-12-09T14:00:00.000Z');f.snapshot.operations[1].areaId='2';await calendar.save(input,f.actors.office);
  const data=await progress.overview({dayId:'1',lineId:'1'},f.actors.admin);
  assert.equal(data.modules[0].series.at(-1).metrics.expectedAccumulated,'100');assert.equal(data.modules[1].series.at(-1).metrics.expectedAccumulated,'100');
  assert.equal(data.modules[0].series.at(-1).minutes,'105');assert.equal(data.modules[0].series.at(-1).metrics.expectedProduced.startsWith('15.555'),true);
});
test('El compromiso lo define el coordinador; concluir registra quién y cuándo, sin inventar que hubo capturas',async t=>{
  const f=fixture();f.install(t);f.useTwoLines();
  await assert.rejects(lifecycle.deadline('1',{date:input.date},f.actors.engineer),{status:403});
  await assert.rejects(lifecycle.conclude('1',{},f.actors.office),{status:409});
  await lifecycle.deadline('1',{date:input.date},f.actors.office);f.setTime('2026-12-10T00:59:00.000Z');
  const closed=await lifecycle.conclude('1',{},f.actors.office);assert.equal(closed.state,'CONCLUIDO');assert.equal(f.snapshot.orders[0].active,false);
  const history=(await lifecycle.list('1',f.actors.admin)).closures;assert.equal(history.length,1);assert.equal(history[0].closedBy,f.actors.office.name);
  assert.ok(history[0].summary.operations.every(row=>row.quantity===null&&row.missing===null));
  await lifecycle.conclude('1',{},f.actors.admin);assert.equal(f.state.closures.length,1);
  await assert.rejects(lifecycle.deadline('1',{date:'2026-12-10'},f.actors.office),{status:409});
  await assert.rejects(lifecycle.conclude('2',{},f.actors.engineer),{status:403});await assert.rejects(lifecycle.conclude('2',{},f.actors.leader),{status:403});
});
test('El cierre posterior a las 19:00 de la fecha compromiso queda con retraso, incluso al día siguiente',async t=>{
  const f=fixture();f.install(t);await lifecycle.deadline('1',{date:input.date},f.actors.office);f.setTime('2026-12-10T13:00:00.000Z');
  assert.equal((await lifecycle.conclude('1',{},f.actors.admin)).state,'CON_RETRASO');assert.equal(f.state.closures[0].deadline,input.date);
});
test('Las 19:10 generan un informe único por jornada con concluidas, retrasos y pendientes; solo lo recibe el administrador',async t=>{
  const f=fixture();f.install(t);f.useTwoLines();await lifecycle.deadline('1',{date:input.date},f.actors.office);await lifecycle.deadline('2',{date:input.date},f.actors.office);
  f.setTime('2026-12-10T01:05:00.000Z');await lifecycle.conclude('2',{},f.actors.office);
  assert.equal((await lifecycle.scanEndOfDay()).created,0);f.setTime('2026-12-10T01:10:00.000Z');
  assert.equal((await lifecycle.scanEndOfDay()).created,1);assert.equal((await lifecycle.scanEndOfDay()).created,0);
  const data=await lifecycle.reports(input.date,f.actors.admin),summary=data.rows[0].summary;assert.equal(data.unread,1);assert.equal(summary.lateCompleted,1);assert.equal(summary.notCompleted,1);
  assert.equal(summary.orders.find(row=>row.orderId==='1').operations[0].quantity,null);
  await assert.rejects(lifecycle.reports(input.date,f.actors.office),{status:403});await assert.rejects(lifecycle.readReport(data.rows[0].id,f.actors.engineer),{status:403});
  await lifecycle.readReport(data.rows[0].id,f.actors.admin);assert.equal((await lifecycle.reports(input.date,f.actors.admin)).unread,0);
});
test('El informe incluye órdenes concluidas aun cuando ya no queda ninguna activa',async t=>{
  const f=fixture();f.install(t);for(const id of ['1','2']){await lifecycle.deadline(id,{date:input.date},f.actors.office);await lifecycle.conclude(id,{},f.actors.office);}
  f.setTime('2026-12-10T01:10:00.000Z');assert.equal((await lifecycle.scanEndOfDay()).created,1);assert.equal(f.state.dayReports[0].summary.completed,2);
});
test('Un fallo de persistencia revierte el cierre y conserva activa la orden',async t=>{
  const f=fixture();f.install(t);await lifecycle.deadline('1',{date:input.date},f.actors.office);const close=f.shiftMethods.closeOrder;
  t.mock.method(repository,'closeOrder',async(...args)=>{await close(...args);throw Error('Rollback de prueba');});
  await assert.rejects(lifecycle.conclude('1',{},f.actors.office),/Rollback de prueba/);assert.equal(f.snapshot.orders[0].active,true);assert.equal(f.state.closures.length,0);
});

test('Las API protegen publicación, compromisos, cierre e informes según el rol y la sesión',async t=>{
 const{once}=require('node:events'),f=fixture();f.install(t);f.setTime('2026-12-09T14:00:00.000Z');
 const actors=new Map(Object.values(f.actors).map(actor=>[actor.role+actor.id,actor]));
 t.mock.method(require('../src/services/auth.service'),'session',async token=>actors.has(token)?{user:actors.get(token),csrfToken:'a'.repeat(64)}:null);
 const server=require('../src/app').listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const base='http://127.0.0.1:'+server.address().port;
 const send=(path,method,body,actor,extra={})=>fetch(base+path,{method,headers:{'Content-Type':'application/json',Origin:base,...(actor?{Cookie:'sacop_session='+actor.role+actor.id,'X-CSRF-Token':'a'.repeat(64)}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})});
 assert.equal((await send('/api/progress/calendar','PUT',input)).status,401);
 for(const actor of [f.actors.engineer,f.actors.leader])assert.equal((await send('/api/progress/calendar','PUT',input,actor)).status,403);
 assert.equal((await send('/api/progress/calendar','PUT',input,f.actors.office,{'X-CSRF-Token':''})).status,403);
 assert.equal((await send('/api/progress/calendar','PUT',input,f.actors.office,{Origin:'http://ajeno.invalid'})).status,403);
 assert.equal((await send('/api/progress/calendar','PUT',input,f.actors.office)).status,200);
 assert.equal((await send('/api/days/1','PUT',{name:f.snapshot.day.name,date:input.date,minutes:'720',active:true},f.actors.engineer)).status,422);
 assert.equal((await send('/api/daily-orders/1/deadline','PUT',{date:input.date},f.actors.engineer)).status,403);
 assert.equal((await send('/api/daily-orders/1/deadline','PUT',{date:input.date},f.actors.office)).status,200);
 assert.equal((await send('/api/daily-orders/1/conclude','POST',{},f.actors.engineer)).status,403);
 assert.equal((await send('/api/daily-orders/1','PUT',{active:false},f.actors.engineer)).status,403);
 assert.equal((await send('/api/daily-orders/1/conclude','POST',{},f.actors.office)).status,200);
 f.state.deadlines.set('2',input.date);f.setTime('2026-12-10T01:10:00.000Z');await lifecycle.scanEndOfDay();
 assert.equal((await send('/api/progress/day-reports','GET',null,f.actors.office)).status,403);
 const response=await send('/api/progress/day-reports','GET',null,f.actors.admin);assert.equal(response.status,200);const data=(await response.json()).data;assert.equal(data.unread,1);
 assert.equal((await send('/api/progress/day-reports/'+data.rows[0].id+'/read','POST',{},f.actors.admin)).status,200);
 assert.equal((await lifecycle.reports(input.date,f.actors.admin)).unread,0);
});
