const {createHash}=require('node:crypto');
const admin=require('./admin.service'),transactions=require('../repositories/admin.repository'),catalog=require('../repositories/catalog.repository');
const {integer,object,failure}=require('../validators/input');
const {R}=require('../utils/fraction');
const LINKS='operarios-lineas',same=(a,b)=>String(a)===String(b);
const ROLES='operaciones-linea';
const missing=()=>Object.assign(new Error('Módulo, línea u operario no encontrado.'),{status:404});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const ordered=(rows,keys)=>rows.map(row=>keys.map(k=>row[k])).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
const areaRevision=records=>hash([ordered(records.areas,['AreaId','Activo']),ordered(records.operaciones,['OperacionId','AreaId','Activo'])]);
const membershipRevision=records=>hash([ordered(records.operarios,['OperarioId','Activo']),ordered(records.modulos,['ModuloId','Activo']),ordered(records[LINKS],['OperarioId','ModuloId','Activa'])]);
function checkRevision(expected,actual){if(expected!==actual)throw Object.assign(new Error('La configuración cambió. Cierra y vuelve a abrir esta ventana antes de guardar.'),{status:409});}
function ids(payload,field){
 object(payload,[field,'revision']);if(!Array.isArray(payload[field]))throw failure('Selecciona una lista válida.');
 const values=payload[field].map(value=>integer(value));if(new Set(values).size!==values.length)throw failure('La selección contiene registros repetidos.');return new Set(values);
}
async function areaOperations(id){
 id=integer(id);const records=await admin.data(),area=records.areas.find(a=>same(a.AreaId,id));if(!area)throw missing();
 return{area,operations:records.operaciones,areas:records.areas,operationIds:records.operaciones.filter(o=>same(o.AreaId,id)).map(o=>o.OperacionId),revision:areaRevision(records)};
}
async function saveAreaOperations(id,payload){
 id=integer(id);const selected=ids(payload,'operationIds');
 return transactions.transaction(async scope=>{
  const records=await admin.data(scope),area=records.areas.find(a=>same(a.AreaId,id));if(!area)throw missing();checkRevision(payload.revision,areaRevision(records));
  for(const opId of selected){const op=records.operaciones.find(o=>same(o.OperacionId,opId));if(!op||(!op.Activo||!area.Activo)&&!same(op.AreaId,id))throw failure('Selecciona operaciones y un módulo activos.');}
  let saved=0;
  for(const op of records.operaciones){const target=selected.has(String(op.OperacionId))?Number(id):same(op.AreaId,id)?null:op.AreaId;if(target===op.AreaId)continue;await catalog.save('operaciones',{AreaId:target},{OperacionId:op.OperacionId},scope);saved++;}
  return{saved,assigned:selected.size,message:'Operaciones del módulo guardadas. Se conservaron sus SAM, estilos y habilidades.'};
 });
}
async function lineWorkers(id){
 id=integer(id);const records=await admin.data(),line=records.modulos.find(l=>same(l.ModuloId,id));if(!line)throw missing();
 return{line,workers:records.operarios,workerIds:records[LINKS].filter(r=>r.Activa&&same(r.ModuloId,id)).map(r=>r.OperarioId),revision:membershipRevision(records)};
}
async function workerLines(id){
 id=integer(id);const records=await admin.data(),worker=records.operarios.find(w=>same(w.OperarioId,id));if(!worker)throw missing();
 return{worker,lines:records.modulos,lineIds:records[LINKS].filter(r=>r.Activa&&same(r.OperarioId,id)).map(r=>r.ModuloId),revision:membershipRevision(records)};
}
async function setMembership(scope,records,workerId,lineId,active){
 const previous=records[LINKS].find(r=>same(r.OperarioId,workerId)&&same(r.ModuloId,lineId));
 if(previous?.Activa===active||!previous&&!active)return;
 const key={OperarioId:Number(workerId),ModuloId:Number(lineId)};
 await catalog.save(LINKS,previous?{Activa:active}:{...key,Activa:active},previous?key:null,scope);
 if(previous)previous.Activa=active;else records[LINKS].push({...key,Activa:active});
}
async function syncReferences(scope,records,workerIds){
 // Keep the legacy single-line reference only when exactly one line is chosen.
 // Two memberships still refer to one worker and one daily availability.
 for(const id of workerIds){
  for(const role of records[ROLES].filter(r=>r.Activa&&same(r.OperarioId,id)&&!records[LINKS].some(link=>link.Activa&&same(link.OperarioId,id)&&link.ModuloId===r.ModuloId))){await catalog.save(ROLES,{Activa:false},{ModuloId:role.ModuloId,OperacionId:role.OperacionId,OperarioId:role.OperarioId},scope);role.Activa=false;}
  const worker=records.operarios.find(w=>same(w.OperarioId,id)),own=records[LINKS].filter(r=>r.Activa&&same(r.OperarioId,id)),reference=own.length===1?own[0].ModuloId:null;if(worker.ModuloId===reference)continue;await catalog.save('operarios',{ModuloId:reference},{OperarioId:worker.OperarioId},scope);worker.ModuloId=reference;
 }
}
async function saveLineWorkers(id,payload){
 id=integer(id);const selected=ids(payload,'workerIds');
 return transactions.transaction(async scope=>{
  const records=await admin.data(scope),line=records.modulos.find(l=>same(l.ModuloId,id));if(!line)throw missing();checkRevision(payload.revision,membershipRevision(records));
  const previous=new Set(records[LINKS].filter(r=>r.Activa&&same(r.ModuloId,id)).map(r=>String(r.OperarioId)));
  for(const workerId of selected){const worker=records.operarios.find(w=>same(w.OperarioId,workerId));if(!worker||(!worker.Activo||!line.Activo)&&!previous.has(workerId))throw failure('Selecciona operarios y líneas activos.');}
  const affected=new Set([...previous,...selected]);for(const workerId of affected)await setMembership(scope,records,workerId,id,selected.has(workerId));await syncReferences(scope,records,affected);
  return{assigned:selected.size,message:'Operarios de la línea guardados. Cada persona conserva sus otras líneas y su disponibilidad única.'};
 });
}
async function saveWorkerLines(id,payload){
 id=integer(id);const selected=ids(payload,'lineIds');
 return transactions.transaction(async scope=>{
  const records=await admin.data(scope),worker=records.operarios.find(w=>same(w.OperarioId,id));if(!worker)throw missing();checkRevision(payload.revision,membershipRevision(records));
  const previous=new Set(records[LINKS].filter(r=>r.Activa&&same(r.OperarioId,id)).map(r=>String(r.ModuloId)));
  for(const lineId of selected){const line=records.modulos.find(l=>same(l.ModuloId,lineId));if(!line||(!line.Activo||!worker.Activo)&&!previous.has(lineId))throw failure('Selecciona un operario y líneas activos.');}
  for(const lineId of new Set([...previous,...selected]))await setMembership(scope,records,id,lineId,selected.has(lineId));await syncReferences(scope,records,new Set([id]));
  return{assigned:selected.size,message:'Líneas del operario guardadas. Puede participar en ambas con el mismo perfil.'};
 });
}
async function synchronizeWorkerLines(scope,workerIds,roles=[]){
 const records=await admin.data(scope);
 for(const role of roles.filter(r=>r.Activa)){const worker=records.operarios.find(w=>w.OperarioId===role.OperarioId),line=records.modulos.find(l=>l.ModuloId===role.ModuloId),operation=records.operaciones.find(o=>o.OperacionId===role.OperacionId);if(!worker||!line?.Activo||!operation?.Activo||!capable(records,worker,role.OperacionId,role.ModuloId))throw failure('La asignación requiere aplicar la participación y la eficiencia medidas. Revisa las actualizaciones autorizadas.');}
 await syncReferences(scope,records,new Set(workerIds.map(String)));
}
const roleRevision=records=>hash([membershipRevision(records),ordered(records[ROLES],['ModuloId','OperacionId','OperarioId','Activa']),ordered(records.habilidades,['OperarioId','OperacionId','EficienciaActual','EsNatural','Activa']),ordered(records.operaciones,['OperacionId','Activo'])]);
function capable(records,worker,operationId,lineId){
 const skill=records.habilidades.find(s=>s.OperarioId===worker.OperarioId&&same(s.OperacionId,operationId));
 let measured=false;try{measured=R(skill?.EficienciaActual).compare(0)>0;}catch{}
 return Boolean(worker.Activo&&skill?.Activa&&measured&&records[LINKS].some(link=>link.Activa&&link.OperarioId===worker.OperarioId&&same(link.ModuloId,lineId)));
}
function responsible(records,lineId,operationId){
 return records.operarios.filter(worker=>capable(records,worker,operationId,lineId)&&records[ROLES].some(role=>role.Activa&&role.OperarioId===worker.OperarioId&&same(role.ModuloId,lineId)&&same(role.OperacionId,operationId))).map(worker=>({...worker,...records.habilidades.find(s=>s.OperarioId===worker.OperarioId&&same(s.OperacionId,operationId))}));
}
async function lineOperations(id,styleId=null){
 id=integer(id);if(styleId)styleId=integer(styleId);const records=await admin.data(),line=records.modulos.find(l=>same(l.ModuloId,id));if(!line)throw missing();
 const style=styleId?records.estilos.find(s=>same(s.EstiloId,styleId)):null;if(styleId&&!style)throw missing();
 const steps=style?records['operaciones-estilo'].filter(s=>s.Activo&&same(s.EstiloId,styleId)).sort((a,b)=>a.Secuencia-b.Secuencia):null;
 const operations=(steps?steps.map(step=>({...records.operaciones.find(o=>o.OperacionId===step.OperacionId),Secuencia:step.Secuencia,EjecucionesPorPrenda:step.EjecucionesPorPrenda})):records.operaciones.filter(op=>op.Activo)).map(op=>({...op,responsibles:responsible(records,id,op.OperacionId)}));
 return{line,styles:records.estilos,areas:records.areas,operations,revision:roleRevision(records)};
}
async function lineOperationWorkers(id,operationId){
 id=integer(id);operationId=integer(operationId);const records=await admin.data(),line=records.modulos.find(l=>same(l.ModuloId,id)),operation=records.operaciones.find(o=>same(o.OperacionId,operationId));if(!line||!operation)throw missing();
 return{line,operation,workers:records.operarios.filter(w=>capable(records,w,operationId,id)).map(w=>({...w,...records.habilidades.find(s=>s.OperarioId===w.OperarioId&&same(s.OperacionId,operationId))})),workerIds:responsible(records,id,operationId).map(w=>w.OperarioId),revision:roleRevision(records)};
}
async function saveLineOperationWorkers(id,operationId,payload){
 id=integer(id);operationId=integer(operationId);const selected=ids(payload,'workerIds');
 return transactions.transaction(async scope=>{
  const records=await admin.data(scope),line=records.modulos.find(l=>same(l.ModuloId,id)),operation=records.operaciones.find(o=>same(o.OperacionId,operationId));if(!line||!operation)throw missing();checkRevision(payload.revision,roleRevision(records));
  for(const workerId of selected){const worker=records.operarios.find(w=>same(w.OperarioId,workerId));if(!line.Activo||!operation.Activo||!worker||!capable(records,worker,operationId,id))throw failure('Selecciona personas de esta línea con la habilidad activa y una eficiencia medida para la operación.');}
  const previous=records[ROLES].filter(r=>same(r.ModuloId,id)&&same(r.OperacionId,operationId)),affected=new Set([...selected,...previous.map(r=>String(r.OperarioId))]);
  for(const workerId of affected){const row=previous.find(r=>same(r.OperarioId,workerId)),active=selected.has(workerId);if(row?.Activa===active||!row&&!active)continue;const key={ModuloId:Number(id),OperacionId:Number(operationId),OperarioId:Number(workerId)};await catalog.save(ROLES,row?{Activa:active}:{...key,Activa:active},row?key:null,scope);}
  return{assigned:selected.size,message:selected.size?'Responsables de esta operación guardados solo para esta línea.':'La operación queda con operario por definir en esta línea.'};
 });
}
module.exports={areaOperations,saveAreaOperations,lineWorkers,saveLineWorkers,workerLines,saveWorkerLines,synchronizeWorkerLines,lineOperations,lineOperationWorkers,saveLineOperationWorkers};
