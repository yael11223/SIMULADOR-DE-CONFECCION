(() => {
  const S=window.SACOP, U=S.ui, $=id=>document.getElementById(id), e=S.escape;
  let styles=[],days=[],data=null,editingDay=null,editingOrder=null;
  const action=async work=>{S.message('');try{await work();}catch(error){S.message(error.message);}};
  const busy=(id,work)=>{const button=$(id);if(button.disabled)return;button.disabled=true;return action(work).finally(()=>button.disabled=false);};
  async function showStyle(){
    const id=$('order-style').value,box=$('selected-style-summary');if(!id){box.hidden=true;return;}
    const value=await S.api('/api/admin/styles/'+id+'/operations');if($('order-style').value!==id)return;
    box.hidden=false;box.innerHTML='<strong>'+e(value.style.Codigo)+' · '+value.summary.operationCount+' operaciones</strong><p class="mb-0 small">SAM acumulado por prenda: '+S.number(value.summary.metrics.totalSam,8)+' min · Las operaciones se cargan de la ruta existente. <a href="/estilo-operaciones.html?id='+e(id)+'">Administrar ruta</a></p>';
    const areas=new Set(value.rows.filter(r=>r.Activo).map(r=>String(r.operation?.AreaId)));
    document.querySelectorAll('[name="modules"]').forEach(control=>{const module=data.modules.find(m=>m.id===control.value);control.closest('label').hidden=areas.size>0&&module?.areaId!=null&&!areas.has(module.areaId)&&!control.checked;});
  }
  const moduleName=id=>data?.modules.find(row=>row.id===id)?.name||id;
  function renderStyles(){
    const query=S.normalize($('style-search').value),rows=styles.filter(row=>S.normalize([row.code,row.name,row.description].join(' ')).includes(query));
    $('style-count').textContent=rows.length+' estilos';
    $('styles-list').innerHTML=styles.length?S.table([
      {label:'Código',render:r=>e(r.code)},{label:'Nombre',render:r=>e(r.name)},
      {label:'Operaciones',number:true,render:r=>S.number(r.operationCount,0)},
      {label:'Órdenes diarias',render:r=>(data?.orders||[]).filter(o=>o.styleId===r.id&&o.active).map(o=>'#'+e(o.id)+': '+S.number(o.quantity,0)).join('<br>')||'—'},
      {label:'Líneas asignadas',render:r=>[...new Set((data?.orders||[]).filter(o=>o.styleId===r.id&&o.active).flatMap(o=>o.moduleIds))].map(id=>e(moduleName(id))).join(', ')||'—'},
      {label:'Estado',render:r=>r.active?'Activo':'Inactivo'},
      {label:'Detalle',render:r=>'<a class="btn btn-sm btn-outline-primary" href="/estilo.html?id='+e(r.id)+(data?'&dayId='+e(data.day.id):'')+'">Ver detalle</a>'}
    ],rows,'Estilos y órdenes diarias'):S.empty('Todavía no hay estilos.','Registra los catálogos para comenzar.');
  }
  function resetOrder(){editingOrder=null;$('order-form').reset();$('order-style').disabled=false;$('order-save').textContent='Registrar orden diaria';$('selected-style-summary').hidden=true;document.querySelectorAll('[name="modules"]').forEach(c=>c.closest('label').hidden=false);}
  function renderDay(){
    $('order-fields').disabled=!data?.day.active;$('calculate').disabled=!data?.orders.some(row=>row.active);
    $('day-settings').hidden=!data;if(data)$('day-settings').href='/jornada.html?id='+data.day.id;
    $('order-modules').innerHTML=(data?.modules||[]).filter(m=>m.active).map(m=>'<label class="form-check"><input type="checkbox" class="form-check-input" name="modules" value="'+e(m.id)+'"> '+(m.areaId?e(data.areas.find(a=>a.id===m.areaId)?.name)+' · ':'')+e(m.name)+'</label>').join('');
    $('orders-list').innerHTML=S.table([
      {label:'Incluir',render:o=>'<input type="checkbox" class="form-check-input" data-select-order="'+e(o.id)+'" aria-label="Destacar orden '+e(o.id)+'" '+(o.active?'checked':'disabled')+'>'},
      {label:'Orden diaria',render:o=>'#'+e(o.id)},{label:'Estilo',render:o=>e(styles.find(s=>s.id===o.styleId)?.code)},
      {label:'Prendas',number:true,render:o=>S.number(o.quantity,0)},{label:'Líneas',render:o=>o.moduleIds.map(id=>e(moduleName(id))).join(', ')||'Pendientes'},
      {label:'Estado',render:o=>o.active?'Activa':'Inactiva'},
      {label:'Acciones',render:o=>'<button type="button" class="btn btn-sm btn-outline-secondary" data-edit-order="'+e(o.id)+'">Editar</button> <a class="btn btn-sm btn-primary" href="/cargas-operarios.html?dayId='+e(data.day.id)+'&styleId='+e(o.styleId)+'">Carga por operario</a> <a class="btn btn-sm btn-outline-primary" href="/estilo.html?id='+e(o.styleId)+'&orderId='+e(o.id)+'&dayId='+e(data.day.id)+'">Distribuir y ver detalle</a> <button type="button" class="btn btn-sm btn-outline-danger" data-delete-order="'+e(o.id)+'" aria-label="Eliminar orden '+e(o.id)+'"><i class="bi bi-trash3 me-1"></i>Eliminar</button>'}
    ],data?.orders||[],'Órdenes diarias registradas');
    renderStyles();resetOrder();
  }
  async function loadDay(){
    const id=$('day').value;data=id?await S.api('/api/days/'+id):null;editingDay=data?.day.id||null;
    $('day-form').reset();$('day-save').textContent=editingDay?'Guardar jornada':'Crear jornada';
    if(data){$('day-name').value=data.day.name;$('day-date').value=data.day.date;$('day-minutes').value=data.day.minutes;$('day-active').checked=data.day.active;}
    renderDay();$('analysis-status').textContent='';
    const history=id?await S.api('/api/days/'+id+'/analyses'):[];
    $('history').innerHTML=S.table([{label:'Análisis',render:r=>'<a href="/analisis.html?id='+e(r.id)+'">#'+e(r.id)+'</a>'},{label:'Tipo',render:r=>e(r.scenarioName||'Jornada real')},{label:'Estado',render:r=>S.badge(r.state)},{label:'Guardado',render:r=>e(r.createdAt)}],history,'Historial de la jornada');
  }
  async function loadDays(selected=''){
    days=await S.api('/api/days');$('day').innerHTML='<option value="">Seleccionar jornada…</option>'+days.map(d=>'<option value="'+e(d.id)+'">'+e(d.date)+' · '+e(d.name)+' ('+S.number(d.orderCount,0)+' órdenes)'+(d.active?'':' · Inactiva')+'</option>').join('');
    $('day').value=selected||new URLSearchParams(location.search).get('dayId')||days.find(d=>d.active)?.id||'';await loadDay();
  }
  function removeOrder(order){
    const dayId=data.day.id,style=styles.find(s=>s.id===order.styleId);
    U.modal({title:'Eliminar orden #'+order.id,submit:'Eliminar orden',danger:true,body:'<p>¿Eliminar la orden <strong>#'+e(order.id)+'</strong> del estilo <strong>'+e(style?.code||order.styleId)+'</strong>, de '+S.number(order.quantity,0)+' prendas?</p><p>Se eliminarán sus líneas asignadas, su distribución por operación y sus minutos de mano de obra considerados. Se conservarán la jornada, la disponibilidad de las personas, los estilos y las operaciones del catálogo.</p><p class="note mb-0">Si tiene análisis guardados, consérvala desactivándola desde Editar y quitando la marca Activa.</p>',onSubmit:async()=>{
      const result=await S.api('/api/daily-orders/'+order.id,{method:'DELETE',body:'{}'});
      await loadDays(dayId);S.changed();S.message(result.message,false);
    }});
  }
  $('style-search').addEventListener('input',renderStyles);
  $('day').addEventListener('change',()=>action(loadDay));
  $('day-new').addEventListener('click',()=>{editingDay=null;$('day-form').reset();$('day-save').textContent='Crear jornada';});
  $('day-form').addEventListener('submit',event=>{event.preventDefault();busy('day-save',async()=>{const saved=await S.api('/api/days'+(editingDay?'/'+editingDay:''),{method:editingDay?'PUT':'POST',body:JSON.stringify({name:$('day-name').value,date:$('day-date').value,minutes:$('day-minutes').value,active:$('day-active').checked})});await loadDays(saved.id);S.message('Jornada guardada. Configura la disponibilidad de cada persona.',false);});});
  $('order-new').addEventListener('click',resetOrder);
  $('order-style').addEventListener('change',()=>action(showStyle));
  $('orders-list').addEventListener('click',event=>{const button=event.target.closest('[data-edit-order],[data-delete-order]');if(!button)return;const order=data.orders.find(o=>o.id===(button.dataset.editOrder||button.dataset.deleteOrder));if(button.dataset.deleteOrder){removeOrder(order);return;}editingOrder=order.id;$('order-style').value=order.styleId;$('order-style').disabled=true;$('order-quantity').value=order.quantity;$('order-active').checked=order.active;document.querySelectorAll('[name="modules"]').forEach(box=>box.checked=order.moduleIds.includes(box.value));$('order-save').textContent='Guardar cambios en orden #'+order.id;$('order-quantity').focus();action(showStyle);});
  $('order-form').addEventListener('submit',event=>{event.preventDefault();busy('order-save',async()=>{await S.api('/api/daily-orders'+(editingOrder?'/'+editingOrder:''),{method:editingOrder?'PUT':'POST',body:JSON.stringify({dayId:data.day.id,styleId:$('order-style').value,quantity:$('order-quantity').value,moduleIds:[...document.querySelectorAll('[name="modules"]:checked')].map(box=>box.value),active:$('order-active').checked})});await loadDay();S.message('Orden guardada. Registra la distribución de sus operaciones en el detalle.',false);});});
  $('calculate').addEventListener('click',()=>action(async()=>{const button=$('calculate');button.disabled=true;try{const saved=await S.api('/api/daily-analyses',{method:'POST',body:JSON.stringify({dayId:data.day.id,orderIds:[...document.querySelectorAll('[data-select-order]:checked')].map(box=>box.dataset.selectOrder)})});$('analysis-status').innerHTML=S.badge(saved.result.state)+' <a class="btn btn-primary ms-2" href="/analisis.html?id='+e(saved.id)+'">Abrir análisis conjunto #'+e(saved.id)+'</a><p class="small mt-2">'+S.number(saved.result.summary.orderCount,0)+' órdenes · Producción final estimada: '+S.number(saved.result.summary.metrics.estimatedFinalProduction)+' prendas.</p>';}finally{button.disabled=false;}}));
  S.ready=action(async()=>{styles=await S.api('/api/styles');$('order-style').innerHTML='<option value="">Seleccionar estilo…</option>'+styles.filter(row=>row.active).map(row=>'<option value="'+e(row.id)+'">'+e(row.code)+' · '+e(row.name)+'</option>').join('');renderStyles();await loadDays();});
})();
