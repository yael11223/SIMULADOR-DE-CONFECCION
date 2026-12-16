(() => {
 const S=window.SACOP,e=S.escape,n=S.number,p=S.percent;
 const columns=[
  {label:'Orden diaria',render:r=>e(S.poLabel(r))},{label:'Estilo',render:r=>e(r.styleCode)},
  {label:'Módulo',render:r=>e(r.areaName)},{label:'Línea',render:r=>e(S.lineName(r.moduleName))},{label:'Operación',render:r=>e(r.operationName)+S.samBadge(r)},
  ...[['quantity','Cantidad asignada',n],['sam','SAM estándar',v=>n(v,8)],['standardTask','Tarea estándar al 100 %',n],['efficiency','Eficiencia actual',p],['deficiency','Deficiencia',p],['standardMinutes','Minutos estándar',n],['standardPct','% estándar',p],['adjustedSam','SAM realidad',v=>n(v,8)],['adjustedMinutes','Minutos realidad',n],['adjustedPct','% realidad',p],['additionalTime','Tiempo adicional',n],['assignedMinutes','Minutos operativos registrados',n],['estimatedUnits','Unidades estimadas',n]].map(([key,label,format])=>({label,number:true,render:r=>format(r.metrics[key])}))
 ];
 function graph(worker){
  const chart=worker.chart;if(!chart)return '';
  const axis=Number(chart.metrics.axisMax),colors=['#265aca','#168477','#9c5c13','#8552b5','#ae456b','#396883'];
  const segmentColors=new Map();let sequence=0;
  const color=row=>{const key=row.orderId+':'+row.moduleId;if(!segmentColors.has(key))segmentColors.set(key,colors[sequence++%colors.length]);return segmentColors.get(key);};
  // Number conversion is exclusively for SVG positions. Calculations and all
  // displayed figures come unchanged from the exact backend results.
  const segments=chart.segments.map(row=>'<rect x="'+(Number(row.metrics.start)/axis*1000)+'" y="12" width="'+(Number(row.metrics.pct)/axis*1000)+'" height="30" fill="'+color(row)+'"><title>'+e(S.lineName(row.label))+' · '+p(row.metrics.pct)+'</title></rect>').join('');
  const marker=100/axis*1000;
  return '<figure class="load-graph mt-3"><figcaption class="small mb-2">'+(chart.calculable?'Distribución de la carga requerida':'Carga conocida parcial; hay datos pendientes')+' · Eje de 0 a '+p(chart.metrics.axisMax)+'</figcaption><svg viewBox="-4 0 1010 76" role="img" aria-label="Carga de '+e(worker.fullName)+': '+p(worker.summary.accumulatedLoad)+'. Línea de referencia al 100 %."><rect x="0" y="12" width="1000" height="30" fill="#e6ebf2"/>'+segments+'<line x1="'+marker+'" x2="'+marker+'" y1="4" y2="48" stroke="#172538" stroke-width="3" stroke-dasharray="5 3"/><text x="'+Math.min(marker,980)+'" y="66" text-anchor="end">100 %</text><text x="0" y="66">0</text></svg><ul class="chart-legend">'+chart.segments.map(row=>'<li><span style="background:'+color(row)+'"></span>'+e(S.lineName(row.label))+' · '+p(row.metrics.pct)+'</li>').join('')+'</ul></figure>';
 }
 function worker(worker){
  const m=worker.summary;
  return '<article class="card worker-card" data-worker="'+e(worker.id)+'"><div class="card-header d-flex justify-content-between gap-3"><h3>'+e(worker.fullName)+'</h3>'+S.badge(worker.state)+'</div><div class="card-body"><div class="metric-grid">'+[
   ['Minutos disponibles',n(m.availableMinutes)],['Minutos estándar requeridos',n(m.standardMinutes)],['Minutos realidad',n(m.adjustedMinutes)],['Carga estándar',p(m.standardLoad)],['Carga acumulada',p(m.accumulatedLoad)],['Minutos restantes',n(m.remainingMinutes)],['Capacidad disponible',p(m.availablePct)],['Sobrecarga',p(m.overloadPct)]
  ].map(([label,value])=>S.metric(label,value)).join('')+'</div>'+S.samNotice(worker)+graph(worker)+'</div>'+S.table(columns,worker.operations,'Todas las actividades naturales de '+worker.fullName,'worker-table')+'</article>';
 }
 function moduleCard(module,result){
  const g=module.globalEfficiency,m=module.metrics;
  return '<section class="card mb-4" data-module="'+e(module.id)+'"><div class="card-header"><h2 class="section-title">'+e(S.moduleScope(module.areaName))+' · '+e(S.lineName(module.name))+'</h2><p class="small muted mb-0">Estilos: '+[...new Set(module.orders.map(o=>o.styleCode))].map(e).join(', ')+'</p></div><div class="card-body"><div class="metric-grid">'+[
   ['Órdenes diarias',n(module.orders.length,0)],['Tarea diaria acumulada',n(m.dailyTask,0)+' prendas'],['Trabajadores',n(module.workerIds.length,0)],['Producción estimada',n(m.estimatedProduction)+' prendas'],['Cumplimiento de tarea diaria',p(m.compliance)],['Con capacidad disponible',n(module.availableWorkerIds.length,0)],['Con sobrecarga o sin capacidad',n(module.overloadedWorkerIds.length,0)],['EFICIENCIA GLOBAL ESTIMADA',g?.status==='ESTIMADA'?p(g.metrics.value):'No calculable']
  ].map(([label,value])=>S.metric(label,value)).join('')+'</div><p class="note mt-3">EFICIENCIA GLOBAL ESTIMADA · Pendiente de validación por ingeniería.'+(g?.reasons?.length?' '+g.reasons.map(reason=>e(S.analysisMessage(reason))).join(' '):'')+'</p><p class="small">Cuellos de botella naturales: '+e(result.bottlenecks.filter(b=>module.workerIds.includes(b.workerId)||result.operations.some(o=>o.moduleId===module.id&&o.operationId===b.operationId&&o.orderId===b.orderId)).map(b=>S.analysisMessage(b.message)).join('; ')||'No detectados con los datos registrados')+'</p></div>'+S.table([{label:'Orden diaria',render:o=>e(S.poLabel(o))},{label:'Estilo',render:o=>e(o.styleCode)},{label:'Prendas solicitadas',number:true,render:o=>n(o.metrics.quantity,0)},{label:'Producción estimada de esta etapa',number:true,render:o=>n(o.metrics.estimatedProduction)},{label:'Cumplimiento',number:true,render:o=>p(o.metrics.compliance)}],module.orders,'Órdenes de '+S.lineName(module.name))+'</section>';
 }
 function support(value){
  const selected=value.selected;
  return (selected?'<div class="card-body"><strong>Alternativa seleccionada: </strong>'+(selected.calculable?n(selected.metrics.additionalGarments)+' prendas adicionales · '+n(selected.metrics.costPerGarment,8)+' min/prenda':e(S.analysisMessage(selected.reason)))+'</div>':'')+S.table([{label:'Persona',render:r=>e(r.workerName)},{label:'Orden diaria',render:r=>e(S.poLabel(r))},{label:'Destino',render:r=>e(S.lineName(r.moduleName))},{label:'Operación',render:r=>e(r.label)},{label:'Saldo de minutos',number:true,render:r=>n(r.metrics.remainingMinutes)},{label:'Costo ajustado/prenda',number:true,render:r=>n(r.metrics.costPerGarment,8)},{label:'Capacidad adicional estimada',number:true,render:r=>n(r.metrics.additionalGarments)}],value.alternatives,'Recomendaciones autorizadas')+(value.blocked.length?'<p class="note m-3">Hay '+n(value.blocked.length,0)+' combinaciones con habilidad que requieren autorización para la línea de destino.</p>':'');
 }
 S.views={worker,module:moduleCard,support,graph,columns};
})();
