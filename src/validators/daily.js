const { object, integer, decimal, date, failure } = require('./input');
const big = (value, label = 'Identificador') => integer(value, label, { max: 9223372036854775807n });
const distinct = (items, getKey, message) => { const seen = new Set(); for (const row of items) { const key = getKey(row); if (seen.has(key)) throw failure(message); seen.add(key); } return items; };
const list = value => { if (!Array.isArray(value)) throw failure('Se requiere una lista válida.'); return value; };
function day(value) {
  object(value, ['name','date','minutes','active']);
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100) throw failure('Indica un nombre de jornada de hasta 100 caracteres.');
  if (value.active != null && typeof value.active !== 'boolean') throw failure('Revisa el estado de la jornada.');
  return { name: value.name.trim(), date: date(value.date), minutes: decimal(value.minutes, 'Minutos netos', { scale: 4, max: '1440' }), active: value.active ?? true };
}
function availability(value) {
  return distinct(list(value).map(row => {
    object(row, ['workerId','minutes','absent']);
    if (typeof row.absent !== 'boolean') throw failure('Revisa el estado de ausencia.');
    const minutes = decimal(row.minutes, 'Minutos disponibles', { scale:4, max:'1440', zero:true });
    if (row.absent && minutes !== '0') throw failure('Una persona ausente debe tener cero minutos disponibles.');
    return { workerId: integer(row.workerId,'Operario'), minutes, absent: row.absent };
  }), row => row.workerId, 'Una persona solo puede tener una disponibilidad por jornada.');
}
function order(value) {
  object(value, ['dayId','styleId','quantity','moduleIds','active','poNumber']);
  if (value.active != null && typeof value.active !== 'boolean') throw failure('Revisa el estado de la orden diaria.');
  let poNumber;
  if (Object.hasOwn(value, 'poNumber')) {
    if (value.poNumber != null && typeof value.poNumber !== 'string') throw failure('Escribe el ID de PO como texto para conservar sus ceros iniciales.');
    poNumber = value.poNumber == null ? null : value.poNumber.trim().normalize('NFC') || null;
    if (poNumber != null && (poNumber.length > 50 || /[\u0000-\u001f\u007f]/.test(poNumber))) throw failure('El ID de PO admite hasta 50 caracteres, sin saltos de línea ni caracteres de control.');
  }
  return { dayId: big(value.dayId,'Jornada'), styleId: integer(value.styleId,'Estilo'), quantity: integer(value.quantity,'Orden diaria'), moduleIds: distinct(list(value.moduleIds).map(id => integer(id,'Línea')), id => id, 'Una línea está repetido.'), active: value.active ?? true, ...(poNumber !== undefined ? { poNumber } : {}) };
}
function assignments(value) {
  object(value, ['operations']);
  const operations = distinct(list(value.operations).map(op => {
    object(op, ['styleOperationId','moduleId','workers']);
    return { styleOperationId: integer(op.styleOperationId), moduleId: op.moduleId == null || op.moduleId === '' ? null : integer(op.moduleId,'Línea'), workers: distinct(list(op.workers).map(row => {
      object(row,['workerId','units','assignedMinutes','active']);
      if(row.active!=null&&typeof row.active!=='boolean')throw failure('Revisa el estado de la asignación.');
      return { workerId: integer(row.workerId,'Operario'), units: row.units == null || row.units === '' ? null : integer(row.units,'Unidades asignadas',{zero:true,max:9223372036854775807n}), assignedMinutes: decimal(row.assignedMinutes,'Minutos asignados',{nullable:true,zero:true,scale:4,max:'1440'}),active:row.active??true };
    }),row=>row.workerId,'Una persona está repetida en la misma operación.') };
  }),op=>op.styleOperationId,'Una operación está repetida.');
  return { operations };
}
function budgets(value) {
  return distinct(list(value).map(row => { object(row,['orderId','moduleId','workerId','minutes']); return { orderId:big(row.orderId,'Orden diaria'),moduleId:integer(row.moduleId,'Línea'),workerId:integer(row.workerId,'Operario'),minutes:decimal(row.minutes,'Minutos de mano de obra considerados',{zero:true,scale:4,max:'1440'}) }; }),row=>[row.orderId,row.moduleId,row.workerId].join(':'),'La distribución de mano de obra está repetida.');
}
function authorizations(value) {
  return distinct(list(value).map(row => { object(row,['workerId','moduleId','authorized']); if(typeof row.authorized!=='boolean')throw failure('La autorización debe ser explícita.');return{workerId:integer(row.workerId,'Operario'),moduleId:integer(row.moduleId,'Línea'),authorized:row.authorized}; }),row=>row.workerId+':'+row.moduleId,'La autorización está repetida.');
}
function analysis(value) {
  object(value,['dayId','orderIds','scenario','support']);
  const result={dayId:big(value.dayId,'Jornada'),orderIds:value.orderIds==null?[]:distinct(list(value.orderIds).map(id=>big(id,'Orden diaria')),id=>id,'Una orden diaria está repetida.').sort(),scenario:null,support:null};
  if(value.scenario!=null){object(value.scenario,['name','absentWorkerIds']);if(typeof value.scenario.name!=='string'||!value.scenario.name.trim()||value.scenario.name.length>120)throw failure('Nombra el escenario extraordinario.');result.scenario={name:value.scenario.name.trim(),absentWorkerIds:distinct(list(value.scenario.absentWorkerIds).map(id=>integer(id,'Operario')),id=>id,'Una ausencia está repetida.').sort()};}
  if(value.support!=null){
    object(value.support,['workerId','moduleId','orderId','operationIds','styleOperationIds']);
    if(value.support.operationIds!=null&&value.support.styleOperationIds!=null)throw failure('Selecciona operaciones del catálogo o pasos del estilo, sin mezclar ambas listas.');
    const steps=value.support.styleOperationIds!=null;
    result.support={workerId:integer(value.support.workerId),moduleId:integer(value.support.moduleId),orderId:value.support.orderId==null?null:big(value.support.orderId,'Orden diaria'),operationIds:steps?null:distinct(list(value.support.operationIds).map(id=>integer(id,'Operación')),id=>id,'La operación de apoyo está repetida.').sort(),styleOperationIds:steps?distinct(list(value.support.styleOperationIds).map(id=>integer(id,'Paso del estilo')),id=>id,'El paso de apoyo está repetido.').sort():null};
  }
  return result;
}
module.exports={big,day,availability,order,assignments,budgets,authorizations,analysis};
