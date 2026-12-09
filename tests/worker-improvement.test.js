const test=require('node:test'),assert=require('node:assert/strict');
const {estimate}=require('../src/services/worker-improvement.service');
const {R,Fraction,metrics,sum}=require('../src/utils/fraction');

function operation(id,efficiency,required,extra={}){
 return{orderId:'1',moduleId:'1',styleOperationId:id,operationId:id,operationName:'Operación '+id,operationCode:'OP'+id,incomplete:false,impossible:false,metrics:metrics({quantity:R(100),efficiency:efficiency==null?null:R(efficiency),standardMinutes:efficiency==null?null:R(required).mul(efficiency).div(100),adjustedMinutes:R(required)}),...extra};
}
const worker=(operations,minutes='680')=>({absent:false,summary:metrics({availableMinutes:minutes==null?null:R(minutes)}),operations});
const exact=(values,key)=>new Fraction(BigInt(values.exact[key].numerator),BigInt(values.exact[key].denominator));
function wholeDay(value){
 const m=value.metrics,total=exact(m,'realPct').add(exact(m,'efficiencyImprovementPct')).add(exact(m,'unassignedPct'));
 assert.equal(total.compare(100),0);assert.equal(exact(m,'improvementPct').compare(exact(m,'efficiencyImprovementPct').add(exact(m,'unassignedPct'))),0);
 assert.equal(sum(value.operations.map(op=>exact(op.metrics,'standardDayPct'))).compare(exact(m,'realPct')),0);
 assert.equal(sum(value.operations.map(op=>exact(op.metrics,'improvementDayPct'))).compare(exact(m,'efficiencyImprovementPct')),0);
}

test('60 % de ocupación al 80 % da 48 % al estándar, 12 % por eficiencia y 40 % por asignar: 52 % de mejora total',()=>{
 const person=worker([operation('1','80','60')],'100'),source=JSON.stringify(person),value=estimate(person);
 assert.equal(value.status,'ESTIMADA');assert.equal(value.metrics.realPct,'48');assert.equal(value.metrics.efficiencyImprovementPct,'12');assert.equal(value.metrics.unassignedPct,'40');assert.equal(value.metrics.improvementPct,'52');assert.equal(value.metrics.assignedEfficiencyPct,'80');assert.equal(value.metrics.projectedMinutes,'60');assert.equal(value.operations[0].metrics.improvementPct,'20');assert.match(value.note,/no mide inactividad observada/);wholeDay(value);assert.equal(JSON.stringify(person),source);
 assert.equal(value.operations[0].metrics.improvementDayPct,'12');
 assert.equal(value.completion.status,'TAREA_CUBIERTA');assert.equal(value.completion.metrics.missingMinutes,'0');assert.equal(value.completion.metrics.requiredEfficiencyPct,'48');assert.equal(value.completion.metrics.efficiencyGapPoints,'0');
});

test('La jornada completa al 80 % tiene 20 % de mejora por eficiencia y ningún tiempo por asignar',()=>{
 const value=estimate(worker([operation('1','80','680')]));
 assert.equal(value.metrics.realPct,'80');assert.equal(value.metrics.efficiencyImprovementPct,'20');assert.equal(value.metrics.unassignedPct,'0');assert.equal(value.metrics.improvementPct,'20');wholeDay(value);
});

test('Dos operaciones ponderan sus tiempos y conservan la parte de jornada todavía sin asignar',()=>{
 const value=estimate(worker([operation('1','80','100'),operation('2','60','300')],'1000'));
 assert.equal(value.metrics.assignedEfficiencyPct,'65');assert.equal(value.metrics.realPct,'26');assert.equal(value.metrics.efficiencyImprovementPct,'14');assert.equal(value.metrics.unassignedPct,'60');assert.equal(value.metrics.improvementPct,'74');assert.equal(value.metrics.projectedMinutes,'400');assert.deepEqual(value.operations.map(op=>op.metrics.improvementPct),['20','40']);assert.deepEqual(value.operations.map(op=>op.position),[1,2]);wholeDay(value);
});

test('Compartir líneas y exceder la jornada conserva una sola disponibilidad y no inventa tiempo por asignar',()=>{
 const person=worker([operation('1','80','250'),operation('2','60','750',{orderId:'2',moduleId:'2'})]),value=estimate(person);
 assert.equal(value.metrics.realPct,'65');assert.equal(value.metrics.efficiencyImprovementPct,'35');assert.equal(value.metrics.unassignedPct,'0');assert.equal(value.metrics.improvementPct,'35');assert.equal(value.metrics.projectedMinutes,'680');assert.deepEqual(value.operations.map(op=>op.metrics.projectedMinutes),['170','510']);assert.deepEqual(value.operations.map(op=>op.metrics.requiredMinutes),['250','750']);assert.equal(person.summary.availableMinutes,'680');assert.ok(value.operations.every(op=>!Object.hasOwn(op,'assignedMinutes')));wholeDay(value);
});

test('Sin cantidades, SAM o eficiencia completos no considera el tiempo desconocido como tiempo por asignar',()=>{
 for(const field of ['quantity','standardMinutes','adjustedMinutes','efficiency']){
  const person=worker([operation('1','80','100'),operation('2','60','300')]);person.operations[1].metrics[field]=null;
  const value=estimate(person);assert.equal(value.status,'DATOS_PENDIENTES',field);
  for(const key of ['realPct','efficiencyImprovementPct','unassignedPct','improvementPct'])assert.equal(value.metrics[key],null,key);
  assert.equal(value.completion.status,'DATOS_PENDIENTES');assert.equal(value.completion.metrics.missingMinutes,null);assert.equal(value.completion.metrics.efficiencyGapPoints,null);
  assert.ok(value.operations.every(op=>op.metrics.projectedMinutes==null));
  assert.ok(value.operations.every(op=>op.metrics.improvementDayPct==null));
 }
 assert.equal(estimate(worker([operation('1','80','100',{incomplete:true})])).status,'DATOS_PENDIENTES');
});

test('Sin unidades asignadas la jornada está 100 % por asignar sin suponer una eficiencia',()=>{
 const zero=operation('2',null,'0');zero.metrics.quantity='0';zero.metrics.exact.quantity={numerator:'0',denominator:'1'};
 const value=estimate(worker([operation('1','80','100'),zero],'100'));assert.equal(value.metrics.realPct,'80');assert.equal(value.operations.length,1);wholeDay(value);
 for(const operations of [[],[zero]]){
  const empty=estimate(worker(operations));assert.equal(empty.status,'SIN_ASIGNACIONES');assert.equal(empty.metrics.realPct,'0');assert.equal(empty.metrics.efficiencyImprovementPct,'0');assert.equal(empty.metrics.unassignedPct,'100');assert.equal(empty.metrics.improvementPct,'100');assert.equal(empty.metrics.assignedEfficiencyPct,null);wholeDay(empty);
 }
});

test('Eficiencia cero, ausencia y falta de disponibilidad no se convierten en mejora del 100 %',()=>{
 const zero=operation('1','0','100',{impossible:true});zero.metrics.adjustedMinutes=null;
 const value=estimate(worker([zero]));assert.equal(value.status,'SIN_CAPACIDAD');assert.equal(value.metrics.realPct,null);assert.equal(value.metrics.unassignedPct,null);assert.equal(value.operations[0].metrics.improvementPct,'100');
 const person=worker([operation('1','80','100')]);person.absent=true;assert.equal(estimate(person).status,'AUSENTE');assert.equal(estimate(person).metrics.improvementPct,null);person.absent=false;person.summary=metrics({availableMinutes:R(0)});assert.equal(estimate(person).status,'SIN_DISPONIBILIDAD');assert.equal(estimate(person).metrics.improvementPct,null);person.summary=metrics({availableMinutes:null});assert.equal(estimate(person).status,'DATOS_PENDIENTES');
});

test('Superar el 100 % de eficiencia no absorbe el tiempo que sigue sin carga asignada',()=>{
 const person=worker([operation('1','120','60')],'100'),value=estimate(person);
 assert.equal(value.metrics.assignedEfficiencyPct,'120');assert.equal(value.metrics.realPct,'60');assert.equal(value.metrics.realBarPct,'60');assert.equal(value.metrics.efficiencyImprovementPct,'0');assert.equal(value.metrics.unassignedPct,'40');assert.equal(value.metrics.improvementPct,'40');assert.equal(value.metrics.excessPct,'20');assert.equal(value.operations[0].metrics.efficiency,'120');assert.equal(value.operations[0].metrics.improvementPct,'0');assert.equal(person.operations[0].metrics.efficiency,'120');wholeDay(value);
});

test('Una operación sobre el estándar no oculta la mejora pendiente en otra operación',()=>{
 const value=estimate(worker([operation('1','150','25'),operation('2','50','25')],'100'));
 assert.equal(value.metrics.assignedEfficiencyPct,'100');assert.equal(value.metrics.realPct,'37.5');assert.equal(value.metrics.efficiencyImprovementPct,'12.5');assert.equal(value.metrics.unassignedPct,'50');assert.equal(value.metrics.improvementPct,'62.5');assert.deepEqual(value.operations.map(op=>op.metrics.improvementPct),['0','50']);wholeDay(value);
});

test('Los tres tramos fraccionarios suman exactamente una jornada al limitar las cargas a la disponibilidad',()=>{
 const person=worker([operation('1','80',R(1).div(3)),operation('2','60',R(2).div(3))],R(1).div(2));
 const value=estimate(person),total=sum(value.operations.map(op=>exact(op.metrics,'projectedMinutes')));
 assert.equal(total.compare(R(1).div(2)),0);assert.equal(exact(value.metrics,'realPct').compare(R(200).div(3)),0);assert.equal(exact(value.metrics,'efficiencyImprovementPct').compare(R(100).div(3)),0);assert.equal(value.metrics.unassignedPct,'0');assert.equal(exact(value.operations[0].metrics,'projectedMinutes').compare(R(1).div(6)),0);wholeDay(value);
});

test('Una tarea completa al 80 % de eficiencia tiene 20 % de deficiencia para terminar, no 25 % de sobrecarga',()=>{
 const person=worker([operation('1','80','125')],'100'),source=JSON.stringify(person),value=estimate(person),task=value.completion;
 assert.equal(task.status,'DEFICIENCIA_TAREA');assert.equal(task.metrics.shortfallPct,'20');assert.equal(task.metrics.missingPct,'25');assert.equal(task.metrics.missingMinutes,'25');assert.equal(task.metrics.standardExcessMinutes,'0');assert.equal(task.metrics.currentEfficiencyPct,'80');assert.equal(task.metrics.requiredEfficiencyPct,'100');assert.equal(task.metrics.efficiencyGapPoints,'20');assert.equal(JSON.stringify(person),source);
});

test('Con todas las eficiencias en 100 % o más, el tiempo excedido se identifica como sobrecarga de trabajo',()=>{
 for(const efficiency of ['100','120']){
  const value=estimate(worker([operation('1',efficiency,'125')],'100')),task=value.completion;
  assert.equal(task.status,'SOBRECARGA_TRABAJO');assert.equal(task.metrics.missingMinutes,'25');assert.equal(task.metrics.missingPct,'25');assert.equal(task.metrics.shortfallPct,'20');
 }
});

test('Una eficiencia baja en una mezcla no queda oculta por un promedio de 100 %',()=>{
 const value=estimate(worker([operation('1','150','60'),operation('2','50','60')],'100'));
 assert.equal(value.metrics.assignedEfficiencyPct,'100');assert.equal(value.completion.status,'DEFICIENCIA_TAREA');assert.equal(value.completion.metrics.missingMinutes,'20');assert.equal(value.completion.metrics.standardExcessMinutes,'20');assert.equal(value.completion.exceedsStandard,true);assert.equal(value.completion.metrics.currentEfficiencyPct,'100');assert.equal(value.completion.metrics.requiredEfficiencyPct,'120');assert.equal(value.completion.metrics.efficiencyGapPoints,'20');
});

test('La comparación con el 100 % es exacta y no cuenta habilidades u operaciones con cero unidades',()=>{
 const near=estimate(worker([operation('1','99.999999999999999999999999','125')],'100'));
 assert.equal(near.completion.status,'DEFICIENCIA_TAREA');
 const zero=operation('2','20','0');zero.metrics=metrics({quantity:R(0),efficiency:R(20),standardMinutes:R(0),adjustedMinutes:R(0)});
 assert.equal(estimate(worker([operation('1','100','125'),zero],'100')).completion.status,'SOBRECARGA_TRABAJO');
 const absent=worker([operation('1','80','125')],'100');absent.absent=true;assert.equal(estimate(absent).completion.status,'AUSENTE');assert.equal(estimate(absent).completion.metrics.missingMinutes,null);
 assert.equal(estimate(worker([operation('1','80','125')],'0')).completion.status,'SIN_DISPONIBILIDAD');
});
