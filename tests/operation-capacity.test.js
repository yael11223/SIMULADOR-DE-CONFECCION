const test=require('node:test'),assert=require('node:assert/strict'),service=require('../src/services/operation-capacity.service'),{R}=require('../src/utils/fraction');
test('El SAM real de deshebrado requiere cuatro puestos al 100% para 1000 prendas en 680 minutos',()=>{
 const value=service.nominal({units:'1000',sam:'2.4637',minutes:'680'});assert.equal(value.required,true);assert.equal(value.metrics.wholeCapacityAt100,'276');assert.equal(value.metrics.minimumPositions,'4');assert.equal(value.metrics.standardMinutes,'2463.7');
});
test('La repetición en paralelo solo se requiere cuando la capacidad al 100% no cubre la meta',()=>{
 assert.equal(service.nominal({units:'1000',sam:'0.6',minutes:'680'}).required,false);assert.equal(service.nominal({units:'1000',sam:'1',minutes:'680'}).metrics.minimumPositions,'2');assert.equal(service.nominal({units:'680',sam:'1',minutes:'680'}).required,false);
 assert.equal(service.nominal({units:'681',sam:'1',minutes:'680'}).required,true);assert.equal(service.nominal({units:'2',sam:'700',minutes:'680'}).status,'UNIDAD_EXCEDE_JORNADA');
});
test('Las posiciones completan unidades enteras y no se inventa capacidad por fracciones de una prenda',()=>{
 const value=service.nominal({units:'3',sam:'2',minutes:'3'});assert.equal(value.metrics.capacityAt100,'1.5');assert.equal(value.metrics.minimumPositions,'3');
});
test('Equilibrar 1000 unidades entre dos personas conserva 1000, no 2000',()=>{
 const value=service.balance({units:'1000',sam:'1',workers:['1','2'].map(workerId=>({workerId,availableMinutes:'680',otherMinutes:'0',efficiency:'100'}))});assert.equal(value.status,'EQUILIBRADA');assert.deepEqual(value.assignments.map(w=>w.units),['500','500']);assert.equal(value.metrics.missingUnits,'0');
});
test('Las eficiencias reales equilibran la carga y conservan el criterio de puestos al 100%',()=>{
 const workers=['95','95','85','95'].map((efficiency,i)=>({workerId:String(i+1),availableMinutes:'680',otherMinutes:'0',efficiency})),value=service.balance({units:'1000',sam:'2.4637',workers});assert.equal(value.status,'EQUILIBRADA');assert.deepEqual(value.assignments.map(w=>w.units),['257','257','229','257']);for(const row of value.assignments){const person=workers.find(w=>w.workerId===row.workerId);assert.ok(R(row.units).mul('2.4637').div(R(person.efficiency).div(100)).compare(680)<=0);}
});
test('El equilibrio considera las otras operaciones y líneas de la misma persona',()=>{
 const workers=[{workerId:'1',availableMinutes:'680',otherMinutes:'300',efficiency:'100'},{workerId:'2',availableMinutes:'680',otherMinutes:'0',efficiency:'100'}],value=service.balance({units:'1000',sam:'1',workers});assert.deepEqual(value.assignments.map(w=>w.units),['350','650']);assert.equal(value.metrics.assignedUnits,'1000');assert.equal(value.metrics.missingUnits,'0');
});
test('Capacidad insuficiente y ausencias conservan el faltante sin duplicar disponibilidad',()=>{
 const value=service.balance({units:'1000',sam:'1',workers:[{workerId:'1',availableMinutes:'680',otherMinutes:'500',efficiency:'100'},{workerId:'2',availableMinutes:'680',otherMinutes:'0',efficiency:'100'},{workerId:'3',availableMinutes:'0',otherMinutes:'0',efficiency:null}]});assert.equal(value.status,'CAPACIDAD_INSUFICIENTE');assert.deepEqual(value.assignments.map(w=>w.units),['180','680','0']);assert.equal(value.metrics.missingUnits,'140');
});
test('Repartos desconocidos y eficiencias faltantes nunca se sustituyen por 100%',()=>{
 for(const worker of [{workerId:'1',availableMinutes:'680',otherMinutes:null,efficiency:'95'},{workerId:'1',availableMinutes:'680',otherMinutes:'0',efficiency:null}]){const value=service.balance({units:'1000',sam:'1',workers:[worker]});assert.equal(value.status,'DATOS_PENDIENTES');assert.deepEqual(value.assignments,[]);}
 const zero=service.balance({units:'1000',sam:'1',workers:[{workerId:'1',availableMinutes:'680',otherMinutes:'0',efficiency:'0'}]});assert.equal(zero.metrics.assignedUnits,'0');assert.equal(zero.metrics.missingUnits,'1000');
});
