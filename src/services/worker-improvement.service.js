const {R,Fraction,sum,metrics,nonnegative}=require('../utils/fraction');

function exact(values,key){
 if(values?.[key]==null)return null;
 try{const value=values.exact?.[key];return value?new Fraction(BigInt(value.numerator),BigInt(value.denominator)):R(values[key]);}catch{return null;}
}
const capped=value=>value.compare(100)>0?R(100):value;

// Project one daily budget across all assigned operations. These are estimates,
// not observed idle/worked minutes or the engineering global-efficiency metric.
function estimate(worker){
 const items=worker.operations.filter(row=>{const quantity=exact(row.metrics,'quantity');return quantity==null||quantity.compare(0)>0;}).map((row,index)=>{
  const quantity=exact(row.metrics,'quantity'),efficiency=exact(row.metrics,'efficiency'),required=exact(row.metrics,'adjustedMinutes'),standard=exact(row.metrics,'standardMinutes');
  const complete=quantity?.compare(0)>0&&efficiency?.compare(0)>0&&required?.compare(0)>0&&standard?.compare(0)>0&&!row.incomplete&&!row.impossible;
  return{row,quantity,efficiency,required,standard,complete,position:index+1};
 });
 const available=exact(worker.summary,'availableMinutes');
 let status='DATOS_PENDIENTES',scale=null,considered=null,assignedEfficiency=null,real=null,efficiencyGap=null,unassigned=null,excess=null,completion=null;
 if(worker.absent)status='AUSENTE';
 else if(available==null)status='DATOS_PENDIENTES';
 else if(available.compare(0)<=0)status='SIN_DISPONIBILIDAD';
 else if(!items.length){
  status='SIN_ASIGNACIONES';considered=R(0);real=R(0);efficiencyGap=R(0);unassigned=R(100);
 }else if(items.some(item=>item.quantity?.compare(0)>0&&item.efficiency?.compare(0)===0))status='SIN_CAPACIDAD';
 else if(items.every(item=>item.complete)){
  const required=sum(items.map(item=>item.required));
  scale=required.compare(available)>0?available.div(required):R(1);
  considered=required.mul(scale);
  assignedEfficiency=sum(items.map(item=>item.required.mul(scale).mul(item.efficiency))).div(considered);
  // Above-standard efficiency neither consumes unassigned time nor cancels
  // another operation's improvement opportunity.
  const credited=sum(items.map(item=>item.required.mul(scale).mul(capped(item.efficiency).div(100))));
  real=credited.div(available).mul(100);
  efficiencyGap=considered.sub(credited).div(available).mul(100);
  unassigned=available.sub(considered).div(available).mul(100);
  excess=sum(items.map(item=>item.required.mul(scale).mul(nonnegative(item.efficiency.sub(100))))).div(considered);
  status='ESTIMADA';
  const standardTotal=sum(items.map(item=>item.standard)),missing=nonnegative(required.sub(available)),standardMissing=nonnegative(standardTotal.sub(available)),requiredEfficiency=standardTotal.div(available).mul(100);
  const taskStatus=missing.compare(0)>0?(items.some(item=>item.efficiency.compare(100)<0)?'DEFICIENCIA_TAREA':'SOBRECARGA_TRABAJO'):'TAREA_CUBIERTA';
  completion={status:taskStatus,exceedsStandard:standardMissing.compare(0)>0,metrics:metrics({missingMinutes:missing,missingPct:missing.div(available).mul(100),shortfallPct:missing.div(required).mul(100),standardExcessMinutes:standardMissing,currentEfficiencyPct:assignedEfficiency,requiredEfficiencyPct:requiredEfficiency,efficiencyGapPoints:nonnegative(requiredEfficiency.sub(assignedEfficiency))}),note:taskStatus==='DEFICIENCIA_TAREA'?'Hay operaciones con eficiencia menor al 100 %. La eficiencia requerida es una referencia media para el conjunto de operaciones asignadas, no un incremento idéntico para cada operación.':taskStatus==='SOBRECARGA_TRABAJO'?'Todas sus operaciones asignadas tienen eficiencia del 100 % o más y la carga aún supera la jornada.':'La tarea asignada cabe en la jornada con las eficiencias actuales.'};
 }
 const total=efficiencyGap==null?null:efficiencyGap.add(unassigned);
 const notes={
  ESTIMADA:'Proyección de la jornada completa con todas sus órdenes activas. El área de mejora total suma la mejora por eficiencia y el tiempo por asignar; no mide inactividad observada.',
  DATOS_PENDIENTES:'Completa las unidades, SAM, eficiencias y líneas pendientes para calcular la jornada. No se supone que el tiempo desconocido esté por asignar.',
  SIN_ASIGNACIONES:'Sin operaciones con unidades asignadas, toda la jornada queda por asignar en esta proyección. No se supone una eficiencia del 100 %.',
  AUSENTE:'El operario tiene una ausencia registrada.',
  SIN_DISPONIBILIDAD:'No hay una jornada disponible para esta proyección.',
  SIN_CAPACIDAD:'Hay una operación asignada con eficiencia de 0 %; la distribución de la jornada queda por definir.'
 };
 completion??={status,exceedsStandard:null,note:notes[status],metrics:metrics({missingMinutes:null,missingPct:null,shortfallPct:null,standardExcessMinutes:null,currentEfficiencyPct:null,requiredEfficiencyPct:null,efficiencyGapPoints:null})};
 return{label:'Área de mejora de la jornada',status,note:notes[status],completion,metrics:metrics({
  realPct:real,efficiencyImprovementPct:efficiencyGap,unassignedPct:unassigned,improvementPct:total,
  assignedEfficiencyPct:assignedEfficiency,excessPct:excess,projectedMinutes:considered,referencePct:R(100),
  realBarPct:real,improvementBarPct:efficiencyGap,unassignedBarPct:unassigned
 }),operations:items.map(item=>{
  const{row,efficiency,required}=item,validEfficiency=efficiency?.compare(0)>=0,projected=scale&&item.complete?required.mul(scale):null;
  return{key:row.orderId+':'+row.styleOperationId,position:item.position,orderId:row.orderId,poNumber:row.poNumber??null,moduleId:row.moduleId,styleOperationId:row.styleOperationId,operationId:row.operationId,name:row.operationName,code:row.operationCode,complete:Boolean(item.complete),metrics:metrics({efficiency:validEfficiency?efficiency:null,improvementPct:validEfficiency?nonnegative(R(100).sub(efficiency)):null,requiredMinutes:required,projectedMinutes:projected,standardDayPct:projected?projected.mul(capped(efficiency)).div(available):null,improvementDayPct:projected?projected.mul(nonnegative(R(100).sub(efficiency))).div(available):null,dayPct:required!=null&&available?.compare(0)>0?required.div(available).mul(100):null})};
 })};
}
module.exports={estimate};
