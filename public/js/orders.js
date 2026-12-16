(() => {
 const S=window.SACOP,U=S.ui,$=id=>document.getElementById(id),e=S.escape,n=S.number,p=S.percent;
 const productionOverview=S.progressOverview.mount($('production-progress'));
 const lifecycle=S.shiftTools.mountOrders($('order-closures'));
 let styles=[],days=[],data=null,plan=null,editingOrder=null,editingDay=null,selectedOrder=null,selectedLine=null,view='operations',graphWorker=null,chart=null,generation=0,inspection=0,timer=null,valid=false,saving=false,balancing=false,finishing=false,orderSubmitting=false,canCreateOrders=false,canDeleteOrders=false,activeLineOrders=[];
 const draftsByDay=new Map(),drafts=()=>{const id=data?.day.id;if(!draftsByDay.has(id))draftsByDay.set(id,new Map());return draftsByDay.get(id);},key=(order,step)=>order+':'+step;
 const externalPreparations=S.externalPreparations.mount($('external-preparations'),{plan:()=>plan,busy:()=>saving||balancing||finishing,onSaved:async()=>{const order=selectedOrder,line=selectedLine;await loadDay(order);if(order&&line&&orderFor(order)?.active)openOrder(order,line);}});
 const action=async fn=>{S.message('');try{await fn();}catch(error){S.message(error.message);}};
 const lineName=id=>S.lineName(data?.modules.find(m=>m.id===id)?.name||'Línea por definir');
 const input=(activeOnly=false)=>({dayId:data.day.id,operationsDraft:[...drafts().values()].filter(row=>!activeOnly||orderFor(row.orderId)?.active)});
 const orderFor=id=>data.orders.find(o=>o.id===id),operationFor=step=>workspacePlan()?.operations.find(op=>op.orderId===selectedOrder&&op.styleOperationId===step);
 const workspacePlan=()=>orderFor(selectedOrder)?.waiting?plan?.forecast:plan;
 function route(){const params=new URLSearchParams();if(data)params.set('dayId',data.day.id);if(selectedOrder)params.set('orderId',selectedOrder);history.replaceState(null,'','/ordenes.html'+(params.size?'?'+params:''));}
 function shortPercent(value){return value==null?'—':n(value,2)+' %';}
 function capacity(person,{compact=false}={}){
  const worker=S.workerLoadView(plan.result.workers.find(w=>w.id===person.workerId)),summary=worker.summary,split=worker.capacity,lines=split.lines;
  const known=split.metrics.knownLoad,type=Number(known)>100?'danger':'',labels=lines.map(line=>S.lineName(line.name)+': '+shortPercent(line.metrics.pct??line.metrics.knownPct)+(line.complete?'':' parcial'));
  const segments=lines.map((line,index)=>'<span class="capacity-segment capacity-line-group capacity-line-'+(index%2)+'" data-capacity-line="'+e(line.moduleId)+'" style="width:'+Math.max(0,Math.min(100,Number(line.metrics.barPct)||0))+'%" title="'+e(labels[index])+'">'+(line.operations||[]).filter(op=>Number(op.metrics.lineSharePct)>0).map((op,position)=>{const label=(op.isNext?'Siguiente · ':'')+S.lineName(line.name)+' · '+S.poLabel(op)+' · '+op.name+' · '+shortPercent(op.metrics.dayPct)+' de la jornada';return'<button type="button" class="capacity-operation capacity-line-'+(index%2)+' capacity-tone-'+(position%3)+(op.isNext?' is-next':'')+'" style="width:'+Math.max(0,Math.min(100,Number(op.metrics.lineSharePct)||0))+'%" data-worker-chart="'+e(person.workerId)+'" data-capacity-operation="'+e(op.key)+'" aria-label="'+e(label)+'. Ver actividades del operario" title="'+e(label)+'">'+e(op.position)+'</button>';}).join('')+'</span>').join('');
  const legend=lines.map((line,index)=>'<span class="capacity-line-label"><i class="capacity-key capacity-line-'+(index%2)+'" aria-hidden="true"></i>'+e(S.lineName(line.name))+' <strong>'+shortPercent(line.metrics.pct??line.metrics.knownPct)+(line.complete?'':' parcial')+'</strong><span class="capacity-operation-count" data-line-operation-count="'+e(line.moduleId)+'">· '+S.operationCount(line)+'</span>'+(line.nextCount?'<span class="capacity-next-count capacity-line-'+(index%2)+'"><i class="next-load-key" aria-hidden="true"></i>Siguiente '+shortPercent(line.metrics.nextPct??line.metrics.knownNextPct)+(line.nextComplete?'':' parcial')+'</span>':'')+'</span>').join('');
  const unassigned=worker.improvement?worker.improvement.metrics.unassignedPct:summary.availablePct,free=unassigned==null?'Saldo por definir':'Por asignar <strong>'+shortPercent(unassigned)+'</strong>';
  const time=S.taskTime(worker),timeText=time.label+': '+time.value;
  const notice=S.taskNotice(worker,{axis:split.metrics.axisMax}),overload=notice?'<div class="capacity-overload">'+notice+'</div>':'';
  const count=worker.improvement?.operations.length||0,reference=Number(summary.availableMinutes)>0?n(summary.availableMinutes,2)+' min = 100 %':'Sin jornada disponible';
  const limit=Number(split.metrics.axisMax)>100?'<i class="capacity-limit" style="left:'+10000/Number(split.metrics.axisMax)+'%" title="100 % de la jornada" aria-hidden="true"></i>':'';
  if(compact)return '<div class="worker-capacity"><div class="capacity-heading"><strong>'+(worker.hasNextView?'Carga actual y siguiente':'Carga activa')+'</strong><span>'+e(reference)+'</span></div><div class="capacity-meter '+type+'" role="group" aria-label="'+e(labels.join('; '))+'">'+segments+limit+'</div><div class="capacity-label">'+legend+'</div><div class="capacity-time '+(time.overloaded?'is-overloaded':'')+'">'+e(time.label)+': <strong>'+e(time.value)+'</strong></div>'+S.plannedLoad(worker)+'</div>';
  return '<div class="worker-capacity"><div class="capacity-heading"><strong>Ocupación de la jornada</strong><span>'+e(reference)+'</span></div><div class="capacity-meter '+type+'" role="group" aria-label="'+e(labels.join('; ')+'. '+(unassigned==null?'Saldo por definir.':'Por asignar: '+shortPercent(unassigned)+'.')+' '+timeText+'.'+(!split.complete?' Carga parcial.':''))+'">'+segments+limit+'</div><div class="capacity-label">'+legend+'<span class="capacity-free">'+free+'</span></div><div class="capacity-detail"><div class="capacity-time '+(time.overloaded?'is-overloaded':'')+'">'+e(time.label)+': <strong>'+e(time.value)+'</strong></div>'+(count?'<button type="button" class="capacity-activities" data-worker-chart="'+e(person.workerId)+'">Ver '+n(count,0)+' '+(count===1?'operación':'operaciones')+'</button>':'')+'</div>'+overload+S.improvementBar(worker)+S.plannedLoad(worker)+'</div>';
 }
 let queueMoving=false;
 function queueControls(order,lineId){
  if(!canCreateOrders||!order.waiting||!lineId)return'';
  const own=activeLineOrders.filter(row=>row.waiting&&row.moduleId===lineId),current=own.find(row=>row.orderId===order.id);
  if(!current)return'';
  const button=(command,label,icon,disabled)=>'<button type="button" class="btn btn-sm btn-outline-secondary" data-queue-order="'+e(order.id)+'" data-queue-line="'+e(lineId)+'" data-queue-command="'+command+'" '+(disabled||queueMoving||saving||finishing||balancing?'disabled':'')+' aria-label="'+e(label+' '+S.poLabel(order)+' en '+lineName(lineId))+'"><i class="bi bi-'+icon+' me-1" aria-hidden="true"></i>'+label+'</button>';
  return'<div class="queue-move-controls" role="group" aria-label="Orden de entrada de '+e(S.poLabel(order))+'">'+button('up','Subir','arrow-up',current.position===1)+button('down','Bajar','arrow-down',current.position===own.length)+button('first','Hacer siguiente','skip-start',current.position===1)+'</div>';
 }
 async function moveQueuedOrder(orderId,lineId,command){
  if(!canCreateOrders||queueMoving||saving||balancing||finishing)return;
  queueMoving=true;renderOrders();
  let current,own,position;
  try{
   activeLineOrders=await S.api('/api/daily-orders/availability');
   own=activeLineOrders.filter(row=>row.waiting&&!row.active&&row.moduleId===lineId).sort((a,b)=>a.position-b.position);
   current=own.find(row=>row.orderId===orderId);
   if(!current)throw Error('La PO ya no está en espera en esta línea. Actualiza la jornada para revisar su estado.');
   position=command==='first'?1:current.position+(command==='up'?-1:1);
   if(position<1||position>own.length||position===current.position){S.message('La PO ya está en esa posición.',false);return;}
  }finally{queueMoving=false;renderOrders();}
  const target=own[position-1],sharedLines=activeLineOrders.filter(row=>row.orderId===orderId).map(row=>row.moduleId);
  const body='<div class="queue-move-summary"><strong>'+e(S.poLabel(current))+' · '+e(lineName(lineId))+'</strong><span>Posición '+current.position+' → '+position+' en espera</span></div><p>'+(position===1?(activeLineOrders.some(row=>row.active&&row.moduleId===lineId)?'Será la siguiente PO de esta línea al concluir la que está en producción.':'La PO podrá iniciar automáticamente al confirmar si todas sus líneas están disponibles.'):(position<current.position?'Quedará antes de ':'Quedará después de ')+e(S.poLabel(target))+'.')+'</p>'+(target.dayId!==data.day.id?'<p class="note">La posición considera también las PO de otras jornadas. La referencia es '+e(S.poLabel(target))+' de '+e(target.dayName||'jornada '+target.dayId)+'.</p>':'')+(sharedLines.length>1?'<p class="note">Esta PO comparte '+sharedLines.map(id=>e(lineName(id))).join(' y ')+'. Su prioridad es compartida; el movimiento puede cambiar su posición en ambas líneas.</p>':'')+'<p class="small muted mb-0">Se conservarán el ID de PO, sus cantidades y los operarios preparados. La PO activa continuará en producción.</p>';
  const dialog=U.modal({title:'Cambiar orden de entrada',submit:position===1?'Colocar como siguiente':'Mover PO',body,restoreFocus:()=>{const tile=$('orders-list').querySelector('[data-order-card="'+orderId+'"]'),heading=tile?.querySelector('h3');if(heading)heading.tabIndex=-1;tile?.scrollIntoView?.({block:'nearest',behavior:'instant'});return heading;},onSubmit:async node=>{
   queueMoving=true;const closeButtons=node.querySelectorAll('[data-modal-close]');closeButtons.forEach(button=>button.disabled=true);renderOrders();
   try{
    const result=await S.api('/api/daily-orders/'+orderId+'/queue-position',{method:'POST',body:JSON.stringify({lineId,position,revision:current.revision,allowShared:sharedLines.length>1})});
    activeLineOrders=result.schedule;
    for(const order of data.orders){const row=activeLineOrders.find(row=>row.orderId===order.id);if(row){order.sequence=row.sequence;order.active=row.active;order.waiting=row.waiting;order.poNumber=row.poNumber??order.poNumber;}const started=result.activated?.find(row=>row.id===order.id);if(started)order.startedAt=started.startedAt;}
    data.orders.sort((a,b)=>BigInt(a.sequence||a.id)<BigInt(b.sequence||b.id)?-1:1);
    renderOrders();
    try{await preview();if(result.activated?.length)await Promise.all([productionOverview.setDay(data),lifecycle.setDay(data),externalPreparations.setDay(data)]);S.message(result.message,false);}
    catch(error){S.message(result.message+' No se pudo actualizar la previsión. Vuelve a cargar la jornada antes de guardar un análisis.');}
    S.changed();
   }finally{queueMoving=false;closeButtons.forEach(button=>button.disabled=false);renderOrders();}
  }});
  const keepPending=event=>{if(queueMoving){event.preventDefault();event.stopImmediatePropagation();}};
  dialog.addEventListener('cancel',keepPending,true);dialog.addEventListener('keydown',event=>{if(event.key==='Escape')keepPending(event);},true);
 }
 function renderOrders(){
  const tile=(order,lineId)=>{
   const style=styles.find(s=>s.id===order.styleId),places=activeLineOrders.filter(row=>row.orderId===order.id&&row.waiting);
   const state=order.active?'En producción':order.waiting?'En espera':order.closed?'Concluida':'Inactiva';
   return'<article class="order-tile '+(order.id===selectedOrder?'selected ':'')+(order.waiting?'queued':!order.active?'inactive':'')+'" data-order-card="'+e(order.id)+'"><div class="order-tile-head"><h3>'+e(S.poLabel(order))+'</h3><div class="d-flex gap-2">'+(order.active||canCreateOrders?'<button class="icon-button" type="button" data-edit-order="'+e(order.id)+'" aria-label="Editar PO '+e(order.id)+'"><i class="bi bi-pencil"></i></button>':'')+(canDeleteOrders?'<button class="icon-button" type="button" data-delete-order="'+e(order.id)+'" aria-label="Eliminar PO '+e(order.id)+'"><i class="bi bi-trash3"></i></button>':'')+'</div></div><span class="order-state '+(order.active?'running':order.waiting?'waiting':'finished')+'">'+state+'</span><p class="order-style">'+e(style?.code||order.styleId)+'</p><p class="small muted mb-2">'+e(style?.name||'')+'</p><span class="person-note mb-1">Meta</span><span class="order-quantity">'+n(order.quantity,0)+'</span> <span class="muted">prendas</span>'+(order.waiting?'<p class="queue-position">'+places.map(row=>e(lineName(row.moduleId))+' · '+(row.position===1?'Siguiente PO':'Posición '+n(row.position,0)+' en espera')).join('<br>')+'</p><p class="small muted mb-0">Se activará automáticamente cuando termine la anterior.</p>'+queueControls(order,lineId)+order.moduleIds.map(id=>'<button type="button" class="order-line-button" data-prepare-order="'+e(order.id)+'" data-open-line="'+e(id)+'"><span>'+e(lineName(id))+'</span><span>Preparar operarios <i class="bi bi-arrow-right ms-1"></i></span></button>').join(''):order.active?order.moduleIds.map(id=>'<button type="button" class="order-line-button" data-open-order="'+e(order.id)+'" data-open-line="'+e(id)+'"><span><i class="bi bi-diagram-3 me-2"></i>'+e(lineName(id))+'</span><span>Ver operaciones <i class="bi bi-arrow-right ms-1"></i></span></button>').join(''):'')+(order.active&&canDeleteOrders?'<button type="button" class="btn btn-sm btn-outline-success w-100 mt-3" data-conclude-order="'+e(order.id)+'" '+(finishing?'disabled':'')+'><i class="bi bi-check2-circle me-2" aria-hidden="true"></i>Concluir PO</button>':'')+'</article>';
  };
  const lines=(data?.modules||[]).filter(line=>line.active||data.orders.some(order=>order.moduleIds.includes(line.id))),live=data?.orders.filter(order=>order.active||order.waiting)||[];
  const lanes=lines.map(line=>{const own=live.filter(order=>order.moduleIds.includes(line.id)),running=own.filter(order=>order.active),waiting=own.filter(order=>order.waiting).sort((a,b)=>(activeLineOrders.find(row=>row.orderId===a.id&&row.moduleId===line.id)?.position||0)-(activeLineOrders.find(row=>row.orderId===b.id&&row.moduleId===line.id)?.position||0));return'<section class="order-queue-lane" aria-label="Secuencia de '+e(lineName(line.id))+'"><div class="queue-lane-heading"><h2>'+e(lineName(line.id))+'</h2><span>'+waiting.length+' en espera</span></div>'+running.map(order=>tile(order,line.id)).join('')+(!running.length?'<p class="queue-empty">Sin PO en producción en esta jornada.</p>':'')+(waiting.length?'<h3 class="queue-next-heading">Próximas PO</h3>'+waiting.map(order=>tile(order,line.id)).join(''):'')+'</section>';}).join('');
  const past=data?.orders.filter(order=>!order.active&&!order.waiting)||[];
  $('orders-list').innerHTML=lanes||S.empty('Todavía no tienes órdenes en esta jornada.',canCreateOrders?'Pulsa Nueva PO para elegir un estilo, la cantidad y la línea.':'El Administrador o el Coordinador de área registra las PO.');
  $('past-orders').hidden=!past.length;$('past-orders-list').innerHTML=past.map(tile).join('');
  $('order-stats').innerHTML=data?S.metric('PO en producción',n(data.orders.filter(o=>o.active).length,0))+S.metric('PO en espera',n(data.orders.filter(o=>o.waiting).length,0))+S.metric('Meta activa',n(plan?.result.summary.metrics.dailyOrders,0))+S.metric('Minutos de jornada',n(data.day.minutes,0)):'';
  lifecycle.decorate();
 }
 function standardReference(op){
  const value=op.parallel?.metrics,units=value?.wholeCapacityAt100;
  return '<p class="small mt-2 mb-0 text-primary operation-standard"><strong>100 % en jornada completa:</strong> '+(units==null?'Por definir':n(units,0)+' unidades por persona · '+n(value.dayMinutes,4)+' min')+'</p>';
 }
 function parallelInfo(op){
  if(!op.parallel?.required)return'';const value=op.parallel.metrics,balance=op.balance;
  let note='Selecciona las personas que realizarán esta operación y equilibra sus unidades.';
  if(balance?.appliedAutomatically&&balance.status==='EQUILIBRADA')note='Reparto propuesto según sus eficiencias y las otras cargas de la jornada.';
  if(balance?.status==='CAPACIDAD_INSUFICIENTE')note='Con los operarios elegidos faltan '+n(balance.metrics.missingUnits,0)+' unidades de capacidad. Agrega otra persona con saldo.';
  if(balance?.status==='DATOS_PENDIENTES')note='Completa los otros repartos o eficiencias de estas personas para conocer su saldo.';
  return '<section class="parallel-capacity"><div><strong>'+n(value.minimumPositions,0)+' puestos en paralelo al 100 %</strong><p>Hasta '+n(value.wholeCapacityAt100,0)+' unidades completas por puesto en '+n(value.dayMinutes,4)+' minutos · '+n(op.assigned.length,0)+' responsables elegidos.</p><small>'+e(note)+'</small></div><button type="button" class="btn btn-sm btn-outline-primary" data-balance-operation="'+e(op.styleOperationId)+'" '+(balancing||!op.assigned.length?'disabled':'')+'>Equilibrar reparto</button></section>';
 }
 async function balanceOperation(step){
  if(balancing||saving||finishing)return;balancing=true;$('operation-fields').disabled=true;$('save-analysis').disabled=true;
  try{if(!valid)await preview();if(!valid)return;const dayId=data.day.id,orderId=selectedOrder,value=await S.api('/api/admin/worker-loads/balance',{method:'POST',body:JSON.stringify({input:input(),orderId,styleOperationId:step,revision:workspacePlan().revision})});if(data?.day.id!==dayId||selectedOrder!==orderId)return;drafts().set(key(value.draft.orderId,value.draft.styleOperationId),value.draft);markDirty();await preview();S.message(value.message,false);}
  finally{balancing=false;$('operation-fields').disabled=saving;$('save-analysis').disabled=saving||!valid;renderOperations();}
 }
 function renderOperations(){
  if(!plan||!selectedOrder)return;syncPreparation();const query=S.normalize($('operation-search').value),externalSteps=new Set(data.operations.filter(step=>data.areas.some(area=>area.external&&area.id===step.areaId)).map(step=>step.id)),ops=workspacePlan().operations.filter(op=>op.orderId===selectedOrder&&(orderFor(selectedOrder).waiting||!externalSteps.has(op.styleOperationId))&&(op.moduleId===selectedLine||op.moduleId==null)&&S.matchesSearch(op.name+' '+op.code+' '+op.assigned.map(w=>w.name).join(' '),query));
  const focus=document.activeElement?.matches('[data-units]')?{worker:document.activeElement.dataset.units,step:document.activeElement.dataset.step}:null;
  $('order-operations').innerHTML=ops.map(op=>'<article class="order-op" data-plan-step="'+e(op.styleOperationId)+'"><div class="order-op-head"><div><span class="op-code">'+e(op.code)+' · SAM '+n(op.metrics.sam,8)+' min</span>'+S.samBadge(op)+'<h3>'+e(op.sequence)+'. '+e(op.name)+'</h3><span class="small muted">Meta: '+n(op.metrics.requiredUnits,0)+' unidades'+(Number(op.repeats)>1?' · '+n(op.repeats,0)+' por prenda':'')+'</span></div><button type="button" class="btn btn-sm btn-outline-primary" data-show-candidates="'+e(op.styleOperationId)+'" aria-haspopup="dialog">'+('Asignar / cambiar operario')+'</button></div>'+standardReference(op)+parallelInfo(op)+(op.assigned.length?op.assigned.map((person,index)=>'<div class="assigned-person"><div><button type="button" class="person-name" data-worker-chart="'+e(person.workerId)+'">'+e(person.name)+'</button><span class="person-note">'+(op.parallel?.required?'Puesto '+n(index+1,0)+' · ':'')+(person.natural?'Actividad natural':'Asignación para esta orden')+'</span></div><span class="person-efficiency">'+p(person.efficiency)+'</span><div class="person-units"><label for="units-'+e(op.styleOperationId)+'-'+e(person.workerId)+'">Unidades</label><input id="units-'+e(op.styleOperationId)+'-'+e(person.workerId)+'" class="form-control form-control-sm" type="number" min="0" max="'+e(op.metrics.requiredUnits)+'" step="1" data-units="'+e(person.workerId)+'" data-step="'+e(op.styleOperationId)+'" value="'+e(person.units??'')+'" placeholder="Repartir"></div>'+capacity(person)+'<div class="assigned-actions"><button type="button" class="btn btn-sm btn-outline-primary" data-replace-worker="'+e(person.workerId)+'" data-step="'+e(op.styleOperationId)+'">Cambiar</button><button type="button" class="icon-button remove-person" data-remove-worker="'+e(person.workerId)+'" data-step="'+e(op.styleOperationId)+'" aria-label="Retirar '+e(person.name)+' de esta operación"><i class="bi bi-x-lg"></i></button></div></div>').join(''):'<div class="op-unassigned"><strong>Operario por asignar.</strong> Abre las opciones para ver quién sabe hacerla y cuánto tiempo tiene disponible.</div>')+(op.assigned.some(w=>w.units==null)?'<p class="small muted mt-2 mb-0">Indica cuántas unidades hará cada persona para completar el reparto.</p>':Number(op.metrics.unassignedUnits)>0?'<p class="small muted mt-2 mb-0">Faltan '+n(op.metrics.unassignedUnits,0)+' unidades por repartir.</p>':'')+'</article>').join('')||S.empty('No hay operaciones para esta búsqueda.');
  if(focus){const target=$('order-operations').querySelector('[data-units="'+focus.worker+'"][data-step="'+focus.step+'"]');target?.focus({preventScroll:true});}
 }
 function syncPreparation(){
  const waiting=Boolean(orderFor(selectedOrder)?.waiting);
  const order=orderFor(selectedOrder);if(order)$('workspace-title').textContent=(waiting?'Preparar ':'')+S.poLabel(order)+' · '+(styles.find(style=>style.id===order.styleId)?.code||'');
  $('queue-preparation-toolbar').hidden=!waiting;
  $('save-order-preparation').disabled=!waiting||!valid||saving||balancing||finishing;
 }
 async function openWorkerPicker(step,replaceWorkerId=null,initial={}){
  const dayId=data.day.id,orderId=selectedOrder,line=selectedLine;
  if(!valid)await preview();
  if(!valid||data?.day.id!==dayId||selectedOrder!==orderId||selectedLine!==line)return;
  const operation=operationFor(step);if(!operation)throw Error('La operación ya no está disponible en esta PO.');
  const moduleName=data.areas.find(area=>area.id===data.operations.find(row=>row.id===step)?.areaId)?.name;
  S.orderWorkerPicker.open({operation,orderLabel:S.poLabel(orderFor(orderId))+(orderFor(orderId).waiting?' · En espera':''),lineLabel:lineName(line)+(moduleName?' · '+moduleName:''),replaceWorkerId,initial,capacity:person=>capacity(person,{compact:true}),
   restoreFocus:()=>$('order-operations').querySelector('[data-show-candidates="'+step+'"]'),
   onInspect:(workerId,state)=>action(()=>inspectWorker(workerId,step,{replaceWorkerId,state})),
   onConfirm:async(workerId,replaced)=>{
    if(data?.day.id!==dayId||selectedOrder!==orderId||selectedLine!==line)throw Error('La vista cambió. Vuelve a seleccionar la operación.');
    const previous=drafts().has(key(orderId,step))?structuredClone(drafts().get(key(orderId,step))):null,previousPlan=plan;
    const op=operationFor(step),person=op.candidates.find(person=>person.workerId===workerId),old=op.assigned.find(person=>person.workerId===replaced);
    if(!person||!(Number(person.efficiency)>0)||replaced&&!old)throw Error('Actualiza las personas disponibles para esta operación.');
    const draft=operationDraft(op);
    if(draft.workers.some(person=>person.workerId===workerId))throw Error('Esta persona ya está asignada a la operación.');
    if(replaced)draft.workers=draft.workers.filter(person=>person.workerId!==replaced);
    draft.workers.push({workerId,units:old?old.units:person.metrics.suggestedUnits,active:true});markDirty();
    try{await preview();S.message(person.name+(replaced?' reemplaza a '+old.name:' se asignó')+' en '+op.name+'. '+(orderFor(orderId).waiting?'Pulsa Guardar preparación de PO para conservarlo.':'Pulsa Guardar análisis para conservarlo.'),false);}
    catch(error){if(previous)drafts().set(key(orderId,step),previous);else drafts().delete(key(orderId,step));plan=previousPlan;valid=true;renderOperations();throw error;}
   }
  });
 }
 async function savePreparation(){
  if(saving||balancing||finishing||!orderFor(selectedOrder)?.waiting)return;
  const orderId=selectedOrder,line=selectedLine;
  saving=true;$('operation-fields').disabled=true;syncPreparation();
  try{
   await preview();if(!valid)return;
   const result=await S.api('/api/admin/worker-loads/preparation',{method:'POST',body:JSON.stringify({input:input(),orderId,revision:plan.forecast.revision})});
   for(const [id,draft] of drafts())if(draft.orderId===orderId)drafts().delete(id);
   await loadDay(orderId);if(orderFor(orderId)?.waiting)openOrder(orderId,line);
   S.message(result.message,false);S.changed();
  }finally{saving=false;$('operation-fields').disabled=false;syncPreparation();}
 }
 async function inspectWorker(workerId,step,returnToPicker=null){
  const request=++inspection,dayId=data.day.id,orderId=selectedOrder,origin=document.activeElement;if(!valid)await preview();
  if(request!==inspection||!valid||data.day.id!==dayId||selectedOrder!==orderId)return;
  const value=workspacePlan(),worker=value.result.workers.find(w=>w.id===workerId);if(!worker)throw Error('Este operario ya no está disponible en la jornada.');
  let content;const dialog=U.modal({title:worker.fullName+(worker.planned||orderFor(orderId).waiting?' · Previsión de carga':' · Actividades de la jornada'),readOnly:true,body:'<div class="worker-inspector-content"></div>',onClose:()=>content?.destroy(),restoreFocus:()=>{if(returnToPicker&&data?.day.id===dayId&&selectedOrder===orderId){action(()=>openWorkerPicker(step,returnToPicker.replaceWorkerId,returnToPicker.state));return null;}return origin?.isConnected&&origin.matches('[data-worker-chart]')?origin:$('order-operations').querySelector('[data-plan-step="'+step+'"] [data-worker-chart="'+workerId+'"]');}});
  dialog.classList.add('worker-inspector');content=S.workerLoads.mount(dialog.querySelector('.worker-inspector-content'),{value,workerId,singleWorker:true,allOperations:true,readOnly:true});await content.ready;
 }
 function renderGraphs(){chart?.destroy();if(!plan||!selectedOrder)return;const root=document.createElement('div');$('order-worker-charts').replaceChildren(root);chart=S.workerLoads.mount(root,{dayId:data.day.id,orderId:selectedOrder,value:workspacePlan(),workerId:graphWorker,readOnly:true});}
 function setView(next){view=next;$('operations-panel').hidden=view!=='operations';$('workers-panel').hidden=view!=='workers';for(const name of ['operations','workers']){$('tab-'+name).classList.toggle('active',view===name);$('tab-'+name).setAttribute('aria-selected',String(view===name));}if(view==='workers'){renderGraphs();$('order-workspace').scrollIntoView?.({behavior:'smooth',block:'start'});}}
 function openOrder(id,line){const order=orderFor(id);if(!order||!order.active&&!order.waiting)return;inspection++;selectedOrder=id;selectedLine=line||order.moduleIds[0];graphWorker=null;view='operations';$('operation-search').value='';$('order-workspace').hidden=false;$('workspace-line').textContent=lineName(selectedLine);$('workspace-title').textContent=(order.waiting?'Preparar ':'')+S.poLabel(order)+' · '+(styles.find(s=>s.id===order.styleId)?.code||'');$('workspace-description').textContent='Meta: '+n(order.quantity,0)+' prendas · Operaciones del estilo y responsables de esta línea';renderOrders();setView('operations');renderOperations();route();$('order-workspace').scrollIntoView?.({behavior:'smooth',block:'start'});}
 async function preview(){
  clearTimeout(timer);const request=++generation;valid=false;$('save-analysis').disabled=true;if(!data?.orders.some(o=>o.active||o.waiting)){plan=null;renderOrders();return;}
  const value=await S.api('/api/admin/worker-loads/preview',{method:'POST',body:JSON.stringify(input())});if(request!==generation)return;if(orderFor(selectedOrder)?.waiting&&!value.forecast?.queuedOrderIds.includes(selectedOrder))throw Error('La PO ya cambió de estado. Actualiza la jornada para revisar su entrada a producción; tus cambios pendientes se conservarán.');plan=value;valid=true;$('save-analysis').disabled=saving||balancing||finishing||!data.orders.some(order=>order.active);syncPreparation();renderOrders();externalPreparations.refresh();if(selectedOrder){renderOperations();if(view==='workers')renderGraphs();}
 }
 function confirmConclusion(id){
  const order=orderFor(id);if(!order?.active||saving||balancing||finishing)return;
  const style=styles.find(row=>row.id===order.styleId);S.message('');
  const dialog=U.modal({title:'Concluir '+S.poLabel(order),submit:'Concluir orden',body:'<p class="mb-0">¿Estás seguro de que deseas concluir esta orden?</p><div class="order-conclusion-summary"><strong>'+e(style?.code||S.poLabel(order))+'</strong><span>'+n(order.quantity,0)+' prendas · '+order.moduleIds.map(id=>e(lineName(id))).join(' · ')+'</span></div><p class="order-conclusion-note">La orden quedará como concluida y dejará de contar en las cargas activas. Su información y su historial se conservarán.</p>',onSubmit:async node=>{
   const closeButtons=node.querySelectorAll('[data-modal-close]'),submit=node.querySelector('#modal-submit');closeButtons.forEach(button=>button.disabled=true);submit.textContent='Concluyendo…';
   try{await concludeOrder(id);}finally{closeButtons.forEach(button=>button.disabled=false);submit.textContent='Concluir orden';}
  }});dialog.classList.add('order-conclusion');
  const keepPending=event=>{if(finishing){event.preventDefault();event.stopImmediatePropagation();}};dialog.addEventListener('cancel',keepPending,true);dialog.addEventListener('keydown',event=>{if(event.key==='Escape')keepPending(event);},true);
 }
 async function concludeOrder(id){
  if(saving||balancing||finishing||!orderFor(id)?.active)return;
  const dayId=data.day.id,openId=selectedOrder===id?null:selectedOrder,line=selectedLine;
  finishing=true;$('day').disabled=true;$('new-order').disabled=true;$('orders-list').inert=true;$('save-analysis').disabled=true;$('operation-fields').disabled=true;$('order-fields').disabled=true;renderOrders();
  try{
   const result=await S.api('/api/daily-orders/'+id+'/conclude',{method:'POST',body:'{}'}),pending=draftsByDay.get(dayId);
   for(const [key,draft] of pending||[])if(draft.orderId===id)pending.delete(key);
   const next=!openId?result.activated?.[0]:null;
   closeOrderEditor();await loadDays(next?.dayId||dayId,next?.id||openId);if(openId&&line&&orderFor(openId)?.active)openOrder(openId,line);
   S.changed();S.message(result.message,false);
  }finally{finishing=false;$('day').disabled=false;$('new-order').disabled=!canCreateOrders||!data?.day.active;$('orders-list').inert=false;$('operation-fields').disabled=false;$('order-fields').disabled=!data?.day.active||(!editingOrder&&!canCreateOrders);$('save-analysis').disabled=!valid;renderOrders();}
 }
 function markDirty(){valid=false;$('save-analysis').disabled=true;$('save-status').textContent='Cambios sin guardar';$('save-status').classList.add('save-dirty');clearTimeout(timer);timer=setTimeout(()=>action(preview),250);}
 function operationDraft(op){const id=key(op.orderId,op.styleOperationId);if(!drafts().has(id))drafts().set(id,{orderId:op.orderId,styleOperationId:op.styleOperationId,moduleId:op.moduleId||selectedLine,workers:op.assigned.map(w=>({workerId:w.workerId,units:w.units,active:true}))});return drafts().get(id);}
 function lineOptions(selectedIds=[]){
  const lines=(data?.modules||[]).filter(line=>line.active);
  $('order-modules').innerHTML=lines.map(line=>{const own=activeLineOrders.filter(row=>row.moduleId===line.id&&row.orderId!==editingOrder),occupied=own.find(row=>row.active),waiting=own.filter(row=>row.waiting).length;return'<label class="form-check"><input class="form-check-input" type="checkbox" name="modules" value="'+e(line.id)+'" '+(selectedIds.includes(line.id)?'checked':'')+'> '+e(lineName(line.id))+' <span class="small muted">· '+(occupied?e(S.poLabel(occupied))+' en producción':'Sin PO activa')+(waiting?' · '+waiting+' en espera':'')+'</span></label>';}).join('');
  $('order-save').disabled=orderSubmitting||$('order-fields').disabled||!lines.length;
  const note=$('order-line-note');if(note)note.textContent='Cada línea tiene su propia secuencia. Si está ocupada, la nueva PO queda en espera y se activa automáticamente al concluir la anterior.';
 }
 function resetOrder(){editingOrder=null;$('order-form').reset();$('order-po-number').required=true;$('order-style').disabled=false;$('order-save').textContent='Crear orden';$('order-editor-title').textContent='Nueva orden';$('selected-style-summary').hidden=true;$('order-fields').disabled=!canCreateOrders||!data?.day.active||finishing;lineOptions();}
 function openOrderEditor(focus){
  const dialog=$('order-editor');S.message('');$('order-feedback').hidden=true;
  $('order-editor-context').textContent=data?data.day.name+' · '+data.day.date+' · '+n(data.day.minutes,0)+' minutos netos':'';
  dialog.hidden=false;document.body.classList.add('order-entry-open');if(!dialog.open)dialog.showModal();$(focus).focus();
 }
 function closeOrderEditor(){if(orderSubmitting)return;const dialog=$('order-editor');if(dialog.open)dialog.close();dialog.hidden=true;document.body.classList.remove('order-entry-open');}
 async function showStyle(){const id=$('order-style').value;if(!id){$('selected-style-summary').hidden=true;return;}const value=await S.api('/api/admin/styles/'+id+'/operations');if($('order-style').value!==id)return;$('selected-style-summary').hidden=false;$('selected-style-summary').textContent=value.summary.operationCount+' operaciones del estilo · SAM total '+n(value.summary.metrics.totalSam,8)+' min por prenda.'+(value.summary.pendingSamCount?' Estimación provisional: '+value.summary.pendingSamCount+' SAM por confirmar.':'');}
 async function loadHistory(){if(!data)return;const rows=await S.api('/api/days/'+data.day.id+'/analyses');$('history').innerHTML=S.table([{label:'Análisis guardado',render:r=>'<a href="/analisis.html?id='+e(r.id)+'">#'+e(r.id)+'</a>'},{label:'Fecha',render:r=>e(r.createdAt)},{label:'Estado',render:r=>S.badge(r.state)}],rows,'Análisis guardados por el usuario');}
 async function loadDay(openId=null){
  const dayRequest=++generation;inspection++;clearTimeout(timer);chart?.destroy();selectedOrder=null;selectedLine=null;plan=null;valid=false;$('order-workspace').hidden=true;$('save-analysis').disabled=true;
  const [loaded,occupied]=$('day').value?await Promise.all([S.api('/api/days/'+$('day').value),S.api('/api/daily-orders/availability')]):[null,[]];if(dayRequest!==generation)return;data=loaded;activeLineOrders=occupied;editingDay=data?.day.id||null;$('order-fields').disabled=finishing||!canCreateOrders||!data?.day.active;$('new-order').disabled=orderSubmitting||finishing||!canCreateOrders||!data?.day.active;$('day-settings').hidden=!data;if(data){$('day-name').value=data.day.name;$('day-date').value=data.day.date;$('day-minutes').value=data.day.minutes;$('day-active').checked=data.day.active;$('day-settings').href='/jornada.html?id='+data.day.id;$('day-reference').textContent=n(data.day.minutes,0)+' minutos netos por jornada';}else{$('day-reference').textContent='Crea una jornada para empezar.';$('day-editor').hidden=false;$('day-editor').open=true;}
  resetOrder();renderOrders();$('save-status').textContent=drafts().size?'Cambios sin guardar':'Los cálculos se muestran sin guardarse.';const daySnapshot=data;await Promise.all([preview(),productionOverview.setDay(data),lifecycle.setDay(data),externalPreparations.setDay(data)]);if(daySnapshot!==data)return;if(openId&&data?.orders.some(o=>o.id===openId&&(o.active||o.waiting)))openOrder(openId);route();if($('saved-history').open)await loadHistory();
 }
 async function loadDays(id=null,openId=null){days=await S.api('/api/days');$('day').innerHTML='<option value="">Seleccionar jornada…</option>'+days.map(d=>'<option value="'+e(d.id)+'">'+e(d.date+' · '+d.name)+'</option>').join('');$('day').value=id||days.find(d=>d.active)?.id||'';await loadDay(openId);}
 $('new-order').addEventListener('click',()=>{if(!canCreateOrders||orderSubmitting)return;resetOrder();openOrderEditor('order-po-number');});
 for(const id of ['order-new','order-cancel'])$(id).addEventListener('click',closeOrderEditor);
 $('order-editor').addEventListener('cancel',event=>{if(orderSubmitting)event.preventDefault();});
 $('order-editor').addEventListener('close',()=>{$('order-editor').hidden=true;document.body.classList.remove('order-entry-open');resetOrder();});
 $('order-style').addEventListener('change',()=>{showStyle().catch(error=>{if($('order-editor').open){$('order-feedback').hidden=false;$('order-feedback').textContent=error.message;}});});
 $('order-modules').addEventListener('change',event=>{if(!event.target.checked)return;const legacy=editingOrder&&orderFor(editingOrder).moduleIds.length>1;if(!legacy)document.querySelectorAll('[name="modules"]').forEach(control=>{if(control!==event.target)control.checked=false;});});
 $('order-active').addEventListener('change',()=>lineOptions([...document.querySelectorAll('[name="modules"]:checked')].map(control=>control.value)));
 $('order-form').addEventListener('submit',async event=>{
  event.preventDefault();if(orderSubmitting||$('order-save').disabled||!event.target.reportValidity())return;
  const feedback=$('order-feedback');feedback.hidden=true;let persisted=false;
  try{
   if(!editingOrder&&!canCreateOrders)throw Error('Solo el Administrador y el Coordinador de área pueden crear órdenes.');
   const modules=[...$('order-form').querySelectorAll('[name="modules"]:checked')].map(control=>control.value);if(!modules.length)throw Error('Elige la línea de producción de esta orden.');
   const dayId=data.day.id,orderId=editingOrder,payload={dayId,poNumber:$('order-po-number').value.trim()||null,styleId:$('order-style').value,quantity:$('order-quantity').value,moduleIds:modules,active:$('order-active').checked};
   orderSubmitting=true;$('order-fields').disabled=true;$('order-save').disabled=true;$('order-save').textContent='Guardando…';$('order-new').disabled=true;$('order-cancel').disabled=true;$('new-order').disabled=true;
   const result=await S.api('/api/daily-orders'+(orderId?'/'+orderId:''),{method:orderId?'PUT':'POST',body:JSON.stringify(payload)});persisted=true;
   if(orderId)for(const [id,op] of drafts())if(op.orderId===orderId)drafts().delete(id);
   $('order-editor').close();$('order-editor').hidden=true;document.body.classList.remove('order-entry-open');
   await loadDays(dayId,result.active?result.id:null);S.changed();S.message(result.message||'PO guardada en la secuencia de su línea.',false);
  }catch(error){if(persisted)S.message('La orden se guardó, pero no fue posible actualizar la lista. Pulsa Actualizar en el navegador.');else{feedback.hidden=false;feedback.textContent=error.message;}}
  finally{
   orderSubmitting=false;$('order-new').disabled=false;$('order-cancel').disabled=false;$('new-order').disabled=!canCreateOrders||!data?.day.active||finishing;
   if($('order-editor').open){$('order-fields').disabled=!data?.day.active;$('order-save').textContent=editingOrder?'Guardar orden':'Crear orden';lineOptions([...$('order-form').querySelectorAll('[name="modules"]:checked')].map(control=>control.value));}
  }
 });
 function orderAction(event){const button=event.target.closest('[data-queue-order],[data-open-order],[data-prepare-order],[data-edit-order],[data-delete-order],[data-conclude-order]');if(!button||!data||saving||balancing||finishing||orderSubmitting||queueMoving)return;if(button.dataset.queueOrder){action(()=>moveQueuedOrder(button.dataset.queueOrder,button.dataset.queueLine,button.dataset.queueCommand));return;}if(button.dataset.concludeOrder){confirmConclusion(button.dataset.concludeOrder);return;}if(button.dataset.openOrder||button.dataset.prepareOrder){openOrder(button.dataset.openOrder||button.dataset.prepareOrder,button.dataset.openLine);return;}const order=orderFor(button.dataset.editOrder||button.dataset.deleteOrder);if(button.dataset.deleteOrder){if(!canDeleteOrders)return;U.modal({title:'Eliminar '+S.poLabel(order),submit:'Eliminar orden',danger:true,body:'<p>¿Eliminar esta orden de '+n(order.quantity,0)+' prendas?</p><p class="small muted">Si tiene análisis guardados, utiliza Concluir orden para conservar su historial.</p>',onSubmit:async()=>{const result=await S.api('/api/daily-orders/'+order.id,{method:'DELETE',body:'{}'});for(const [id,draft] of drafts())if(draft.orderId===order.id)drafts().delete(id);await loadDays(data.day.id);S.changed();S.message(result.message,false);}});return;}editingOrder=order.id;$('order-po-number').value=order.poNumber||'';$('order-po-number').required=Boolean(order.poNumber);$('order-fields').disabled=!data.day.active;$('order-active').disabled=!canDeleteOrders;$('order-editor-title').textContent='Editar '+S.poLabel(order);$('order-style').value=order.styleId;$('order-style').disabled=true;$('order-quantity').value=order.quantity;$('order-active').checked=Boolean(order.active||order.waiting);$('order-save').textContent='Guardar orden';lineOptions(order.moduleIds);openOrderEditor('order-po-number');showStyle().catch(error=>{if($('order-editor').open){$('order-feedback').hidden=false;$('order-feedback').textContent=error.message;}});}
 $('orders-list').addEventListener('click',orderAction);$('past-orders-list').addEventListener('click',orderAction);
 $('day').addEventListener('change',()=>action(()=>loadDay()));$('edit-day').addEventListener('click',()=>{const open=!$('day-editor').open;$('day-editor').hidden=!open;$('day-editor').open=open;});$('day-new').addEventListener('click',()=>{editingDay=null;$('day-form').reset();$('day-save').textContent='Crear jornada';});
 $('day-form').addEventListener('submit',event=>{event.preventDefault();action(async()=>{const result=await S.api('/api/days'+(editingDay?'/'+editingDay:''),{method:editingDay?'PUT':'POST',body:JSON.stringify({name:$('day-name').value,date:$('day-date').value,minutes:$('day-minutes').value,active:$('day-active').checked})});$('day-editor').open=false;$('day-editor').hidden=true;await loadDays(result.id);S.message('Jornada guardada.',false);});});
 $('save-order-preparation').addEventListener('click',()=>action(savePreparation));$('operation-search').addEventListener('input',renderOperations);$('operations-top').addEventListener('click',()=>{const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;window.scrollTo({top:0,behavior:reduced?'instant':'smooth'});$('orders-title').focus({preventScroll:true});});$('close-workspace').addEventListener('click',()=>{selectedOrder=null;syncPreparation();chart?.destroy();$('order-workspace').hidden=true;renderOrders();route();});$('tab-operations').addEventListener('click',()=>setView('operations'));$('tab-workers').addEventListener('click',()=>{graphWorker=null;setView('workers');});
 $('order-operations').addEventListener('input',event=>{const field=event.target.closest('[data-units]');if(!field||saving||balancing||finishing)return;const op=operationFor(field.dataset.step),draft=operationDraft(op),person=draft.workers.find(w=>w.workerId===field.dataset.units);person.units=field.value||null;markDirty();});
 $('order-operations').addEventListener('click',event=>{const button=event.target.closest('[data-show-candidates],[data-replace-worker],[data-remove-worker],[data-worker-chart],[data-balance-operation]');if(!button||saving||balancing||finishing)return;const step=button.dataset.showCandidates||button.dataset.step||button.closest('[data-plan-step]')?.dataset.planStep;if(button.dataset.balanceOperation){action(()=>balanceOperation(button.dataset.balanceOperation));return;}if(button.dataset.showCandidates||button.dataset.replaceWorker){action(()=>openWorkerPicker(step,button.dataset.replaceWorker||null));return;}if(button.dataset.workerChart){action(()=>inspectWorker(button.dataset.workerChart,step));return;}const op=operationFor(step),draft=operationDraft(op);draft.workers=draft.workers.filter(w=>w.workerId!==button.dataset.removeWorker);markDirty();action(preview);});
 $('save-analysis').addEventListener('click',()=>action(async()=>{if(saving||balancing||finishing||!data)return;saving=true;$('day').disabled=true;$('new-order').disabled=true;$('orders-list').inert=true;$('save-analysis').disabled=true;$('operation-fields').disabled=true;try{await preview();if(!valid)return;const selected=selectedOrder,line=selectedLine,result=await S.api('/api/admin/worker-loads/save',{method:'POST',body:JSON.stringify({input:input(true),revision:plan.revision,confirmed:true})});for(const [id,draft] of drafts())if(orderFor(draft.orderId)?.active)drafts().delete(id);await loadDay(selected);if(selected&&line)openOrder(selected,line);$('save-status').textContent='Análisis #'+result.id+' guardado';$('save-status').classList.remove('save-dirty');S.message('Análisis guardado.',false);S.changed();}finally{saving=false;$('day').disabled=false;$('new-order').disabled=!canCreateOrders||!data?.day.active;$('orders-list').inert=false;$('operation-fields').disabled=false;$('save-analysis').disabled=!valid;}}));
 $('saved-history').addEventListener('toggle',()=>{if($('saved-history').open)action(loadHistory);});
 window.addEventListener('sacop-shift-updated',()=>{if(data)action(()=>loadDays(data.day.id,selectedOrder));});
 S.ready=action(async()=>{const session=await S.sessionReady;canCreateOrders=['admin','administrativos'].includes(session.user.role);canDeleteOrders=canCreateOrders;$('new-order').hidden=!canCreateOrders;if(!canCreateOrders)document.querySelector('.page-subtitle').textContent='Consulta las órdenes, distribuye sus operaciones y revisa las cargas de trabajo.';styles=await S.api('/api/styles');$('order-style').innerHTML='<option value="">Seleccionar estilo…</option>'+styles.filter(s=>s.active).map(s=>'<option value="'+e(s.id)+'">'+e(s.code+' · '+s.name)+'</option>').join('');const query=new URLSearchParams(location.search);await loadDays(query.get('dayId'),query.get('orderId'));});
})();
