const catalog=require('../src/repositories/catalog.repository'),admin=require('../src/repositories/admin.repository');
function fixture(t){
 const data=require('./admin-fixtures.cjs').fixture(),writes=[];let tail=Promise.resolve();
 t.mock.method(catalog,'list',async entity=>data[entity]);
 t.mock.method(admin,'transaction',action=>{const result=tail.then(async()=>{const before=structuredClone(data);try{return await action({memory:true});}catch(error){Object.assign(data,before);throw error;}});tail=result.catch(()=>{});return result;});
 t.mock.method(admin,'createStyle',async(_scope,values)=>{if(data.estilos.some(row=>row.Codigo.toLowerCase()===values.Codigo.toLowerCase()))throw Object.assign(Error('Duplicado'),{number:2627});const id=Math.max(0,...data.estilos.map(row=>row.EstiloId))+1;data.estilos.push({EstiloId:id,...values});return{id};});
 t.mock.method(admin,'createOperation',async(_scope,values)=>{if(data.operaciones.some(row=>row.Codigo.toLowerCase()===values.Codigo.toLowerCase()))throw Object.assign(Error('Duplicado'),{number:2627});const operation={OperacionId:Math.max(0,...data.operaciones.map(row=>row.OperacionId))+1,...values};data.operaciones.push(operation);return{...operation};});
 t.mock.method(catalog,'save',async(entity,values,key)=>{
  writes.push({entity,values:structuredClone(values),key});
  if(key){const row=data[entity].find(row=>Object.entries(key).every(([name,value])=>row[name]===value));if(!row)return false;Object.assign(row,values);return true;}
  const schema=require('../src/config/catalogs').definition(entity),row={...values};if(schema.keys.length===1){const id=schema.keys[0];row[id]=Math.max(0,...data[entity].map(value=>Number(value[id])))+1;}data[entity].push(row);return true;
 });
 t.mock.method(admin,'styleSequences',async(_scope,_id,rows)=>{for(const row of rows)Object.assign(data['operaciones-estilo'].find(value=>value.EstiloOperacionId===row.EstiloOperacionId),{Secuencia:row.Secuencia});});
 t.mock.method(admin,'orderList',async()=>[]);t.mock.method(admin,'analyses',async()=>[]);
 return{data,writes};
}
module.exports={fixture};
