const test=require('node:test'),assert=require('node:assert/strict');
const service=require('../src/services/import.service'),adminService=require('../src/services/admin.service'),repository=require('../src/repositories/admin.repository'),catalogs=require('../src/repositories/catalog.repository'),{parse}=require('../src/utils/csv'),{fixture}=require('./admin-fixtures.cjs');
function setup(t){
 const data=fixture(),writes=[],audit=new Map();t.mock.method(adminService,'data',async()=>structuredClone(data));
 t.mock.method(repository,'transaction',async action=>{const before=structuredClone(data),count=writes.length;try{return await action({memory:true});}catch(error){Object.assign(data,before);writes.length=count;throw error;}});t.mock.method(repository,'importRecord',async hash=>audit.get(hash)||null);t.mock.method(repository,'saveImport',async(_scope,_kind,hash,summary)=>{audit.set(hash,{id:'1',summary:JSON.stringify(summary)});return{id:'1'};});
 t.mock.method(catalogs,'list',async entity=>data[entity]);
 t.mock.method(catalogs,'save',async(entity,values,key)=>{writes.push({entity,values,key});const defs=require('../src/config/catalogs').definition(entity);if(key){const row=data[entity].find(row=>Object.entries(key).every(([k,v])=>String(row[k])===String(v)));Object.assign(row,values);}else{const row={...values};if(defs.keys.length===1&&!Object.hasOwn(row,defs.keys[0]))row[defs.keys[0]]=Math.max(0,...data[entity].map(row=>row[defs.keys[0]]))+1;data[entity].push(row);}return true;});
 t.mock.method(repository,'styleSequences',async()=>{});
 return{data,writes};
}
const operationInput=csv=>({kind:'operaciones',csv,mapping:{Codigo:'Código',Nombre:'Operación',SAMPorPieza:'SAM',AreaId:'Área'},options:{}});
test('CSV soporta BOM, delimitadores, saltos y comillas escapadas',()=>{
 const value=parse('\uFEFFCodigo;Descripcion;SAM\r\nA;"Texto; con ""comillas""\ny salto";0,2508\r\n');assert.deepEqual(value.headers,['Codigo','Descripcion','SAM']);assert.equal(value.rows[0].values[1],'Texto; con "comillas"\ny salto');assert.equal(value.delimiter,';');
 assert.throws(()=>parse('A,A\nx,y'),/únicos/);assert.throws(()=>parse('A,B\n"sin cerrar,x'),/sin cerrar/);assert.ok(parse('A,B\nx,y,z').rows[0].error);
});
test('La inspección de personal no confunde el nombre del trabajador con la operación',()=>{
 const value=service.inspect({kind:'personal',csv:'NumeroEmpleado,Operacion,Eficiencia\n0001,OP-1,42'});
 assert.equal(value.mapping.Nombre,undefined);assert.equal(value.mapping.OperacionId,'Operacion');
});
test('Validar operaciones no escribe y deduplica filas idénticas sin inventar códigos ni SAM',async t=>{
 const{writes}=setup(t),input=operationInput('Código,Operación,SAM,Área\nOP-3,Nueva,0.125,1\nOP-3,Nueva,0.125,1');
 const plan=await service.preview(input);assert.equal(plan.errors.length,0);assert.equal(plan.actions.length,1);assert.equal(plan.warnings.length,1);assert.equal(writes.length,0);
 const bad=await service.preview(operationInput('Código,Operación,SAM,Área\n,Sin código,0.1,1\nX,Sin SAM,,1'));assert.equal(bad.errors.length,2);
});
test('Las referencias ambiguas e inexistentes se rechazan antes de importar',async t=>{
 const{data}=setup(t);data.areas.push({AreaId:3,Nombre:'1',Activo:true});
 const ambiguous=await service.preview(operationInput('Código,Operación,SAM,Área\nOP-3,Nueva,0.1,1'));assert.equal(ambiguous.errors.length,1);
 const exact=await service.preview(operationInput('Código,Operación,SAM,Área\nOP-3,Nueva,0.1,ID:1'));assert.equal(exact.errors.length,0);
 const missing=await service.preview(operationInput('Código,Operación,SAM,Área\nOP-3,Nueva,0.1,Desconocida'));assert.match(missing.errors[0].message,/No existe/);
});
test('La importación no sobrescribe cambios existentes sin selección individual y se puede repetir sin duplicar',async t=>{
 const{data,writes}=setup(t),input=operationInput('Código,Operación,SAM,Área\nOP-1,Nombre nuevo,0.5,1\nOP-3,Otra,0.1,2'),plan=await service.preview(input);
 assert.equal(plan.stats.updates,1);assert.equal(plan.stats.inserts,1);
 const result=await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true});assert.equal(result.inserted,1);assert.equal(result.updated,0);assert.equal(data.operaciones[0].SAMPorPieza,'0.25080000');
 const repeated=await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true});assert.equal(repeated.reused,true);assert.equal(writes.length,1);
});
test('Una actualización seleccionada conserva los identificadores de la operación',async t=>{
 const{data,writes}=setup(t),input=operationInput('Código,Operación,SAM,Área\nOP-1,Nombre nuevo,0.5,1'),plan=await service.preview(input);
 const result=await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[plan.actions[0].id],confirmed:true});assert.equal(result.updated,1);assert.equal(data.operaciones[0].OperacionId,1);assert.deepEqual(writes[0].key,{OperacionId:1});
});
test('Cambios de catálogo después de la validación obligan a previsualizar nuevamente',async t=>{
 const{data,writes}=setup(t),input=operationInput('Código,Operación,SAM,Área\nOP-3,Nueva,0.1,1'),plan=await service.preview(input);data.operaciones[0].Nombre='Modificación concurrente';
 await assert.rejects(service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true}),error=>error.status===409);assert.equal(writes.length,0);
});
test('Filas inválidas, firma alterada y falta de confirmación bloquean la escritura',async t=>{
 const{writes}=setup(t),input=operationInput('Código,Operación,SAM,Área\nOP-3,Nueva,0,1'),plan=await service.preview(input),request={input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true};
 await assert.rejects(service.commit(request),/errores/);await assert.rejects(service.commit({...request,confirmed:false}),/Confirma/);await assert.rejects(service.commit({...request,signature:'0'.repeat(64)}),/validación/);assert.equal(writes.length,0);
});
test('Personal nuevo con varias habilidades resuelve su ID real sin crear operaciones duplicadas',async t=>{
 const{data,writes}=setup(t),input={kind:'personal',csv:'Numero,Nombre,Paterno,Operacion,Eficiencia\n0002,Nueva,Persona,OP-1,42%\n0002,,,OP-2,92',mapping:{NumeroEmpleado:'Numero',Nombre:'Nombre',ApellidoPaterno:'Paterno',OperacionId:'Operacion',EficienciaActual:'Eficiencia'},options:{}},plan=await service.preview(input);
 assert.deepEqual(plan.errors,[]);assert.equal(plan.actions.filter(a=>a.entity==='operarios').length,1);
 await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true});
 assert.equal(data.operaciones.length,2);const worker=data.operarios.find(w=>w.NumeroEmpleado==='0002'),skills=data.habilidades.filter(h=>h.OperarioId===worker.OperarioId);assert.equal(skills.length,2);assert.equal(skills[0].EficienciaActual,'42');assert.ok(skills.every(h=>h.EsNatural===false));assert.ok(writes.every(w=>w.entity!=='operaciones'));
});
test('Actividades naturales reutilizan la eficiencia medida y rechazan inventar una faltante',async t=>{
 setup(t);const input={kind:'naturales',csv:'Persona,Operacion\n0001,OP-1\n0001,OP-2',mapping:{OperarioId:'Persona',OperacionId:'Operacion'},options:{}},plan=await service.preview(input);
 assert.equal(plan.actions[0].values.EsNatural,true);assert.equal(plan.actions[0].values.EficienciaActual,undefined);assert.equal(plan.errors.length,1);assert.match(plan.errors[0].message,/eficiencia medida/);
});
test('CSV respeta separador decimal y unidad de eficiencia explícitos',async t=>{
 setup(t);const input={kind:'personal',csv:'Persona;Operacion;Eficiencia\n0001;OP-2;0,42',mapping:{OperarioId:'Persona',OperacionId:'Operacion',EficienciaActual:'Eficiencia'},options:{decimalSeparator:',',efficiencyUnit:'decimal'}},plan=await service.preview(input);
 assert.equal(plan.errors.length,0);assert.equal(plan.actions[0].values.EficienciaActual,'42');
 const bad=await service.preview({...input,csv:'Persona;Operacion;Eficiencia\n0001;OP-2;42%'});assert.equal(bad.errors.length,1);
 const malformed=await service.preview({...input,csv:'Persona;Operacion;Eficiencia\n0001;OP-2;desconocida'});assert.equal(malformed.errors.length,1);
});
test('Estilos importados validan secuencias, repeticiones y relaciones existentes',async t=>{
 setup(t);const input={kind:'estilos',csv:'Estilo,Operacion,Secuencia,Repeticiones\nCAB,OP-2,1,1',mapping:{EstiloId:'Estilo',OperacionId:'Operacion',Secuencia:'Secuencia',EjecucionesPorPrenda:'Repeticiones'},options:{}},bad=await service.preview(input);
 assert.match(bad.errors[0].message,/Secuencia repetida/);const good=await service.preview({...input,csv:'Estilo,Operacion,Secuencia,Repeticiones\nCAB,OP-1,1,3'});assert.equal(good.errors.length,0);assert.equal(good.actions[0].status,'UPDATE_REVIEW');assert.equal(good.actions[0].values.EjecucionesPorPrenda,3);
});
test('Asignar un módulo general desde CSV no inventa ni reemplaza el área de la operación',async t=>{
 const{data}=setup(t);data.modulos[0].AreaId=null;data.operaciones[1].AreaId=null;
 const input={kind:'modulos',csv:'Operacion,Modulo\nOP-2,ID:1',mapping:{OperacionId:'Operacion',ModuloId:'Modulo'},options:{}},plan=await service.preview(input);
 assert.equal(plan.errors.length,0);assert.equal(plan.actions[0].values.ModuloId,1);assert.equal(plan.actions[0].values.AreaId,undefined);
 await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[plan.actions[0].id],confirmed:true});assert.equal(data.operaciones[1].AreaId,null);assert.equal(data.operaciones[1].ModuloId,1);
});

const distribution=csv=>({kind:'distribucion-lineas',csv,mapping:Object.fromEntries(['OperarioId','ModuloId','OperacionId','ParticipaEnLinea','Activa','EficienciaActual'].map(key=>[key,key])),options:{}});
const distributionHeader='OperarioId,ModuloId,OperacionId,ParticipaEnLinea,Activa,EficienciaActual\n';
test('Importar MM1 y MM2 conserva una persona y sus habilidades, sin copiar las operaciones entre líneas',async t=>{
 const{data}=setup(t);data.habilidades.push({OperarioId:1,OperacionId:2,EficienciaActual:'65.000000',EsNatural:false,Activa:true});const skills=structuredClone(data.habilidades);
 const input=distribution(distributionHeader+'ID:1,ID:1,ID:1,true,true,\nID:1,ID:2,ID:2,true,true,'),plan=await service.preview(input);
 assert.deepEqual(plan.errors,[]);assert.equal(plan.stats.inserts,3);
 const request={input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true};await service.commit(request);
 assert.equal(data.operarios.length,1);assert.equal(data.operarios[0].ModuloId,null);assert.equal(data['operarios-lineas'].filter(r=>r.Activa).length,2);assert.deepEqual(data.habilidades,skills);
 assert.deepEqual(data['operaciones-linea'].map(r=>[r.ModuloId,r.OperacionId,r.OperarioId,r.Activa]),[[1,1,1,true],[2,2,1,true]]);
 assert.equal((await service.commit(request)).reused,true);assert.equal(data['operaciones-linea'].length,2);
});
test('Actualizar solo una eficiencia autorizada conserva su marca natural y retirar una línea conserva la otra',async t=>{
 const{data}=setup(t);data['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:true});data['operaciones-linea'].push({ModuloId:1,OperacionId:1,OperarioId:1,Activa:true},{ModuloId:2,OperacionId:1,OperarioId:1,Activa:true});
 const input=distribution(distributionHeader+'ID:1,ID:1,,false,false,\nID:1,ID:2,ID:1,true,true,100'),plan=await service.preview(input);
 assert.deepEqual(plan.errors,[]);assert.equal(plan.stats.updates,2);
 await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:plan.actions.filter(a=>a.status==='UPDATE_REVIEW').map(a=>a.id),confirmed:true});
 assert.equal(data.habilidades[0].EficienciaActual,'100');assert.equal(data.habilidades[0].EsNatural,true);assert.equal(data['operaciones-linea'][0].Activa,false);assert.equal(data['operaciones-linea'][1].Activa,true);assert.equal(data.operarios[0].ModuloId,2);
});
test('La distribución conserva perfiles desactivados y no inventa habilidades ni eficiencias',async t=>{
 const{data}=setup(t);data.operarios[0].Activo=false;data.habilidades[0].Activa=false;
 const input=distribution(distributionHeader+'ID:1,ID:2,ID:1,false,false,'),plan=await service.preview(input);assert.deepEqual(plan.errors,[]);
 await service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true});
 assert.equal(data.operarios[0].Activo,false);assert.equal(data.habilidades[0].Activa,false);assert.equal(data['operaciones-linea'][0].Activa,false);assert.equal(data['operarios-lineas'].find(r=>r.ModuloId===2).Activa,false);
 data.operarios[0].Activo=true;
 const missing=await service.preview(distribution(distributionHeader+'ID:1,ID:2,ID:2,true,true,'));assert.match(missing.errors[0].message,/no tiene registrada esa habilidad/);
 const disabled=await service.preview(distribution(distributionHeader+'ID:1,ID:2,ID:1,true,true,'));assert.match(disabled.errors[0].message,/habilidad activa/);
 assert.equal(data.habilidades.length,1);
});
test('No autorizar una participación necesaria revierte toda la importación de responsables',async t=>{
 const{data,writes}=setup(t);data['operarios-lineas'].push({OperarioId:1,ModuloId:2,Activa:false});const before=structuredClone(data);
 const input=distribution(distributionHeader+'ID:1,ID:2,ID:1,true,true,'),plan=await service.preview(input);assert.deepEqual(plan.errors,[]);assert.equal(plan.stats.updates,1);
 await assert.rejects(service.commit({input,revision:plan.revision,signature:plan.signature,updateIds:[],confirmed:true}),/participación y la eficiencia/);
 assert.deepEqual(data,before);assert.equal(writes.length,0);
});
