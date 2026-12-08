(() => {
 const S=window.SACOP,U=S.ui,$=id=>document.getElementById(id),e=S.escape,n=S.number,id=new URLSearchParams(location.search).get('id');let data=null;
 const name=worker=>[worker.Nombre,worker.ApellidoPaterno,worker.ApellidoMaterno].filter(Boolean).join(' ');
 const action=async work=>{S.message('');try{await work();}catch(error){S.message(error.message);}};
 function render(){
  if(!data)return;const search=S.normalize($('line-search').value),status=$('line-status').value;
  const rows=data.operations.filter(op=>S.normalize([op.Codigo,op.Nombre,...op.responsibles.map(name)].join(' ')).includes(search)&&(!status||(status==='defined'?op.responsibles.length>0:op.responsibles.length===0)));
  U.grid('line-operations',{columns:[{label:'Secuencia',number:true,render:op=>op.Secuencia==null?'—':n(op.Secuencia,0)},{label:'Código / operación',render:op=>'<span class="record-code">'+e(op.Codigo)+'</span><strong class="record-title mt-1">'+e(op.Nombre)+'</strong>'},{label:'Módulo',render:op=>e(data.areas.find(a=>a.AreaId===op.AreaId)?.Nombre||'Pendiente')},{label:'SAM / pieza',number:true,render:op=>n(op.SAMPorPieza,8)},{label:'Responsables de esta línea',render:op=>op.responsibles.length?op.responsibles.map(w=>'<div class="mb-2"><strong>'+e(name(w))+'</strong><span class="record-subtitle d-block">'+e(w.NumeroEmpleado)+' · '+S.percent(w.EficienciaActual)+' · '+(w.EsNatural?'Actividad natural':'Habilidad adicional')+'</span></div>').join(''):'<span class="badge text-bg-warning">Operario por definir</span>'},{label:'Asignación',render:op=>'<button type="button" class="btn btn-sm btn-outline-primary" data-define-operation="'+e(op.OperacionId)+'">Definir operarios</button>'}],rows,caption:'Operaciones y responsables de '+data.line.Nombre});
 }
 async function load(){
  let styleId=$('line-style').value||new URLSearchParams(location.search).get('styleId');data=await S.api('/api/admin/modules/'+id+'/operations'+(styleId?'?styleId='+encodeURIComponent(styleId):''));
  if(!styleId){styleId=String(data.styles.find(s=>s.Activo)?.EstiloId||'');if(styleId)data=await S.api('/api/admin/modules/'+id+'/operations?styleId='+encodeURIComponent(styleId));else data.operations=[];}
  $('line-title').textContent=data.line.Nombre+' · Operaciones y responsables del estilo';
  $('line-style').innerHTML=(styleId?'':'<option value="">Sin estilos activos</option>')+data.styles.filter(s=>s.Activo||String(s.EstiloId)===styleId).map(s=>'<option value="'+e(s.EstiloId)+'">'+e(s.Codigo)+' · '+e(s.Nombre)+'</option>').join('');$('line-style').value=styleId;
  $('worker-load-link').href='/ordenes.html';
  const defined=data.operations.filter(op=>op.responsibles.length),people=new Set(defined.flatMap(op=>op.responsibles.map(w=>w.OperarioId)));
  $('line-stats').innerHTML=S.metric('Operaciones consultadas',n(data.operations.length,0))+S.metric('Con responsables',n(defined.length,0))+S.metric('Operario por definir',n(data.operations.length-defined.length,0))+S.metric('Personas asignadas',n(people.size,0));render();
 }
 async function define(operationId){
  const value=await S.api('/api/admin/modules/'+id+'/operations/'+operationId+'/workers'),selected=new Set(value.workerIds.map(String));
  const dialog=U.modal({title:'Responsables · '+value.line.Nombre+' · '+value.operation.Nombre,body:'<p class="note">Selecciona a quienes realizan esta operación en esta línea. Se muestran personas de la línea con esa habilidad activa y una eficiencia registrada. Dejar todas las casillas vacías indica Operario por definir.</p><label class="form-label" for="responsible-search">Buscar persona</label><input id="responsible-search" class="form-control mb-3" placeholder="Número de empleado o nombre"><div id="responsible-list"></div>',onSubmit:async()=>{const result=await S.api('/api/admin/modules/'+id+'/operations/'+operationId+'/workers',{method:'PUT',body:JSON.stringify({workerIds:[...selected],revision:value.revision})});await load();S.changed();S.message(result.message,false);}});
  const box=dialog.querySelector('#responsible-list'),search=dialog.querySelector('#responsible-search');
  const draw=()=>U.grid(box,{columns:[{label:'Asignar',render:w=>'<input type="checkbox" class="form-check-input" data-responsible="'+e(w.OperarioId)+'" aria-label="Asignar '+e(name(w))+'" '+(selected.has(String(w.OperarioId))?'checked':'')+'>'},{label:'Empleado',render:w=>e(w.NumeroEmpleado)},{label:'Persona',render:w=>e(name(w))},{label:'Eficiencia de esta operación',number:true,render:w=>S.percent(w.EficienciaActual)},{label:'Habilidad',render:w=>w.EsNatural?'Natural':'Adicional'}],rows:value.workers.filter(w=>S.normalize(w.NumeroEmpleado+' '+name(w)).includes(S.normalize(search.value))),caption:'Personas capacitadas para esta operación',preservePage:true});
  box.addEventListener('change',event=>{const input=event.target.closest('[data-responsible]');if(!input)return;if(input.checked)selected.add(input.dataset.responsible);else selected.delete(input.dataset.responsible);});search.addEventListener('input',()=>{box.dataset.gridPage='1';draw();});draw();
 }
 $('line-search').addEventListener('input',render);$('line-status').addEventListener('change',render);$('line-style').addEventListener('change',()=>action(load));
 $('line-operations').addEventListener('click',event=>{const button=event.target.closest('[data-define-operation]');if(button)action(()=>define(button.dataset.defineOperation));});
 window.addEventListener('sacop-data-changed',event=>{if(!event.detail?.local&&!document.querySelector('dialog[open]'))action(load);});
 S.ready=action(async()=>{if(!/^[1-9]\d*$/.test(id||''))throw Error('Selecciona una línea desde Módulos y líneas.');await load();});
})();
