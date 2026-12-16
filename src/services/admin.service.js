const catalogs=require('../config/catalogs'),repository=require('../repositories/catalog.repository'),admin=require('../repositories/admin.repository');
const validator=require('../validators/catalog'),{integer,decimal,object,failure}=require('../validators/input'),{R,sum,metrics}=require('../utils/fraction');
const {allowsArea}=require('../utils/module-scope');
const notFound=()=>Object.assign(new Error('Registro no encontrado.'),{status:404});
async function data(scope=null){
 const result={};
 // A transaction owns one SQL connection; its requests must be sequential.
 if(scope){for(const item of catalogs.metadata())result[item.key]=await repository.list(item.key,scope);}
 else{
  const metadata=catalogs.metadata(),rows=await Promise.all(metadata.map(item=>repository.list(item.key)));
  // Keep the same key order as transactional reads. Import fingerprints must
  // not depend on which independent SQL request happens to finish first.
  for(const [index,item] of metadata.entries())result[item.key]=rows[index];
 }
 return result;
}
const same=(a,b)=>String(a)===String(b),find=(rows,key,id)=>rows.find(row=>same(row[key],id));
function workerReferences(values,records,previous=null){
 const merged={...previous,...values},module=find(records.modulos,'ModuloId',merged.ModuloId);
 if(merged.ModuloId!=null&&!module)throw failure('La línea habitual no existe.');
 if(merged.AreaId!=null&&!find(records.areas,'AreaId',merged.AreaId))throw failure('El módulo del operario no existe.');
 if(module?.AreaId!=null&&merged.AreaId!=null&&!same(module.AreaId,merged.AreaId))throw failure('La línea habitual debe pertenecer al módulo del operario.');
 if(module?.AreaId!=null&&merged.AreaId==null)values.AreaId=module.AreaId;
 return values;
}
async function validateSingle(name,values,key){
 if(name==='operarios'&&(Object.hasOwn(values,'AreaId')||Object.hasOwn(values,'ModuloId'))&&(values.AreaId!=null||values.ModuloId!=null)){
  const [areas,modulos,operarios]=await Promise.all(['areas','modulos','operarios'].map(name=>repository.list(name)));
  workerReferences(values,{areas,modulos},key?find(operarios,'OperarioId',key.OperarioId):null);
 }
}
async function overview(){
 const records=await data(),orders=await admin.orderList(),analyses=await admin.analyses();
 return {counts:Object.fromEntries(catalogs.metadata().map(item=>[item.key,{total:records[item.key].length,active:records[item.key].filter(row=>row.Activo??row.Activa).length}])),
  naturalSkills:records.habilidades.filter(row=>row.Activa&&row.EsNatural).length,
  missingSam:records.operaciones.filter(row=>row.Activo&&row.SAMPorPieza==null).length,
  pendingSam:records.operaciones.filter(row=>row.Activo&&row.SAMPorConfirmar).length,
  missingEfficiency:records.habilidades.filter(row=>row.Activa&&row.EficienciaActual==null).length,
  missingOperationArea:records.operaciones.filter(row=>row.Activo&&row.AreaId==null).length,
  dailyOrders:new Set(orders.filter(row=>row.active).map(row=>row.id)).size,analyses:analyses.length};
}
async function operations(minutes=null){
 const records=await data(),available=minutes==null||minutes===''?null:R(decimal(minutes,'Minutos disponibles',{scale:4,max:'1440'}));
 return records.operaciones.map(op=>({...op,AreaNombre:find(records.areas,'AreaId',op.AreaId)?.Nombre??null,metrics:metrics({standardTask:available&&op.SAMPorPieza?available.div(op.SAMPorPieza):null})}));
}
async function worker(id){
 id=integer(id);const records=await data(),profile=find(records.operarios,'OperarioId',id);if(!profile)throw notFound();
 return{worker:profile,area:find(records.areas,'AreaId',profile.AreaId)||null,module:find(records.modulos,'ModuloId',profile.ModuloId)||null,
  lines:records.modulos.filter(line=>records['operarios-lineas'].some(link=>link.Activa&&same(link.OperarioId,id)&&same(link.ModuloId,line.ModuloId))),
  operations:records.operaciones,areas:records.areas,skills:records.habilidades.filter(row=>same(row.OperarioId,id)).map(skill=>({...skill,operation:find(records.operaciones,'OperacionId',skill.OperacionId)}))};
}
async function saveSkills(id,payload){
 id=integer(id);object(payload,['skills']);if(!Array.isArray(payload.skills))throw failure('Selecciona las habilidades.');
 const seen=new Set(),rows=payload.skills.map(row=>{object(row,['OperacionId','EficienciaActual','EsNatural','Activa']);const value=validator.values(catalogs.definition('habilidades'),{...row,OperarioId:id});if(seen.has(value.OperacionId))throw failure('La misma operación está repetida en el operario.');seen.add(value.OperacionId);return value;});
 return admin.transaction(async scope=>{
  const records=await data(scope);if(!find(records.operarios,'OperarioId',id))throw notFound();
  for(const value of rows){
   const op=find(records.operaciones,'OperacionId',value.OperacionId),previous=records.habilidades.find(row=>same(row.OperarioId,id)&&same(row.OperacionId,value.OperacionId));
   if(!op||!op.Activo&&!previous)throw failure('Selecciona operaciones activas del catálogo.');
   await repository.save('habilidades',value,previous?{OperarioId:Number(id),OperacionId:value.OperacionId}:null,scope);
  }
  return{saved:rows.length};
 });
}
async function removeSkill(id,operationId){
 id=integer(id);operationId=integer(operationId);return admin.transaction(async scope=>{const result=await admin.removeSkill(scope,id,operationId);if(!result.changed)throw notFound();return{mode:result.mode,message:result.mode==='DELETED'?'Relación retirada. La operación permanece en el catálogo.':'Habilidad desactivada para conservar sus asignaciones o resultados históricos.'};});
}
async function removeWorker(id){
 id=integer(id,'Operario');
 const inUse=()=>Object.assign(new Error('El trabajador tiene registros de jornada o producción. Desactívalo para conservar su historial.'),{status:409});
 return admin.transaction(async scope=>{
  let result;
  try{result=await admin.removeWorker(scope,id);}catch(error){if(error.number===547)throw inUse();throw error;}
  if(result.used)throw inUse();
  if(!result.changed)throw notFound();
  return{mode:'DELETED',message:'Operario eliminado junto con sus habilidades. Las operaciones del catálogo se conservaron.'};
 });
}
function styleSummary(styleId,records){
 const rows=records['operaciones-estilo'].filter(row=>same(row.EstiloId,styleId)).sort((a,b)=>a.Secuencia-b.Secuencia).map(row=>({...row,operation:find(records.operaciones,'OperacionId',row.OperacionId)}));
 const active=rows.filter(row=>row.Activo),known=active.filter(row=>row.operation?.SAMPorPieza!=null),total=sum(known.map(row=>R(row.operation.SAMPorPieza).mul(row.EjecucionesPorPrenda)));
 return{rows,summary:{operationCount:active.length,missingSam:active.length-known.length,pendingSamCount:active.filter(row=>row.operation?.SAMPorConfirmar).length,metrics:metrics({totalSam:active.length===known.length?total:null,knownSam:total})}};
}
async function style(id){
 id=integer(id);const records=await data(),profile=find(records.estilos,'EstiloId',id);if(!profile)throw notFound();
 return{style:profile,operations:records.operaciones,areas:records.areas,...styleSummary(id,records)};
}
async function renameOperation(id,payload,actor){
 if(!['admin','ingenieria'].includes(actor?.role))throw Object.assign(Error('Solo Ingeniería y Administrador pueden cambiar el nombre de una operación.'),{status:403});
 id=integer(id);object(payload,['name','previousName']);
 if(typeof payload.name!=='string'||!payload.name.trim()||payload.name.trim().length>200||/[\u0000-\u001f\u007f]/.test(payload.name))throw failure('Escribe un nombre de operación de hasta 200 caracteres.');
 if(typeof payload.previousName!=='string'||payload.previousName.length>200)throw failure('Actualiza la operación antes de cambiar su nombre.');
 const name=payload.name.trim();return admin.transaction(async scope=>{
  const records=await data(scope),operation=find(records.operaciones,'OperacionId',id);if(!operation)throw notFound();
  if(operation.Nombre!==payload.previousName)throw Object.assign(Error('Otro usuario cambió el nombre. Actualiza la vista antes de guardar.'),{status:409});
  if(!await repository.save('operaciones',{Nombre:name},{OperacionId:Number(id)},scope))throw notFound();
  return{id,name};
 });
}
async function createOperation(payload,actor){
 if(!['admin','ingenieria'].includes(actor?.role))throw Object.assign(Error('Solo Ingeniería y Administrador pueden crear operaciones con personal.'),{status:403});
 object(payload,['values','skills']);object(payload.values,['Codigo','Nombre','Descripcion','SAMPorPieza','SAMPorConfirmar','AreaId','Activo']);
 const values=require('./operation-code.service').values({...payload.values,ModuloId:null});
 if(!values.AreaId)throw failure('Selecciona el módulo donde se realiza la operación.');
 if(!values.Activo)throw failure('La nueva operación debe estar activa.');
 const inputSkills=payload.skills===undefined?[]:payload.skills;if(!Array.isArray(inputSkills)||inputSkills.length>5000)throw failure('Revisa el personal seleccionado para la operación.');
 const seen=new Set(),skills=inputSkills.map(row=>{
  object(row,['OperarioId','EficienciaActual','EsNatural']);const workerId=Number(integer(row.OperarioId,'Operario'));
  if(seen.has(workerId))throw failure('Un operario solo puede registrarse una vez para esta operación.');seen.add(workerId);
  if(typeof row.EsNatural!=='boolean')throw failure('Indica si la operación es una actividad natural del operario.');
  return{OperarioId:workerId,EficienciaActual:decimal(row.EficienciaActual,'Eficiencia de cada operario (%)',{scale:6,max:'999999.999999',zero:true}),EsNatural:row.EsNatural,Activa:true};
 });
 return admin.transaction(async scope=>{
  const records=await data(scope),module=find(records.areas,'AreaId',values.AreaId);if(!module?.Activo)throw failure('Selecciona un módulo de producción activo.');
  for(const skill of skills)if(!find(records.operarios,'OperarioId',skill.OperarioId)?.Activo)throw failure('Selecciona operarios activos del personal registrado.');
  await require('./operation-code.service').assign(values,scope,records);
  const operation=await admin.createOperation(scope,values);if(!operation)throw Error('No se pudo crear la operación.');
  const savedSkills=[];for(const skill of skills){const value={...skill,OperacionId:operation.OperacionId};if(!await repository.save('habilidades',value,null,scope))throw Error('No se pudieron guardar las habilidades de la operación.');savedSkills.push(value);}
  return{operation,skills:savedSkills};
 });
}
async function changeOperationModule(id,payload,actor){
 if(!['admin','ingenieria'].includes(actor?.role))throw Object.assign(Error('Solo Ingeniería y Administrador pueden cambiar el módulo desde el estilo.'),{status:403});
 id=integer(id);object(payload,['moduleId','previousModuleId']);if(!Object.hasOwn(payload,'previousModuleId'))throw failure('Actualiza la operación antes de cambiar su módulo.');const moduleId=integer(payload.moduleId),previous=payload.previousModuleId==null?null:integer(payload.previousModuleId);
 return admin.transaction(async scope=>{
  const records=await data(scope),operation=find(records.operaciones,'OperacionId',id),module=find(records.areas,'AreaId',moduleId);
  if(!operation)throw notFound();if(!module?.Activo)throw failure('Selecciona un módulo de producción activo.');
  if(!same(operation.AreaId??null,previous))throw Object.assign(Error('Otro usuario cambió el módulo. Actualiza la vista antes de guardar.'),{status:409});
  if(!await repository.save('operaciones',{AreaId:Number(moduleId)},{OperacionId:Number(id)},scope))throw notFound();
  return{operation:{...operation,AreaId:Number(moduleId)}};
 });
}
async function copyStyle(payload){
 object(payload,['values','sourceStyleId']);const sourceStyleId=integer(payload.sourceStyleId),values=validator.values(catalogs.definition('estilos'),payload.values);
 return admin.transaction(async scope=>{
  const records=await data(scope),source=find(records.estilos,'EstiloId',sourceStyleId);if(!source?.Activo)throw failure('Selecciona un estilo de origen activo.');
  const sourceRows=records['operaciones-estilo'].filter(row=>same(row.EstiloId,sourceStyleId)&&row.Activo&&find(records.operaciones,'OperacionId',row.OperacionId)?.Activo).sort((a,b)=>a.Secuencia-b.Secuencia);
  const created=await admin.createStyle(scope,values);if(!created)throw Error('No se pudo crear el estilo.');
  for(const row of sourceRows){const saved=await repository.save('operaciones-estilo',{EstiloId:created.id,OperacionId:row.OperacionId,Secuencia:row.Secuencia,EjecucionesPorPrenda:row.EjecucionesPorPrenda,Activo:true},null,scope);if(!saved)throw Error('No se pudo copiar la ruta completa.');}
  return{id:String(created.id),copied:sourceRows.length,sourceStyleId};
 });
}
async function saveStyle(id,payload){
 id=integer(id);object(payload,['operations','removedOperationIds']);if(!Array.isArray(payload.operations))throw failure('Selecciona las operaciones del estilo.');
 const seen=new Set(),sequences=new Set(),rows=payload.operations.map(row=>{
  object(row,['OperacionId','Secuencia','EjecucionesPorPrenda','Activo']);const value=validator.values(catalogs.definition('operaciones-estilo'),{...row,EstiloId:id});
  if(seen.has(value.OperacionId))throw failure('Usa ejecuciones por prenda para repetir una operación, sin duplicar su relación.');if(sequences.has(value.Secuencia))throw failure('La secuencia del estilo está repetida.');seen.add(value.OperacionId);sequences.add(value.Secuencia);return value;
 });
 const removedInput=payload.removedOperationIds??[];if(!Array.isArray(removedInput)||removedInput.length>5000)throw failure('Revisa las operaciones que quieres quitar del estilo.');
 const removed=new Set();for(const value of removedInput){const operationId=Number(integer(value,'Operación a quitar'));if(removed.has(operationId)||seen.has(operationId))throw failure('Una operación no puede repetirse ni añadirse y quitarse a la vez.');removed.add(operationId);}
 return admin.transaction(async scope=>{
  const records=await data(scope);if(!find(records.estilos,'EstiloId',id))throw notFound();
  const previous=records['operaciones-estilo'].filter(row=>same(row.EstiloId,id));
  for(const operationId of removed)if(!previous.some(row=>row.OperacionId===operationId))throw failure('La operación que quieres quitar no pertenece a este estilo.');
  for(const value of rows){const op=find(records.operaciones,'OperacionId',value.OperacionId);if(!op||!op.Activo&&!previous.some(row=>row.OperacionId===value.OperacionId))throw failure('Selecciona operaciones activas del catálogo.');}
  const incoming=new Map(rows.map(row=>[row.OperacionId,row])),finalRows=previous.map(row=>({...row,...incoming.get(row.OperacionId),...(removed.has(row.OperacionId)?{Activo:false}:{})}));
  finalRows.push(...rows.filter(row=>!previous.some(old=>old.OperacionId===row.OperacionId)).map(row=>({...row})));
  const activeSequences=new Set();let activeHighest=0;
  for(const row of finalRows.filter(row=>row.Activo)){if(activeSequences.has(row.Secuencia))throw failure('La secuencia ya pertenece a otro paso del estilo.');activeSequences.add(row.Secuencia);activeHighest=Math.max(activeHighest,row.Secuencia);}
  const inactive=finalRows.filter(row=>!row.Activo).sort((a,b)=>a.Secuencia-b.Secuencia||a.OperacionId-b.OperacionId);
  if(activeHighest+inactive.length>2147483647)throw failure('Las secuencias exceden el rango permitido.');
  inactive.forEach((row,index)=>row.Secuencia=activeHighest+index+1);
  const changes=finalRows.filter(row=>{const old=previous.find(value=>value.OperacionId===row.OperacionId);return !old||['Secuencia','EjecucionesPorPrenda','Activo'].some(field=>row[field]!==old[field]);}),existing=changes.filter(row=>row.EstiloOperacionId!=null);
  const highest=finalRows.reduce((max,row)=>Math.max(max,row.Secuencia),previous.reduce((max,row)=>Math.max(max,row.Secuencia),0));if(highest+existing.length>2147483647)throw failure('Las secuencias exceden el rango permitido.');
  await admin.styleSequences(scope,id,existing.map((row,index)=>({...row,Secuencia:highest+index+1})));
  for(const row of changes){const value={EstiloId:Number(id),OperacionId:row.OperacionId,Secuencia:row.Secuencia,EjecucionesPorPrenda:row.EjecucionesPorPrenda,Activo:row.Activo};if(!await repository.save('operaciones-estilo',value,row.EstiloOperacionId!=null?{EstiloOperacionId:row.EstiloOperacionId}:null,scope))throw Error('No se pudo guardar la ruta completa del estilo.');}
  return{saved:rows.length,removed:removed.size};
 });
}
async function moduleDetails(id,dayId=null){
 id=integer(id);const records=await data(),module=find(records.modulos,'ModuloId',id);if(!module)throw notFound();
 const day=dayId?await require('./daily.service').day(dayId):null,orders=(await admin.orderList()).filter(row=>same(row.moduleId,id)&&(!dayId||row.dayId===String(dayId)));
 const routes=day?.routes.filter(row=>row.active&&row.moduleId===id)||[],assigned=new Set((day?.assignments||[]).filter(row=>row.active&&routes.some(route=>route.id===row.routeId)).map(row=>row.workerId));
 const configured=new Set(records['operarios-lineas'].filter(link=>link.Activa&&same(link.ModuloId,id)).map(link=>String(link.OperarioId)));
 return{module,area:find(records.areas,'AreaId',module.AreaId),workers:records.operarios.filter(row=>configured.has(String(row.OperarioId))||assigned.has(String(row.OperarioId))).map(row=>({...row,configured:configured.has(String(row.OperarioId)),dailyAssigned:assigned.has(String(row.OperarioId))})),
  operations:records.operaciones.filter(row=>allowsArea(module.AreaId,row.AreaId)),orders:orders.map(row=>({...row,style:find(records.estilos,'EstiloId',row.styleId)})),routes,day:day?.day||null};
}
module.exports={data,overview,operations,worker,saveSkills,removeSkill,removeWorker,style,saveStyle,renameOperation,createOperation,changeOperationModule,copyStyle,styleSummary,moduleDetails,workerReferences,validateSingle,analyses:dayId=>admin.analyses(dayId?require('../validators/daily').big(dayId):null)};
