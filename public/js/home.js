(() => {
 const S=window.SACOP,$=id=>document.getElementById(id),e=S.escape,n=S.number,dashboard=document.body.dataset.page==='dashboard';let days=[],analyses=[];
 const stat=(label,value,icon,note='')=>'<div class="stat-card"><div class="stat-icon"><i class="bi bi-'+icon+'"></i></div><div><strong>'+e(value)+'</strong><span>'+e(label)+'</span><small>'+e(note)+'</small></div></div>';
 const action=async work=>{S.message('');try{await work();}catch(error){S.message(error.message);}};
 async function showDay(){
  const id=$('report-day').value,entry=analyses.find(a=>a.dayId===id&&a.type==='BASE');
  $('refresh-analysis').disabled=!id;$('open-analysis').hidden=!entry;
  if(!entry){$('snapshot-note').textContent='No hay un análisis base guardado para esta jornada. Registra órdenes y distribuciones antes de calcular.';$('home-stats').innerHTML='';$('dashboard-content').innerHTML=S.empty('Todavía no hay resultados de esta jornada.','Los indicadores se mostrarán cuando se calcule con información real.');return;}
  const saved=await S.api('/api/daily-analyses/'+entry.id),r=saved.result;$('open-analysis').href='/analisis.html?id='+entry.id;
  $('snapshot-note').textContent='Captura #'+entry.id+' · '+entry.createdAt+'. Los cambios posteriores requieren recalcular. EFICIENCIA GLOBAL ESTIMADA pendiente de validación por ingeniería.';
  $('home-stats').innerHTML=stat('Órdenes de la jornada',n(r.orders.length,0),'clipboard2-check')+stat('Prendas solicitadas',n(r.summary.metrics.dailyOrders,0),'layers','Sin sumar etapas consecutivas')+stat('Producción final estimada',n(r.summary.metrics.estimatedFinalProduction),'bar-chart','Cada orden se cuenta una vez')+stat('Trabajadores sobrecargados',n(r.workers.filter(w=>w.state==='SOBRECARGA').length,0),'exclamation-triangle');
  $('dashboard-content').innerHTML=r.modules.map(m=>S.views.module(m,r)).join('');
 }
 if(dashboard){
  $('report-day').addEventListener('change',()=>action(showDay));
  $('refresh-analysis').addEventListener('click',()=>action(async()=>{const button=$('refresh-analysis');if(button.disabled)return;button.disabled=true;try{const saved=await S.api('/api/daily-analyses',{method:'POST',body:JSON.stringify({dayId:$('report-day').value,orderIds:[]})});analyses=await S.api('/api/admin/analyses');await showDay();S.message('Análisis conjunto guardado como #'+saved.id+'.',false);}finally{button.disabled=false;}}));
 }
 S.ready=action(async()=>{
  const overview=await S.api('/api/admin/overview');analyses=await S.api('/api/admin/analyses');
  if(dashboard){days=await S.api('/api/days');$('report-day').innerHTML='<option value="">Seleccionar jornada…</option>'+days.map(d=>'<option value="'+e(d.id)+'">'+e(d.date)+' · '+e(d.name)+'</option>').join('');$('report-day').value=new URLSearchParams(location.search).get('dayId')||days[0]?.id||'';await showDay();}
  else{
   $('home-stats').innerHTML=stat('Operaciones activas',n(overview.counts.operaciones.active,0),'gear-wide-connected')+stat('Operarios activos',n(overview.counts.operarios.active,0),'people')+stat('Estilos activos',n(overview.counts.estilos.active,0),'layers')+stat('Órdenes diarias activas',n(overview.dailyOrders,0),'clipboard2-check');
   const steps=[['Catálogo de operaciones',overview.counts.operaciones.total?overview.missingSam+' SAM pendientes · '+overview.missingOperationArea+' módulos pendientes':'Registra o importa las operaciones reales de la planta.','/operaciones.html'],['Personal y actividades',overview.counts.operarios.total?overview.naturalSkills+' actividades naturales · '+overview.missingEfficiency+' eficiencias pendientes':'Registra trabajadores y relaciona sus habilidades.','/operarios.html'],['Estilos de fabricación',overview.counts.estilos.total?overview.counts.estilos.total+' estilos disponibles para registrar órdenes.':'Relaciona las operaciones de cada estilo.','/estilos.html'],['Jornada y producción','Configura disponibilidad individual, órdenes y cantidades por operación.','/ordenes.html']];
   $('readiness').innerHTML=steps.map(([title,message,href],i)=>'<div class="activity-step"><span class="step-number">'+(i+1)+'</span><div><strong><a class="text-decoration-none" href="'+href+'">'+e(title)+'</a></strong>'+e(message)+'</div></div>').join('');
   $('recent-analyses').innerHTML=analyses.length?analyses.slice(0,5).map(a=>'<a class="analysis-link" href="/analisis.html?id='+e(a.id)+'"><strong>'+e(a.scenarioName||a.dayName)+'</strong><span class="record-subtitle d-block mt-1">'+e(a.date)+' · #'+e(a.id)+' · '+e(a.state)+'</span></a>').join(''):S.empty('Aún no hay análisis guardados.','Completa los catálogos y crea la primera jornada.');
  }
 });
})();
