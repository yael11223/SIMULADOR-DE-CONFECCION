(() => {
 const S=window.SACOP,$=id=>document.getElementById(id),e=S.escape,query=new URLSearchParams(location.search);
 let details=null,orderId=query.get('orderId'),dayId=query.get('dayId'),styleId=query.get('id');
 const action=async work=>{S.message('');try{await work();}catch(error){S.message(error.message);}};
 function renderOrder(){
  $('style-name').textContent=details.style.code+' · '+details.style.name;$('style-description').textContent=[details.style.brand?'Marca: '+details.style.brand:null,details.style.description].filter(Boolean).join(' · ');
  $('back').href='/ordenes.html?dayId='+details.day.id;
  $('order-information').innerHTML=S.metric('Orden diaria #'+details.order.id,S.number(details.order.quantity,0)+' prendas')+S.metric('Jornada',details.day.date+' · '+details.day.name);
  $('assignment-fields').disabled=!details.order.active||!details.day.active;
  $('operations').innerHTML=details.operations.map(op=>{
   const area=details.areas.find(a=>a.id===op.areaId);
   const options=details.modules.filter(m=>op.areaId&&m.active&&(m.areaId==null||m.areaId===op.areaId));
   return '<article class="operation-editor p-3 border-bottom" data-operation="'+e(op.id)+'"><h3 class="section-title">'+e(op.sequence)+'. '+e(op.name)+'</h3>'+S.samBadge(op)+'<p class="small muted">'+e(area?.name||'Módulo pendiente: configúralo en Operaciones')+' · SAM '+S.number(op.sam,8)+' min · '+S.number(op.repeats,0)+' ejecuciones/prenda · '+S.number(op.requiredUnits,0)+' unidades requeridas</p><label class="form-label" for="module-'+e(op.id)+'">Línea que ejecuta esta operación</label><select id="module-'+e(op.id)+'" class="form-select mb-3" data-route><option value="">Seleccionar línea…</option>'+options.map(m=>'<option value="'+e(m.id)+'" '+(m.id===op.moduleId?'selected':'')+'>'+e(m.name)+'</option>').join('')+'</select>'+
   (op.workers.length?S.table([
    {label:'Actividad natural',render:w=>e(w.fullName)+(w.natural?'':' <span class="badge text-bg-warning">Revisar asignación anterior</span>')},
    {label:'Eficiencia actual',number:true,render:w=>S.percent(w.efficiency)},
    {label:'Deficiencia',number:true,render:w=>S.percent(w.metrics?.deficiency)},
    {label:'Minutos disponibles de jornada',number:true,render:w=>S.number(w.metrics?.availableMinutes)},
    {label:'Tarea estándar al 100 % (unidades)',number:true,render:w=>S.number(w.metrics?.standardTask)},
    {label:'Unidades asignadas',render:w=>'<input data-units="'+e(w.id)+'" type="number" min="0" step="1" class="form-control" aria-label="Unidades de '+e(w.fullName)+' en '+e(op.name)+'" value="'+e(w.units??'')+'">'},
    {label:'Minutos operativos asignados',render:w=>'<input data-time="'+e(w.id)+'" type="number" min="0" max="1440" step="0.0001" class="form-control" aria-label="Minutos de '+e(w.fullName)+' en '+e(op.name)+'" value="'+e(w.assignedMinutes??'')+'">'},
    {label:'Conservar asignación',render:w=>'<input data-active="'+e(w.id)+'" type="checkbox" class="form-check-input" aria-label="Conservar asignación de '+e(w.fullName)+'" checked>'}
   ],op.workers,'Distribución de '+op.name):S.empty('Operación sin cobertura natural.','Registra una actividad natural real en Habilidades.'))+'</article>';
  }).join('')||S.empty('Este estilo no tiene operaciones registradas.');
 }
 async function loadOrder(){details=await S.api('/api/daily-orders/'+orderId);dayId=details.day.id;styleId=details.style.id;renderOrder();}
 async function analyze(){const saved=await S.api('/api/daily-analyses',{method:'POST',body:JSON.stringify({dayId,orderIds:[orderId]})});$('analysis-status').innerHTML=S.badge(saved.result.state)+' <a class="btn btn-primary ms-2" href="/analisis.html?id='+e(saved.id)+'">Ver cargas de esta orden y de las demás órdenes activas</a>';}
 $('assignment-form').addEventListener('submit',event=>{event.preventDefault();action(async()=>{
  $('save-assignments').disabled=true;try{
   const operations=details.operations.map(op=>{const section=document.querySelector('[data-operation="'+op.id+'"]');return {styleOperationId:op.id,moduleId:section.querySelector('[data-route]').value||null,workers:op.workers.filter(w=>w.recorded||section.querySelector('[data-units="'+w.id+'"]').value!==''||section.querySelector('[data-time="'+w.id+'"]').value!=='').map(w=>({workerId:w.id,units:section.querySelector('[data-units="'+w.id+'"]').value||null,assignedMinutes:section.querySelector('[data-time="'+w.id+'"]').value||null,active:section.querySelector('[data-active="'+w.id+'"]').checked}))};});
   await S.api('/api/daily-orders/'+orderId+'/allocations',{method:'PUT',body:JSON.stringify({operations})});await loadOrder();$('analysis-status').textContent='La distribución cambió. Vuelve a analizar para obtener el resultado actualizado.';S.message('Distribución guardada sin reasignaciones automáticas.',false);
  }finally{$('save-assignments').disabled=false;}
 });});
 $('calculate').addEventListener('click',()=>action(analyze));
 S.ready=action(async()=>{
  if(orderId){await loadOrder();}
  else {
   if(!/^[1-9]\d*$/.test(styleId||''))throw Error('Selecciona un estilo desde la pantalla principal.');
   const value=await S.api('/api/styles/'+styleId);$('style-name').textContent=value.style.code+' · '+value.style.name;$('style-description').textContent=[value.style.brand?'Marca: '+value.style.brand:null,value.style.description].filter(Boolean).join(' · ');
   $('operations').innerHTML=S.table([{label:'Operación',render:op=>e(op.name)+S.samBadge(op)},{label:'SAM por pieza',number:true,render:op=>S.number(op.sam,8)},{label:'Ejecuciones por prenda',number:true,render:op=>S.number(op.repeats,0)},{label:'Actividades naturales',render:op=>(op.naturalWorkers||[]).map(w=>e(w.fullName)).join(', ')||'Sin cobertura'}],value.operations,'Operaciones del estilo');
   if(dayId){const day=await S.api('/api/days/'+dayId);$('order-links').innerHTML=day.orders.filter(o=>o.styleId===styleId).map(o=>'<a class="btn btn-outline-primary" href="/estilo.html?id='+e(styleId)+'&dayId='+e(dayId)+'&orderId='+e(o.id)+'">Distribuir orden #'+e(o.id)+' · '+S.number(o.quantity,0)+' prendas</a>').join('');}
   $('order-information').innerHTML='<p class="note">Selecciona una orden de este estilo o regístrala desde la pantalla principal para capturar su distribución.</p>';
  }
  const history=await S.api('/api/styles/'+styleId+'/analyses');$('legacy-history').innerHTML=S.table([{label:'Análisis anterior',render:r=>'<a href="/analisis.html?legacy='+e(r.id)+'">#'+e(r.id)+'</a>'},{label:'Estado',render:r=>S.badge(r.state)},{label:'Fecha',render:r=>e(r.createdAt)}],history,'Historial anterior');
 });
})();
