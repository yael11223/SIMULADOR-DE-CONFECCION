const test=require('node:test'),assert=require('node:assert/strict');
const {page,wait}=require('./browser-fixture.cjs'),{fixture}=require('./progress-fixture.cjs');
const calendar=require('../src/services/shift-calendar.service'),lifecycle=require('../src/services/order-lifecycle.service'),progress=require('../src/services/progress.service');
function setup(t,role='office'){
 const f=fixture();f.install(t);f.useTwoLines();const actor=f.actors[role];
 const context={user:{...actor,roleName:require('../src/config/roles').roles[actor.role]},csrfToken:'a'.repeat(64),serverTime:f.now().toISOString()};
 const handler=async(url,method,body)=>{
  const path=url.pathname;
  if(path==='/api/styles')return f.snapshot.styles;
  if(path==='/api/days')return[{...f.snapshot.day}];
  if(path==='/api/days/1')return structuredClone(f.snapshot);
  if(path==='/api/days/1/order-status')return lifecycle.list('1',actor);
  if(path==='/api/admin/worker-loads/preview')return require('../src/services/worker-load.service').build(f.snapshot,f.records,body);
  if(path==='/api/progress/overview')return progress.overview(Object.fromEntries(url.searchParams),actor);
  if(path==='/api/progress/meta')return progress.metadata(actor);
  if(path==='/api/progress/context')return progress.context(Object.fromEntries(url.searchParams),actor);
  if(path==='/api/progress/calendar')return method==='PUT'?calendar.save(body,actor):calendar.settings(Object.fromEntries(url.searchParams),actor);
  if(path==='/api/progress/alerts')return progress.alerts(url.searchParams.get('date'),actor);
  if(path==='/api/progress/day-reports')return lifecycle.reports(url.searchParams.get('date'),actor);
  if(/^\/api\/progress\/day-reports\/\d+\/read$/.test(path))return lifecycle.readReport(path.split('/')[4],actor);
  if(path.endsWith('/deadline'))return lifecycle.deadline(path.split('/')[3],body,actor);
  if(path.endsWith('/conclude'))return lifecycle.conclude(path.split('/')[3],body,actor);
  throw Error('Peticion inesperada: '+path);
 };return{f,actor,context,handler};
}
test('El coordinador publica desde Inicio la comida de cada módulo, el descanso común y los seis bihorarios',async t=>{
 const{f,context,handler}=setup(t),{document:d,window:w,requests,errors}=await page(t,'ordenes.html',handler,'',context);
 const button=[...d.querySelectorAll('#production-progress button')].find(node=>node.textContent==='Jornada y bihorarios');assert.equal(button.hidden,false);button.click();await wait(()=>d.getElementById('shift-break'));
 const modal=d.querySelector('dialog');assert.match(modal.textContent,/675 min netos/);assert.equal(modal.querySelectorAll('[data-shift-cut]').length,6);assert.equal(modal.querySelector('[data-shift-cut][readonly]').value,'19:00');
 d.getElementById('shift-break').value='17:30';d.getElementById('shift-meal-1').value='13:00';d.getElementById('shift-meal-2').value='14:00';
 modal.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 await wait(()=>!d.querySelector('dialog')&&d.getElementById('day-minutes').value==='675');
 assert.equal(f.state.calendars.get('1:2026-12-09').config.breakTime,'17:30');assert.equal(f.state.periods.at(-1).opensAt,'2026-12-10T01:00:00.000Z');
 const sent=requests.find(row=>row.path==='/api/progress/calendar'&&row.method==='PUT');assert.equal(sent.headers['X-CSRF-Token'],context.csrfToken);assert.equal(sent.body.meals[1].time,'14:00');assert.deepEqual(errors,[]);
});
test('El coordinador define el compromiso, concluye la orden y consulta el cierre en el desplegable',async t=>{
 const{f,context,handler}=setup(t),{document:d,window:w,errors}=await page(t,'ordenes.html',handler,'',context);
 assert.equal(d.querySelector('[data-conclude-order="1"]').disabled,true);
 d.querySelector('[data-order-deadline="1"]').click();d.getElementById('order-commitment-date').value='2026-12-09';d.querySelector('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 await wait(()=>!d.querySelector('dialog')&&!d.querySelector('[data-conclude-order="1"]').disabled);
 d.querySelector('[data-conclude-order="1"]').click();d.getElementById('modal-submit').click();await wait(()=>!d.querySelector('dialog')&&!d.getElementById('day').disabled&&d.querySelector('[data-order-card="1"]').hidden);
 assert.equal(f.state.closures.length,1);assert.equal(f.state.closures[0].state,'CONCLUIDO');
 const details=d.querySelector('#order-closures details');assert.match(details.textContent,/Órdenes concluidas/);details.open=true;d.querySelector('[data-closure]').click();
 assert.match(d.querySelector('dialog').textContent,/Concluida a tiempo/);assert.match(d.querySelector('dialog').textContent,/2026-12-09/);assert.match(d.querySelector('dialog').textContent,new RegExp(f.actors.office.name));assert.deepEqual(errors,[]);
});
test('Ingeniería conserva la consulta pero no ve acciones de horarios, compromisos o cierre',async t=>{
 const{context,handler}=setup(t,'engineer'),{document:d,errors}=await page(t,'ordenes.html',handler,'',context);
 assert.ok([...d.querySelectorAll('[data-conclude-order]')].every(node=>node.hidden));assert.equal(d.querySelector('[data-order-deadline]'),null);
 const button=[...d.querySelectorAll('#production-progress button')].find(node=>node.textContent==='Jornada y bihorarios');assert.equal(button.hidden,true);assert.deepEqual(errors,[]);
});
test('El administrador ve el informe de las 19:10 y puede marcarlo como leído',async t=>{
 const{f,context,handler}=setup(t,'admin');f.state.deadlines.set('1','2026-12-09');f.state.deadlines.set('2','2026-12-09');f.setTime('2026-12-10T01:05:00.000Z');await lifecycle.conclude('2',{},f.actors.office);f.setTime('2026-12-10T01:10:00.000Z');await lifecycle.scanEndOfDay();
 const{document:d,errors}=await page(t,'avances.html',handler,'?view=alerts',context);const report=d.getElementById('day-end-reports');assert.equal(report.hidden,false);assert.match(report.textContent,/19:10/);assert.match(report.textContent,/Concluida con retraso/);assert.match(report.textContent,/No concluida/);assert.match(report.textContent,/Sin captura/);
 report.querySelector('[data-report-read]').click();await wait(()=>!report.querySelector('[data-report-read]'));assert.equal(f.state.reportReads.size,1);assert.deepEqual(errors,[]);
});
