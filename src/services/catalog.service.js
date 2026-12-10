const { definition, metadata } = require('../config/catalogs');
const repository = require('../repositories/catalog.repository');
const validator = require('../validators/catalog');
const { object, integer, failure } = require('../validators/input');
function catalog(name) { const value = definition(name); if (!value) throw Object.assign(new Error('Catálogo no encontrado.'), { status: 404 }); return value; }
async function save(name, payload, update = false, actor) {
  const schema = catalog(name);
  object(payload, update ? ['values', 'key', ...(name === 'operaciones' ? ['previousModuleId','previous','skills'] : [])] : ['values']);
  const key = update ? validator.key(schema, payload.key) : null;
  if(update&&name==='operaciones'&&(Object.hasOwn(payload,'previous')||Object.hasOwn(payload,'skills'))){const input={values:payload.values,previous:payload.previous};if(Object.hasOwn(payload,'skills'))input.skills=payload.skills;return require('./operation-edit.service').save(key.OperacionId,input,actor);}
  const values = !update&&name==='operaciones'?require('./operation-code.service').values(payload.values):validator.values(schema, payload.values, update);
  if(update&&name==='operaciones'&&Object.hasOwn(values,'Nombre')&&!['admin','ingenieria'].includes(actor?.role))throw Object.assign(Error('Solo Ingeniería y Administrador pueden cambiar el nombre de una operación.'),{status:403});
  await require('./admin.service').validateSingle(name, values, key);
  if (key && schema.keys.some(name => Object.hasOwn(values, name) && values[name] !== key[name])) throw failure('Las claves del registro no se pueden cambiar.');
  if(!update&&name==='operaciones'&&!values.Codigo){
    return require('../repositories/admin.repository').transaction(async scope=>{
      await require('./operation-code.service').assign(values,scope);
      if(!await repository.save(name,values,null,scope))throw Error('No se pudo crear la operación.');
      return{saved:true,code:values.Codigo};
    });
  }
  if(update&&name==='operaciones'&&Object.hasOwn(values,'AreaId')){
    if(!Object.hasOwn(payload,'previousModuleId'))throw failure('Actualiza la operación antes de cambiar su módulo.');
    const previous=payload.previousModuleId==null?null:Number(integer(payload.previousModuleId,'Módulo anterior'));
    return require('../repositories/admin.repository').transaction(async scope=>{
      const current=(await repository.list('operaciones',scope)).find(row=>row.OperacionId===key.OperacionId);
      if(!current)throw Object.assign(Error('La operación no existe.'),{status:404});
      if((current.AreaId??null)!==previous)throw Object.assign(Error('Otro usuario cambió el módulo de esta operación. Cierra y vuelve a abrir la edición antes de guardar. Tus cambios no se guardaron.'),{status:409});
      if(!await repository.save(name,values,key,scope))throw Object.assign(Error('La operación no existe.'),{status:404});
      return{saved:true};
    });
  }
  const saved = await repository.save(name, values, key);
  if (!saved) throw Object.assign(new Error('El registro no existe o no contiene cambios editables.'), { status: 404 });
  return { saved: true };
}
module.exports = { metadata, list: name => { catalog(name); return repository.list(name); }, save };
