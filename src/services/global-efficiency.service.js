const { R,sum,metrics }=require('../utils/fraction');
const key=row=>[row.orderId,row.moduleId,row.workerId].join(':');
const rational=value=>{try{return value==null?null:R(value);}catch{return null;}};

// Provisional engineering formula. Only explicitly recorded, valid minutes
// enter this service. Required workload and theoretical capacity are not time worked.
function calculate({workers,rows,budgets,moduleIds}) {
  const workerMap=new Map(workers.map(worker=>[worker.id,worker]));
  const invalidWorkers=new Set();
  for(const worker of workers){const own=budgets.filter(row=>row.workerId===worker.id),values=own.map(row=>rational(row.minutes));if(values.some(value=>value==null||value.compare(0)<0)||worker.available==null||sum(values.filter(Boolean)).compare(worker.available)>0)invalidWorkers.add(worker.id);const minutes=rows.filter(row=>row.workerId===worker.id).map(row=>rational(row.assignedMinutes));if(minutes.some(value=>value&&value.compare(0)<0)||worker.available!=null&&sum(minutes.filter(Boolean)).compare(worker.available)>0)invalidWorkers.add(worker.id);}
  return moduleIds.map(moduleId=>{
    const ownRows=rows.filter(row=>row.moduleId===moduleId),ownBudgets=budgets.filter(row=>row.moduleId===moduleId),reasons=[];
    const seen=new Set();for(const budget of ownBudgets){if(seen.has(key(budget)))reasons.push('Distribución de mano de obra duplicada.');seen.add(key(budget));if(!workerMap.has(budget.workerId)||invalidWorkers.has(budget.workerId))reasons.push('La distribución excede o desconoce la disponibilidad individual.');}
    for(const row of ownRows){const quantity=rational(row.quantity),assigned=rational(row.assignedMinutes),efficiency=rational(row.efficiency),budget=ownBudgets.find(item=>key(item)===key(row));if(!budget&&quantity?.compare(0)!==0)reasons.push('Faltan minutos de mano de obra considerados para una persona y orden diaria.');if(quantity==null)reasons.push('Falta la cantidad asignada a una operación.');if(quantity?.compare(0)>0&&(row.routeValid===false||row.natural===false))reasons.push('La asignación natural o su módulo de ejecución no son válidos.');if(quantity?.compare(0)>0&&(assigned==null||efficiency==null))reasons.push('Faltan minutos asignados o una eficiencia medida.');if(efficiency&&efficiency.compare(0)<0)reasons.push('La eficiencia no es válida.');if(invalidWorkers.has(row.workerId))reasons.push('La distribución excede la disponibilidad individual.');}
    let numerator=R(0),denominator=R(0);
    for(const budget of ownBudgets){const minutes=rational(budget.minutes),group=ownRows.filter(row=>key(row)===key(budget));if(!minutes||minutes.compare(0)<0){reasons.push('Minutos considerados inválidos.');continue;}denominator=denominator.add(minutes);const allocated=sum(group.map(row=>rational(row.assignedMinutes)).filter(Boolean));if(allocated.compare(minutes)>0)reasons.push('Los minutos por operación exceden la mano de obra considerada.');for(const row of group){const time=rational(row.assignedMinutes),eff=rational(row.efficiency);if(time&&time.compare(0)>0){if(!eff||eff.compare(0)<0)reasons.push('No existe eficiencia válida para minutos registrados.');else numerator=numerator.add(time.mul(eff.div(100)));}}}
    if(!ownRows.length||denominator.compare(0)<=0)reasons.push('No existe una distribución de minutos calculable.');
    const valid=reasons.length===0;
    return{moduleId,label:'EFICIENCIA GLOBAL ESTIMADA',engineeringPending:true,status:valid?'ESTIMADA':'NO_CALCULABLE',reasons:[...new Set(reasons)],metrics:metrics({value:valid?numerator.div(denominator).mul(100):null,standardMinutesEarned:valid?numerator:null,laborMinutesConsidered:valid?denominator:null})};
  });
}
module.exports={calculate};
