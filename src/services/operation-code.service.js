const catalogs=require('../config/catalogs'),repository=require('../repositories/catalog.repository'),validator=require('../validators/catalog');
const{object,integer,failure}=require('../validators/input');
const ignored=new Set(['A','AL','DE','DEL','EL','EN','LA','LAS','LOS','PARA','POR','Y']);
function words(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().match(/[A-Z0-9]+/g)?.filter(word=>!ignored.has(word))||[];}
function nextCode(name,moduleName,operations){
 const moduleWords=words(moduleName),nameWords=words(name),prefix=moduleWords.length>1?moduleWords.slice(0,4).map(word=>word[0]).join(''):moduleWords[0]?.slice(0,3)||'GEN';
 const base=prefix+'-'+(nameWords.slice(0,8).map(word=>word[0]).join('')||'OP'),used=new Set(operations.map(row=>row.Codigo.toUpperCase()));
 let sequence=1;while(used.has(base+'-'+String(sequence).padStart(3,'0')))sequence++;
 return base+'-'+String(sequence).padStart(3,'0');
}
function values(payload){
 const schema=catalogs.definition('operaciones'),auto=payload?.Codigo==null||typeof payload.Codigo==='string'&&!payload.Codigo.trim();
 if(!auto)return validator.values(schema,payload);
 object(payload,schema.fields.filter(field=>!field.readOnly).map(field=>field.name));const{Codigo,...other}=payload;
 return validator.values({...schema,fields:schema.fields.filter(field=>field.name!=='Codigo')},other);
}
async function assign(values,scope=null,records=null){
 if(values.Codigo)return values;
 if(!records){
  if(scope){records={areas:await repository.list('areas',scope),operaciones:await repository.list('operaciones',scope)};}
  else{const[areas,operaciones]=await Promise.all([repository.list('areas'),repository.list('operaciones')]);records={areas,operaciones};}
 }
 const module=values.AreaId==null?null:records.areas.find(row=>String(row.AreaId)===String(values.AreaId));
 if(values.AreaId!=null&&!module?.Activo)throw failure('Selecciona un módulo de producción activo.');
 values.Codigo=nextCode(values.Nombre,module?.Nombre,records.operaciones);return values;
}
async function preview(payload){
 object(payload,['name','moduleId']);if(typeof payload.name!=='string'||!payload.name.trim()||payload.name.trim().length>200)throw failure('Indica el nombre de la operación para generar su código.');
 const moduleId=payload.moduleId==null||payload.moduleId===''?null:Number(integer(payload.moduleId,'Módulo'));
 return{code:(await assign({Nombre:payload.name.trim(),AreaId:moduleId})).Codigo};
}
module.exports={values,assign,preview,nextCode};
