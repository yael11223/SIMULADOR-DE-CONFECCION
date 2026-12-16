const {createHash}=require('node:crypto');
const repository=require('../repositories/daily.repository');
const queue=require('./order-queue.service');
const engine=require('./daily-engine');
const validator=require('../validators/daily');
const {failure,object}=require('../validators/input');
const {R,sum}=require('../utils/fraction');
const {allowsArea}=require('../utils/module-scope');
const missing=()=>Object.assign(new Error('Jornada u orden diaria no encontrada.'),{status:404});
async function snapshot(dayId,scope=null){const value=await repository.snapshot(dayId,scope);if(!value)throw missing();return value;}
async function day(dayId){return snapshot(validator.big(dayId,'Jornada'));}
async function saveDay(payload,dayId=null,actor){const value=validator.day(payload);if(dayId){dayId=validator.big(dayId);return queue.transaction(dayId,async scope=>{if(actor&&value.minutes!=='675'&&await require('../repositories/shift.repository').hasCalendar(dayId,scope))throw failure('La jornada publicada de 07:00 a 19:00 debe conservar 675 minutos netos.');const result=await repository.saveDay(value,dayId,scope);if(!result)throw missing();const activated=await queue.activateAvailable(scope);return{...result,activated};});}return repository.saveDay(value);}
async function availability(dayId,payload){dayId=validator.big(dayId);const rows=validator.availability(payload);return repository.transaction(dayId,async scope=>{const data=await snapshot(dayId,scope);for(const row of rows)if(!data.workers.some(worker=>worker.id===row.workerId))throw failure('Selecciona un operario registrado.');await repository.availability(scope,dayId,rows);return{saved:true};});}
async function concludeOrder(orderId,payload={},actor){
 if(actor)return require('./order-lifecycle.service').conclude(orderId,payload,actor);
 object(payload,[]);orderId=validator.big(orderId,'Orden diaria');const dayId=await repository.orderDay(orderId);if(!dayId)throw missing();
 return queue.transaction(dayId,async scope=>{if(!await repository.concludeOrder(scope,dayId,orderId))throw missing();const activated=await queue.activateAvailable(scope);return{id:orderId,dayId,active:false,activated,message:'Orden concluida. Se activó la siguiente PO disponible; su distribución e historial se conservaron.'};});
}
async function removeOrder(orderId){
 orderId=validator.big(orderId,'Orden diaria');const dayId=await repository.orderDay(orderId);if(!dayId)throw missing();
 const inUse=()=>Object.assign(new Error('La orden tiene análisis guardados o referencias que deben conservarse. Puedes desactivarla desde Editar, quitando la marca Activa.'),{status:409});
 return queue.transaction(dayId,async scope=>{
  let result;
  try{result=await repository.removeOrder(scope,dayId,orderId);}catch(error){if(error.number===547)throw inUse();throw error;}
  if(result.used)throw inUse();if(!result.changed)throw missing();
  const activated=await queue.activateAvailable(scope);
  return{id:orderId,dayId,activated,message:'Orden eliminada junto con su distribución. La secuencia de PO se actualizó; la jornada y los catálogos se conservaron.'};
 });
}
async function saveOrder(payload,orderId=null,actor){
 const value=validator.order(payload);if(orderId)orderId=validator.big(orderId,'Orden diaria');
 if(!value.moduleIds.length)throw failure('Selecciona la línea de producción de la orden.');
 if(!orderId&&actor&&!['admin','administrativos'].includes(actor.role))throw Object.assign(Error('Solo el Administrador y el Coordinador de área pueden registrar PO.'),{status:403});
 return queue.transaction(value.dayId,async scope=>{
  const data=await snapshot(value.dayId,scope),previous=orderId?data.orders.find(order=>order.id===orderId):null;
  if(!data.day.active)throw failure('Selecciona una jornada activa para programar sus PO.');
  if(orderId&&!previous)throw missing();
  value.poNumber=Object.hasOwn(value,'poNumber')?value.poNumber:previous?.poNumber??null;
  if(!value.poNumber&&(!previous||previous.poNumber))throw failure('Captura el ID de PO. Debe ser único en todo el sistema.');
  if(value.poNumber){const owner=await repository.poNumberOwner(value.poNumber,scope);if(owner&&owner.id!==orderId)throw Object.assign(Error('El ID de PO «'+value.poNumber+'» ya está registrado. Utiliza uno diferente.'),{status:409});}
  if(previous?.closed&&!previous.active&&!previous.waiting&&value.active)throw Object.assign(Error('Una PO concluida conserva su cierre. Registra una nueva PO para programar otra producción.'),{status:409});
  if(previous&&previous.styleId!==value.styleId)throw failure('Para cambiar de estilo registra otra orden diaria.');
  if(previous&&!previous.active&&value.active&&actor&&!['admin','administrativos'].includes(actor.role))throw Object.assign(Error('Solo el Administrador y el Coordinador de área pueden reactivar órdenes.'),{status:403});
  const style=await require('../repositories/production.repository').snapshot(value.styleId,scope);
  if(!style?.style.active)throw failure('Selecciona un estilo activo.');
  if(value.moduleIds.some(id=>!data.modules.some(module=>module.id===id&&module.active)))throw failure('Selecciona líneas activas.');
  const sameLines=previous&&previous.moduleIds.length===value.moduleIds.length&&previous.moduleIds.every(id=>value.moduleIds.includes(id));
  if(previous&&actor&&!['admin','administrativos'].includes(actor.role)&&(!sameLines||Boolean(previous.active||previous.waiting)!==value.active))throw Object.assign(Error('Solo el Administrador y el Coordinador de área pueden cambiar la secuencia de PO.'),{status:403});
  if(previous)for(const route of data.routes.filter(row=>row.active&&row.orderId===orderId)){
   const assignments=data.assignments.filter(row=>row.active&&row.routeId===route.id);
   if(!value.moduleIds.includes(route.moduleId)&&assignments.length)throw failure('Actualiza explícitamente la distribución antes de retirar una línea con asignaciones.');
   const op=data.operations.find(op=>op.id===route.styleOperationId);
   if(op&&sum(assignments.filter(row=>row.units!=null).map(row=>R(row.units))).compare(R(value.quantity).mul(op.repeats))>0)throw failure('Reduce primero las unidades distribuidas antes de disminuir la orden diaria.');
  }
  const keepActive=Boolean(previous?.active&&sameLines&&value.active);
  let saved;
  try{saved=await repository.saveOrder(scope,{...value,active:keepActive,waiting:value.active&&!keepActive,newSequence:Boolean(previous&&value.active&&(!sameLines||!previous.active&&!previous.waiting))},orderId);}
  catch(error){if([2601,2627].includes(error.number))throw Object.assign(Error('Ese ID de PO ya está registrado. Utiliza uno diferente.'),{status:409});throw error;}
  const activated=await queue.activateAvailable(scope),schedule=await queue.schedule(scope),current=schedule.filter(row=>row.orderId===saved.id);
  const active=current.some(row=>row.active),waiting=current.some(row=>row.waiting);
  return{...saved,poNumber:value.poNumber,active,waiting,activated,positions:current.map(row=>({moduleId:row.moduleId,position:row.position})),message:active?'PO activa. Sus operaciones están disponibles.':waiting?'PO registrada en espera. Se activará automáticamente al concluir la anterior de su línea.':'PO guardada fuera de la secuencia.'};
 });
}
async function orderDetails(orderId) {
 orderId=validator.big(orderId);const dayId=await repository.orderDay(orderId);if(!dayId)throw missing();
 const data=await snapshot(dayId),order=data.orders.find(row=>row.id===orderId),style=data.styles.find(row=>row.id===order.styleId);
 const value=(input,zero=false)=>{try{const n=R(input);return n.compare(0)>=(zero?0:1)?n:null;}catch{return null;}};
 return {day:data.day,order,style,modules:data.modules.filter(module=>order.moduleIds.includes(module.id)),areas:data.areas,
 operations:data.operations.filter(op=>op.styleId===order.styleId).map(op=>{
  const route=data.routes.find(row=>row.active&&row.orderId===order.id&&row.styleOperationId===op.id);
  const saved=route?data.assignments.filter(row=>row.routeId===route.id&&row.active):[];
  const profiles=data.workers.filter(worker=>(worker.active&&data.skills.some(skill=>skill.workerId===worker.id&&skill.operationId===op.operationId&&skill.active&&skill.natural))||saved.some(row=>row.workerId===worker.id));
  return {...op,moduleId:route?.moduleId??null,requiredUnits:R(order.quantity).mul(op.repeats).decimal(),workers:profiles.map(worker=>{
   const entry=saved.find(row=>row.workerId===worker.id),skill=data.skills.find(row=>row.workerId===worker.id&&row.operationId===op.operationId);
   const availability=data.availability.find(row=>row.workerId===worker.id),available=availability?.absent?R(0):value(availability?.minutes,true),sam=value(op.sam),efficiency=value(skill?.efficiency,true);
   return {...worker,natural:Boolean(worker.active&&skill?.active&&skill.natural),efficiency:skill?.efficiency??null,units:entry?.units??null,assignedMinutes:entry?.assignedMinutes??null,recorded:Boolean(entry),
    metrics:require('../utils/fraction').metrics({availableMinutes:available,standardTask:available&&sam?available.div(sam):null,deficiency:efficiency?require('../utils/fraction').nonnegative(R(100).sub(efficiency)):null})};
  })};
 })};
}
async function assignments(orderId,payload){orderId=validator.big(orderId);const value=validator.assignments(payload),dayId=await repository.orderDay(orderId);if(!dayId)throw missing();return repository.transaction(dayId,async scope=>{const data=await snapshot(dayId,scope),order=data.orders.find(row=>row.id===orderId);if(!order?.active)throw failure('La orden diaria está inactiva.');const prepared=[];
 for(const item of value.operations){const op=data.operations.find(row=>row.id===item.styleOperationId&&row.styleId===order.styleId);if(!op)throw failure('La operación no corresponde al estilo de la orden diaria.');const previous=data.routes.find(row=>row.active&&row.orderId===orderId&&row.styleOperationId===op.id);if(!item.moduleId){if(previous||item.workers.some(row=>row.units!=null||row.assignedMinutes!=null))throw failure('Selecciona la línea de '+op.name+'.');continue;}const module=data.modules.find(row=>row.id===item.moduleId);if(!module?.active||!order.moduleIds.includes(module.id)||!allowsArea(module.areaId,op.areaId)||!data.areas.some(area=>area.id===op.areaId&&area.active))throw failure('Elige una línea de la orden y registra un módulo válido para la operación.');const previousRows=previous?data.assignments.filter(row=>row.active&&row.routeId===previous.id):[];const moving=previous&&previous.moduleId!==item.moduleId;if(moving&&previousRows.some(row=>!item.workers.some(worker=>worker.workerId===row.workerId)))throw failure('Confirma todas las asignaciones existentes al cambiar la línea.');for(const worker of item.workers){if(worker.active!==false&&!data.workers.some(row=>row.id===worker.workerId&&row.active&&data.skills.some(skill=>skill.active&&skill.workerId===row.id&&skill.operationId===op.operationId)))throw failure('Solo se asignan operarios con una habilidad activa registrada.');if(worker.units==='0'&&worker.assignedMinutes!=null&&R(worker.assignedMinutes).compare(0)>0)throw failure('Una asignación de cero unidades no puede registrar minutos operativos positivos.');}
 const effective=new Map((moving?[]:previousRows).map(row=>[row.workerId,{workerId:row.workerId,units:row.units,assignedMinutes:row.assignedMinutes}]));for(const worker of item.workers){if(worker.active===false)effective.delete(worker.workerId);else effective.set(worker.workerId,worker);}if(sum([...effective.values()].filter(row=>row.units!=null).map(row=>R(row.units))).compare(R(order.quantity).mul(op.repeats))>0)throw failure('La distribución de '+op.name+' excede las unidades requeridas.');prepared.push({...item,operationId:op.operationId,routeId:previous?.id,newRoute:!previous||moving,effective:[...effective.values()]});
 }
 // Validate recorded operational minutes across all active orders, not the
 // required workload. Quantity-based overloads remain analyzable.
 const activeOrderIds=new Set(data.orders.filter(row=>row.active).map(row=>row.id));const other=[];for(const route of data.routes.filter(row=>row.active&&activeOrderIds.has(row.orderId))){if(route.orderId===orderId&&prepared.some(op=>op.styleOperationId===route.styleOperationId))continue;other.push(...data.assignments.filter(row=>row.active&&row.routeId===route.id));}const all=[...other,...prepared.flatMap(op=>op.effective)];for(const workerId of new Set(all.map(row=>row.workerId))){const time=sum(all.filter(row=>row.workerId===workerId&&row.assignedMinutes!=null).map(row=>R(row.assignedMinutes)));const availability=data.availability.find(row=>row.workerId===workerId);if(time.compare(0)>0&&(!availability||availability.absent||time.compare(availability.minutes)>0))throw failure('Los minutos operativos registrados exceden la disponibilidad única del operario.');}await repository.saveAssignments(scope,orderId,prepared);return{saved:true};});}
async function budgets(dayId,payload){dayId=validator.big(dayId);const rows=validator.budgets(payload);return repository.transaction(dayId,async scope=>{const data=await snapshot(dayId,scope);for(const row of rows){const order=data.orders.find(order=>order.id===row.orderId&&order.active);if(!order?.moduleIds.includes(row.moduleId)||!data.workers.some(worker=>worker.id===row.workerId&&worker.active))throw failure('Revisa orden diaria, línea y operario de la distribución.');}const merged=new Map(data.budgets.filter(row=>data.orders.some(order=>order.active&&order.id===row.orderId)).map(row=>[[row.orderId,row.moduleId,row.workerId].join(':'),row]));for(const row of rows)merged.set([row.orderId,row.moduleId,row.workerId].join(':'),row);for(const workerId of new Set([...merged.values()].map(row=>row.workerId))){const time=sum([...merged.values()].filter(row=>row.workerId===workerId).map(row=>R(row.minutes))),saved=data.availability.find(row=>row.workerId===workerId);if(!saved||saved.absent&&time.compare(0)>0||time.compare(saved.minutes)>0)throw failure('La mano de obra considerada excede o desconoce la disponibilidad individual.');}await repository.budgets(scope,dayId,rows);return{saved:true};});}
async function authorizations(dayId,payload){dayId=validator.big(dayId);const rows=validator.authorizations(payload);return repository.transaction(dayId,async scope=>{const data=await snapshot(dayId,scope);if(rows.some(row=>!data.workers.some(worker=>worker.id===row.workerId)||!data.modules.some(module=>module.id===row.moduleId&&module.active)))throw failure('Revisa los operarios y líneas autorizados.');await repository.authorizations(scope,dayId,rows);return{saved:true};});}
async function calculate(payload){const request=validator.analysis(payload);return repository.transaction(request.dayId,async scope=>{const data=await snapshot(request.dayId,scope),input={version:engine.VERSION,snapshot:data,request},hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');const previous=await repository.existing(scope,hash);if(previous)return previous;const result=engine.analyze(data,request);return repository.saveAnalysis(scope,input,result,hash);});}
async function stored(analysisId){const result=await repository.stored(validator.big(analysisId));if(!result)throw missing();return result;}
module.exports={days:repository.days,day,saveDay,availability,lineOccupancy:()=>queue.schedule(),saveOrder,concludeOrder,removeOrder,orderDetails,assignments,budgets,authorizations,calculate,stored,history:dayId=>repository.history(validator.big(dayId))};
