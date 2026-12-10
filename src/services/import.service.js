const {createHash,createHmac,randomBytes,timingSafeEqual}=require('node:crypto');
const {parse}=require('../utils/csv'),catalogs=require('../config/catalogs'),catalogValidator=require('../validators/catalog');
const admin=require('./admin.service'),repository=require('../repositories/admin.repository'),catalogRepository=require('../repositories/catalog.repository');
const {object,failure,integer}=require('../validators/input'),{R}=require('../utils/fraction');
const secret=randomBytes(32),normal=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const fields={
 Codigo:['Código','codigooperacion','operationcode'],Nombre:['Nombre de operación','operacion','nombreoperacion'],Descripcion:['Descripción','descripcionoperacion'],
 SAMPorPieza:['SAM por pieza','sam','tiempoestandar'],AreaId:['Módulo','modulo','moduloproduccion','area','areaproduccion'],Activo:['Estado','activo'],
 OperarioId:['Operario existente (ID, número o nombre)','operario','trabajador','nombrecompleto','operarioid'],
 NumeroEmpleado:['Número de empleado','numeroempleado','codigoempleado'],ApellidoPaterno:['Apellido paterno','apellidopaterno'],ApellidoMaterno:['Apellido materno','apellidomaterno'],
 ModuloId:['Línea','linea','lineahabitual','lineaproduccion','modulohabitual'],OperacionId:['Operación existente (ID, código o nombre)','operacion','operacionid','codigooperacion','nombreoperacion'],
 EficienciaActual:['Eficiencia (%)','eficiencia','porcentaje','eficienciaactual'],EsNatural:['Actividad natural','esnatural','natural'],Activa:['Habilidad activa','activa','estadohabilidad'],
 EstiloId:['Estilo existente (ID, código o nombre)','estilo','estiloid','codigoestilo'],CodigoEstilo:['Código de estilo nuevo','codigoestilo'],NombreEstilo:['Nombre de estilo nuevo','nombreestilo'],
 Secuencia:['Secuencia','secuencia','orden','paso'],EjecucionesPorPrenda:['Ejecuciones por prenda','repeticiones','ejecucionesporprenda'],
 ParticipaEnLinea:['Participa en la línea','participaenlinea']
};
const definitions={
 operaciones:{label:'Catálogo de operaciones',fields:['Codigo','Nombre','Descripcion','SAMPorPieza','AreaId','Activo']},
 personal:{label:'Personal y habilidades',fields:['OperarioId','NumeroEmpleado','Nombre','ApellidoPaterno','ApellidoMaterno','AreaId','ModuloId','Activo','OperacionId','EficienciaActual','EsNatural','Activa']},
 naturales:{label:'Actividades naturales',fields:['OperarioId','OperacionId','EficienciaActual','Activa']},
 modulos:{label:'Operaciones, módulos y líneas',fields:['OperacionId','AreaId','ModuloId']},
 estilos:{label:'Estilos y operaciones',fields:['EstiloId','CodigoEstilo','NombreEstilo','OperacionId','Secuencia','EjecucionesPorPrenda']},
 'distribucion-lineas':{label:'Responsables por operación y línea',fields:['OperarioId','ModuloId','OperacionId','ParticipaEnLinea','Activa','EficienciaActual']}
};
function definition(kind){if(!Object.hasOwn(definitions,kind))throw failure('Selecciona un tipo de importación válido.');return definitions[kind];}
const metadata=()=>Object.entries(definitions).map(([key,value])=>({key,label:value.label,fields:value.fields.map(name=>({name,label:key==='personal'&&name==='Nombre'?'Nombre del operario':fields[name][0]}))}));
function payload(value){
 object(value,['kind','csv','mapping','options']);const def=definition(value.kind);object(value.mapping,def.fields);
 const options=value.options??{};object(options,['decimalSeparator','efficiencyUnit','fileOrder','defaultRepeats']);
 if(options.decimalSeparator!=null&&!['.',','].includes(options.decimalSeparator)||options.efficiencyUnit!=null&&!['percent','decimal'].includes(options.efficiencyUnit)||['fileOrder','defaultRepeats'].some(key=>options[key]!=null&&typeof options[key]!=='boolean'))throw failure('Revisa las opciones de interpretación del CSV.');
 const parsed=parse(value.csv),mapping={};
 for(const field of def.fields){const column=value.mapping[field];if(column==null||column==='')continue;if(!parsed.headers.includes(column))throw failure('La columna seleccionada no existe en el CSV.');mapping[field]=column;}
 return{kind:value.kind,csv:value.csv,mapping,options:{decimalSeparator:'.',efficiencyUnit:'percent',fileOrder:false,defaultRepeats:false,...options},parsed};
}
function inspect(value){
 object(value,['kind','csv']);const def=definition(value.kind),parsed=parse(value.csv),mapping={};
 for(const field of def.fields){let aliases=[field,...fields[field].slice(1)];if(value.kind==='personal'&&field==='Nombre')aliases=['Nombre','nombreoperario','nombretrabajador','nombreempleado'];if(value.kind==='estilos'&&field==='EstiloId')aliases=['EstiloId','estilo'];const match=parsed.headers.find(header=>aliases.some(alias=>normal(alias)===normal(header)));if(match)mapping[field]=match;}
 return{headers:parsed.headers,rowCount:parsed.rows.length,delimiter:parsed.delimiter,mapping};
}
const ref=(entity,field,value)=>({entity,field,value});
const valueKey=value=>value&&typeof value==='object'?JSON.stringify(value):String(value??'');
const equals=(a,b)=>a==null||b==null?a==null&&b==null:typeof a==='boolean'||typeof b==='boolean'?a===b:valueKey(a)===valueKey(b);
function build(input,records){
 const {parsed,kind,mapping,options}=input,actions=[],errors=[],warnings=[],seen=new Map(),sequences=new Map();
 const cell=(row,name)=>{const index=parsed.headers.indexOf(mapping[name]);return index<0?null:row.values[index]?.trim()||null;};
 const number=(value,percent=false)=>{if(value==null)return null;let text=value.trim();if(percent&&text.includes('%')&&options.efficiencyUnit==='decimal')throw failure('El símbolo % requiere la unidad Porcentaje, no Decimal.');if(percent)text=text.replace(/\s*%$/,'');if(options.decimalSeparator===','){if(text.includes('.'))throw failure('Se esperaba coma decimal, sin separadores de miles.');text=text.replace(',','.');}if(percent&&options.efficiencyUnit==='decimal'){try{text=R(text).mul(100).decimal();}catch{throw failure('La eficiencia decimal no es un número válido.');}}return text;};
 const boolean=(value,fallback)=>{if(value==null)return fallback;const text=normal(value);if(['1','true','si','activo','activa','natural'].includes(text))return true;if(['0','false','no','inactivo','inactiva','adicional'].includes(text))return false;throw failure('Estado o indicador natural inválido. Usa Sí/No o true/false.');};
 function resolve(entity,value,optional=false){
  if(value==null){if(optional)return null;throw failure('Falta una referencia de '+catalogs.definition(entity).label+'.');}
  const schema=catalogs.definition(entity),idField=schema.keys[0],rows=records[entity];
  const prefix=/^(id|codigo|nombre):\s*(.+)$/i.exec(value),text=(prefix?prefix[2]:value).toLowerCase(),mode=prefix?.[1].toLowerCase();
  const codeKey=entity==='operarios'?'NumeroEmpleado':entity==='estilos'||entity==='operaciones'?'Codigo':'Nombre';
  const matches=rows.filter(row=>(!mode||mode==='id')&&String(row[idField]).toLowerCase()===text||(!mode||mode==='codigo')&&String(row[codeKey]).toLowerCase()===text||(!mode||mode==='nombre')&&(entity==='operarios'?[row.Nombre,row.ApellidoPaterno,row.ApellidoMaterno].filter(Boolean).join(' '):row.Nombre)?.toLowerCase()===text);
  if(matches.length!==1)throw failure(matches.length?'La referencia es ambigua; usa su ID o código.':'No existe la referencia «'+value+'» en '+schema.label+'.');
  return matches[0][idField];
 }
 function add(entity,values,line,naturalFields){
  const schema=catalogs.definition(entity),pending=Object.fromEntries(Object.entries(values).filter(([_key,v])=>v&&typeof v==='object'));
  const valid=catalogValidator.values({...schema,fields:schema.fields.filter(field=>!Object.hasOwn(pending,field.name))},valuesWithoutPending(values),true);
  values={...valid,...pending};
  const keys=naturalFields||({operaciones:['Codigo'],operarios:['NumeroEmpleado'],estilos:['Codigo'],habilidades:['OperarioId','OperacionId'],'operaciones-estilo':['EstiloId','OperacionId']}[entity])||schema.keys;
  const identity=entity+':'+keys.map(key=>valueKey(values[key]).toLowerCase()).join('|'),previous=records[entity].find(row=>keys.every(key=>typeof values[key]!=='object'&&String(row[key]).toLowerCase()===String(values[key]).toLowerCase()));
  if(seen.has(identity)){const first=seen.get(identity);if(Object.entries(values).some(([field,value])=>!equals(first.values[field],value)))throw failure('El CSV repite una clave con datos diferentes.');warnings.push({line,message:'Relación o registro duplicado idéntico: se considera una sola vez.'});return first;}
  const changed=previous?Object.keys(values).filter(key=>!schema.keys.includes(key)&&!equals(values[key],previous[key])&&!(schema.fields.find(f=>f.name===key)?.type==='decimal'&&values[key]!=null&&previous[key]!=null&&R(values[key]).compare(previous[key])===0)):[];
  const item={id:'action-'+actions.length,line,entity,values,key:previous?Object.fromEntries(schema.keys.map(key=>[key,previous[key]])):null,previous:previous||null,status:previous?(changed.length?'UPDATE_REVIEW':'EXISTS'):'INSERT',changes:changed};
  if(!previous){const complete=catalogValidator.values({...schema,fields:schema.fields.filter(field=>!Object.hasOwn(pending,field.name))},valuesWithoutPending(values));item.values={...complete,...pending};}
  actions.push(item);seen.set(identity,item);return item;
 }
 function valuesWithoutPending(values){return Object.fromEntries(Object.entries(values).filter(([_k,v])=>!v||typeof v!=='object'));}
 for(const row of parsed.rows){
  try{
   if(row.error)throw failure(row.error);const at=name=>cell(row,name),has=name=>Object.hasOwn(mapping,name)&&at(name)!=null;
   if(kind==='operaciones'){
    if(!at('Codigo')||!at('Nombre')||!at('SAMPorPieza'))throw failure('Código, nombre y SAM son obligatorios; no se generan valores para completarlos.');
    const values={Codigo:at('Codigo'),Nombre:at('Nombre'),SAMPorPieza:number(at('SAMPorPieza'))};
    if(has('Descripcion'))values.Descripcion=at('Descripcion');if(has('AreaId'))values.AreaId=resolve('areas',at('AreaId'));if(has('Activo'))values.Activo=boolean(at('Activo'));
    add('operaciones',values,row.line);
   }else if(kind==='personal'){
    let workerId;
    if(at('OperarioId'))workerId=resolve('operarios',at('OperarioId'));
    else{
     if(!at('NumeroEmpleado'))throw failure('Falta el número de empleado o la referencia de un operario existente.');
     const previous=records.operarios.find(w=>String(w.NumeroEmpleado).toLowerCase()===at('NumeroEmpleado').toLowerCase()),values={NumeroEmpleado:at('NumeroEmpleado')};
     for(const name of ['Nombre','ApellidoPaterno','ApellidoMaterno'])if(has(name))values[name]=at(name);
     if(has('AreaId'))values.AreaId=resolve('areas',at('AreaId'));if(has('ModuloId'))values.ModuloId=resolve('modulos',at('ModuloId'));if(has('Activo'))values.Activo=boolean(at('Activo'));
     admin.workerReferences(values,records,previous);
     add('operarios',values,row.line);workerId=previous?.OperarioId??ref('operarios','NumeroEmpleado',at('NumeroEmpleado'));
    }
    if(at('OperacionId')){
     const operationId=resolve('operaciones',at('OperacionId')),previous=records.habilidades.find(s=>equals(s.OperarioId,workerId)&&s.OperacionId===operationId);
     if(!has('EficienciaActual')&&!previous)throw failure('Falta eficiencia medida para la nueva habilidad.');
     const values={OperarioId:workerId,OperacionId:operationId};if(has('EficienciaActual'))values.EficienciaActual=number(at('EficienciaActual'),true);if(has('EsNatural'))values.EsNatural=boolean(at('EsNatural'));if(has('Activa'))values.Activa=boolean(at('Activa'));
     add('habilidades',values,row.line);
    }
   }else if(kind==='naturales'){
    const workerId=resolve('operarios',at('OperarioId')),operationId=resolve('operaciones',at('OperacionId')),previous=records.habilidades.find(s=>s.OperarioId===workerId&&s.OperacionId===operationId);
    if(!has('EficienciaActual')&&previous?.EficienciaActual==null)throw failure('No hay eficiencia medida. No se puede inventar una para esta actividad natural.');
    const values={OperarioId:workerId,OperacionId:operationId,EsNatural:true};if(has('EficienciaActual'))values.EficienciaActual=number(at('EficienciaActual'),true);if(has('Activa'))values.Activa=boolean(at('Activa'));
    add('habilidades',values,row.line);
   }else if(kind==='distribucion-lineas'){
    const workerId=resolve('operarios',at('OperarioId')),moduleId=resolve('modulos',at('ModuloId')),worker=records.operarios.find(w=>w.OperarioId===workerId),line=records.modulos.find(l=>l.ModuloId===moduleId),participates=boolean(at('ParticipaEnLinea'),true),active=boolean(at('Activa'),participates);
    if(participates&&(!worker.Activo||!line.Activo))throw failure('La participación activa requiere un operario y una línea activos.');
    add('operarios-lineas',{OperarioId:workerId,ModuloId:moduleId,Activa:participates},row.line);
    if(at('OperacionId')){
     const operationId=resolve('operaciones',at('OperacionId')),op=records.operaciones.find(o=>o.OperacionId===operationId),skill=records.habilidades.find(s=>s.OperarioId===workerId&&s.OperacionId===operationId);
     if(!skill)throw failure('El operario no tiene registrada esa habilidad; no se crea una para asignarlo.');
     const efficiency=has('EficienciaActual')?number(at('EficienciaActual'),true):skill.EficienciaActual;
     let measured=false;try{measured=efficiency!=null&&R(efficiency).compare(0)>0;}catch{}
     if(active&&(!participates||!op.Activo||!skill.Activa||!measured))throw failure('El responsable activo requiere participación en la línea, habilidad activa y eficiencia medida positiva.');
     if(has('EficienciaActual'))add('habilidades',{OperarioId:workerId,OperacionId:operationId,EficienciaActual:efficiency},row.line);
     add('operaciones-linea',{ModuloId:moduleId,OperacionId:operationId,OperarioId:workerId,Activa:active},row.line);
    }
   }else if(kind==='modulos'){
    const operationId=resolve('operaciones',at('OperacionId')),moduleId=resolve('modulos',at('ModuloId'),true),module=records.modulos.find(m=>m.ModuloId===moduleId),op=records.operaciones.find(o=>o.OperacionId===operationId),areaId=at('AreaId')?resolve('areas',at('AreaId')):module?.AreaId??op.AreaId;
    if(!areaId&&!moduleId)throw failure('Indica un módulo o una línea existente.');if(module?.AreaId!=null&&areaId!=null&&!equals(module.AreaId,areaId))throw failure('La línea y el módulo no corresponden.');
    const values={Codigo:op.Codigo};if(areaId!=null)values.AreaId=areaId;if(moduleId)values.ModuloId=moduleId;
    add('operaciones',values,row.line);
   }else{
    let styleId;
    if(at('EstiloId'))styleId=resolve('estilos',at('EstiloId'));
    else{if(!at('CodigoEstilo'))throw failure('Falta el estilo existente o su código.');const previous=records.estilos.find(s=>s.Codigo.toLowerCase()===at('CodigoEstilo').toLowerCase()),values={Codigo:at('CodigoEstilo')};if(at('NombreEstilo'))values.Nombre=at('NombreEstilo');add('estilos',values,row.line);styleId=previous?.EstiloId??ref('estilos','Codigo',at('CodigoEstilo'));}
    const operationId=resolve('operaciones',at('OperacionId')),previous=records['operaciones-estilo'].find(s=>equals(s.EstiloId,styleId)&&s.OperacionId===operationId);
    let sequence=at('Secuencia');
    if(!sequence&&options.fileOrder){const key=valueKey(styleId);sequence=String((sequences.get(key)||0)+1);sequences.set(key,Number(sequence));}
    if(!sequence)sequence=previous?.Secuencia;if(!sequence)throw failure('Falta secuencia. Mapea la columna o autoriza usar el orden del archivo.');
    const repeats=at('EjecucionesPorPrenda')??previous?.EjecucionesPorPrenda??(options.defaultRepeats?'1':null);if(!repeats)throw failure('Faltan ejecuciones por prenda; registra el valor o autoriza el valor 1.');
    add('operaciones-estilo',{EstiloId:styleId,OperacionId:operationId,Secuencia:sequence,EjecucionesPorPrenda:repeats},row.line);
   }
  }catch(error){if(error.status!==422)throw error;errors.push({line:row.line,message:error.message});}
 }
 // Validate the complete proposed style route before any write. Commit checks
 // again using only the updates explicitly selected by the user.
 const styles=new Map();for(const action of actions.filter(a=>a.entity==='operaciones-estilo')){const id=valueKey(action.values.EstiloId);if(!styles.has(id))styles.set(id,[]);styles.get(id).push(action);}
 for(const items of styles.values()){
  const proposed=items.filter(a=>a.status!=='EXISTS'),styleId=items[0].values.EstiloId,changed=new Set(proposed.map(a=>a.values.OperacionId));
  const effective=[...records['operaciones-estilo'].filter(r=>equals(r.EstiloId,styleId)&&!changed.has(r.OperacionId)),...proposed.map(a=>a.values)],used=new Set();
  for(const row of effective){if(used.has(row.Secuencia)){errors.push({line:items.find(a=>a.values.Secuencia===row.Secuencia)?.line??items[0].line,message:'Secuencia repetida en el estilo. Revisa los pasos propuestos y las relaciones existentes.'});break;}used.add(row.Secuencia);}
 }
 const revision=createHash('sha256').update(JSON.stringify({kind,csv:input.csv,mapping,options,records})).digest('hex');
 return{kind,revision,signature:createHmac('sha256',secret).update(revision).digest('hex'),actions,errors,warnings,rowCount:parsed.rows.length,stats:{inserts:actions.filter(a=>a.status==='INSERT').length,updates:actions.filter(a=>a.status==='UPDATE_REVIEW').length,existing:actions.filter(a=>a.status==='EXISTS').length,errors:errors.length}};
}
async function preview(value){const input=payload(value);return build(input,await admin.data());}
function signatureValid(revision,signature){if(typeof revision!=='string'||typeof signature!=='string'||!(/^[a-f0-9]{64}$/.test(revision)&&/^[a-f0-9]{64}$/.test(signature)))return false;return timingSafeEqual(Buffer.from(signature,'hex'),createHmac('sha256',secret).update(revision).digest());}
async function commit(value,actor){
 object(value,['input','revision','signature','updateIds','confirmed']);if(value.confirmed!==true)throw failure('Confirma expresamente la importación validada.');
 const input=payload(value.input);if(!signatureValid(value.revision,value.signature))throw failure('La validación ya no es válida. Vuelve a validar el archivo.');
 if(!Array.isArray(value.updateIds)||value.updateIds.some(id=>typeof id!=='string')||new Set(value.updateIds).size!==value.updateIds.length)throw failure('Revisa las actualizaciones autorizadas.');
 return repository.transaction(async scope=>{
  const prior=await repository.importRecord(value.revision,scope);if(prior)return{id:prior.id,...JSON.parse(prior.summary),reused:true};
  const records=await admin.data(scope),plan=build(input,records);
  if(plan.revision!==value.revision)throw Object.assign(new Error('Los catálogos cambiaron después de la validación. Vuelve a validar antes de importar.'),{status:409});
  if(plan.errors.length)throw failure('Corrige todos los errores antes de importar.');if(value.updateIds.some(id=>!plan.actions.some(a=>a.id===id&&a.status==='UPDATE_REVIEW')))throw failure('Una actualización seleccionada no pertenece a esta validación.');
  const selected=plan.actions.filter(a=>a.status==='INSERT'||a.status==='UPDATE_REVIEW'&&value.updateIds.includes(a.id));
  if(actor&&!['admin','ingenieria'].includes(actor.role)&&selected.some(action=>action.entity==='operaciones'&&action.status==='UPDATE_REVIEW'&&Object.hasOwn(action.values,'Nombre')&&records.operaciones.find(row=>row.OperacionId===action.key?.OperacionId)?.Nombre!==action.values.Nombre))throw Object.assign(Error('Solo Ingeniería y Administrador pueden cambiar nombres de operaciones, también mediante importación.'),{status:403});
  const resolved=[];
  for(const action of selected.filter(a=>a.entity!=='operaciones-estilo')){
   const values=await resolvePending(action.values,scope);await catalogRepository.save(action.entity,values,action.key,scope);resolved.push(action);
  }
  if(input.kind==='distribucion-lineas')await require('./structure.service').synchronizeWorkerLines(scope,[...new Set(selected.map(a=>a.values.OperarioId).filter(id=>id!=null))],selected.filter(a=>a.entity==='operaciones-linea').map(a=>a.values));
  const groups=new Map();for(const action of selected.filter(a=>a.entity==='operaciones-estilo')){const values=await resolvePending(action.values,scope),id=String(values.EstiloId);if(!groups.has(id))groups.set(id,[]);groups.get(id).push({action,values});}
  for(const [styleId,items] of groups){
   const existing=(await catalogRepository.list('operaciones-estilo',scope)).filter(r=>String(r.EstiloId)===styleId),updated=new Set(items.map(i=>i.values.OperacionId)),effective=[...existing.filter(r=>!updated.has(r.OperacionId)),...items.map(i=>i.values)];
   if(new Set(effective.map(r=>r.Secuencia)).size!==effective.length)throw failure('La importación generaría secuencias repetidas. Revisa las operaciones y actualizaciones seleccionadas.');
   const changed=existing.filter(r=>updated.has(r.OperacionId)),highest=effective.reduce((max,r)=>Math.max(max,r.Secuencia),existing.reduce((max,r)=>Math.max(max,r.Secuencia),0));if(highest+changed.length>2147483647)throw failure('Secuencia fuera de rango.');
   await repository.styleSequences(scope,styleId,changed.map((r,i)=>({...r,Secuencia:highest+i+1})));
   for(const item of items){await catalogRepository.save('operaciones-estilo',item.values,item.action.key,scope);resolved.push(item.action);}
  }
  const summary={inserted:resolved.filter(a=>a.status==='INSERT').length,updated:resolved.filter(a=>a.status==='UPDATE_REVIEW').length,skipped:plan.actions.length-resolved.length};
  const saved=await repository.saveImport(scope,input.kind,plan.revision,summary);return{...saved,...summary,reused:false};
 });
}
async function resolvePending(values,scope){
 const result={...values};for(const [key,value] of Object.entries(values))if(value&&typeof value==='object'){const rows=await catalogRepository.list(value.entity,scope),row=rows.find(r=>String(r[value.field]).toLowerCase()===value.value.toLowerCase());if(!row)throw failure('No se pudo resolver una relación pendiente.');result[key]=Number(integer(row[catalogs.definition(value.entity).keys[0]]));}return result;
}
module.exports={metadata,inspect,preview,commit,build,payload};
