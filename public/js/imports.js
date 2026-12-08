(() => {
 const S=window.SACOP,U=S.ui,$=id=>document.getElementById(id),e=S.escape,n=S.number;let metadata=[],csv='',headers=[],plan=null,validatedInput=null,updates=new Set();
 const action=async fn=>{S.message('');try{await fn();}catch(error){S.message(error.message);}};
 function invalidate(){plan=null;validatedInput=null;updates.clear();$('import-preview').dataset.gridPage='1';$('commit-import').disabled=true;$('import-confirmed').checked=false;$('import-stats').innerHTML='';$('import-errors').innerHTML='';$('import-preview').innerHTML='';}
 function mapping(defaults={}){
  const kind=metadata.find(m=>m.key===$('import-kind').value);
  $('import-mapping').innerHTML=kind.fields.map(field=>'<div><label class="form-label" for="map-'+e(field.name)+'">'+e(field.label)+'</label><select id="map-'+e(field.name)+'" class="form-select" data-field="'+e(field.name)+'"><option value="">Sin columna</option>'+headers.map(header=>'<option value="'+e(header)+'" '+(defaults[field.name]===header?'selected':'')+'>'+e(header)+'</option>').join('')+'</select></div>').join('');
  $('import-kind-note').textContent=$('import-kind').value==='modulos'?'Esta importación actualiza el módulo y, si se indica, la línea de referencia del catálogo. La línea que ejecuta cada operación se elige en la distribución de la orden diaria.':'Las columnas no relacionadas se ignoran. Para desambiguar referencias usa ID:15, CODIGO:OP-01 o NOMBRE:nombre exacto. Las actualizaciones existentes requieren autorización individual.';
 }
 async function inspect(){
  invalidate();const file=$('import-file').files[0];if(!file)throw Error('Selecciona un archivo CSV.');if(file.size>2*1024*1024)throw Error('El archivo excede 2 MB. Divide el CSV antes de validarlo.');
  const bytes=await file.arrayBuffer();csv=new TextDecoder($('import-encoding').value,{fatal:true}).decode(bytes);
  const result=await S.api('/api/imports/inspect',{method:'POST',body:JSON.stringify({kind:$('import-kind').value,csv})});headers=result.headers;mapping(result.mapping);$('preview-import').disabled=false;$('file-info').textContent=file.name+' · '+n(result.rowCount,0)+' filas · '+headers.length+' columnas';
 }
 const readable=value=>value&&typeof value==='object'?value.value:value;
 const fieldLabel=name=>metadata.flatMap(kind=>kind.fields).find(field=>field.name===name)?.label||name;
 const entityLabel={areas:'Módulos',modulos:'Líneas',operaciones:'Operaciones',operarios:'Operarios',habilidades:'Habilidades',estilos:'Estilos','operaciones-estilo':'Operaciones por estilo'};
 function render(){
  $('import-stats').innerHTML=S.metric('Registros nuevos',n(plan.stats.inserts,0))+S.metric('Actualizaciones por revisar',n(plan.stats.updates,0))+S.metric('Existentes sin cambio',n(plan.stats.existing,0))+S.metric('Errores',n(plan.stats.errors,0));
  $('import-errors').innerHTML=(plan.errors.length?'<div class="alert alert-danger"><strong>Corrige los errores antes de importar.</strong><ul class="mb-0 mt-2">'+plan.errors.map(r=>'<li>Línea '+e(r.line)+': '+e(r.message)+'</li>').join('')+'</ul></div>':'')+(plan.warnings.length?'<details class="mb-3"><summary>'+n(plan.warnings.length,0)+' avisos de duplicados</summary><ul class="mt-2">'+plan.warnings.map(r=>'<li>Línea '+e(r.line)+': '+e(r.message)+'</li>').join('')+'</ul></details>':'');
  U.grid('import-preview',{columns:[{label:'Línea',number:true,render:r=>e(r.line)},{label:'Tipo',render:r=>e(entityLabel[r.entity]||r.entity)},{label:'Datos',render:r=>Object.entries(r.values).map(([k,v])=>'<span class="record-subtitle">'+e(fieldLabel(k))+': </span>'+e(readable(v)??'Sin dato')).join('<br>')},{label:'Resultado',render:r=>r.status==='INSERT'?'<span class="status-pill status-active">Nuevo</span>':r.status==='EXISTS'?'<span class="status-pill status-inactive">Ya existe</span>':'<span class="badge text-bg-warning">Revisar actualización</span>'},{label:'Cambios propuestos',render:r=>r.changes.map(k=>'<div class="small">'+e(fieldLabel(k))+': '+e(readable(r.previous?.[k])??'Sin dato')+' → '+e(readable(r.values[k])??'Sin dato')+'</div>').join('')||'—'},{label:'Autorizar actualización',render:r=>r.status==='UPDATE_REVIEW'?'<input type="checkbox" class="form-check-input" data-update="'+e(r.id)+'" aria-label="Autorizar actualización de línea '+e(r.line)+'" '+(updates.has(r.id)?'checked':'')+'>':'—'}],rows:plan.actions,caption:'Vista previa de importación',preservePage:true});
  $('commit-import').disabled=plan.errors.length>0||!plan.actions.some(a=>a.status==='INSERT'||updates.has(a.id))||!$('import-confirmed').checked;
 }
 $('import-kind').addEventListener('change',()=>{invalidate();headers=[];csv='';mapping();$('preview-import').disabled=true;});
 for(const id of ['import-file','import-encoding'])$(id).addEventListener('change',()=>{invalidate();$('preview-import').disabled=true;});
 $('inspect-file').addEventListener('click',()=>action(inspect));$('import-mapping').addEventListener('change',invalidate);
 for(const id of ['decimal-separator','efficiency-unit','file-order','default-repeats'])$(id).addEventListener('change',invalidate);
 $('preview-import').addEventListener('click',()=>action(async()=>{
  const input={kind:$('import-kind').value,csv,mapping:Object.fromEntries([...document.querySelectorAll('[data-field]')].filter(c=>c.value).map(c=>[c.dataset.field,c.value])),options:{decimalSeparator:$('decimal-separator').value,efficiencyUnit:$('efficiency-unit').value,fileOrder:$('file-order').checked,defaultRepeats:$('default-repeats').checked}};
  plan=await S.api('/api/imports/preview',{method:'POST',body:JSON.stringify(input)});validatedInput=input;updates.clear();$('import-confirmed').checked=false;render();
 }));
 $('import-preview').addEventListener('change',event=>{const c=event.target.closest('[data-update]');if(!c)return;if(c.checked)updates.add(c.dataset.update);else updates.delete(c.dataset.update);render();});
 $('import-confirmed').addEventListener('change',()=>{if(plan)render();});
 $('commit-import').addEventListener('click',()=>{if(!plan||!$('import-confirmed').checked||plan.errors.length)return;U.confirm('Confirmar importación','Se crearán los registros nuevos y se aplicarán únicamente las actualizaciones autorizadas. Los registros existentes sin autorización se conservarán.',async()=>{
  $('commit-import').disabled=true;
  try{const result=await S.api('/api/imports/commit',{method:'POST',body:JSON.stringify({input:validatedInput,revision:plan.revision,signature:plan.signature,updateIds:[...updates],confirmed:true})});invalidate();$('import-result').textContent='Importación #'+result.id+': '+result.inserted+' registros creados, '+result.updated+' actualizados y '+result.skipped+' conservados. Los selectores usarán los datos actualizados.';S.changed();}
  catch(error){$('commit-import').disabled=false;throw error;}
 });});
 S.ready=action(async()=>{metadata=await S.api('/api/imports/meta');$('import-kind').innerHTML=metadata.map(m=>'<option value="'+e(m.key)+'">'+e(m.label)+'</option>').join('');mapping();});
})();
