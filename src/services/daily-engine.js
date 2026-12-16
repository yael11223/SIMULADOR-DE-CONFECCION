const {R,Fraction,sum,nonnegative,metrics}=require('../utils/fraction');
const validator=require('../validators/daily');
const {failure}=require('../validators/input');
const globalEfficiency=require('./global-efficiency.service');
const support=require('./support.service');
const {allowsArea}=require('../utils/module-scope');
const VERSION='daily-load-2';
const rational=(value,zero=false)=>{try{const n=R(value);return n.compare(0)>=(zero?0:1)?n:null;}catch{return null;}};
const min=values=>values.reduce((a,b)=>a.compare(b)<=0?a:b);

function analyze(snapshot,payload){
  const request=validator.analysis(payload);
  if(!snapshot.day?.active||snapshot.day.id!==request.dayId)throw failure('Selecciona una jornada activa.');
  const orders=snapshot.orders.filter(order=>order.active);
  if(!orders.length&&!snapshot.workloadProjection)throw failure('Registra al menos una orden diaria activa.');
  if(request.orderIds.some(id=>!orders.some(order=>order.id===id)))throw failure('La selección incluye una orden ajena o inactiva.');
  if(request.scenario?.absentWorkerIds.some(id=>!snapshot.workers.some(worker=>worker.id===id)))throw failure('El escenario incluye una persona no registrada.');
  const issues=[],operations=[],rows=[],workerMap=new Map();
  const add=(code,message,details={})=>issues.push({code,message,...details});
  const workerFor=profile=>{
    if(!workerMap.has(profile.id)){
      const saved=snapshot.availability.find(row=>row.workerId===profile.id);
      const absent=Boolean(saved?.absent||request.scenario?.absentWorkerIds.includes(profile.id));
      const available=absent?R(0):rational(saved?.minutes,true);
      const worker={id:profile.id,profile,absent,available,rows:[]};workerMap.set(profile.id,worker);
    }
    return workerMap.get(profile.id);
  };
  for(const profile of snapshot.workers.filter(row=>row.active))workerFor(profile);
  for(const order of orders){
    const style=snapshot.styles.find(row=>row.id===order.styleId);
    const steps=snapshot.operations.filter(op=>op.styleId===order.styleId);
    if(!style?.active)add('ESTILO_INACTIVO','La orden '+order.id+' corresponde a un estilo inactivo.',{orderId:order.id});
    if(!steps.length)add('ESTILO_SIN_OPERACIONES','La orden '+order.id+' no tiene operaciones obligatorias registradas.',{orderId:order.id});
    for(const step of steps){
      const route=snapshot.routes.find(row=>row.active&&row.orderId===order.id&&row.styleOperationId===step.id);
      const module=snapshot.modules.find(row=>row.id===route?.moduleId),area=snapshot.areas.find(row=>row.id===step.areaId);
      // A worker-load projection can calculate time for a known general line
      // before its operation has been classified. Recorded production still
      // requires the complete area/line route, as before.
      const classification=area?.active&&allowsArea(module?.areaId,step.areaId)||snapshot.workloadProjection&&step.areaId==null&&module?.areaId==null;
      const routeValid=Boolean(route&&module?.active&&classification&&step.active&&style?.active&&order.moduleIds.includes(module.id));
      const info={orderId:order.id,poNumber:order.poNumber??null,styleOperationId:step.id,operationId:step.operationId,moduleId:module?.id??null,samPending:Boolean(step.samPending)};
      if(!routeValid)add('RUTA_INCOMPLETA','Define el área y módulo de '+step.name+' en la orden '+order.id+'.',info);
      const sam=rational(step.sam),repeats=rational(step.repeats),required=repeats?R(order.quantity).mul(repeats):null;
      if(!sam)add('SAM_INVALIDO','Falta SAM válido en '+step.name+'.',info);
      if(!repeats||repeats.d!==1n)add('REPETICIONES_INVALIDAS','Revisa las ejecuciones por prenda de '+step.name+'.',info);
      const actual=route?snapshot.assignments.filter(row=>row.active&&row.routeId===route.id):[];
      const candidates=snapshot.workers.filter(worker=>worker.active&&(!route?.eligibleWorkerIds||route.eligibleWorkerIds.includes(worker.id))&&snapshot.skills.some(skill=>skill.active&&(skill.natural||actual.some(a=>a.workerId===worker.id))&&skill.workerId===worker.id&&skill.operationId===step.operationId));
      const assigned=sum(actual.filter(row=>row.units!=null).map(row=>R(row.units)));
      const covered=Boolean(required&&assigned.compare(required)===0&&actual.every(row=>row.units!=null));
      const coverage=!candidates.length?'SIN_COBERTURA':required&&assigned.compare(required)>0?'DISTRIBUCION_EXCESIVA':covered?'CUBIERTA':'DISTRIBUCION_PENDIENTE';
      if(coverage!=='CUBIERTA')add(coverage,coverage==='SIN_COBERTURA'?'No hay actividad natural para '+step.name+'.':'Revisa las unidades de '+step.name+' en la orden '+order.id+'; no se asigna automáticamente la orden completa.',info);
      const profiles=[...new Map([...candidates,...actual.map(row=>snapshot.workers.find(worker=>worker.id===row.workerId)).filter(Boolean)].map(worker=>[worker.id,worker])).values()];
      const op={...info,code:step.code,name:step.name,sequence:step.sequence,repeats:step.repeats,sam:step.sam,styleId:order.styleId,styleCode:style?.code,styleName:style?.name,moduleName:module?.name,areaId:area?.id??null,areaName:area?.name,required,assigned,coverage,routeValid,rows:[],candidates:candidates.map(worker=>({id:worker.id,name:worker.fullName}))};
      for(const profile of profiles){
        const worker=workerFor(profile),assignment=actual.find(row=>row.workerId===profile.id),skill=snapshot.skills.find(row=>row.workerId===profile.id&&row.operationId===step.operationId);
        const natural=Boolean(profile.active&&skill?.active&&skill.natural);
        const units=assignment?assignment.units==null?null:R(assignment.units):covered?R(0):null;
        const permitted=natural||Boolean(assignment&&profile.active&&skill?.active);
        const efficiency=permitted?rational(skill?.efficiency,true):null,positive=units!=null&&units.compare(0)>0;
        const standardMinutes=units?.compare(0)===0?R(0):units&&sam?units.mul(sam):null;
        const adjustedSam=sam&&efficiency?.compare(0)>0?sam.div(efficiency.div(100)):null;
        const adjustedMinutes=units?.compare(0)===0?R(0):units&&adjustedSam?units.mul(adjustedSam):null;
        const impossible=Boolean(positive&&efficiency?.compare(0)===0);
        const incomplete=units==null||positive&&(!permitted||!sam||efficiency==null||!routeValid);
        if(positive&&!permitted)add('ASIGNACION_NO_NATURAL','La asignación de '+profile.fullName+' ya no corresponde a una habilidad activa.',{...info,workerId:profile.id});
        if(positive&&efficiency==null)add('EFICIENCIA_FALTANTE','Falta eficiencia de '+profile.fullName+' en '+step.name+'.',{...info,workerId:profile.id});
        if(impossible)add('EFICIENCIA_CERO',profile.fullName+' tiene eficiencia cero en '+step.name+'.',{...info,workerId:profile.id});
        const row={...info,styleId:order.styleId,styleCode:style?.code,styleName:style?.name,areaName:area?.name,moduleName:module?.name,operationCode:step.code,operationName:step.name,workerId:profile.id,recorded:Boolean(assignment),natural,routeValid,quantity:units,sam,efficiency,deficiency:efficiency?nonnegative(R(100).sub(efficiency)):null,standardMinutes,adjustedSam,adjustedMinutes,assignedMinutes:rational(assignment?.assignedMinutes,true),incomplete,impossible,standardIncomplete:units==null||positive&&(!sam||!permitted||!routeValid)};
        rows.push(row);op.rows.push(row);worker.rows.push(row);
      }
      operations.push(op);
    }
  }
  const workers=[...workerMap.values()];
  for(const worker of workers){
    const own=worker.rows;
    if(own.length&&worker.available==null)add('DISPONIBILIDAD_FALTANTE','Registra una sola disponibilidad de '+worker.profile.fullName+' para la jornada.',{workerId:worker.id});
    worker.incomplete=worker.available==null||own.some(row=>row.incomplete);
    worker.impossible=own.some(row=>row.impossible);
    worker.knownStandard=sum(own.map(row=>row.standardMinutes).filter(value=>value!=null));
    worker.knownAdjusted=sum(own.map(row=>row.adjustedMinutes).filter(value=>value!=null));
    worker.standard=own.some(row=>row.standardIncomplete)?null:worker.knownStandard;
    worker.adjusted=worker.incomplete||worker.impossible?null:worker.knownAdjusted;
    worker.load=worker.available?.compare(0)>0&&worker.adjusted?worker.adjusted.div(worker.available).mul(100):null;
    worker.remaining=worker.available!=null&&worker.adjusted?worker.available.sub(worker.adjusted):null;
    worker.state=worker.absent?'AUSENTE':worker.available?.compare(0)===0?'SIN_DISPONIBILIDAD':worker.impossible?'SIN_CAPACIDAD':worker.incomplete?'DATOS_INCOMPLETOS':worker.load.compare(100)>0?'SOBRECARGA':worker.load.compare(100)===0?'JORNADA_COMPLETA':'CAPACIDAD_DISPONIBLE';
    worker.factor=worker.absent||worker.available?.compare(0)===0||worker.impossible?R(0):worker.incomplete?null:worker.adjusted.compare(0)===0?R(1):min([R(1),worker.available.div(worker.adjusted)]);
    const positive=own.filter(row=>row.quantity?.compare(0)>0);
    worker.validRecordedTime=Boolean(!worker.incomplete&&!worker.absent&&worker.available!=null&&positive.every(row=>row.assignedMinutes!=null)&&sum(positive.map(row=>row.assignedMinutes)).compare(worker.available)<=0);
    for(const row of own){
      row.estimatedUnits=row.quantity?.compare(0)===0?R(0):row.impossible||worker.absent||worker.available?.compare(0)===0?R(0):!row.quantity||!row.adjustedSam?null:worker.validRecordedTime?min([row.quantity,row.assignedMinutes.div(row.adjustedSam)]):worker.factor?row.quantity.mul(worker.factor):null;
      row.productionBasis=worker.validRecordedTime?'MINUTOS_REGISTRADOS':'PRORRATEO_TEORICO_CARGA_NATURAL';
    }
  }
  for(const op of operations){
    op.complete=op.coverage==='CUBIERTA'&&op.routeValid&&rational(op.sam)!=null&&op.rows.every(row=>!row.incomplete);
    op.estimatedUnits=op.complete&&op.rows.every(row=>row.estimatedUnits!=null)?sum(op.rows.map(row=>row.estimatedUnits)):null;
    op.estimatedGarments=op.estimatedUnits&&rational(op.repeats)?op.estimatedUnits.div(op.repeats):null;
  }
  const orderResults=orders.map(order=>{
    const own=operations.filter(op=>op.orderId===order.id),style=snapshot.styles.find(row=>row.id===order.styleId);
    const estimated=own.length&&own.every(op=>op.estimatedGarments!=null)?min(own.map(op=>op.estimatedGarments)):null;
    return{...order,styleCode:style?.code,styleName:style?.name,complete:own.length>0&&own.every(op=>op.complete),metrics:metrics({quantity:R(order.quantity),estimatedProduction:estimated,wholeGarments:estimated?new Fraction(estimated.n/estimated.d):null,compliance:estimated?estimated.div(order.quantity).mul(100):null})};
  });
  const moduleIds=[...new Set(orders.flatMap(order=>order.moduleIds))];
  const efficiency=globalEfficiency.calculate({workers,rows,budgets:snapshot.budgets.filter(row=>orders.some(order=>order.id===row.orderId)),moduleIds});
  const modules=moduleIds.map(id=>{
    const module=snapshot.modules.find(row=>row.id===id),area=snapshot.areas.find(row=>row.id===module?.areaId);
    const ownOrders=orders.filter(order=>order.moduleIds.includes(id));
    const stages=ownOrders.map(order=>{const ops=operations.filter(op=>op.orderId===order.id&&op.moduleId===id);const estimated=ops.length&&ops.every(op=>op.estimatedGarments!=null)?min(ops.map(op=>op.estimatedGarments)):null;return{orderId:order.id,poNumber:order.poNumber??null,styleId:order.styleId,styleCode:snapshot.styles.find(style=>style.id===order.styleId)?.code,metrics:metrics({quantity:R(order.quantity),estimatedProduction:estimated,compliance:estimated?estimated.div(order.quantity).mul(100):null})};});
    const quantity=sum(ownOrders.map(order=>R(order.quantity))),estimated=stages.every(stage=>stage.metrics.estimatedProduction!=null)?sum(stages.map(stage=>{const value=stage.metrics.exact.estimatedProduction;return new Fraction(BigInt(value.numerator),BigInt(value.denominator));})):null;
    const participants=workers.filter(worker=>worker.rows.some(row=>row.moduleId===id&&row.recorded));
    return{id,name:module?.name||'Módulo no disponible',areaId:area?.id??null,areaName:area?.name||'Áreas independientes',orders:stages,workerIds:participants.map(worker=>worker.id),availableWorkerIds:participants.filter(worker=>worker.state==='CAPACIDAD_DISPONIBLE').map(worker=>worker.id),overloadedWorkerIds:participants.filter(worker=>['SOBRECARGA','SIN_CAPACIDAD','AUSENTE','SIN_DISPONIBILIDAD'].includes(worker.state)).map(worker=>worker.id),uncoveredOperations:operations.filter(op=>op.moduleId===id&&op.coverage!=='CUBIERTA').length,globalEfficiency:efficiency.find(row=>row.moduleId===id),metrics:metrics({dailyTask:quantity,estimatedProduction:estimated,compliance:estimated?estimated.div(quantity).mul(100):null})};
  });
  const serializeRow=row=>{const worker=workerMap.get(row.workerId),available=worker.available,canDivide=available?.compare(0)>0;return{orderId:row.orderId,poNumber:row.poNumber??null,styleId:row.styleId,styleCode:row.styleCode,styleName:row.styleName,areaName:row.areaName,moduleId:row.moduleId,moduleName:row.moduleName,styleOperationId:row.styleOperationId,operationId:row.operationId,operationCode:row.operationCode,operationName:row.operationName,workerId:row.workerId,recorded:row.recorded,samPending:row.samPending,natural:row.natural,incomplete:row.incomplete,impossible:row.impossible,productionBasis:row.productionBasis,metrics:metrics({quantity:row.quantity,sam:row.sam,efficiency:row.efficiency,deficiency:row.deficiency,standardTask:canDivide&&row.sam?available.div(row.sam):null,standardMinutes:row.standardMinutes,standardPct:canDivide&&row.standardMinutes?row.standardMinutes.div(available).mul(100):null,adjustedSam:row.adjustedSam,adjustedMinutes:row.adjustedMinutes,adjustedPct:canDivide&&row.adjustedMinutes?row.adjustedMinutes.div(available).mul(100):null,additionalTime:row.adjustedMinutes&&row.standardMinutes?row.adjustedMinutes.sub(row.standardMinutes):null,assignedMinutes:row.assignedMinutes,estimatedUnits:row.estimatedUnits})};};
  const workerResults=workers.map(worker=>{
    const segments=[];let start=R(0);
    for(const row of worker.rows){if(worker.available?.compare(0)>0&&row.adjustedMinutes){const pct=row.adjustedMinutes.div(worker.available).mul(100);segments.push({orderId:row.orderId,poNumber:row.poNumber??null,moduleId:row.moduleId,label:'Orden '+row.orderId+' · '+(row.moduleName||'Sin módulo'),metrics:metrics({start,pct,end:start.add(pct)})});start=start.add(pct);}}
    return{id:worker.id,employeeNumber:worker.profile.employeeNumber,fullName:worker.profile.fullName,moduleId:worker.profile.moduleId,moduleName:worker.profile.moduleName,state:worker.state,absent:worker.absent,incomplete:worker.incomplete,impossible:worker.impossible,operations:worker.rows.map(serializeRow),hasActivities:worker.rows.length>0,summary:metrics({availableMinutes:worker.available,standardMinutes:worker.standard,adjustedMinutes:worker.adjusted,knownStandardMinutes:worker.knownStandard,knownAdjustedMinutes:worker.knownAdjusted,standardLoad:worker.available?.compare(0)>0&&worker.standard?worker.standard.div(worker.available).mul(100):null,accumulatedLoad:worker.load,remainingMinutes:worker.remaining,availablePct:worker.absent||worker.available?.compare(0)===0||worker.impossible?R(0):worker.load?nonnegative(R(100).sub(worker.load)):null,overloadPct:worker.load?nonnegative(worker.load.sub(100)):null}),chart:{calculable:!worker.incomplete&&!worker.impossible&&worker.load!=null,segments,metrics:metrics({axisMax:start.compare(100)>0?start:R(100),used:worker.load,available:worker.load?nonnegative(R(100).sub(worker.load)):null})}};
  });
  const production=orderResults.every(order=>order.metrics.estimatedProduction!=null)?sum(orderResults.map(order=>{const value=order.metrics.exact.estimatedProduction;return new Fraction(BigInt(value.numerator),BigInt(value.denominator));})):null;
  const complete=orderResults.every(order=>order.complete)&&workers.filter(worker=>worker.rows.length).every(worker=>worker.available!=null);
  return{version:VERSION,provisional:operations.some(op=>op.samPending),pendingSamOperations:operations.filter(op=>op.samPending).length,day:{...snapshot.day},request,mode:request.scenario?'ESCENARIO':'BASE',state:complete?'COMPLETO':'PARCIAL',complete,scope:{selectedOrderIds:request.orderIds.length?request.orderIds:orders.map(order=>order.id),includedOrderIds:orders.map(order=>order.id),contextOrderIds:request.orderIds.length?orders.filter(order=>!request.orderIds.includes(order.id)).map(order=>order.id):[]},orders:orderResults,operations:operations.map(op=>({orderId:op.orderId,poNumber:op.poNumber??null,styleId:op.styleId,styleCode:op.styleCode,styleName:op.styleName,styleOperationId:op.styleOperationId,operationId:op.operationId,code:op.code,name:op.name,samPending:op.samPending,moduleId:op.moduleId,moduleName:op.moduleName,areaName:op.areaName,coverage:op.coverage,complete:op.complete,naturalWorkers:op.candidates,metrics:metrics({sam:rational(op.sam),repeats:rational(op.repeats),requiredUnits:op.required,assignedUnits:op.assigned,estimatedUnits:op.estimatedUnits,estimatedProduction:op.estimatedGarments})})),workers:workerResults,modules,issues,bottlenecks:[...workerResults.filter(worker=>['SOBRECARGA','SIN_CAPACIDAD','AUSENTE','SIN_DISPONIBILIDAD'].includes(worker.state)&&worker.hasActivities).map(worker=>({workerId:worker.id,type:worker.state,message:worker.fullName+': '+worker.state.replaceAll('_',' ').toLowerCase()})),...operations.filter(op=>op.coverage==='SIN_COBERTURA').map(op=>({orderId:op.orderId,operationId:op.operationId,type:'SIN_COBERTURA',message:op.name+' no tiene cobertura natural.'}))],support:support.evaluate(snapshot,workers,operations,request.support),summary:{orderCount:orders.length,workerCount:workers.length,metrics:metrics({dailyOrders:sum(orders.map(order=>R(order.quantity))),availableMinutes:workers.every(worker=>worker.available!=null)?sum(workers.map(worker=>worker.available)):null,estimatedFinalProduction:production}),productionModel:'PRORRATEO_TEORICO_CARGA_NATURAL_O_MINUTOS_REGISTRADOS',note:'La producción final suma cada orden una sola vez, tomando su operación limitante. Las estimaciones teóricas no son minutos realmente trabajados ni modifican asignaciones.'}};
}
module.exports={VERSION,analyze};
