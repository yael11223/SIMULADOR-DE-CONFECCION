const test=require('node:test'),assert=require('node:assert/strict');
const service=require('../src/services/worker-load.service'),engine=require('../src/services/daily-engine'),{fixture}=require('./daily-fixtures.cjs'),{fixture:catalogFixture}=require('./admin-fixtures.cjs');
const dailyRepository=require('../src/repositories/daily.repository'),adminService=require('../src/services/admin.service');
function setup(){
 const {snapshot}=fixture(),records=catalogFixture();snapshot.routes=[];snapshot.assignments=[];snapshot.availability=[];snapshot.orders[1].moduleIds=['2'];snapshot.modules.forEach(m=>m.areaId=null);snapshot.skills[0].efficiency='100';snapshot.operations.filter(op=>op.operationId==='2').forEach(op=>op.sam='0.2390');
 records.modulos.forEach(m=>m.AreaId=null);records.habilidades=[{OperarioId:1,OperacionId:1,EficienciaActual:'100',EsNatural:true,Activa:true},{OperarioId:1,OperacionId:2,EficienciaActual:'100',EsNatural:true,Activa:true}];records['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});records['operaciones-linea']=[1,2].flatMap(ModuloId=>[1,2].map(OperacionId=>({ModuloId,OperacionId,OperarioId:1,Activa:true})));
 return{snapshot,records};
}
test('La proyección del ejemplo suma ambas líneas una vez, usa solo el estilo y no guarda asignaciones ficticias',()=>{
 const{snapshot,records}=setup(),before=JSON.stringify({snapshot,records});snapshot.skills.push({workerId:'1',operationId:'99',efficiency:'100',natural:true,active:true});records.habilidades.push({OperarioId:1,OperacionId:99,EficienciaActual:'100',EsNatural:true,Activa:true});
 const source=JSON.stringify({snapshot,records}),value=service.build(snapshot,records),worker=value.result.workers[0];
 assert.equal(worker.operations.length,4);assert.ok(worker.operations.every(op=>op.operationId!=='99'));assert.equal(worker.summary.availableMinutes,'680');assert.equal(worker.summary.adjustedMinutes,'587.76');assert.equal(worker.summary.remainingMinutes,'92.24');assert.equal(worker.lineLoads.length,2);assert.equal(worker.lineLoads[0].metrics.adjustedMinutes,'489.8');assert.equal(worker.lineLoads[1].metrics.adjustedMinutes,'97.96');assert.ok(worker.chart.calculable);assert.equal(value.proposals.length,4);assert.equal(value.origins[0].source,'REFERENCIA_JORNADA');assert.equal(JSON.stringify({snapshot,records}),source);assert.notEqual(before,source);
});
test('Una operación natural de Línea 1 no aparece en Línea 2 por tener la habilidad o pertenecer a ambas',()=>{
 const{snapshot,records}=setup();records['operaciones-linea']=records['operaciones-linea'].filter(r=>r.ModuloId===1||r.OperacionId===2);
 const value=service.build(snapshot,records),worker=value.result.workers[0];assert.equal(worker.operations.filter(op=>op.operationId==='1').length,1);assert.equal(worker.operations.find(op=>op.operationId==='1').moduleId,'1');assert.equal(value.result.operations.find(op=>op.orderId==='2'&&op.operationId==='1').coverage,'SIN_COBERTURA');
});
test('Varios responsables dejan unidades pendientes y nunca reciben todos la orden completa',()=>{
 const{snapshot,records}=setup();snapshot.workers.push({...snapshot.workers[0],id:'2',fullName:'Segunda persona'});snapshot.skills.push({...snapshot.skills[0],workerId:'2'});records.operarios.push({...records.operarios[0],OperarioId:2});records.habilidades.push({...records.habilidades[0],OperarioId:2});records['operarios-lineas'].push({OperarioId:2,ModuloId:1,Activa:true});records['operaciones-linea'].push({OperarioId:2,ModuloId:1,OperacionId:1,Activa:true});
 const value=service.build(snapshot,records),op=value.result.operations.find(op=>op.orderId==='1'&&op.operationId==='1');assert.equal(op.coverage,'DISTRIBUCION_PENDIENTE');assert.equal(op.metrics.assignedUnits,'0');assert.equal(value.proposals.filter(p=>p.orderId==='1'&&p.styleOperationId==='11'&&p.units!=null).length,0);assert.ok(value.result.workers.every(w=>w.operations.find(o=>o.styleOperationId==='11').metrics.quantity===null));
});
test('La captura existente, los minutos individuales y las ausencias prevalecen sobre las propuestas',()=>{
 const{snapshot,records}=setup();snapshot.routes.push({id:'real',orderId:'1',styleOperationId:'11',moduleId:'1',active:true});snapshot.assignments.push({routeId:'real',workerId:'1',units:'400',assignedMinutes:null,active:true});snapshot.availability.push({workerId:'1',minutes:'600',absent:false});
 const value=service.build(snapshot,records);assert.equal(value.result.workers[0].operations.find(op=>op.styleOperationId==='11').metrics.quantity,'400');assert.equal(value.result.workers[0].summary.availableMinutes,'600');assert.equal(value.origins[0].source,'INDIVIDUAL');assert.equal(value.proposals.some(p=>p.styleOperationId==='11'),false);
 snapshot.availability[0].absent=true;const absent=service.build(snapshot,records,{minutesByWorker:[{workerId:'1',minutes:'680'}]});assert.equal(absent.result.workers[0].summary.availableMinutes,'0');assert.equal(absent.result.workers[0].state,'AUSENTE');
});
test('Una habilidad adicional explícitamente asignada conserva su naturaleza y los perfiles inactivos no se asignan',()=>{
 const{snapshot,records}=setup();records.habilidades[0].EsNatural=false;snapshot.skills[0].natural=false;const value=service.build(snapshot,records);assert.ok(value.result.workers[0].operations.filter(op=>op.operationId==='1').every(op=>!op.natural));assert.equal(records.habilidades[0].EsNatural,false);records['operaciones-linea']=records['operaciones-linea'].filter(r=>r.OperacionId!==1);assert.ok(service.build(snapshot,records).result.workers[0].operations.every(op=>op.operationId!=='1'));
 records.operarios[0].Activo=false;assert.ok(service.build(snapshot,records).result.workers.every(w=>!w.hasActivities));
});
test('Los naturales de una sola línea aparecen automáticamente y los compartidos no se copian a ambas',()=>{
 const{snapshot,records}=setup();records['operaciones-linea']=[];records['operarios-lineas']=records['operarios-lineas'].filter(r=>r.ModuloId===1);let value=service.build(snapshot,records);assert.equal(value.operations.filter(op=>op.orderId==='1').flatMap(op=>op.assigned).length,2);assert.equal(value.operations.filter(op=>op.orderId==='2').flatMap(op=>op.assigned).length,0);
 records['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});value=service.build(snapshot,records);assert.equal(value.operations.flatMap(op=>op.assigned).length,0);
 records['operarios-lineas']=records['operarios-lineas'].filter(r=>r.ModuloId===1);records['operaciones-linea'].push({OperarioId:1,ModuloId:1,OperacionId:1,Activa:false});value=service.build(snapshot,records);assert.equal(value.operations.find(op=>op.styleOperationId==='11').assigned.length,0);
});
test('La proyección de tiempo no inventa un módulo para una operación todavía sin clasificar',()=>{
 const{snapshot,records}=setup();snapshot.operations[0].areaId=null;
 const value=service.build(snapshot,records);assert.equal(value.result.workers[0].summary.adjustedMinutes,'587.76');assert.equal(snapshot.operations[0].areaId,null);
 const actual=structuredClone(snapshot);actual.routes.push({id:'real',orderId:'1',styleOperationId:'11',moduleId:'1',active:true});assert.ok(engine.analyze(actual,{dayId:'1',orderIds:[]}).issues.some(issue=>issue.code==='RUTA_INCOMPLETA'&&issue.styleOperationId==='11'));
});
test('Una orden con dos líneas posibles necesita definir dónde se ejecuta cada operación',()=>{
 const{snapshot,records}=setup();snapshot.orders[0].moduleIds=['1','2'];const value=service.build(snapshot,records);assert.ok(value.result.operations.filter(op=>op.orderId==='1').every(op=>!op.routeValid));assert.equal(value.proposals.some(p=>p.orderId==='1'),false);
});
test('Los minutos de simulación validan referencias y rangos sin modificar las disponibilidades guardadas',()=>{
 const{snapshot,records}=setup();for(const minutes of ['-1','1441','NaN'])assert.throws(()=>service.build(snapshot,records,{minutesByWorker:[{workerId:'1',minutes}]}));assert.throws(()=>service.build(snapshot,records,{minutesByWorker:[{workerId:'99',minutes:'680'}]}));assert.throws(()=>service.build(snapshot,records,{minutesByWorker:[{workerId:'1',minutes:'680'},{workerId:'1',minutes:'680'}]}));
 const result=service.build(snapshot,records,{minutesByWorker:[{workerId:'1',minutes:'0'}]});assert.equal(result.result.workers[0].state,'SIN_DISPONIBILIDAD');assert.deepEqual(snapshot.availability,[]);
});

function capacityCase(){const {snapshot,records}=setup();snapshot.day.minutes='100';snapshot.orders[0].quantity='60';snapshot.orders[1].quantity='30';snapshot.operations=snapshot.operations.filter(op=>op.id==='11'||op.id==='22');snapshot.operations.forEach(op=>op.sam='1');snapshot.skills[1].natural=false;records.habilidades[1].EsNatural=false;records['operaciones-linea']=records['operaciones-linea'].filter(r=>r.OperacionId===1&&r.ModuloId===1);return{snapshot,records};}
test('Las alternativas muestran 60 % ocupado y 40 % libre; asignar otro 30 % deja 10 % considerando ambas órdenes',()=>{
 const{snapshot,records}=capacityCase(),before=JSON.stringify({snapshot,records}),initial=service.build(snapshot,records),candidate=initial.operations.find(op=>op.orderId==='2').candidates[0];
 assert.equal(candidate.summary.accumulatedLoad,'60');assert.equal(candidate.summary.availablePct,'40');assert.equal(candidate.metrics.maxUnits,'40');assert.equal(candidate.metrics.suggestedUnits,'30');
 const value=service.build(snapshot,records,{dayId:'1',operationsDraft:[{orderId:'2',styleOperationId:'22',moduleId:'2',workers:[{workerId:'1',units:'30'}]}]});
 assert.equal(value.result.workers[0].summary.accumulatedLoad,'90');assert.equal(value.result.workers[0].summary.availablePct,'10');assert.equal(value.result.workers[0].summary.availableMinutes,'100');assert.equal(value.operations.find(op=>op.orderId==='2').assigned[0].natural,false);assert.equal(records.habilidades[1].EsNatural,false);assert.equal(JSON.stringify({snapshot,records}),before);
});
test('Cambiar o retirar responsables afecta solo el borrador de la operación y no genera habilidades',()=>{
 const{snapshot,records}=capacityCase(),value=service.build(snapshot,records,{dayId:'1',operationsDraft:[{orderId:'1',styleOperationId:'11',moduleId:'1',workers:[]}]});assert.equal(value.operations.find(op=>op.orderId==='1').assigned.length,0);assert.equal(value.result.workers[0].summary.availablePct,'100');
 for(const workers of [[{workerId:'99',units:'30'}],[{workerId:'1',units:'31'}]])assert.throws(()=>service.build(snapshot,records,{dayId:'1',operationsDraft:[{orderId:'2',styleOperationId:'22',moduleId:'2',workers}]}));
 assert.throws(()=>service.build(snapshot,records,{dayId:'1',operationsDraft:[{orderId:'2',styleOperationId:'11',moduleId:'2',workers:[]}]}));
});
test('Previsualizar nunca guarda; guardar requiere el clic confirmado y rechaza datos cambiados',async t=>{
 const{snapshot,records}=capacityCase();let saves=0;const saved=new Map();t.mock.method(dailyRepository,'snapshot',async()=>structuredClone(snapshot));t.mock.method(adminService,'data',async()=>structuredClone(records));t.mock.method(dailyRepository,'transaction',async(id,action)=>{assert.equal(id,'1');return action({memory:true});});t.mock.method(dailyRepository,'existing',async(_s,hash)=>saved.get(hash)||null);t.mock.method(dailyRepository,'saveAnalysis',async(_s,input,result,hash)=>{saves++;const value={id:'9',result,reused:false};saved.set(hash,value);assert.equal(input.snapshot.workloadProjection,true);return value;});
 const input={dayId:'1'},value=service.build(snapshot,records,input);assert.equal(saves,0);
 await assert.rejects(service.save({input,revision:value.revision,confirmed:false}),/Guardar análisis/);assert.equal(saves,0);
 await assert.rejects(service.save({input,revision:'0'.repeat(64),confirmed:true}),error=>error.status===409);assert.equal(saves,0);
 assert.equal((await service.save({input,revision:value.revision,confirmed:true})).id,'9');assert.equal(saves,1);await service.save({input,revision:value.revision,confirmed:true});assert.equal(saves,1);
});
test('Guardar conserva la asignación manual y su análisis dentro de la misma transacción',async t=>{
 const{snapshot,records}=capacityCase(),scope={memory:true},writes=[];t.mock.method(dailyRepository,'snapshot',async()=>structuredClone(snapshot));t.mock.method(adminService,'data',async()=>structuredClone(records));t.mock.method(dailyRepository,'transaction',async(_id,action)=>action(scope));t.mock.method(dailyRepository,'existing',async()=>null);
 t.mock.method(dailyRepository,'saveAssignments',async(s,orderId,items)=>{assert.equal(s,scope);writes.push('distribution');for(const op of items){snapshot.routes.push({id:'real',orderId,styleOperationId:op.styleOperationId,moduleId:op.moduleId,active:true});snapshot.assignments.push(...op.workers.filter(w=>w.active).map(w=>({routeId:'real',workerId:w.workerId,units:w.units,assignedMinutes:null,active:true})));}});
 t.mock.method(dailyRepository,'saveAnalysis',async(s,input,result)=>{assert.equal(s,scope);writes.push('analysis');assert.equal(result.workers[0].summary.accumulatedLoad,'90');assert.ok(input.snapshot.routes.some(r=>r.id==='real'));return{id:'10',result};});
 const input={dayId:'1',operationsDraft:[{orderId:'2',styleOperationId:'22',moduleId:'2',workers:[{workerId:'1',units:'30'}]}]},preview=service.build(snapshot,records,input);assert.deepEqual(writes,[]);await service.save({input,revision:preview.revision,confirmed:true});assert.deepEqual(writes,['distribution','analysis']);assert.equal(records.habilidades[1].EsNatural,false);
});
