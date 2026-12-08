const {R,sum,metrics}=require('../utils/fraction');

function evaluate(snapshot,workers,operations,requested=null){
  const alternatives=[],blocked=[];
  // Natural assignments define current modules. The optional profile module is
  // only a reference for a person without assigned natural work that day.
  const currentModule=(worker,moduleId)=>{
    const assigned=worker.rows.filter(row=>row.natural&&row.quantity?.compare(0)>0&&row.moduleId);
    return assigned.length?assigned.some(row=>row.moduleId===moduleId):moduleId===worker.profile.moduleId;
  };
  const create=(worker,moduleId,orderId,ops,label)=>{
    const module=snapshot.modules.find(row=>row.id===moduleId);
    if(!module?.active||currentModule(worker,moduleId))return null;
    if(!snapshot.authorizations.some(row=>row.workerId===worker.id&&row.moduleId===moduleId&&row.authorized))return null;
    const costs=[];
    for(const op of ops){
      const skill=snapshot.skills.find(row=>row.active&&row.workerId===worker.id&&row.operationId===op.operationId);
      let sam,efficiency;try{sam=R(op.sam);efficiency=R(skill?.efficiency);}catch{return null;}
      if(sam.compare(0)<=0||efficiency.compare(0)<=0)return null;
      costs.push(sam.div(efficiency.div(100)).mul(op.repeats));
    }
    const cost=sum(costs);if(!ops.length||cost.compare(0)<=0)return null;
    return{workerId:worker.id,workerName:worker.profile.fullName,moduleId,moduleName:module.name,orderId,label,operationIds:ops.map(op=>op.operationId),styleOperationIds:ops.map(op=>op.styleOperationId),mutuallyExclusive:true,authorized:true,assignmentChanged:false,metrics:metrics({remainingMinutes:worker.remaining,costPerGarment:cost,additionalGarments:worker.remaining.div(cost)})};
  };
  for(const worker of workers){
    if(!worker.profile.active||worker.absent||worker.incomplete||worker.impossible||!worker.remaining||worker.remaining.compare(0)<=0)continue;
    for(const op of operations){
      if(!op.moduleId||currentModule(worker,op.moduleId))continue;
      const candidate=create(worker,op.moduleId,op.orderId,[op],op.name);
      if(candidate)alternatives.push(candidate);
      else if(snapshot.skills.some(skill=>skill.active&&skill.workerId===worker.id&&skill.operationId===op.operationId)&&!snapshot.authorizations.some(row=>row.authorized&&row.workerId===worker.id&&row.moduleId===op.moduleId))blocked.push({workerId:worker.id,moduleId:op.moduleId,reason:'Falta autorización de apoyo para esta jornada y módulo.'});
    }
  }
  let selected=null;
  if(requested){
    const worker=workers.find(row=>row.id===requested.workerId);
    const selectedIds=requested.styleOperationIds||requested.operationIds;
    const ops=operations.filter(op=>op.moduleId===requested.moduleId&&(!requested.orderId||op.orderId===requested.orderId)&&selectedIds.includes(requested.styleOperationIds?op.styleOperationId:op.operationId));
    const sameOrder=new Set(ops.map(op=>op.orderId));
    if(!worker||worker.incomplete||worker.impossible||worker.absent||!worker.remaining||worker.remaining.compare(0)<=0)selected={calculable:false,reason:'No existe capacidad disponible confirmada del operario.'};
    else if(!ops.length||ops.length!==selectedIds.length||sameOrder.size!==1)selected={calculable:false,reason:'Selecciona pasos concretos de una sola orden diaria y del módulo indicado.'};
    else{const result=create(worker,requested.moduleId,ops[0].orderId,ops,'Apoyo en varias operaciones');selected=result?{calculable:true,...result}:{calculable:false,reason:'Revisa habilidad, eficiencia y autorización de apoyo.'};}
  }
  return{alternatives,blocked:[...new Map(blocked.map(row=>[row.workerId+':'+row.moduleId,row])).values()],selected,note:'Cada alternativa utiliza el mismo saldo disponible. Son recomendaciones independientes y no se suman ni modifican asignaciones reales.'};
}
module.exports={evaluate};
