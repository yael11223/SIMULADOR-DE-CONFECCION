const test=require('node:test'),assert=require('node:assert/strict');
const service=require('../src/services/daily.service'),repository=require('../src/repositories/daily.repository'),legacy=require('../src/repositories/production.repository');
const {fixture}=require('./daily-fixtures.cjs');
function setup(t){
 const {snapshot,request}=fixture(),scope={transaction:true},writes=[];
 t.mock.method(repository,'snapshot',async (_id,s)=>{if(s)assert.equal(s,scope);return snapshot;});
 t.mock.method(repository,'transaction',async (_id,action)=>action(scope));
 t.mock.method(repository,'orderDay',async()=>snapshot.day.id);
 t.mock.method(legacy,'snapshot',async id=>({style:snapshot.styles.find(row=>row.id===id)}));
 for(const method of ['saveOrder','saveAssignments','availability','budgets','authorizations','saveDay'])t.mock.method(repository,method,async(...args)=>{writes.push({method,args});return{id:'1'};});
 return{snapshot,request,scope,writes};
}
test('Asignar unidades no reinicia minutos y rechaza duplicar cantidades entre personas',async t=>{
 const {snapshot,writes}=setup(t);
 snapshot.workers.push({...snapshot.workers[0],id:'2'});snapshot.skills.push({...snapshot.skills[0],workerId:'2'});
 await assert.rejects(service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'2',units:'1',assignedMinutes:null}]}]}),/excede/);
 assert.equal(writes.length,0);
 await service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'1',units:'400',assignedMinutes:null},{workerId:'2',units:'600',assignedMinutes:null}]}]});
 const prepared=writes[0].args[2];assert.equal(prepared[0].effective.length,2);assert.deepEqual(prepared[0].effective.map(w=>w.units),['400','600']);
});
test('La asignación conserva filas no incluidas y no cambia habilidades adicionales a naturales',async t=>{
 const {snapshot,writes}=setup(t);snapshot.workers.push({...snapshot.workers[0],id:'2'});snapshot.skills.push({...snapshot.skills[0],workerId:'2',natural:false});
 await service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[]}]});
 assert.equal(writes[0].args[2][0].effective[0].units,'1000');assert.equal(snapshot.skills.at(-1).natural,false);
 await service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'1',units:'990',assignedMinutes:null},{workerId:'2',units:'10',assignedMinutes:null}]}]});assert.equal(writes[1].args[2][0].effective.length,2);assert.equal(snapshot.skills.at(-1).natural,false);
 await assert.rejects(service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'99',units:'10'}]}]}),/habilidad activa/);
});
test('Los minutos operativos se validan contra todas las órdenes activas del trabajador',async t=>{
 const {snapshot,writes}=setup(t);snapshot.assignments.find(a=>a.routeId==='21').assignedMinutes='400';
 await assert.rejects(service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'1',units:'1000',assignedMinutes:'300'}]}]}),/disponibilidad única/);
 assert.equal(writes.length,0);
 // A required overload without recorded operational time remains valid input.
 snapshot.orders[0].quantity='2000';
 await service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'1',units:'2000',assignedMinutes:null}]}]});
 assert.equal(writes[0].args[2][0].workers[0].units,'2000');
});
test('Cambiar módulo exige confirmar asignaciones y respetar el área de la operación',async t=>{
 const {snapshot,writes}=setup(t);snapshot.orders[0].moduleIds.push('2');snapshot.modules[1].areaId='1';
 await assert.rejects(service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'2',workers:[]}]}),/Confirma/);
 await service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'2',workers:[{workerId:'1',units:'1000',assignedMinutes:null}]}]});
 assert.equal(writes[0].args[2][0].newRoute,true);
 snapshot.modules[1].areaId='2';
 await assert.rejects(service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'2',workers:[{workerId:'1',units:'1000',assignedMinutes:null}]}]}),/módulo/);
});
test('Modificar órdenes preserva las cantidades ya distribuidas y rechaza retirar módulos con carga',async t=>{
 const {writes}=setup(t);
 await assert.rejects(service.saveOrder({dayId:'1',styleId:'1',quantity:'400',moduleIds:['1']},'1'),/Reduce primero/);
 await assert.rejects(service.saveOrder({dayId:'1',styleId:'1',quantity:'1000',moduleIds:[]},'1'),/distribución/);
 await service.saveOrder({dayId:'1',styleId:'1',quantity:'1400',moduleIds:['1']},'1');
 assert.equal(writes[0].args[1].quantity,'1400');
});
test('No duplica disponibilidad ni minutos considerados entre módulos y órdenes',async t=>{
 const {snapshot,writes}=setup(t);
 await assert.rejects(service.availability('1',[{workerId:'1',minutes:'680',absent:false},{workerId:'1',minutes:'680',absent:false}]),/una disponibilidad/);
 snapshot.budgets=[{workerId:'1',moduleId:'1',orderId:'2',minutes:'400'}];
 await assert.rejects(service.budgets('1',[{workerId:'1',moduleId:'1',orderId:'1',minutes:'300'}]),/disponibilidad/);
 assert.equal(writes.length,0);
 await service.budgets('1',[{workerId:'1',moduleId:'1',orderId:'1',minutes:'280'}]);assert.equal(writes.length,1);
});
test('Editar jornada usa la misma transacción; autorizar apoyo no modifica asignaciones',async t=>{
 const {snapshot,writes,scope}=setup(t);const source=JSON.stringify(snapshot.assignments);
 await service.saveDay({name:'Jornada editada',date:'2026-12-07',minutes:'675',active:true},'1');
 assert.equal(writes[0].args[2],scope);
 await assert.rejects(service.authorizations('1',[{workerId:'1',moduleId:'2'}]),/explícita/);
 await service.authorizations('1',[{workerId:'1',moduleId:'2',authorized:true}]);
 assert.equal(writes[1].method,'authorizations');assert.equal(JSON.stringify(snapshot.assignments),source);
});
test('La orden y sus asignaciones aceptan módulos generales manteniendo el área de cada operación',async t=>{
 const{snapshot,writes}=setup(t);snapshot.modules[0].areaId=null;snapshot.operations[0].areaId='2';
 await service.saveOrder({dayId:'1',styleId:'1',quantity:'1000',moduleIds:['1']},'1');
 await service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'1',units:'1000',assignedMinutes:null}]}]});assert.equal(writes[1].method,'saveAssignments');
 snapshot.operations[0].areaId=null;await assert.rejects(service.assignments('1',{operations:[{styleOperationId:'11',moduleId:'1',workers:[{workerId:'1',units:'1000',assignedMinutes:null}]}]}),/módulo válido/);
});

test('Concluir cambia solo el estado, usa el bloqueo de la jornada y permite repetir la solicitud sin duplicar registros',async t=>{
 const scope={},calls=[];let mode='ok';
 t.mock.method(repository,'orderDay',async id=>{calls.push(['lookup',id]);return mode==='missing'?null:'7';});
 t.mock.method(repository,'transaction',async(day,action)=>{assert.equal(day,'7');return action(scope);});
 t.mock.method(repository,'concludeOrder',async(s,day,id)=>{assert.equal(s,scope);calls.push(['conclude',day,id]);return mode==='removed'?null:{id};});
 t.mock.method(repository,'saveOrder',async()=>assert.fail('No debe reescribir la orden ni sus líneas'));
 t.mock.method(legacy,'snapshot',async()=>assert.fail('Concluir no depende de que el catálogo siga activo'));
 const id='9223372036854775807';assert.equal((await service.concludeOrder(id,{})).active,false);assert.equal((await service.concludeOrder(id,{})).id,id);assert.deepEqual(calls,[['lookup',id],['conclude','7',id],['lookup',id],['conclude','7',id]]);
 for(const value of ['0','invalido','9223372036854775808'])await assert.rejects(service.concludeOrder(value,{}),{status:422});await assert.rejects(service.concludeOrder('2',{quantity:'1'}),{status:422});assert.equal(calls.length,4);
 mode='missing';await assert.rejects(service.concludeOrder('2',{}),{status:404});mode='removed';await assert.rejects(service.concludeOrder('2',{}),{status:404});
});

test('Borrar una orden valida IDs grandes, bloquea su jornada y controla historial y órdenes inexistentes',async t=>{
 const scope={},calls=[];let mode='success';
 t.mock.method(repository,'orderDay',async id=>{calls.push({lookup:id});return mode==='missing'?null:'7';});
 t.mock.method(repository,'transaction',async(day,action)=>{assert.equal(day,'7');return action(scope);});
 t.mock.method(repository,'removeOrder',async(s,day,id)=>{
  assert.equal(s,scope);assert.equal(day,'7');calls.push({deleted:id});
  if(mode==='reference')throw Object.assign(new Error('detalle privado'),{number:547});
  return{changed:mode==='success'?1:0,used:mode==='history'?1:0};
 });
 const id='9223372036854775807';assert.equal((await service.removeOrder(id)).id,id);assert.deepEqual(calls,[{lookup:id},{deleted:id}]);
 for(const value of ['0','1 OR 1=1','9223372036854775808'])await assert.rejects(service.removeOrder(value),{status:422});assert.equal(calls.length,2);
 for(const value of ['missing','removed','history','reference']){
  mode=value;await assert.rejects(service.removeOrder('2'),error=>['missing','removed'].includes(value)?error.status===404:error.status===409&&/Activa/.test(error.message)&&!error.message.includes('privado'));
 }
});
