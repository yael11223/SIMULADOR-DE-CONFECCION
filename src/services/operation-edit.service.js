const catalogs=require('../config/catalogs'),repository=require('../repositories/catalog.repository'),transactions=require('../repositories/admin.repository');
const validator=require('../validators/catalog'),{object,integer,decimal,failure}=require('../validators/input'),{R}=require('../utils/fraction');
const same=(a,b)=>String(a)===String(b),canonical=value=>value==null?null:R(value).decimal();
function skillsState(rows){return JSON.stringify(rows.map(row=>[Number(row.OperarioId),canonical(row.EficienciaActual),row.EsNatural,row.Activa]).sort((a,b)=>a[0]-b[0]));}
function fieldValue(field,value){if(value==null)return null;if(field.type==='decimal')return canonical(value);if(['id','ref','int'].includes(field.type))return String(value);return value;}
async function save(id,payload,actor){
 if(!['admin','ingenieria'].includes(actor?.role))throw Object.assign(Error('Solo Ingeniería y Administrador pueden editar operaciones con su personal.'),{status:403});
 id=integer(id);object(payload,['values','skills','previous']);object(payload.values,['Codigo','Nombre','Descripcion','SAMPorPieza','SAMPorConfirmar','AreaId','Activo']);
 const schema=catalogs.definition('operaciones'),values=Object.keys(payload.values).length?validator.values(schema,payload.values,true):{};
 object(payload.previous,['operation','skills']);object(payload.previous.operation,schema.fields.map(field=>field.name));
 if(!same(payload.previous.operation.OperacionId,id)||!Array.isArray(payload.previous.skills)||payload.previous.skills.length>5000)throw failure('Actualiza la operación antes de guardar.');
 for(const row of payload.previous.skills){object(row,['OperarioId','OperacionId','EficienciaActual','EsNatural','Activa']);integer(row.OperarioId,'Operario');if(!same(row.OperacionId,id))throw failure('Revisa las habilidades de la operación.');if(row.EficienciaActual!=null)decimal(row.EficienciaActual,'Eficiencia anterior',{scale:6,max:'999999.999999',zero:true});}
 const editSkills=Object.hasOwn(payload,'skills'),seen=new Set();let skills=[];
 if(editSkills){
  if(!Array.isArray(payload.skills)||payload.skills.length>5000)throw failure('Revisa el personal de la operación.');
  skills=payload.skills.map(row=>{object(row,['OperarioId','EficienciaActual','EsNatural']);const workerId=Number(integer(row.OperarioId,'Operario'));if(seen.has(workerId))throw failure('Un operario solo puede registrarse una vez para esta operación.');seen.add(workerId);if(typeof row.EsNatural!=='boolean')throw failure('Revisa el tipo de actividad del operario.');return{OperarioId:workerId,OperacionId:Number(id),EficienciaActual:decimal(row.EficienciaActual,'Eficiencia de cada operario (%)',{scale:6,max:'999999.999999',zero:true,nullable:true}),EsNatural:row.EsNatural,Activa:true};});
 }
 return transactions.transaction(async scope=>{
  const records=await require('./admin.service').data(scope),operation=records.operaciones.find(row=>same(row.OperacionId,id));if(!operation)throw Object.assign(Error('La operación no existe.'),{status:404});
  const previous=records.habilidades.filter(row=>same(row.OperacionId,id));
  const samChanged=Object.hasOwn(values,'SAMPorPieza')||Object.hasOwn(values,'SAMPorConfirmar');
  for(const field of schema.fields.filter(field=>Object.hasOwn(values,field.name)||samChanged&&['SAMPorPieza','SAMPorConfirmar'].includes(field.name))){
   let original;try{original=fieldValue(field,payload.previous.operation[field.name]);}catch{throw failure('Actualiza los datos de la operación antes de guardar.');}
   if(fieldValue(field,operation[field.name])!==original)throw Object.assign(Error(field.name==='AreaId'?'Otro usuario cambió el módulo de esta operación. Cierra y vuelve a abrir la edición antes de guardar. Tus cambios no se guardaron.':'Otro usuario cambió los datos de esta operación. Cierra y vuelve a abrir la edición antes de guardar. Tus cambios no se guardaron.'),{status:409});
  }
  if(editSkills&&skillsState(previous)!==skillsState(payload.previous.skills))throw Object.assign(Error('Otro usuario cambió las habilidades de esta operación. Cierra y vuelve a abrir la edición antes de guardar. Tus cambios no se guardaron.'),{status:409});
  if(Object.hasOwn(values,'AreaId')&&values.AreaId!=null&&!same(values.AreaId,operation.AreaId)&&!records.areas.some(row=>row.AreaId===values.AreaId&&row.Activo))throw failure('Selecciona un módulo de producción activo.');
  for(const skill of skills){
   const old=previous.find(row=>row.OperarioId===skill.OperarioId),worker=records.operarios.find(row=>row.OperarioId===skill.OperarioId);
   if(!worker||!worker.Activo&&(!old?.Activa||old.EsNatural!==skill.EsNatural||canonical(old.EficienciaActual)!==canonical(skill.EficienciaActual)))throw failure('Selecciona personal activo. Las habilidades existentes de personal inactivo se pueden conservar o retirar.');
   if(skill.EficienciaActual==null&&(!old?.Activa||old.EficienciaActual!=null))throw failure('Captura la eficiencia de cada habilidad nueva o modificada.');
  }
  if(Object.keys(values).length&&!await repository.save('operaciones',values,{OperacionId:Number(id)},scope))throw Error('No se pudo actualizar la operación.');
  for(const skill of skills){const old=previous.find(row=>row.OperarioId===skill.OperarioId);if(old&&skillsState([old])===skillsState([skill]))continue;if(!await repository.save('habilidades',skill,old?{OperarioId:skill.OperarioId,OperacionId:Number(id)}:null,scope))throw Error('No se pudieron guardar las habilidades.');}
  const removed=editSkills?previous.filter(row=>row.Activa&&!seen.has(row.OperarioId)):[];
  for(const skill of removed){
   if(!await repository.save('habilidades',{Activa:false},{OperarioId:skill.OperarioId,OperacionId:Number(id)},scope))throw Error('No se pudo retirar la habilidad.');
   for(const role of records['operaciones-linea'].filter(row=>row.Activa&&row.OperacionId===Number(id)&&row.OperarioId===skill.OperarioId))if(!await repository.save('operaciones-linea',{Activa:false},{ModuloId:role.ModuloId,OperacionId:Number(id),OperarioId:skill.OperarioId},scope))throw Error('No se pudo actualizar el responsable habitual.');
  }
  return{saved:true,operation:{...operation,...values},skillsChanged:editSkills,removedSkills:removed.length};
 });
}
module.exports={save};
