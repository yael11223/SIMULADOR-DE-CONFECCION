const test=require('node:test'),assert=require('node:assert/strict');
const{fixture}=require('./progress-fixture.cjs'),service=require('../src/services/progress.service');
test('Un solo módulo Ensamble puede tener un líder para Línea 1 y otro para Línea 2 con estilos diferentes',async t=>{
 const f=fixture();f.install(t);f.useTwoLines();f.snapshot.areas[0].name='Ensamble';
 f.snapshot.operations=f.snapshot.operations.filter(row=>row.id!=='21');f.snapshot.routes=f.snapshot.routes.filter(row=>row.id!=='21');f.snapshot.assignments=f.snapshot.assignments.filter(row=>row.routeId!=='21');
 const exclusive=f.snapshot.operations.find(row=>row.id==='22');exclusive.operationId='3';exclusive.name='Operación exclusiva del estilo B';exclusive.code='OP-3';
 f.snapshot.skills.push({workerId:'1',operationId:'3',efficiency:'100',natural:true,active:true});f.records.operaciones.push({...f.records.operaciones[1],OperacionId:3,Codigo:'OP-3',Nombre:exclusive.name});f.records.habilidades.push({OperarioId:1,OperacionId:3,EficienciaActual:'100',EsNatural:true,Activa:true});
 await service.saveModule(f.actors.leader.id,{moduleId:'1',lineId:'1'},f.actors.admin);await service.saveModule(f.actors.other.id,{moduleId:'1',lineId:'2'},f.actors.admin);
 const first=await service.metadata(f.actors.leader),second=await service.metadata(f.actors.other);assert.deepEqual(first.lines.map(row=>row.id),['1']);assert.deepEqual(second.lines.map(row=>row.id),['2']);
 const input={dayId:'1',date:'2026-12-09',moduleId:'1'};
 const a=await service.context({...input,lineId:'1'},f.actors.leader),b=await service.context({...input,lineId:'2'},f.actors.other);
 assert.ok(a.operations.every(row=>row.orderId==='1'&&row.styleCode==='A'));assert.ok(b.operations.every(row=>row.orderId==='2'&&row.styleCode==='B'));
 assert.equal(a.operations.length,2);assert.deepEqual(b.operations.map(row=>row.name),['Operación exclusiva del estilo B']);
 assert.equal(a.moduleId,b.moduleId);assert.equal(f.snapshot.areas.filter(row=>row.name==='Ensamble').length,1);
 await assert.rejects(service.context({...input,lineId:'2'},f.actors.leader),{status:403});await assert.rejects(service.overview({dayId:'1',lineId:'1'},f.actors.other),{status:403});
 const request={...input,lineId:'1',periodId:a.periods[0].id,revision:a.revision,operations:a.operations.map(row=>({orderId:row.orderId,styleOperationId:row.styleOperationId,quantity:'0',version:null}))};
 await service.save(request,f.actors.leader);f.setTime('2026-12-09T15:10:00.000Z');await service.scanAlerts();
 assert.equal(f.state.alerts.length,1);assert.equal(f.state.alerts[0].leaderId,f.actors.other.id);assert.ok(JSON.parse(f.state.alerts[0].missingJSON).every(row=>row.lineId==='2'&&row.orderId==='2'));
});
test('Cambiar la línea invalida la autorización anterior y las asignaciones sin línea mantienen compatibilidad',async t=>{
 const f=fixture();f.install(t);f.useTwoLines();assert.equal((await service.metadata(f.actors.leader)).lines.length,2);
 await service.saveModule(f.actors.leader.id,{moduleId:'1',lineId:'1'},f.actors.admin);const settings=await service.moduleSettings(f.actors.leader.id);assert.equal(settings.user.lineId,'1');assert.equal(settings.lines.length,2);
 await service.saveModule(f.actors.leader.id,{moduleId:'1'},f.actors.admin);assert.equal((await service.moduleSettings(f.actors.leader.id)).user.lineId,'1');
 await assert.rejects(service.saveModule(f.actors.leader.id,{moduleId:'1',lineId:'999'},f.actors.admin),{status:422});await assert.rejects(service.saveModule(f.actors.leader.id,{moduleId:null,lineId:'2'},f.actors.admin),{status:422});
 await assert.rejects(service.saveModule(f.actors.leader.id,{moduleId:'1',lineId:'2'},f.actors.engineer),{status:403});
 await service.saveModule(f.actors.leader.id,{moduleId:'1',lineId:'2'},f.actors.admin);await assert.rejects(service.context({dayId:'1',date:'2026-12-09',moduleId:'1',lineId:'1'},f.actors.leader),{status:403});
});
