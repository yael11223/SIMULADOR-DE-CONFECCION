(() => {
 const S=window.SACOP,U=S.ui,$=id=>document.getElementById(id),e=S.escape,n=S.number,q=new URLSearchParams(location.search),page=document.body.dataset.page;
 let data={},meta=[],detail=null,draft=[],removedStyleRows=new Map(),selected=new Set(),pickerGrid=null,dirty=false,loading=false,refreshPending=false,refreshReady=false,currentStyleId=q.get('id')||'',styleRequest=0,canRenameOperations=false;
 const entity={operations:'operaciones',workers:'operarios',styles:'estilos',modules:'modulos'}[page],name=worker=>[worker.Nombre,worker.ApellidoPaterno,worker.ApellidoMaterno].filter(Boolean).join(' '),key=(entity,row)=>meta.find(m=>m.key===entity).keys.map(k=>row[k]).join(':');
 const area=id=>data.areas?.find(a=>String(a.AreaId)===String(id))?.Nombre||'Sin módulo';
 const workerLineIds=id=>(data['operarios-lineas']||[]).filter(link=>link.Activa&&String(link.OperarioId)===String(id)).map(link=>String(link.ModuloId));
 const workerLineNames=id=>(data.modulos||[]).filter(line=>workerLineIds(id).includes(String(line.ModuloId))).map(line=>line.Nombre).join(', ')||'Sin líneas asignadas';
 const workerAreaIds=id=>[...new Set((data.habilidades||[]).filter(skill=>skill.Activa&&skill.EsNatural&&String(skill.OperarioId)===String(id)).map(skill=>data.operaciones.find(op=>op.Activo&&op.OperacionId===skill.OperacionId)?.AreaId).filter(value=>value!=null).map(String))];
 const workerAreaNames=id=>(data.areas||[]).filter(row=>workerAreaIds(id).includes(String(row.AreaId))).map(row=>row.Nombre).join(', ')||'Sin módulo natural definido';
 const stat=(label,value,icon,note='')=>'<div class="stat-card"><div class="stat-icon"><i class="bi bi-'+icon+'"></i></div><div><strong>'+e(value)+'</strong><span>'+e(label)+'</span>'+(note?'<small>'+e(note)+'</small>':'')+'</div></div>';
 const action=async fn=>{S.message('');try{await fn();}catch(error){S.message(error.message);}};
 async function workerSkills(id,origin){
  const worker=data.operarios.find(row=>String(row.OperarioId)===String(id));if(!worker)return;
  const dialog=U.modal({title:'Operaciones de '+name(worker),readOnly:true,restoreFocus:origin,body:'<div id="worker-skills-content"><p role="status" class="small muted">Cargando operaciones del operario…</p></div>'});
  dialog.classList.add('worker-skills-dialog');
  try{
   const value=await S.api('/api/admin/workers/'+encodeURIComponent(id));if(!dialog.isConnected)return;
   const content=dialog.querySelector('#worker-skills-content');
   content.innerHTML='<p class="worker-skills-profile"><strong>Empleado '+e(value.worker.NumeroEmpleado)+'</strong><span>'+e((value.lines||[]).map(line=>line.Nombre).join(', ')||'Sin líneas asignadas')+'</span></p><label class="form-label" for="worker-skills-search">Buscar operación</label><input id="worker-skills-search" class="form-control mb-3" placeholder="Nombre, código o módulo"><div id="worker-skills-results" class="worker-skills-results"></div><a class="btn btn-sm btn-outline-primary mt-3" href="/operario.html?id='+e(id)+'#habilidades">Abrir perfil y administrar habilidades</a>';
   function draw(){
    const search=S.normalize(content.querySelector('#worker-skills-search').value),areaName=skill=>value.areas.find(area=>area.AreaId===skill.operation?.AreaId)?.Nombre||'Sin módulo asignado';
    const matches=value.skills.filter(skill=>S.matchesSearch((skill.operation?.Codigo||'')+' '+(skill.operation?.Nombre||'')+' '+areaName(skill),search));
    content.querySelector('#worker-skills-results').innerHTML=[{natural:true,title:'Operaciones naturales'},{natural:false,title:'Otras operaciones que sabe realizar'}].map(group=>{
     const rows=matches.filter(skill=>Boolean(skill.EsNatural)===group.natural);
     return'<section class="worker-skills-group"><h3>'+group.title+' <span class="chip">'+n(rows.length,0)+'</span></h3>'+(rows.length?S.table([{label:'Operación',render:skill=>'<span class="record-code">'+e(skill.operation?.Codigo)+'</span><strong class="record-title mt-2">'+e(skill.operation?.Nombre||'Operación no disponible')+'</strong>'+(!skill.Activa||skill.operation?.Activo===false?'<span class="status-pill status-inactive mt-2">Inactiva</span>':'')},{label:'Módulo',render:skill=>e(areaName(skill))},{label:'Eficiencia',number:true,render:skill=>skill.EficienciaActual==null?'Por registrar':S.percent(skill.EficienciaActual)}],rows,group.title):S.empty(search?'Sin coincidencias para esta búsqueda.':group.natural?'No tiene operaciones naturales registradas.':'No tiene otras habilidades registradas.'))+'</section>';
    }).join('');
   }
   content.querySelector('#worker-skills-search').addEventListener('input',draw);draw();
  }catch(error){if(dialog.isConnected)dialog.querySelector('#worker-skills-content').innerHTML='<div class="alert alert-danger" role="alert">'+e(error.message)+'</div>';}
 }
 function operationName(operation){return canRenameOperations&&page==='style'?'<button type="button" class="style-operation-name record-title mt-2" data-rename-operation="'+e(operation.OperacionId)+'" aria-label="Cambiar nombre de '+e(operation.Nombre)+'">'+e(operation.Nombre)+' <i class="bi bi-pencil" aria-hidden="true"></i></button>':'<strong class="record-title mt-2">'+e(operation?.Nombre)+'</strong>';}
 function renameOperation(id,origin){
  if(!canRenameOperations)return;const operation=data.operaciones.find(row=>String(row.OperacionId)===String(id));if(!operation)return;
  const section=origin.closest('#style-rows')?'style-rows':'operation-picker';
  U.modal({title:'Cambiar nombre de operación',submit:'Guardar nombre',body:'<p class="small muted">'+e(operation.Codigo)+'</p><label class="form-label" for="operation-new-name">Nombre de la operación</label><input id="operation-new-name" class="form-control" maxlength="200" value="'+e(operation.Nombre)+'" required><p class="note mt-3 mb-0">El nombre pertenece al catálogo compartido. Este cambio se reflejará en todos los estilos que utilizan esta operación.</p>',restoreFocus:()=>$(section).querySelector('[data-rename-operation="'+id+'"]')||$('style-search'),onSubmit:async node=>{
   const result=await S.api('/api/admin/operations/'+id+'/name',{method:'PUT',body:JSON.stringify({name:node.querySelector('#operation-new-name').value,previousName:operation.Nombre})});
   operation.Nombre=result.name;for(const row of draft)if(String(row.OperacionId)===String(id))row.operation={...(row.operation||operation),Nombre:result.name};
   styleRows();picker();S.changed();S.message('Nombre actualizado en el catálogo y en todos los estilos. Tus cambios pendientes en la ruta se conservaron.',false);
  }});
 }
 function operationModule(operation){return canRenameOperations&&page==='style'?'<button type="button" class="style-operation-module" data-operation-module="'+e(operation.OperacionId)+'" aria-label="Cambiar módulo de '+e(operation.Nombre)+'">'+e(area(operation.AreaId))+' <i class="bi bi-pencil" aria-hidden="true"></i></button>':e(area(operation?.AreaId));}
 function changeOperationModule(id,origin){
  if(!canRenameOperations)return;const operation=data.operaciones.find(row=>String(row.OperacionId)===String(id));if(!operation)return;
  const section=origin.closest('#style-rows')?'style-rows':'operation-picker';
  U.modal({title:'Cambiar módulo de la operación',submit:'Guardar módulo',body:'<p class="small muted">'+e(operation.Codigo)+' · '+e(operation.Nombre)+'</p><label class="form-label" for="operation-new-module">Módulo donde se realiza</label><select id="operation-new-module" class="form-select" required>'+options(data.areas.filter(row=>row.Activo),'AreaId',row=>row.Nombre,operation.AreaId,'Seleccionar módulo…')+'</select><p class="note mt-3 mb-0">El módulo pertenece al catálogo compartido. Este cambio se reflejará en todos los estilos que utilizan esta operación. Las habilidades del personal se conservarán.</p>',restoreFocus:()=>$(section).querySelector('[data-operation-module="'+id+'"]')||$('style-search'),onSubmit:async node=>{
   const result=await S.api('/api/admin/operations/'+id+'/module',{method:'PUT',body:JSON.stringify({moduleId:node.querySelector('#operation-new-module').value,previousModuleId:operation.AreaId??null})});
   Object.assign(operation,result.operation);for(const row of draft)if(String(row.OperacionId)===String(id))row.operation={...(row.operation||operation),...result.operation};
   styleRows();picker();S.changed();S.message('Módulo actualizado en el catálogo y en todos los estilos. Tus cambios pendientes en la ruta se conservaron.',false);
  }});
 }
 const searchable=(row,query)=>S.matchesSearch([...Object.values(row).filter(v=>typeof v!=='object'),row.AreaId==null?'':area(row.AreaId)].join(' '),query);
 function options(rows,id,label,value='',empty='Seleccionar…'){return '<option value="">'+e(empty)+'</option>'+rows.map(row=>'<option value="'+e(row[id])+'" '+(String(row[id])===String(value)?'selected':'')+'>'+e(label(row))+'</option>').join('');}
 function filterAreas(){for(const id of ['area-filter','style-area-filter'])if($(id)){const value=$(id).value;$(id).innerHTML=options(data.areas,'AreaId',r=>r.Nombre,value,'Todos los módulos');}if($('module-filter')){$('module-filter').innerHTML=options(data.modulos,'ModuloId',r=>r.Nombre,'','Todas las líneas');}}
 function recordActions(row){const id=key(entity,row);return '<div class="record-actions">'+(entity==='operaciones'?'<button type="button" class="btn btn-sm btn-outline-primary" data-assign-style="'+e(row.OperacionId)+'" '+(row.Activo?'':'disabled')+'>Añadir a estilo</button>':'')+(entity==='operarios'?'<button type="button" class="btn btn-sm btn-outline-primary" data-worker-lines="'+e(row.OperarioId)+'">Asignar líneas</button>':'')+'<button class="icon-button" data-edit="'+e(id)+'" title="Editar" aria-label="Editar registro"><i class="bi bi-pencil"></i></button><button class="icon-button" data-toggle="'+e(id)+'" title="'+(row.Activo?'Desactivar':'Activar')+'" aria-label="'+(row.Activo?'Desactivar':'Activar')+' registro"><i class="bi bi-'+(row.Activo?'archive':'arrow-counterclockwise')+'"></i></button>'+(entity==='operarios'?'<button type="button" class="btn btn-sm btn-outline-danger" data-delete-worker="'+e(row.OperarioId)+'" aria-label="Eliminar a '+e(name(row))+'"><i class="bi bi-trash3 me-1"></i>Eliminar</button>':'')+'</div>';}
 function render(){
  if(!entity)return;let rows=data[entity].filter(row=>searchable(row,$('admin-search').value));
  const state=$('status-filter').value;if(state)rows=rows.filter(row=>row.Activo===(state==='active'));
  const samState=$('sam-filter')?.value;if(page==='operations'&&samState)rows=rows.filter(row=>samState==='pending'?Boolean(row.SAMPorConfirmar):samState==='missing'?row.SAMPorPieza==null:!row.SAMPorConfirmar&&row.SAMPorPieza!=null);
  if($('area-filter')?.value)rows=rows.filter(row=>page==='workers'?workerAreaIds(row.OperarioId).includes($('area-filter').value):page==='modules'&&row.AreaId==null||String(row.AreaId)===$('area-filter').value);if($('module-filter')?.value)rows=rows.filter(row=>workerLineIds(row.OperarioId).includes($('module-filter').value));
  let columns;
  if(page==='operations'){
   const minutes=$('standard-minutes').value;
   $('admin-stats').innerHTML=stat('Operaciones registradas',n(data.operaciones.length,0),'gear-wide-connected')+stat('Operaciones activas',n(data.operaciones.filter(r=>r.Activo).length,0),'check2-circle')+stat('SAM pendiente',n(data.operaciones.filter(r=>r.SAMPorPieza==null||r.SAMPorConfirmar).length,0),'stopwatch')+stat('Módulos de producción',n(data.areas.length,0),'diagram-3');
   columns=[{label:'ID / Código',render:r=>'<span class="record-code">'+e(r.Codigo)+'</span><small class="record-subtitle d-block mt-1">ID '+e(r.OperacionId)+'</small>'},{label:'Operación',render:r=>'<strong class="record-title">'+e(r.Nombre)+'</strong><span class="record-subtitle">'+e(r.Descripcion||'Sin descripción')+'</span>'},{label:'SAM / pieza',number:true,render:r=>n(r.SAMPorPieza,8)+' min '+S.samBadge(r)},{label:'Módulo',render:r=>e(area(r.AreaId))},{label:'Estado',render:r=>U.status(r.Activo)},...(minutes?[{label:'Tarea estándar (unidades)',number:true,render:r=>n(r.metrics?.standardTask)}]:[]),{label:'Acciones',render:recordActions}];
  }else if(page==='workers'){
   $('admin-stats').innerHTML=stat('Operarios',n(data.operarios.length,0),'people')+stat('Activos',n(data.operarios.filter(r=>r.Activo).length,0),'person-check')+stat('Habilidades registradas',n(data.habilidades.filter(h=>h.Activa).length,0),'list-check')+stat('Actividades naturales',n(data.habilidades.filter(h=>h.Activa&&h.EsNatural).length,0),'person-gear');
   columns=[{label:'Empleado',render:r=>'<span class="record-code">'+e(r.NumeroEmpleado)+'</span>'},{label:'Operario',render:r=>'<button type="button" class="worker-name-button record-title" data-worker-skills="'+e(r.OperarioId)+'" aria-label="Ver operaciones naturales y habilidades de '+e(name(r))+'">'+e(name(r))+' <i class="bi bi-chevron-right" aria-hidden="true"></i></button><span class="record-subtitle">ID '+e(r.OperarioId)+'</span>'},{label:'Módulos de actividades naturales',render:r=>e(workerAreaNames(r.OperarioId))},{label:'Líneas de trabajo',render:r=>e(workerLineNames(r.OperarioId))},{label:'Habilidades / naturales',render:r=>{const skills=data.habilidades.filter(h=>h.OperarioId===r.OperarioId&&h.Activa);return n(skills.length,0)+' / '+n(skills.filter(h=>h.EsNatural).length,0);}},{label:'Estado',render:r=>U.status(r.Activo)},{label:'Detalle',render:r=>'<a class="btn btn-sm btn-outline-primary" href="/operario.html?id='+e(r.OperarioId)+'">Ver detalle</a> <a class="btn btn-sm btn-outline-secondary" href="/operario.html?id='+e(r.OperarioId)+'#habilidades">Administrar habilidades</a>'},{label:'Acciones',render:recordActions}];
  }else if(page==='styles'){
   $('admin-stats').innerHTML=stat('Estilos',n(data.estilos.length,0),'layers')+stat('Activos',n(data.estilos.filter(r=>r.Activo).length,0),'check2-circle')+stat('Operaciones relacionadas',n(data['operaciones-estilo'].filter(r=>r.Activo).length,0),'list-ol')+stat('Catálogo de operaciones',n(data.operaciones.length,0),'gear');
   columns=[{label:'Código',render:r=>'<span class="record-code">'+e(r.Codigo)+'</span>'},{label:'Marca',render:r=>e(r.Marca||'Sin marca')},{label:'Estilo',render:r=>'<strong class="record-title">'+e(r.Nombre)+'</strong><span class="record-subtitle">'+e(r.Descripcion||'Sin descripción')+'</span>'},{label:'Operaciones',number:true,render:r=>n(data['operaciones-estilo'].filter(o=>o.EstiloId===r.EstiloId&&o.Activo).length,0)},{label:'Estado',render:r=>U.status(r.Activo)},{label:'Ruta de fabricación',render:r=>'<a class="btn btn-sm btn-outline-primary" href="/estilo-operaciones.html?id='+e(r.EstiloId)+'">Administrar operaciones</a> <a class="btn btn-sm btn-outline-secondary" href="/estilo.html?id='+e(r.EstiloId)+'">Ver detalle</a>'},{label:'Acciones',render:recordActions}];
  }else{
   $('admin-stats').innerHTML=stat('Módulos',n(data.areas.length,0),'diagram-3')+stat('Líneas',n(data.modulos.length,0),'grid')+stat('Líneas activas',n(data.modulos.filter(r=>r.Activo).length,0),'check2-square')+stat('Operarios registrados',n(data.operarios.length,0),'people');
   U.grid('areas-list',{columns:[{label:'Módulo',render:r=>e(r.Nombre)},{label:'Operaciones',number:true,render:r=>n(data.operaciones.filter(op=>op.AreaId===r.AreaId).length,0)},{label:'Estado',render:r=>U.status(r.Activo)},{label:'Acciones',render:r=>'<button type="button" class="btn btn-sm btn-primary" data-area-operations="'+e(r.AreaId)+'">Asignar operaciones</button> <button class="btn btn-sm btn-outline-secondary" data-edit-area="'+e(r.AreaId)+'">Editar módulo</button>'}],rows:data.areas,caption:'Módulos de producción'});
   columns=[{label:'Línea',render:r=>'<strong class="record-title">'+e(r.Nombre)+'</strong>'},{label:'Alcance',render:r=>e(r.AreaId==null?'Todos los módulos':area(r.AreaId))},{label:'Operarios asignados',number:true,render:r=>n((data['operarios-lineas']||[]).filter(link=>link.Activa&&link.ModuloId===r.ModuloId).length,0)},{label:'Personal',render:r=>'<button type="button" class="btn btn-sm btn-primary" data-line-workers="'+e(r.ModuloId)+'">Asignar operarios</button>'},{label:'Distribución',render:r=>'<a class="btn btn-sm btn-outline-primary" href="/linea.html?id='+e(r.ModuloId)+'">Operaciones y responsables</a>'},{label:'Estado',render:r=>U.status(r.Activo)},{label:'Consulta',render:r=>'<button class="btn btn-sm btn-outline-primary" data-module="'+e(r.ModuloId)+'">Consultar línea</button>'},{label:'Acciones',render:recordActions}];
  }
  U.grid('admin-list',{columns,rows,caption:meta.find(m=>m.key===entity).label});
 }
 function formFields(entity,row){
  const schema=meta.find(m=>m.key===entity),fields=schema.fields.filter(f=>editable(entity,f));
  return '<div class="modal-grid">'+fields.map(field=>{
   const value=row?.[field.name]??field.defaultValue??'',id='edit-'+field.name;
   if(field.type==='boolean')return '<label class="form-check '+(field.name==='SAMPorConfirmar'?'sam-confirmation':'span-all')+'"><input class="form-check-input" id="'+id+'" type="checkbox" '+(value?'checked':'')+'> '+e(field.label)+'</label>';
   let input;if(field.reference){const target=meta.find(m=>m.key===field.reference);input='<select id="'+id+'" class="form-select" '+(field.nullable?'':'required')+'>'+options(data[field.reference].filter(r=>r.Activo!==false||String(r[target.keys[0]])===String(value)),target.keys[0],r=>target.labelFields.map(k=>r[k]).filter(Boolean).join(' · '),value,field.nullable?'Sin asignar':'Seleccionar…')+'</select>';}
   else if(field.name==='Descripcion')input='<textarea id="'+id+'" class="form-control" maxlength="'+field.max+'" rows="3">'+e(value)+'</textarea>';
   else input='<input id="'+id+'" class="form-control" value="'+e(value)+'" type="'+(['int','decimal'].includes(field.type)?'number':'text')+'" '+(['int','decimal'].includes(field.type)?'min="'+(field.zero?'0':field.type==='int'?'1':'0.00000001')+'" step="'+(field.type==='int'?'1':'any')+'"':'maxlength="'+field.max+'"')+' '+(field.nullable?'':'required')+'>';
   return '<div class="'+(field.name==='Descripcion'?'span-all':'')+'"><label class="form-label" for="'+id+'">'+e(field.label)+'</label>'+input+'</div>';
  }).join('')+'</div>';
 }
 function editable(entity,field){return !field.readOnly&&!(entity==='operaciones'&&field.name==='ModuloId'||entity==='modulos'&&field.name==='AreaId'||entity==='operarios'&&['AreaId','ModuloId'].includes(field.name));}
 function edit(entity,row=null){
  const createFromStyle=page==='style'&&entity==='operaciones'&&!row;if(createFromStyle&&(!canRenameOperations||!detail))return;
  const createWithPersonnel=entity==='operaciones'&&!row&&canRenameOperations;
  const editWithPersonnel=entity==='operaciones'&&Boolean(row)&&canRenameOperations,withPersonnel=createWithPersonnel||editWithPersonnel;
  let personnel=null,codePreview=null;const initialValues={},previousModuleId=row?.AreaId??null,currentSkills=editWithPersonnel?data.habilidades.filter(skill=>String(skill.OperacionId)===String(row.OperacionId)).map(skill=>({...skill})):[],previousOperation=editWithPersonnel?Object.fromEntries(meta.find(item=>item.key==='operaciones').fields.map(field=>[field.name,row[field.name]??null])):null,initialSkills=editWithPersonnel?S.operationPersonnel.signature(currentSkills):null;
  const schema=meta.find(m=>m.key===entity),node=U.modal({title:(row?'Editar ':'Registrar ')+schema.label.toLowerCase(),body:(row?'<p class="small muted">ID: '+e(key(entity,row))+'</p>':'')+formFields(entity,row)+(entity==='operarios'?'<p class="note mt-3">Después de guardar, usa Asignar líneas para seleccionar una o ambas. Los módulos se obtienen de sus actividades naturales.</p>':'')+(entity==='estilos'&&!row?'<div class="mt-3"><label class="form-label" for="copy-style-from">Copiar operaciones de otro estilo (opcional)</label><select id="copy-style-from" class="form-select">'+options(data.estilos.filter(style=>style.Activo),'EstiloId',style=>style.Codigo+' · '+style.Nombre,'','Crear sin copiar operaciones')+'</select><p class="form-text mt-2">Se copiarán las operaciones activas, su secuencia y ejecuciones por prenda. La nueva ruta será independiente; los nombres y SAM seguirán perteneciendo al catálogo compartido.</p></div>':''),onSubmit:async node=>{
   const values={};for(const field of schema.fields.filter(f=>editable(entity,f))){if(row&&entity==='operaciones'&&field.name==='Nombre'&&!canRenameOperations)continue;const control=node.querySelector('#edit-'+field.name),value=field.type==='boolean'?control.checked:control.value||null;if(row&&entity==='operaciones'&&value===initialValues[field.name])continue;values[field.name]=value;}
   if(!row&&entity==='operaciones')delete values.Codigo;
   if(row&&entity==='operaciones'&&!Object.keys(values).length&&!editWithPersonnel){S.message('No hay cambios en la operación.',false);return;}
   if(createWithPersonnel){
    const result=await S.api('/api/admin/operations',{method:'POST',body:JSON.stringify({values,skills:personnel.skills()})}),operation=result.operation;
    if(createFromStyle){
     data.habilidades.push(...result.skills);data.operaciones.push(operation);draft.push({OperacionId:operation.OperacionId,Secuencia:draft.reduce((max,step)=>Math.max(max,Number(step.Secuencia)),0)+1,EjecucionesPorPrenda:1,Activo:true,operation});
     dirty=true;styleRows();picker();S.changed();S.message('Operación '+operation.Codigo+' creada con '+result.skills.length+' habilidades registradas y añadida a la ruta pendiente. Pulsa Guardar ruta del estilo para guardar su relación.',false);
    }else{await load();S.changed();S.message('Operación '+operation.Codigo+' creada con '+result.skills.length+' habilidades registradas. El módulo y el personal ya están vinculados en el catálogo compartido.',false);}
    return;
   }
   if(editWithPersonnel){
    const skills=personnel.skills(),changed=S.operationPersonnel.signature(skills)!==initialSkills;
    if(!Object.keys(values).length&&!changed){S.message('No hay cambios en la operación.',false);return;}
    const payload={key:{OperacionId:row.OperacionId},values,previous:{operation:previousOperation,skills:currentSkills}};if(changed)payload.skills=skills;
    await S.api('/api/catalogs/operaciones',{method:'PUT',body:JSON.stringify(payload)});await load();S.changed();S.message('Operación actualizada. El catálogo, el módulo y las habilidades comparten los cambios en todo el sistema.',false);return;
   }
   const payload={values};if(row)payload.key=Object.fromEntries(schema.keys.map(k=>[k,row[k]]));
   if(row&&entity==='operaciones'&&Object.hasOwn(values,'AreaId'))payload.previousModuleId=previousModuleId;
   const sourceStyleId=node.querySelector('#copy-style-from')?.value;
   const copied=sourceStyleId?await S.api('/api/admin/styles/copy',{method:'POST',body:JSON.stringify({values,sourceStyleId})}):null;
   if(!copied)await S.api('/api/catalogs/'+entity,{method:row?'PUT':'POST',body:JSON.stringify(payload)});await load();S.changed();S.message(copied?'Estilo creado con '+copied.copied+' operaciones copiadas. Su ruta es independiente del estilo de origen.':'Registro guardado. Los selectores usan el catálogo actualizado.',false);
   if(copied){const link=document.createElement('a');link.href='/estilo-operaciones.html?id='+encodeURIComponent(copied.id);link.className='btn btn-sm btn-outline-primary ms-2';link.textContent='Editar operaciones copiadas';$('feedback').append(link);}
  },onClose:()=>codePreview?.destroy()});
  if(row&&entity==='operaciones')for(const field of schema.fields.filter(f=>editable(entity,f))){const control=node.querySelector('#edit-'+field.name);initialValues[field.name]=field.type==='boolean'?control.checked:control.value||null;}
  if(!row&&entity==='operaciones')codePreview=S.operationCode.bind({code:node.querySelector('#edit-Codigo'),name:node.querySelector('#edit-Nombre'),module:node.querySelector('#edit-AreaId')});
  if(row&&entity==='operaciones'&&!canRenameOperations)node.querySelector('#edit-Nombre').disabled=true;
  if(withPersonnel){
   node.classList.add('operation-create-dialog');
   node.querySelector('#modal-title').textContent=editWithPersonnel?'Editar operación':createFromStyle?'Crear operación para este estilo':'Crear operación';node.querySelector('#modal-submit').textContent=editWithPersonnel?'Guardar cambios':'Crear operación';
   const module=node.querySelector('#edit-AreaId');module.required=!editWithPersonnel;module.options[0].textContent=editWithPersonnel?'Sin asignar':'Seleccionar módulo…';node.querySelector('label[for="edit-AreaId"]').textContent=editWithPersonnel?'Módulo de producción':'Módulo de producción (obligatorio)';
   const active=node.querySelector('#edit-Activo');if(createWithPersonnel){active.checked=true;active.closest('label').hidden=true;}
   const note=document.createElement('p');note.className='note mt-3 mb-0';note.textContent=editWithPersonnel?'Los cambios se reflejarán en el catálogo compartido, los perfiles del personal y todos los estilos que utilizan esta operación. Se conservará el ID de la operación. Al retirar una habilidad se conservarán sus referencias históricas.':createFromStyle?'Se creará en el catálogo compartido y se añadirá a los cambios pendientes de este estilo. Después pulsa Guardar ruta del estilo. Si todavía no tienes el SAM, déjalo vacío; quedará pendiente.':'Se guardarán juntos la operación, su módulo y las habilidades seleccionadas. La información estará disponible en los perfiles del personal y al añadir esta operación a un estilo. Si todavía no tienes el SAM, déjalo vacío; quedará pendiente.';node.querySelector('.modal-body').append(note);
   const host=document.createElement('div');node.querySelector('.modal-body').append(host);personnel=S.operationPersonnel.mount(host,data.operarios,currentSkills);
  }
 }
 function toggle(row){const next=!row.Activo;U.confirm(next?'Activar registro':'Desactivar registro',next?'El registro volverá a estar disponible para nuevas selecciones.':'Se conservarán el registro y sus relaciones históricas. Los análisis nuevos señalarán los datos inactivos.',async()=>{await S.api('/api/catalogs/'+entity,{method:'PUT',body:JSON.stringify({key:Object.fromEntries(meta.find(m=>m.key===entity).keys.map(k=>[k,row[k]])),values:{Activo:next}})});await load();S.changed();S.message('Estado actualizado.',false);});}
 function removeWorker(row){
  U.modal({title:'Eliminar operario',submit:'Eliminar operario',danger:true,body:'<p>¿Eliminar a <strong>'+e(name(row))+'</strong> (empleado '+e(row.NumeroEmpleado)+')?</p><p>Se borrarán su perfil y sus habilidades. Las operaciones del catálogo se conservarán.</p><p class="note mb-0">Si tiene registros de jornada o producción, utiliza Desactivar en la lista o cambia su estado al editar el perfil para conservar su historial.</p>',onSubmit:async()=>{
   const result=await S.api('/api/admin/workers/'+row.OperarioId,{method:'DELETE',body:'{}'});
   if(page==='worker'){S.changed();location.assign('/operarios.html?deleted=1');return;}
   await load();S.changed();S.message(result.message,false);
  }});
 }
 function renderSkills(){
  const query=$('skill-search').value,type=$('skill-type').value,rows=detail.skills.filter(s=>searchable(s.operation||{},query)&&(!type||s.EsNatural===(type==='natural')));
  U.grid('skills-list',{columns:[{label:'Operación',render:s=>'<span class="record-code">'+e(s.operation?.Codigo)+'</span><strong class="record-title mt-2">'+e(s.operation?.Nombre)+'</strong>'},{label:'Módulo',render:s=>e(area(s.operation?.AreaId))},{label:'SAM / pieza',number:true,render:s=>n(s.operation?.SAMPorPieza,8)},{label:'Eficiencia actual',number:true,render:s=>S.percent(s.EficienciaActual)},{label:'Tipo',render:s=>'<span class="status-pill '+(s.EsNatural?'skill-natural':'skill-additional')+'">'+(s.EsNatural?'Actividad natural':'Habilidad adicional')+'</span>'},{label:'Estado',render:s=>U.status(s.Activa)},{label:'Acciones',render:s=>'<div class="record-actions"><button class="btn btn-sm btn-outline-secondary" data-edit-skill="'+e(s.OperacionId)+'">Editar</button><button class="icon-button" data-remove-skill="'+e(s.OperacionId)+'" aria-label="Retirar habilidad"><i class="bi bi-trash3"></i></button></div>'}],rows,caption:'Habilidades del operario'});
 }
 function picker(){
  let rows=data.operaciones.filter(op=>op.Activo&&searchable(op,$('operation-search').value)&&(!$('area-filter').value||String(op.AreaId)===$('area-filter').value));
  const used=new Set((page==='worker'?detail.skills:draft).map(s=>Number(s.OperacionId)));rows=rows.filter(op=>!used.has(op.OperacionId));
   U.grid('operation-picker',{columns:[{label:'Seleccionar',render:op=>'<input class="form-check-input" type="checkbox" data-pick="'+e(op.OperacionId)+'" aria-label="Seleccionar '+e(op.Nombre)+'" '+(selected.has(op.OperacionId)?'checked':'')+' '+(page==='style'&&!detail?'disabled':'')+'>'},{label:'Código / operación',render:op=>'<span class="record-code">'+e(op.Codigo)+'</span>'+operationName(op)+'<span class="record-subtitle">'+e(op.Descripcion||'Sin descripción')+'</span>'},{label:'SAM por pieza',number:true,render:op=>n(op.SAMPorPieza,8)+S.samBadge(op)},{label:'Módulo',render:op=>operationModule(op)}],rows,caption:'Operaciones del catálogo SQL'});
  $('selected-count').textContent=selected.size+' seleccionadas';
 }
 function skillsModal(ids){
  if(!ids.length){S.message('Selecciona al menos una operación del catálogo.');return;}
  U.modal({title:'Eficiencias y actividades del operario',body:ids.map(id=>{const op=data.operaciones.find(o=>o.OperacionId===id),skill=detail.skills.find(s=>s.OperacionId===id);return '<section class="border rounded p-3 mb-3" data-skill="'+e(id)+'"><strong>'+e(op.Nombre)+'</strong><p class="small muted">ID '+e(op.OperacionId)+' · '+e(op.Codigo)+' · '+e(area(op.AreaId))+' · SAM '+n(op.SAMPorPieza,8)+'<br>'+e(op.Descripcion||'Sin descripción')+'</p><label class="form-label" for="eff-'+e(id)+'">Eficiencia actual medida (%)</label><input id="eff-'+e(id)+'" data-eff class="form-control mb-3" type="number" min="0" max="999999.999999" step="0.000001" value="'+e(skill?.EficienciaActual??'')+'" required><label class="form-check"><input data-natural type="checkbox" class="form-check-input" '+(skill?.EsNatural?'checked':'')+'> Actividad natural</label><label class="form-check"><input data-active type="checkbox" class="form-check-input" '+(skill?.Activa!==false?'checked':'')+'> Habilidad activa</label></section>';}).join(''),onSubmit:async node=>{
   const skills=[...node.querySelectorAll('[data-skill]')].map(section=>({OperacionId:section.dataset.skill,EficienciaActual:section.querySelector('[data-eff]').value,EsNatural:section.querySelector('[data-natural]').checked,Activa:section.querySelector('[data-active]').checked}));
   await S.api('/api/admin/workers/'+detail.worker.OperarioId+'/skills',{method:'PUT',body:JSON.stringify({skills})});selected.clear();await load();S.changed();S.message('Habilidades guardadas con sus eficiencias individuales.',false);
  }});
 }
 function styleStats(){
  if(!detail)return;
  $('admin-stats').innerHTML=stat('Operaciones activas',n(draft.length,0),'list-ol')+stat('SAM acumulado / prenda',dirty?'Pendiente':n(detail.summary.metrics.totalSam,8),'stopwatch',draft.some(row=>row.operation?.SAMPorConfirmar)?'Estimación provisional · SAM por confirmar':'Incluye ejecuciones por prenda')+stat('SAM pendientes',n(draft.filter(row=>row.operation?.SAMPorPieza==null||row.operation?.SAMPorConfirmar).length,0),'exclamation-circle')+stat('Módulos en la ruta',n(new Set(draft.filter(row=>row.Activo).map(row=>row.operation?.AreaId).filter(Boolean)).size,0),'diagram-3');
 }
 function removeStyleOperation(id){
  const index=draft.findIndex(row=>String(row.OperacionId)===String(id));if(index<0)return;
  const[row]=draft.splice(index,1);removedStyleRows.set(Number(row.OperacionId),row);selected.delete(Number(row.OperacionId));dirty=true;styleRows(true);picker();
  S.message('Operación quitada de la ruta pendiente. Pulsa Guardar ruta del estilo para confirmar el cambio.',false);
 }
 function styleRows(preservePage=true){
  styleStats();
  const rows=draft.filter(r=>searchable(r.operation||{},$('style-search').value)&&(!$('style-area-filter').value||String(r.operation?.AreaId)===$('style-area-filter').value));
  U.grid('style-rows',{columns:[{label:'Acciones',render:r=>'<div class="d-flex gap-1"><button type="button" class="icon-button" data-move="'+e(r.OperacionId)+'" data-direction="-1" aria-label="Subir operación"><i class="bi bi-arrow-up"></i></button><button type="button" class="icon-button" data-move="'+e(r.OperacionId)+'" data-direction="1" aria-label="Bajar operación"><i class="bi bi-arrow-down"></i></button></div><button type="button" class="btn btn-sm btn-outline-danger mt-2" data-remove-style-operation="'+e(r.OperacionId)+'" aria-label="Quitar del estilo: '+e(r.operation?.Nombre)+'"><i class="bi bi-x-lg me-1" aria-hidden="true"></i>Quitar del estilo</button>'},{label:'Secuencia',render:r=>'<input class="form-control" type="number" min="1" step="1" data-sequence="'+e(r.OperacionId)+'" aria-label="Secuencia de '+e(r.operation?.Nombre)+'" value="'+e(r.Secuencia)+'" style="width:85px">'},{label:'Operación',render:r=>'<span class="record-code">'+e(r.operation?.Codigo)+'</span>'+operationName(r.operation)},{label:'Módulo',render:r=>operationModule(r.operation)},{label:'SAM por pieza',number:true,render:r=>n(r.operation?.SAMPorPieza,8)+S.samBadge(r.operation)},{label:'Ejecuciones / prenda',render:r=>'<input class="form-control" type="number" min="1" step="1" data-repeat="'+e(r.OperacionId)+'" aria-label="Ejecuciones de '+e(r.operation?.Nombre)+'" value="'+e(r.EjecucionesPorPrenda)+'" style="width:90px">'},{label:'En el estilo',render:r=>'<input class="form-check-input" type="checkbox" data-step-active="'+e(r.OperacionId)+'" aria-label="Incluir en el estilo: '+e(r.operation?.Nombre)+'" '+(r.Activo?'checked':'')+'>'}],rows,caption:'Secuencia del estilo',preservePage:preservePage===true});
  $('draft-state').textContent=dirty?'Cambios pendientes · guarda para actualizar el SAM acumulado':'Ruta guardada';
 }
 async function loadSelectedStyle(){
  const request=++styleRequest,id=currentStyleId;detail=null;draft=[];removedStyleRows.clear();selected.clear();dirty=false;
  for(const control of ['save-style','new-style-operation','add-style-operations','style-search','style-area-filter'])$(control).disabled=true;
  const available=data.estilos.filter(row=>row.Activo||String(row.EstiloId)===id);
  if(!available.some(row=>String(row.EstiloId)===id))currentStyleId='';
  if(!currentStyleId&&available.length===1)currentStyleId=String(available[0].EstiloId);
  $('style-select').innerHTML=options(available,'EstiloId',row=>row.Codigo+' · '+row.Nombre,currentStyleId,'Seleccionar estilo…');
  $('style-select').disabled=!available.length;
  $('style-select-note').textContent=available.length?(available.length===1?'Estilo seleccionado. Marca las operaciones, pulsa Añadir seleccionadas y después Guarda la ruta del estilo.':'Elige el estilo al que quieres añadir operaciones del catálogo.'):'Todavía no hay estilos registrados. Registra el estilo con su código y nombre para relacionar sus operaciones.';
  filterAreas();picker();
  if(!currentStyleId){
   $('page-title').textContent='Operaciones del estilo';$('style-profile').textContent='Selecciona un estilo para consultar o guardar su ruta de fabricación.';
   $('admin-stats').innerHTML='';$('style-rows').innerHTML=S.empty('Selecciona un estilo.','Después podrás añadir operaciones del catálogo.');$('draft-state').textContent='Estilo pendiente';
   const url=new URL(location.href);url.searchParams.delete('id');history.replaceState(null,'',url);return;
  }
  $('style-profile').textContent='Consultando operaciones del estilo…';
  const result=await S.api('/api/admin/styles/'+currentStyleId+'/operations');
  if(request!==styleRequest||String(result.style.EstiloId)!==currentStyleId)return;
  detail=result;draft=detail.rows.filter(row=>row.Activo).map(row=>({...row}));$('page-title').textContent=detail.style.Codigo+' · '+detail.style.Nombre;
  $('style-profile').textContent=[detail.style.Marca?'Marca: '+detail.style.Marca:null,detail.style.Descripcion||'Ruta de fabricación vinculada por identificadores al catálogo de operaciones.'].filter(Boolean).join(' · ');
  styleStats();
  for(const control of ['save-style','new-style-operation','add-style-operations','style-search','style-area-filter'])$(control).disabled=false;
  styleRows(false);picker();const url=new URL(location.href);url.searchParams.set('id',currentStyleId);history.replaceState(null,'',url);
 }
 function chooseStyle(id){
  const change=async()=>{currentStyleId=id;await loadSelectedStyle();};
  if(dirty){$('style-select').value=currentStyleId;U.modal({title:'Cambiar de estilo',body:'<p>Hay cambios sin guardar en la ruta actual. Al cambiar de estilo se descartarán esos cambios pendientes.</p>',submit:'Cambiar estilo',onSubmit:change});}
  else action(change);
 }
 function assignStyle(operationId){
  const operation=data.operaciones.find(row=>String(row.OperacionId)===String(operationId));if(!operation?.Activo)return;
  let route=null,version=0;
  const dialog=U.modal({title:'Añadir operación a un estilo',body:'<div class="info-panel mb-3"><strong>'+e(operation.Codigo)+' · '+e(operation.Nombre)+'</strong><div>SAM por pieza: '+n(operation.SAMPorPieza,8)+' min · '+e(area(operation.AreaId))+'</div></div><label class="form-label" for="assignment-style">Estilo</label><select class="form-select mb-3" id="assignment-style" required>'+options(data.estilos.filter(row=>row.Activo),'EstiloId',row=>row.Codigo+' · '+row.Nombre)+'</select><div class="modal-grid"><div><label class="form-label" for="assignment-sequence">Secuencia</label><input id="assignment-sequence" class="form-control" type="number" min="1" max="2147483647" step="1" required disabled></div><div><label class="form-label" for="assignment-repeats">Ejecuciones por prenda</label><input id="assignment-repeats" class="form-control" type="number" min="1" max="2147483647" step="1" required disabled></div></div><p id="assignment-note" class="note mt-3 mb-0">'+(data.estilos.some(row=>row.Activo)?'Selecciona el estilo de destino.':'Registra primero un estilo con su código y nombre.')+'</p><a id="assignment-route" class="d-inline-block mt-3" href="/estilos.html">Administrar estilos</a>',submit:'Añadir operación',onSubmit:async node=>{
   const id=node.querySelector('#assignment-style').value;
   if(!route||String(route.style.EstiloId)!==id)throw Error('Selecciona el estilo y espera a que se cargue su ruta.');
   if(route.rows.some(row=>row.OperacionId===operation.OperacionId&&row.Activo))throw Error('La operación ya pertenece al estilo. Puedes editarla desde su ruta.');
   await S.api('/api/admin/styles/'+id+'/operations',{method:'PUT',body:JSON.stringify({operations:[{OperacionId:operation.OperacionId,Secuencia:node.querySelector('#assignment-sequence').value,EjecucionesPorPrenda:node.querySelector('#assignment-repeats').value,Activo:true}]})});
   const code=route.style.Codigo;await load();S.changed();S.message('Operación añadida al estilo '+code+'.',false);
  }});
  const style=dialog.querySelector('#assignment-style'),submit=dialog.querySelector('#modal-submit'),sequence=dialog.querySelector('#assignment-sequence'),repeats=dialog.querySelector('#assignment-repeats'),note=dialog.querySelector('#assignment-note'),link=dialog.querySelector('#assignment-route');submit.disabled=true;
  style.addEventListener('change',async()=>{
   const id=style.value,request=++version;route=null;submit.disabled=true;sequence.disabled=true;repeats.disabled=true;sequence.value='';repeats.value='';note.textContent=id?'Consultando la ruta del estilo…':'Selecciona el estilo de destino.';if(!id)return;
   try{
    const value=await S.api('/api/admin/styles/'+id+'/operations');if(request!==version||!dialog.isConnected)return;route=value;
    link.href='/estilo-operaciones.html?id='+encodeURIComponent(id);link.textContent='Administrar operaciones de este estilo';
    const previous=value.rows.find(row=>row.OperacionId===operation.OperacionId);
    sequence.value=String(previous?.Secuencia??value.rows.reduce((max,row)=>Math.max(max,row.Secuencia),0)+1);repeats.value=String(previous?.EjecucionesPorPrenda??1);
    if(previous?.Activo){note.textContent='Esta operación ya pertenece al estilo. Puedes modificar su secuencia y repeticiones desde la ruta.';return;}
    sequence.disabled=false;repeats.disabled=false;submit.disabled=false;submit.textContent=previous?'Reactivar operación':'Añadir operación';note.textContent=previous?'La relación existente está desactivada. Al guardar se reactivará conservando su identificador.':'Se añadirá esta operación del catálogo a la ruta del estilo seleccionado.';
   }catch(error){if(request===version&&dialog.isConnected)note.textContent=error.message;}
  });
 }
 function assignmentDialog({title,note,rows,idField,selectedIds,columns,label,save}){
  const chosen=new Set(selectedIds.map(String)),initial=new Set(chosen);
  const dialog=U.modal({title,submit:'Guardar asignación',body:'<p class="note">'+e(note)+'</p><div class="d-flex gap-3 align-items-center mb-3"><label class="visually-hidden" for="structure-search">Buscar registros</label><input id="structure-search" class="form-control" placeholder="Buscar por código, número o nombre"><span id="structure-count" class="chip"></span></div><div id="structure-list"></div>',onSubmit:async()=>{const result=await save([...chosen]);await load();S.changed();S.message(result.message,false);}});
  const container=dialog.querySelector('#structure-list'),search=dialog.querySelector('#structure-search'),count=dialog.querySelector('#structure-count');
  const updateCount=()=>{count.textContent=chosen.size+' seleccionados';};
  function render(){U.grid(container,{columns:[{label:'Seleccionar',render:row=>'<input type="checkbox" class="form-check-input" data-structure-pick="'+e(row[idField])+'" aria-label="Seleccionar '+e(label(row))+'" '+(chosen.has(String(row[idField]))?'checked':'')+' '+(!row.Activo&&!initial.has(String(row[idField]))?'disabled':'')+'>'},...columns],rows:rows.filter(row=>searchable(row,search.value)),caption:title,preservePage:true});updateCount();}
  search.addEventListener('input',()=>{container.dataset.gridPage='1';render();});
  container.addEventListener('change',event=>{const control=event.target.closest('[data-structure-pick]');if(!control)return;if(control.checked)chosen.add(control.dataset.structurePick);else chosen.delete(control.dataset.structurePick);updateCount();});render();
 }
 async function assignAreaOperations(id){
  const value=await S.api('/api/admin/areas/'+id+'/operations'),selectedIds=value.operationIds;
  assignmentDialog({title:'Operaciones de '+value.area.Nombre,note:'Marca las operaciones que pertenecen a este módulo. Desmarcar una retira su clasificación; seleccionar una de otro módulo la mueve al actual. Las externas pueden permanecer sin módulo.',rows:value.operations.filter(op=>op.Activo||selectedIds.includes(op.OperacionId)),idField:'OperacionId',selectedIds,label:op=>op.Codigo+' · '+op.Nombre,columns:[{label:'Código',render:op=>e(op.Codigo)},{label:'Operación',render:op=>e(op.Nombre)},{label:'SAM por pieza',number:true,render:op=>n(op.SAMPorPieza,8)+S.samBadge(op)},{label:'Módulo actual',render:op=>e(value.areas.find(a=>a.AreaId===op.AreaId)?.Nombre||'Pendiente')}],save:operationIds=>S.api('/api/admin/areas/'+id+'/operations',{method:'PUT',body:JSON.stringify({operationIds,revision:value.revision})})});
 }
 async function assignLineWorkers(id){
  const value=await S.api('/api/admin/modules/'+id+'/workers'),selectedIds=value.workerIds;
  assignmentDialog({title:'Operarios de '+value.line.Nombre,note:'Marca quienes participan en esta línea. Un operario puede pertenecer a ambas líneas con el mismo perfil. Sus habilidades y minutos diarios se conservan.',rows:value.workers.filter(worker=>worker.Activo||selectedIds.includes(worker.OperarioId)),idField:'OperarioId',selectedIds,label:name,columns:[{label:'Empleado',render:row=>e(row.NumeroEmpleado)},{label:'Operario',render:row=>e(name(row))},{label:'Estado',render:row=>U.status(row.Activo)}],save:workerIds=>S.api('/api/admin/modules/'+id+'/workers',{method:'PUT',body:JSON.stringify({workerIds,revision:value.revision})})});
 }
 async function assignWorkerLines(id){
  const value=await S.api('/api/admin/workers/'+id+'/lines'),selectedIds=value.lineIds;
  assignmentDialog({title:'Líneas de '+name(value.worker),note:'Puedes marcar Línea 1, Línea 2 o ambas. La distribución de operaciones y minutos de cada jornada se registra en las órdenes.',rows:value.lines.filter(line=>line.Activo||selectedIds.includes(line.ModuloId)),idField:'ModuloId',selectedIds,label:line=>line.Nombre,columns:[{label:'Línea',render:row=>e(row.Nombre)},{label:'Estado',render:row=>U.status(row.Activo)}],save:lineIds=>S.api('/api/admin/workers/'+id+'/lines',{method:'PUT',body:JSON.stringify({lineIds,revision:value.revision})})});
 }
 async function moduleDetails(id){
  const [days,value]=await Promise.all([S.api('/api/days'),S.api('/api/admin/modules/'+id)]);
  const show=value=>'<div class="info-panel mb-3"><strong>'+e(value.area?.Nombre||'Todos los módulos')+' · '+e(value.module.Nombre)+'</strong><p class="mb-0">Una persona puede participar en ambas líneas. Sus asignaciones diarias conservan una sola disponibilidad.</p></div><h3 class="section-title">Operarios de la línea</h3>'+S.table([{label:'Operario',render:r=>e(name(r))},{label:'Asignación del día',render:r=>r.dailyAssigned?'Sí':'Participación configurada'},{label:'Perfil',render:r=>'<a href="/operario.html?id='+e(r.OperarioId)+'">Ver habilidades</a>'}],value.workers,'Operarios de la línea')+'<h3 class="section-title mt-4">Operaciones clasificadas por módulo</h3>'+S.table([{label:'Operación',render:r=>e(r.Nombre)},{label:'SAM',render:r=>n(r.SAMPorPieza,8)}],value.operations,'Operaciones del módulo')+'<h3 class="section-title mt-4">Estilos y órdenes vinculadas</h3>'+S.table([{label:'Orden',render:r=>'<a href="/estilo.html?orderId='+e(r.id)+'">#'+e(r.id)+'</a>'},{label:'Estilo',render:r=>e(r.style?.Codigo)},{label:'Fecha',render:r=>e(r.date)},{label:'Prendas',render:r=>n(r.quantity,0)}],value.orders,'Órdenes de la línea');
  const dialog=U.modal({title:'Consulta de línea',submit:'Cerrar',body:'<label for="module-day" class="form-label">Consultar jornada y disponibilidad</label><div class="d-flex gap-2 mb-3"><select id="module-day" class="form-select">'+options(days,'id',d=>d.date+' · '+d.name,'','Todas las jornadas')+'</select><a id="module-availability" class="btn btn-outline-primary" href="/ordenes.html">Disponibilidad</a></div><div id="module-details">'+show(value)+'</div>',onSubmit:async()=>{}});
  dialog.querySelector('#module-day').addEventListener('change',()=>action(async()=>{const dayId=dialog.querySelector('#module-day').value;dialog.querySelector('#module-details').innerHTML=show(await S.api('/api/admin/modules/'+id+(dayId?'?dayId='+dayId:'')));dialog.querySelector('#module-availability').href=dayId?'/jornada.html?id='+dayId:'/ordenes.html';}));
 }
 async function load(records=null){
  data=records||await S.api('/api/admin/data');if(!meta.length)meta=await S.api('/api/catalogs/meta');
  if(entity){filterAreas();if(page==='operations'&&$('standard-minutes').value)data.operaciones=await S.api('/api/admin/operations?minutes='+encodeURIComponent($('standard-minutes').value));render();}
  else if(page==='worker'){
   detail=await S.api('/api/admin/workers/'+q.get('id'));$('page-title').textContent=name(detail.worker);
   $('profile').innerHTML=[['Número de empleado',detail.worker.NumeroEmpleado],['Módulos de actividades naturales',workerAreaNames(detail.worker.OperarioId)],['Líneas de trabajo',workerLineNames(detail.worker.OperarioId)],['Estado',detail.worker.Activo?'Activo':'Inactivo']].map(([label,value])=>'<div><span>'+e(label)+'</span><strong>'+e(value)+'</strong></div>').join('');
   $('admin-stats').innerHTML=stat('Habilidades',n(detail.skills.length,0),'list-check')+stat('Naturales activas',n(detail.skills.filter(s=>s.Activa&&s.EsNatural).length,0),'person-gear')+stat('Adicionales activas',n(detail.skills.filter(s=>s.Activa&&!s.EsNatural).length,0),'plus-circle')+stat('Eficiencias pendientes',n(detail.skills.filter(s=>s.Activa&&s.EficienciaActual==null).length,0),'speedometer2');filterAreas();renderSkills();picker();
  }else{
   await loadSelectedStyle();
  }
 }
 if(entity){
  $('new-record').addEventListener('click',()=>edit(entity));if($('new-area'))$('new-area').addEventListener('click',()=>edit('areas'));
  for(const id of ['admin-search','area-filter','module-filter','status-filter','sam-filter'])$(id)?.addEventListener(id==='admin-search'?'input':'change',render);
  $('admin-list').addEventListener('click',event=>{const button=event.target.closest('[data-edit],[data-toggle],[data-module],[data-assign-style],[data-delete-worker],[data-line-workers],[data-worker-lines],[data-worker-skills]');if(!button)return;if(button.dataset.workerSkills){action(()=>workerSkills(button.dataset.workerSkills,button));return;}if(button.dataset.assignStyle){assignStyle(button.dataset.assignStyle);return;}if(button.dataset.lineWorkers){action(()=>assignLineWorkers(button.dataset.lineWorkers));return;}if(button.dataset.workerLines){action(()=>assignWorkerLines(button.dataset.workerLines));return;}if(button.dataset.module){action(()=>moduleDetails(button.dataset.module));return;}if(button.dataset.deleteWorker){removeWorker(data.operarios.find(r=>String(r.OperarioId)===button.dataset.deleteWorker));return;}const row=data[entity].find(r=>key(entity,r)===(button.dataset.edit||button.dataset.toggle));if(button.dataset.edit)edit(entity,row);else toggle(row);});
  $('areas-list')?.addEventListener('click',event=>{const button=event.target.closest('[data-edit-area],[data-area-operations]');if(!button)return;if(button.dataset.areaOperations)action(()=>assignAreaOperations(button.dataset.areaOperations));else edit('areas',data.areas.find(a=>String(a.AreaId)===button.dataset.editArea));});
  $('standard-calculate')?.addEventListener('click',()=>action(async()=>{data.operaciones=await S.api('/api/admin/operations?minutes='+encodeURIComponent($('standard-minutes').value));render();}));
 }else{
  for(const id of ['operation-search','area-filter'])$(id).addEventListener(id==='operation-search'?'input':'change',picker);
  $('operation-picker').addEventListener('change',event=>{const control=event.target.closest('[data-pick]');if(!control)return;const id=Number(control.dataset.pick);if(control.checked)selected.add(id);else selected.delete(id);$('selected-count').textContent=selected.size+' seleccionadas';});
  if(page==='worker'){
   $('skill-search').addEventListener('input',renderSkills);$('skill-type').addEventListener('change',renderSkills);$('edit-profile').addEventListener('click',()=>edit('operarios',detail.worker));$('add-skills').addEventListener('click',()=>skillsModal([...selected]));
   $('delete-worker').addEventListener('click',()=>{if(detail)removeWorker(detail.worker);});
   $('assign-worker-lines').addEventListener('click',()=>{if(detail)action(()=>assignWorkerLines(detail.worker.OperarioId));});
   $('skills-list').addEventListener('click',event=>{const button=event.target.closest('[data-edit-skill],[data-remove-skill]');if(!button)return;if(button.dataset.editSkill)skillsModal([Number(button.dataset.editSkill)]);else U.confirm('Retirar habilidad','Se quitará la relación si no tiene uso histórico. Si existen asignaciones o resultados, se desactivará. La operación seguirá en el catálogo.',async()=>{const result=await S.api('/api/admin/workers/'+detail.worker.OperarioId+'/skills/'+button.dataset.removeSkill,{method:'DELETE',body:'{}'});await load();S.changed();S.message(result.message,false);});});
  }else{
   $('style-select').addEventListener('change',()=>chooseStyle($('style-select').value));
   $('new-style-operation').addEventListener('click',()=>edit('operaciones'));
   $('style-search').addEventListener('input',styleRows);$('style-area-filter').addEventListener('change',styleRows);
   $('add-style-operations').addEventListener('click',()=>{if(!detail){S.message('Selecciona un estilo antes de añadir operaciones.');return;}if(!selected.size){S.message('Selecciona operaciones del catálogo.');return;}const added=selected.size;let sequence=draft.reduce((max,r)=>Math.max(max,Number(r.Secuencia)),0);for(const id of selected){const previous=removedStyleRows.get(id)||detail.rows.find(row=>row.OperacionId===id);draft.push({...previous,OperacionId:id,Secuencia:++sequence,EjecucionesPorPrenda:previous?.EjecucionesPorPrenda??1,Activo:true,operation:data.operaciones.find(o=>o.OperacionId===id)});removedStyleRows.delete(id);}selected.clear();dirty=true;styleRows();picker();S.message(added+' operaciones añadidas a la ruta. Pulsa Guardar ruta del estilo para guardarlas.',false);});
   $('style-rows').addEventListener('change',event=>{const c=event.target,id=c.dataset.sequence||c.dataset.repeat||c.dataset.stepActive;if(!id)return;const row=draft.find(r=>String(r.OperacionId)===id);if(c.dataset.sequence)row.Secuencia=c.value;else if(c.dataset.repeat)row.EjecucionesPorPrenda=c.value;else{if(!c.checked)removeStyleOperation(id);return;}dirty=true;styleStats();$('draft-state').textContent='Cambios pendientes · guarda para actualizar el SAM acumulado';});
   $('style-rows').addEventListener('click',event=>{const remove=event.target.closest('[data-remove-style-operation]');if(remove){removeStyleOperation(remove.dataset.removeStyleOperation);return;}const button=event.target.closest('[data-move]');if(!button)return;const index=draft.findIndex(r=>String(r.OperacionId)===button.dataset.move),next=index+Number(button.dataset.direction);if(next<0||next>=draft.length)return;[draft[index],draft[next]]=[draft[next],draft[index]];draft.forEach((r,i)=>r.Secuencia=i+1);dirty=true;styleRows();});
   $('save-style').addEventListener('click',()=>action(async()=>{const button=$('save-style');if(button.disabled)return;button.disabled=true;try{await S.api('/api/admin/styles/'+detail.style.EstiloId+'/operations',{method:'PUT',body:JSON.stringify({operations:draft.map(r=>({OperacionId:r.OperacionId,Secuencia:r.Secuencia,EjecucionesPorPrenda:r.EjecucionesPorPrenda,Activo:r.Activo})),removedOperationIds:[...removedStyleRows.keys()].filter(id=>detail.rows.some(row=>row.OperacionId===id&&row.Activo))})});await load();S.changed();S.message('Ruta y repeticiones guardadas. El SAM acumulado proviene del catálogo.',false);}finally{button.disabled=false;}}));
   window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
  }
 }
 async function refreshFromOutside(){
  if(!refreshPending||!refreshReady||loading||document.querySelector('dialog[open]'))return;
  refreshPending=false;loading=true;
  try{
   const id=currentStyleId,request=styleRequest;
   const [records,freshStyle]=await Promise.all([S.api('/api/admin/data'),page==='style'&&id?S.api('/api/admin/styles/'+id+'/operations'):null]);
   if(document.querySelector('dialog[open]')||page==='style'&&(id!==currentStyleId||request!==styleRequest)){refreshPending=true;return;}
   if(JSON.stringify(records)===JSON.stringify(data)&&(!freshStyle||JSON.stringify(freshStyle)===JSON.stringify(detail)))return;
   data=records;
   if(page==='style'&&detail&&freshStyle){
    if(!dirty&&!selected.size){draft=freshStyle.rows.filter(row=>row.Activo).map(row=>({...row}));removedStyleRows.clear();}
    for(const row of draft)row.operation=data.operaciones.find(op=>op.OperacionId===row.OperacionId)||row.operation;
    detail=freshStyle;$('page-title').textContent=detail.style.Codigo+' · '+detail.style.Nombre;$('style-profile').textContent=[detail.style.Marca?'Marca: '+detail.style.Marca:null,detail.style.Descripcion||'Ruta de fabricación vinculada por identificadores al catálogo de operaciones.'].filter(Boolean).join(' · ');
    $('style-select').innerHTML=options(data.estilos.filter(row=>row.Activo||String(row.EstiloId)===currentStyleId),'EstiloId',row=>row.Codigo+' · '+row.Nombre,currentStyleId,'Seleccionar estilo…');filterAreas();styleRows();picker();
   }else if(page==='worker'&&detail&&selected.size){
    for(const skill of detail.skills)skill.operation=data.operaciones.find(op=>op.OperacionId===skill.OperacionId)||skill.operation;renderSkills();picker();
   }else await load(records);
  }catch(error){S.message(error.message);}
  finally{loading=false;if(refreshPending)queueMicrotask(refreshFromOutside);}
 }
 window.addEventListener('sacop-data-changed',event=>{if(event.detail?.local)return;refreshPending=true;refreshFromOutside();});
 window.addEventListener('sacop-modal-closed',()=>queueMicrotask(refreshFromOutside));
 if(page==='style'){
  document.querySelector('main').classList.add('style-editor-page');$('page-title').tabIndex=-1;
  for(const id of ['style-search','operation-search']){const toolbar=$(id).closest('.toolbar');toolbar.classList.add('style-editor-toolbar');toolbar.parentElement.classList.add('style-editor-card');const button=document.createElement('button');button.type='button';button.className='btn btn-sm btn-outline-secondary style-editor-top';button.innerHTML='<i class="bi bi-arrow-up me-1" aria-hidden="true"></i>Ir arriba';button.addEventListener('click',()=>{const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;window.scrollTo({top:0,behavior:reduced?'instant':'smooth'});$('page-title').focus({preventScroll:true});});toolbar.append(button);}
  document.querySelector('main').addEventListener('click',event=>{const button=event.target.closest('[data-rename-operation],[data-operation-module]');if(!button)return;if(button.dataset.renameOperation)renameOperation(button.dataset.renameOperation,button);else changeOperationModule(button.dataset.operationModule,button);});
 }
 S.ready=action(async()=>{const session=await S.sessionReady;canRenameOperations=['admin','ingenieria'].includes(session.user.role);if(page==='style')$('new-style-operation').hidden=!canRenameOperations;await load();refreshReady=true;refreshFromOutside();if(page==='workers'&&q.get('deleted')==='1')S.message('Operario eliminado.',false);});
})();
