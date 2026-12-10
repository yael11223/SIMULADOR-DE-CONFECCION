(() => {
 const S=window.SACOP,e=S.escape;
 const fullName=worker=>[worker.Nombre,worker.ApellidoPaterno,worker.ApellidoMaterno].filter(Boolean).join(' ');
 function signature(skills){const value=number=>number==null||number===''?null:String(number).replace(/^0+(?=\d)/,'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');return JSON.stringify(skills.filter(row=>row.Activa!==false).map(row=>[Number(row.OperarioId),value(row.EficienciaActual),row.EsNatural]).sort((a,b)=>a[0]-b[0]));}
 function mount(target,workers,initialSkills=[]){
  const initial=initialSkills.filter(row=>row.Activa),initialIds=new Set(initial.map(row=>String(row.OperarioId)));
  const selected=new Map(),removedSelections=new Map(),historical=new Map(initialSkills.map(row=>[String(row.OperarioId),row])),people=workers.filter(worker=>worker.Activo||initialIds.has(String(worker.OperarioId))).slice().sort((a,b)=>fullName(a).localeCompare(fullName(b),'es',{sensitivity:'base'}));
  const byId=new Map(people.map(worker=>[String(worker.OperarioId),worker]));
  for(const skill of initial){const id=String(skill.OperarioId),worker=byId.get(id);if(worker)selected.set(id,{worker,efficiency:skill.EficienciaActual==null?'':String(skill.EficienciaActual),natural:skill.EsNatural,allowUnknown:skill.EficienciaActual==null});}
  const panels=[
   {key:'available',title:'Todos los operarios',note:'Busca y elige cómo realiza esta operación.',icon:'people'},
   {key:'additional',title:'Saben realizarla',note:'Habilidad adicional',icon:'person-check'},
   {key:'natural',title:'Operarios naturales',note:'Actividad habitual',icon:'person-gear'}
  ];
  target.innerHTML='<section class="operation-personnel" aria-labelledby="operation-personnel-title"><div class="operation-personnel-heading"><div><h3 id="operation-personnel-title">Personal de esta operación</h3><p>Selecciona personal registrado y captura su eficiencia para esta operación. Por ejemplo: 80 significa 80 %. Puedes cambiar su clasificación sin duplicarlo.</p></div><span class="chip" data-personnel-total>0 seleccionados</span></div><div class="operation-personnel-columns">'+panels.map(panel=>'<section class="personnel-panel personnel-panel-'+panel.key+'" aria-labelledby="personnel-title-'+panel.key+'"><div class="personnel-panel-heading"><h4 id="personnel-title-'+panel.key+'"><i class="bi bi-'+panel.icon+'" aria-hidden="true"></i>'+panel.title+'</h4><span class="personnel-count" data-personnel-count="'+panel.key+'">0</span></div><p class="personnel-panel-note">'+panel.note+'</p><div class="search-control personnel-search"><i class="bi bi-search" aria-hidden="true"></i><input type="search" class="form-control" id="personnel-search-'+panel.key+'" data-personnel-search="'+panel.key+'" placeholder="Buscar nombre o número" aria-label="Buscar en '+panel.title+'"></div><div class="personnel-table-scroll" tabindex="0" aria-label="Tabla de '+panel.title+'"><table class="table personnel-table"><caption class="visually-hidden">'+panel.title+' para esta operación</caption><thead><tr><th scope="col">Operario</th>'+(panel.key==='available'?'<th scope="col">Añadir como</th>':'<th scope="col">Eficiencia (%)</th><th scope="col"><span class="visually-hidden">Acciones</span></th>')+'</tr></thead><tbody data-personnel-rows="'+panel.key+'"></tbody></table></div></section>').join('')+'</div><p class="personnel-help">Las habilidades se guardarán con la operación y estarán disponibles en los perfiles del personal. La asignación de trabajo por línea se realiza en las órdenes.</p><p class="visually-hidden" role="status" data-personnel-status></p></section>';
  function capture(){for(const input of target.querySelectorAll('[data-personnel-efficiency]')){const row=selected.get(input.dataset.personnelEfficiency);if(row)row.efficiency=input.value;}}
  function person(worker){return'<strong class="personnel-name">'+e(fullName(worker))+'</strong><span class="personnel-employee">'+e(worker.NumeroEmpleado)+(worker.Activo?'':' · Inactivo')+'</span>';}
  function choose(worker){const id=e(worker.OperarioId),label=e(fullName(worker));return'<tr data-personnel-worker="'+id+'"><td>'+person(worker)+'</td><td><div class="personnel-choose"><button type="button" class="btn btn-sm btn-outline-secondary" data-personnel-add="additional" data-worker-id="'+id+'" aria-label="Añadir a '+label+' como habilidad adicional"><i class="bi bi-arrow-left" aria-hidden="true"></i> Habilidad</button><button type="button" class="btn btn-sm btn-outline-primary" data-personnel-add="natural" data-worker-id="'+id+'" aria-label="Añadir a '+label+' como actividad natural">Natural <i class="bi bi-arrow-right" aria-hidden="true"></i></button></div></td></tr>';}
  function assigned(worker){
   const id=String(worker.OperarioId),row=selected.get(id),destination=row.natural?'additional':'natural',label=fullName(worker);
   return'<tr data-personnel-worker="'+e(id)+'"><td>'+person(worker)+'</td><td><div class="personnel-efficiency"><input type="number" class="form-control" min="0" max="999999.999999" step="0.000001" required placeholder="Ej. 80" value="'+e(row.efficiency)+'" data-personnel-efficiency="'+e(id)+'" aria-label="Eficiencia (%) de '+e(label)+'"><span aria-hidden="true">%</span></div></td><td><div class="personnel-row-actions"><button type="button" class="icon-button" data-personnel-move="'+destination+'" data-worker-id="'+e(id)+'" title="Cambiar a '+(row.natural?'habilidad adicional':'actividad natural')+'" aria-label="Cambiar a '+e(label)+' a '+(row.natural?'habilidad adicional':'actividad natural')+'"><i class="bi bi-arrow-left-right" aria-hidden="true"></i></button><button type="button" class="icon-button" data-personnel-remove="'+e(id)+'" title="Quitar de la selección" aria-label="Quitar a '+e(label)+' de la selección"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div></td></tr>';
  }
  function renderPanel(key){
   const search=S.normalize(target.querySelector('[data-personnel-search="'+key+'"]').value),terms=search.split(/\s+/).filter(Boolean),group=people.filter(worker=>{const row=selected.get(String(worker.OperarioId));return key==='available'?!row&&worker.Activo:Boolean(row&&row.natural===(key==='natural'));}),rows=group.filter(worker=>{const text=S.normalize(fullName(worker)+' '+worker.NumeroEmpleado);return terms.every(term=>text.includes(term));});
   target.querySelector('[data-personnel-count="'+key+'"]').textContent=rows.length===group.length?String(group.length):rows.length+' de '+group.length;
   const empty=search?'No hay coincidencias.':key==='available'?(people.length?'Todo el personal ya está seleccionado.':'No hay operarios activos registrados.'):'Añade personal desde Todos los operarios.';
   target.querySelector('[data-personnel-rows="'+key+'"]').innerHTML=rows.length?rows.map(key==='available'?choose:assigned).join(''):'<tr><td colspan="'+(key==='available'?2:3)+'" class="personnel-empty">'+empty+'</td></tr>';
   for(const input of target.querySelectorAll('[data-personnel-rows="'+key+'"] [data-personnel-efficiency]')){const row=selected.get(input.dataset.personnelEfficiency);input.required=!row.allowUnknown;input.readOnly=!row.worker.Activo;if(row.allowUnknown)input.placeholder='Pendiente';}
   for(const button of target.querySelectorAll('[data-personnel-rows="'+key+'"] [data-personnel-move]'))button.disabled=!selected.get(button.dataset.workerId).worker.Activo;
  }
  function render(){for(const panel of panels)renderPanel(panel.key);target.querySelector('[data-personnel-total]').textContent=selected.size+' seleccionados';}
  function focusPerson(id,key){target.querySelector('[data-personnel-efficiency="'+id+'"]')?.focus();if(key==='available')target.querySelector('[data-personnel-search="available"]').focus();}
  target.addEventListener('input',event=>{const input=event.target;if(input.dataset.personnelEfficiency){const row=selected.get(input.dataset.personnelEfficiency);if(row)row.efficiency=input.value;}else if(input.dataset.personnelSearch){capture();renderPanel(input.dataset.personnelSearch);}});
  target.addEventListener('change',event=>{if(event.target.matches('[data-personnel-efficiency]'))capture();});
  target.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.matches('[data-personnel-search]'))event.preventDefault();});
  target.addEventListener('click',event=>{
   const button=event.target.closest('[data-personnel-add],[data-personnel-move],[data-personnel-remove]');if(!button)return;capture();
   const id=button.dataset.workerId||button.dataset.personnelRemove,worker=byId.get(id);if(!worker)return;
   let destination;
   if(button.dataset.personnelRemove){removedSelections.set(id,selected.get(id));selected.delete(id);destination='available';}
   else{destination=button.dataset.personnelAdd||button.dataset.personnelMove;const previous=selected.get(id)||removedSelections.get(id);selected.set(id,{worker,efficiency:previous?.efficiency??(historical.get(id)?.EficienciaActual==null?'':String(historical.get(id).EficienciaActual)),natural:destination==='natural',allowUnknown:previous?.allowUnknown??false});removedSelections.delete(id);}
   target.querySelector('[data-personnel-search="'+destination+'"]').value='';render();focusPerson(id,destination);
   target.querySelector('[data-personnel-status]').textContent=fullName(worker)+(destination==='available'?' vuelve a Todos los operarios.':destination==='natural'?' seleccionado como actividad natural.':' seleccionado como habilidad adicional.');
  });
  render();
  return{skills(){
   capture();return[...selected.entries()].map(([id,row])=>{
    const value=row.efficiency.trim();
    if(!value&&row.allowUnknown)return{OperarioId:Number(id),EficienciaActual:null,EsNatural:row.natural};
    if(!/^\d{1,10}(?:\.\d{1,6})?$/.test(value)||Number(value)>999999.999999){const key=row.natural?'natural':'additional';target.querySelector('[data-personnel-search="'+key+'"]').value='';renderPanel(key);focusPerson(id,key);throw Error('Captura una eficiencia válida para '+fullName(row.worker)+' en esta operación (porcentaje con hasta seis decimales).');}
    return{OperarioId:Number(id),EficienciaActual:value,EsNatural:row.natural};
   });
  }};
 }
 S.operationPersonnel={mount,signature};
})();
