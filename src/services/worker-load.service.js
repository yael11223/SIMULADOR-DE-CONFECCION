const admin=require('./admin.service'),daily=require('./daily.service'),engine=require('./daily-engine');
const {object,integer,decimal,failure}=require('../validators/input'),{R,Fraction,sum,metrics}=require('../utils/fraction');
const same=(a,b)=>String(a)===String(b);
const {createHash}=require('node:crypto'),validator=require('../validators/daily'),repository=require('../repositories/daily.repository');
const operationCapacity=require('./operation-capacity.service');
const workerImprovement=require('./worker-improvement.service');
const queuedWorkload=require('./queued-workload.service');
function otherWork(data,workerId,excludedRoute){
 let total=R(0);const orders=new Map(data.orders.filter(order=>order.active).map(order=>[order.id,order]));
 for(const route of data.routes.filter(route=>route.active&&route.id!==excludedRoute&&orders.has(route.orderId))){
  const step=data.operations.find(op=>op.id===route.styleOperationId&&op.styleId===orders.get(route.orderId).styleId);if(!step)continue;
  for(const row of data.assignments.filter(row=>row.active&&row.routeId===route.id&&row.workerId===workerId)){
   if(row.units==null)return null;if(R(row.units).compare(0)===0)continue;const skill=data.skills.find(skill=>skill.active&&skill.workerId===workerId&&skill.operationId===step.operationId);
   try{if(!skill||R(skill.efficiency).compare(0)<=0||R(step.sam).compare(0)<=0)return null;total=total.add(R(row.units).mul(step.sam).div(R(skill.efficiency).div(100)));}catch{return null;}
  }
 }
 return total;
}
function balanceTarget(data,order,step,route){
 const workers=(route?data.assignments.filter(row=>row.active&&row.routeId===route.id):[]).map(row=>{const person=data.workers.find(person=>person.id===row.workerId),available=data.availability.find(value=>value.workerId===row.workerId),skill=data.skills.find(skill=>skill.active&&skill.workerId===row.workerId&&skill.operationId===step.operationId);return{workerId:row.workerId,availableMinutes:person?.active?(available?.absent?'0':available?.minutes):null,otherMinutes:otherWork(data,row.workerId,route.id),efficiency:skill?.efficiency??null};});
 return operationCapacity.balance({units:R(order.quantity).mul(step.repeats).decimal(),sam:step.sam,workers});
}
function draftsFor(snapshot,items=[]){
 if(!Array.isArray(items)||items.length>5000)throw failure('Revisa las asignaciones de las operaciones.');const seen=new Set();
 return items.map(item=>{object(item,['orderId','styleOperationId','moduleId','workers']);const orderId=validator.big(item.orderId),value=validator.assignments({operations:[{styleOperationId:item.styleOperationId,moduleId:item.moduleId,workers:item.workers}]}).operations[0],key=orderId+':'+value.styleOperationId;if(seen.has(key))throw failure('Una operación está repetida en el borrador.');seen.add(key);
  const order=snapshot.orders.find(o=>o.id===orderId&&o.active),op=snapshot.operations.find(op=>op.id===value.styleOperationId&&op.styleId===order?.styleId),line=snapshot.modules.find(l=>l.id===value.moduleId&&l.active);
  if(!op||!op.active||!line||!order.moduleIds.includes(line.id)||line.areaId!=null&&!same(line.areaId,op.areaId))throw failure('Selecciona una operación del estilo y una línea de su orden.');
  for(const person of value.workers.filter(w=>w.active)){if(!snapshot.workers.some(w=>w.id===person.workerId&&w.active)||!snapshot.skills.some(s=>s.workerId===person.workerId&&s.operationId===op.operationId&&s.active))throw failure('El operario debe tener registrada una habilidad activa para esta operación.');}
  if(sum(value.workers.filter(w=>w.active&&w.units!=null).map(w=>R(w.units))).compare(R(order.quantity).mul(op.repeats))>0)throw failure('Las unidades repartidas exceden la cantidad de esta operación.');
  value.workers.forEach((worker,index)=>{if(!Object.hasOwn(item.workers[index],'assignedMinutes'))worker.assignedMinutes=undefined;});
  return{...value,orderId,operationId:op.operationId};
 });
}

// This projection uses explicit habitual roles, not every registered ability.
// It never persists quantities, routes, availability or minutes worked.
function activeProjection(snapshot,records,payload={}){
 object(payload,['dayId','minutesByWorker','operationsDraft']);const overrides=payload.minutesByWorker??[],drafts=draftsFor(snapshot,payload.operationsDraft);
 if(!Array.isArray(overrides)||overrides.length>10000)throw failure('Revisa los minutos por operario.');
 const seen=new Set(),minutes=new Map();
 for(const item of overrides){object(item,['workerId','minutes']);const id=integer(item.workerId);if(seen.has(id)||!snapshot.workers.some(w=>same(w.id,id)&&w.active))throw failure('Selecciona operarios activos sin repetirlos.');seen.add(id);minutes.set(id,decimal(item.minutes,'Minutos disponibles',{zero:true,scale:4,max:'1440'}));}
 const data=structuredClone(snapshot),origins=[];
 data.workloadProjection=true;
 const eligible=(op,lineId)=>{
  if(!records.modulos.some(l=>l.Activo&&same(l.ModuloId,lineId)))return[];
  const roles=records['operaciones-linea'].filter(r=>same(r.ModuloId,lineId)&&same(r.OperacionId,op.operationId));
  return records.operarios.filter(worker=>{if(!worker.Activo)return false;const lines=records['operarios-lineas'].filter(link=>link.Activa&&same(link.OperarioId,worker.OperarioId)),skill=records.habilidades.find(s=>s.Activa&&same(s.OperarioId,worker.OperarioId)&&same(s.OperacionId,op.operationId));if(!skill||!lines.some(l=>same(l.ModuloId,lineId)))return false;
   // Explicit roles (including an intentional empty/deactivated selection)
   // prevail. A natural with only one line has an unambiguous default; a
   // shared worker needs an operation-specific choice for each line.
   return roles.length?roles.some(r=>r.Activa&&same(r.OperarioId,worker.OperarioId)):skill.EsNatural&&lines.length===1;
  }).map(w=>String(w.OperarioId));
 };
 for(const worker of data.workers){
  const saved=data.availability.find(a=>a.workerId===worker.id),override=minutes.get(worker.id);
  const available=saved?.absent?'0':override??saved?.minutes??data.day.minutes;
  if(saved)saved.minutes=available;else data.availability.push({workerId:worker.id,minutes:available,absent:false});
  origins.push({workerId:worker.id,source:saved?.absent?'AUSENTE':override!=null?'SIMULACION':saved?'INDIVIDUAL':'REFERENCIA_JORNADA'});
 }
 const proposals=[],automaticJobs=[],automaticResults=new Map();
 for(const draft of drafts){
  let route=data.routes.find(r=>r.active&&r.orderId===draft.orderId&&r.styleOperationId===draft.styleOperationId);
  if(!route){route={id:'habitual:'+draft.orderId+':'+draft.styleOperationId,orderId:draft.orderId,styleOperationId:draft.styleOperationId,operationId:draft.operationId,moduleId:draft.moduleId,active:true};data.routes.push(route);}else route.moduleId=draft.moduleId;
  const previous=data.assignments.filter(a=>a.active&&a.routeId===route.id);data.assignments=data.assignments.filter(a=>a.routeId!==route.id);
  for(const person of draft.workers.filter(w=>w.active))data.assignments.push({routeId:route.id,workerId:person.workerId,units:person.units,assignedMinutes:person.assignedMinutes===undefined?previous.find(a=>a.workerId===person.workerId)?.assignedMinutes??null:person.assignedMinutes,active:true});
  route.draft=true;route.eligibleWorkerIds=draft.workers.filter(w=>w.active).map(w=>w.workerId);
 }
 if(drafts.length){const activeOrders=new Set(data.orders.filter(o=>o.active).map(o=>o.id)),routes=new Set(data.routes.filter(r=>r.active&&activeOrders.has(r.orderId)).map(r=>r.id)),rows=data.assignments.filter(a=>a.active&&routes.has(a.routeId));for(const workerId of new Set(rows.map(r=>r.workerId))){const recorded=sum(rows.filter(r=>r.workerId===workerId&&r.assignedMinutes!=null).map(r=>R(r.assignedMinutes))),availability=snapshot.availability.find(a=>a.workerId===workerId);if(recorded.compare(0)>0&&(!availability||availability.absent||recorded.compare(availability.minutes)>0))throw failure('Los minutos operativos registrados exceden la disponibilidad individual de la jornada.');}}
 for(const order of data.orders.filter(o=>o.active))for(const op of data.operations.filter(o=>o.styleId===order.styleId)){
  let route=data.routes.find(r=>r.active&&r.orderId===order.id&&r.styleOperationId===op.id);
  if(!route){
   const lines=order.moduleIds.filter(id=>eligible(op,id).length),lineId=lines.length===1?lines[0]:order.moduleIds.length===1?order.moduleIds[0]:null;
   route={id:'habitual:'+order.id+':'+op.id,orderId:order.id,styleOperationId:op.id,operationId:op.operationId,moduleId:lineId,active:true};data.routes.push(route);
  }
  const actual=data.assignments.filter(a=>a.active&&a.routeId===route.id),people=eligible(op,route.moduleId);
  const configured=snapshot.routes.some(r=>r.active&&r.id===route.id);
  if(!route.draft)route.eligibleWorkerIds=actual.length?actual.map(a=>a.workerId):configured?[]:people;
  if(!route.draft&&!configured&&!actual.length&&people.length){
   const sizing=operationCapacity.nominal({units:R(order.quantity).mul(op.repeats).decimal(),sam:op.sam,minutes:data.day.minutes});
   for(const workerId of people){const units=!sizing.required&&people.length===1?R(order.quantity).mul(op.repeats).decimal():null;data.assignments.push({routeId:route.id,workerId,units,assignedMinutes:null,active:true});proposals.push({orderId:order.id,styleOperationId:op.id,moduleId:route.moduleId,workerId,units});}
   if(sizing.required)automaticJobs.push({order,step:op,route});
  }
 }
 // Only new habitual proposals are balanced automatically. Captured routes and
 // explicit drafts keep their quantities until the user chooses Equilibrar.
 const waiting=[...automaticJobs];let progress=true;
 while(progress&&waiting.length){progress=false;for(let index=waiting.length-1;index>=0;index--){const job=waiting[index],value=balanceTarget(data,job.order,job.step,job.route),key=job.order.id+':'+job.step.id;automaticResults.set(key,{...value,appliedAutomatically:false});if(!['EQUILIBRADA','CAPACIDAD_INSUFICIENTE'].includes(value.status))continue;
   for(const part of value.assignments){data.assignments.find(row=>row.active&&row.routeId===job.route.id&&row.workerId===part.workerId).units=part.units;const proposal=proposals.find(row=>row.orderId===job.order.id&&row.styleOperationId===job.step.id&&row.workerId===part.workerId);if(proposal)proposal.units=part.units;}
   automaticResults.set(key,{...value,appliedAutomatically:true});waiting.splice(index,1);progress=true;
  }}
 const result=engine.analyze(data,{dayId:data.day.id,orderIds:[]});
 for(const op of result.operations)op.routeValid=!result.issues.some(issue=>issue.code==='RUTA_INCOMPLETA'&&issue.orderId===op.orderId&&issue.styleOperationId===op.styleOperationId);
 const exact=(values,key)=>values.exact[key]?new Fraction(BigInt(values.exact[key].numerator),BigInt(values.exact[key].denominator)):null;
 for(const worker of result.workers){
  const keys=[...new Set(worker.operations.map(op=>op.orderId+':'+op.moduleId))],available=exact(worker.summary,'availableMinutes');
  worker.lineLoads=keys.map(key=>{const rows=worker.operations.filter(op=>op.orderId+':'+op.moduleId===key),complete=rows.every(row=>row.metrics.adjustedMinutes!=null),known=sum(rows.map(row=>exact(row.metrics,'adjustedMinutes')).filter(v=>v!=null)),minutes=complete?known:null;return{orderId:rows[0].orderId,poNumber:rows[0].poNumber??null,moduleId:rows[0].moduleId,moduleName:rows[0].moduleName,styleId:rows[0].styleId,styleCode:rows[0].styleCode,operationCount:rows.length,complete,metrics:metrics({adjustedMinutes:minutes,knownMinutes:known,pct:minutes&&available?.compare(0)>0?minutes.div(available).mul(100):null,knownPct:available?.compare(0)>0?known.div(available).mul(100):null})};});
 }
 // Keep the same daily availability for both lines. These values only split
 // the already calculated load; they do not create a second time budget.
 for(const worker of result.workers){
  const available=exact(worker.summary,'availableMinutes'),knownMinutes=exact(worker.summary,'knownAdjustedMinutes'),knownLoad=available?.compare(0)>0?knownMinutes.div(available).mul(100):null,axis=knownLoad?.compare(100)>0?knownLoad:R(100);
  worker.improvement=workerImprovement.estimate(worker);
  const lines=data.modules.filter(line=>line.active||worker.lineLoads.some(load=>load.moduleId===line.id)).map(line=>{
   const groups=worker.lineLoads.filter(load=>load.moduleId===line.id),minutes=sum(groups.map(group=>exact(group.metrics,'knownMinutes'))),knownPct=available?.compare(0)>0?minutes.div(available).mul(100):null,complete=groups.every(group=>group.complete)&&worker.operations.filter(op=>op.moduleId===line.id).every(op=>!op.incomplete&&!op.impossible);
   const own=worker.improvement.operations.filter(op=>op.moduleId===line.id),standard=sum(own.map(op=>exact(op.metrics,'standardDayPct')).filter(value=>value!=null)),real=exact(worker.improvement.metrics,'realPct');
   const operations=own.map(op=>{const required=exact(op.metrics,'requiredMinutes'),credited=exact(op.metrics,'standardDayPct'),share=metrics({lineSharePct:required!=null&&minutes.compare(0)>0?required.div(minutes).mul(100):null,standardLineSharePct:credited!=null&&standard.compare(0)>0?credited.div(standard).mul(100):null});return{...op,metrics:{...op.metrics,...share,exact:{...op.metrics.exact,...share.exact}}};});
   return{moduleId:line.id,name:line.name,complete,operations,metrics:metrics({knownMinutes:minutes,knownPct,pct:complete?knownPct:null,barPct:knownPct?knownPct.div(axis).mul(100):null,standardPct:real!=null?standard:null,standardBarPct:real?.compare(0)>0?standard.div(real).mul(100):real!=null?R(0):null})};
  });
  worker.capacity={complete:worker.chart.calculable,lines,metrics:metrics({knownLoad,axisMax:axis})};
 }
 const operations=result.operations.map(op=>{
  const step=data.operations.find(s=>s.id===op.styleOperationId),assigned=result.workers.flatMap(w=>w.operations.filter(r=>r.orderId===op.orderId&&r.styleOperationId===op.styleOperationId).map(r=>({workerId:w.id,name:w.fullName,natural:r.natural,units:r.metrics.quantity,efficiency:r.metrics.efficiency,summary:w.summary,metrics:metrics({knownLoad:exact(w.summary,'availableMinutes')?.compare(0)>0?exact(w.summary,'knownAdjustedMinutes').div(exact(w.summary,'availableMinutes')).mul(100):null})}))),assignedUnits=sum(assigned.filter(w=>w.units!=null).map(w=>R(w.units))),unassigned=R(op.metrics.requiredUnits).sub(assignedUnits);
  const candidates=data.workers.filter(w=>w.active).flatMap(person=>{const skill=data.skills.find(s=>s.workerId===person.id&&s.operationId===op.operationId&&s.active);if(!skill)return[];const worker=result.workers.find(w=>w.id===person.id),available=exact(worker.summary,'remainingMinutes');let time=null;try{if(skill.efficiency!=null&&R(skill.efficiency).compare(0)>0&&R(step.sam).compare(0)>0)time=R(step.sam).div(R(skill.efficiency).div(100));}catch{}const capacity=available&&time&&available.compare(0)>0?available.div(time):null,maxUnits=capacity?new Fraction(capacity.n/capacity.d):R(0),suggested=available==null||!time?null:(maxUnits.compare(unassigned)<0?maxUnits:unassigned);
   return[{workerId:person.id,name:person.fullName,employeeNumber:person.employeeNumber,natural:skill.natural,efficiency:skill.efficiency,summary:worker.summary,metrics:metrics({maxUnits:available==null||!time?null:maxUnits,suggestedUnits:suggested,knownLoad:exact(worker.summary,'availableMinutes')?.compare(0)>0?exact(worker.summary,'knownAdjustedMinutes').div(exact(worker.summary,'availableMinutes')).mul(100):null})}];});
  const sizing=operationCapacity.nominal({units:op.metrics.requiredUnits,sam:step.sam,minutes:data.day.minutes}),order=data.orders.find(order=>order.id===op.orderId),route=data.routes.find(route=>route.active&&route.orderId===op.orderId&&route.styleOperationId===step.id),balance=sizing.required?{...balanceTarget(data,order,step,route),appliedAutomatically:automaticResults.get(op.orderId+':'+step.id)?.appliedAutomatically??false}:null;
  return{...op,sequence:step.sequence,repeats:step.repeats,assigned,candidates,parallel:sizing,balance,metrics:{...op.metrics,unassignedUnits:unassigned.decimal()}};
 });
 const capture={version:engine.VERSION,snapshot:data,request:{dayId:data.day.id,orderIds:[]}},revision=createHash('sha256').update(JSON.stringify(capture)).digest('hex');
 const output={result,operations,origins,proposals,revision,planning:true,note:'Carga de las órdenes activas con la distribución habitual. Cada persona conserva una sola jornada. Los cambios se calculan al momento y se guardan cuando pulsas Guardar análisis.'};Object.defineProperty(output,'capture',{value:capture});return output;
}
function build(snapshot,records,payload={}){
 const pending=queuedWorkload.waitingOrders(snapshot);
 if(!pending.length)return activeProjection(snapshot,records,payload);
 object(payload,['dayId','minutesByWorker','operationsDraft']);draftsFor(queuedWorkload.planningSnapshot(snapshot),payload.operationsDraft);
 const activeIds=new Set(snapshot.orders.filter(order=>order.active).map(order=>order.id));
 const active=activeProjection(snapshot,records,{...payload,operationsDraft:(payload.operationsDraft||[]).filter(row=>activeIds.has(validator.big(row.orderId)))});
 // Freeze the current habitual/manual distribution before projecting the queue.
 const projected=activeProjection(queuedWorkload.planningSnapshot(active.capture.snapshot),records,payload);
 queuedWorkload.decorate(active,projected,snapshot);active.forecast=projected;return active;
}
async function preview(payload){object(payload,['dayId','minutesByWorker','operationsDraft']);const snapshot=await daily.day(payload.dayId),records=await admin.data();return build(snapshot,records,payload);}
async function savePreparation(payload,actor){
 if(!['admin','administrativos','ingenieria'].includes(actor?.role))throw Object.assign(Error('Solo el Administrador, Coordinador de área e Ingeniería pueden preparar los operarios de una PO.'),{status:403});
 object(payload,['input','orderId','revision']);const dayId=validator.big(payload.input?.dayId),orderId=validator.big(payload.orderId);
 if(typeof payload.revision!=='string'||!/^[a-f0-9]{64}$/.test(payload.revision))throw failure('Actualiza la previsión antes de guardar la preparación.');
 return require('./order-queue.service').transaction(dayId,async scope=>{
  const current=await require('../repositories/progress.repository').user(actor.id,scope);
  if(!current?.active||!['admin','administrativos','ingenieria'].includes(current.role))throw Object.assign(Error('Tu cuenta ya no puede preparar operarios de una PO.'),{status:403});
  const snapshot=await repository.snapshot(dayId,scope);if(!snapshot)throw Object.assign(Error('La jornada ya no existe.'),{status:404});const order=snapshot.orders.find(row=>row.id===orderId);
  if(!snapshot.day.active||!order?.waiting||order.active||order.closed)throw Object.assign(Error('La PO ya no está en espera. Actualiza para revisar su estado antes de guardar.'),{status:409});
  if(!snapshot.styles.some(style=>style.id===order.styleId&&style.active))throw failure('Activa el estilo antes de preparar los operarios de esta PO.');
  const records=await admin.data(scope),value=build(snapshot,records,payload.input);
  if(value.forecast.revision!==payload.revision)throw Object.assign(Error('Las órdenes, habilidades o asignaciones cambiaron. Actualiza la previsión antes de guardar.'),{status:409});
  const projection=value.forecast.capture.snapshot;
  const items=projection.routes.filter(route=>route.active&&route.moduleId!=null&&route.orderId===orderId&&snapshot.operations.some(op=>op.id===route.styleOperationId&&op.active)).map(route=>({
   orderId,styleOperationId:route.styleOperationId,moduleId:route.moduleId,
   workers:projection.assignments.filter(row=>row.active&&row.routeId===route.id).map(row=>({workerId:row.workerId,units:row.units,active:true}))
  }));
  const prepared=draftsFor(queuedWorkload.planningSnapshot(snapshot),items);
  for(const draft of prepared){
   const previous=snapshot.routes.find(route=>route.active&&route.orderId===orderId&&route.styleOperationId===draft.styleOperationId),old=previous?snapshot.assignments.filter(row=>row.active&&row.routeId===previous.id):[];
   const workers=[...draft.workers.map(row=>({...row,assignedMinutes:old.find(value=>value.workerId===row.workerId)?.assignedMinutes??null})),...old.filter(row=>!draft.workers.some(value=>value.workerId===row.workerId)).map(row=>({workerId:row.workerId,active:false}))];
   await repository.saveAssignments(scope,orderId,[{...draft,workers,routeId:previous?.id,newRoute:!previous||previous.moduleId!==draft.moduleId}]);
  }
  return{saved:true,orderId,operationCount:prepared.length,message:'Preparación de PO guardada. Sus operarios se conservarán al activarse automáticamente.'};
 });
}
async function balance(payload){
 object(payload,['input','orderId','styleOperationId','revision']);const orderId=validator.big(payload.orderId),stepId=integer(payload.styleOperationId),full=await preview(payload.input),value=full.forecast?.queuedOrderIds.includes(orderId)?full.forecast:full;if(value.revision!==payload.revision)throw Object.assign(new Error('Los datos cambiaron. Actualiza el cálculo antes de equilibrar.'),{status:409});
 const data=value.capture.snapshot,order=data.orders.find(order=>order.active&&order.id===orderId),step=data.operations.find(step=>step.id===stepId&&step.styleId===order?.styleId),route=data.routes.find(route=>route.active&&route.orderId===orderId&&route.styleOperationId===stepId);
 if(!step||!route)throw failure('Selecciona una operación de la orden.');const sizing=operationCapacity.nominal({units:R(order.quantity).mul(step.repeats).decimal(),sam:step.sam,minutes:data.day.minutes});if(!sizing.required)throw failure('Al 100 % esta operación cabe en un puesto. No requiere repetición en paralelo.');
 const result=balanceTarget(data,order,step,route);if(result.status==='SIN_OPERARIOS')throw failure('Selecciona primero los operarios que realizarán esta operación.');if(result.status==='DATOS_PENDIENTES')throw failure('Completa las eficiencias y los otros repartos de estas personas para calcular su saldo.');
 return{...result,parallel:sizing,draft:{orderId,styleOperationId:stepId,moduleId:route.moduleId,workers:result.assignments.map(row=>({...row,active:true}))},message:result.status==='EQUILIBRADA'?'Meta repartida según la eficiencia y las otras cargas de cada persona.':'El reparto utiliza la capacidad disponible; todavía faltan '+result.metrics.missingUnits+' unidades por cubrir.'};
}
async function save(payload){
 object(payload,['input','revision','confirmed']);if(payload.confirmed!==true)throw failure('Pulsa Guardar análisis para conservar este cálculo.');const dayId=validator.big(payload.input?.dayId);
 return repository.transaction(dayId,async scope=>{const snapshot=await repository.snapshot(dayId,scope),records=await admin.data(scope);if(!snapshot)throw failure('La jornada ya no está disponible.');const value=build(snapshot,records,payload.input);if(!value.result.orders.length)throw failure('No hay PO activas para guardar un análisis. Utiliza Guardar preparación de PO.');if(value.revision!==payload.revision)throw Object.assign(new Error('Los datos cambiaron. Actualiza el cálculo antes de guardar.'),{status:409});
  const confirmed=[...(payload.input.operationsDraft||[])];for(const op of value.operations.filter(op=>op.balance?.appliedAutomatically)){if(confirmed.some(row=>same(row.orderId,op.orderId)&&same(row.styleOperationId,op.styleOperationId)))continue;confirmed.push({orderId:op.orderId,styleOperationId:op.styleOperationId,moduleId:op.moduleId,workers:op.assigned.map(person=>({workerId:person.workerId,units:person.units,active:true}))});}
  for(const draft of draftsFor(snapshot,confirmed)){const previous=snapshot.routes.find(r=>r.active&&r.orderId===draft.orderId&&r.styleOperationId===draft.styleOperationId),old=previous?snapshot.assignments.filter(a=>a.active&&a.routeId===previous.id):[],workers=[...draft.workers.map(w=>({...w,assignedMinutes:w.assignedMinutes===undefined?old.find(a=>a.workerId===w.workerId)?.assignedMinutes??null:w.assignedMinutes})),...old.filter(a=>!draft.workers.some(w=>w.workerId===a.workerId)).map(a=>({workerId:a.workerId,active:false}))];await repository.saveAssignments(scope,draft.orderId,[{...draft,workers,routeId:previous?.id,newRoute:!previous||previous.moduleId!==draft.moduleId}]);}
  const savedValue=confirmed.length?build(await repository.snapshot(dayId,scope),records,{dayId,minutesByWorker:payload.input.minutesByWorker}):value;
  const existing=await repository.existing(scope,savedValue.revision);return existing||repository.saveAnalysis(scope,savedValue.capture,savedValue.result,savedValue.revision);
 });
}
module.exports={build,activeProjection,preview,save,savePreparation,balance};
