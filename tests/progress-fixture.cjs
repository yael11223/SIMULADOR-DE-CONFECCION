const repository = require('../src/repositories/progress.repository');
const daily = require('../src/repositories/daily.repository');
const admin = require('../src/services/admin.service');
const clock = require('../src/utils/production-clock');
const shiftRepository = require('../src/repositories/shift.repository');

function fixture() {
  const { snapshot } = require('./daily-fixtures.cjs').fixture(), records = require('./admin-fixtures.cjs').fixture();
  records.habilidades.push({ OperarioId: 1, OperacionId: 2, EficienciaActual: '100', EsNatural: true, Activa: true });
  const actors = {
    admin: { id: '101', name: 'Administrador de prueba', role: 'admin', active: true },
    office: { id: '102', name: 'Administrativo de prueba', role: 'administrativos', active: true },
    engineer: { id: '103', name: 'Ingeniería de prueba', role: 'ingenieria', active: true },
    leader: { id: '104', name: 'Líder de prueba', role: 'lideres-linea', active: true },
    other: { id: '105', name: 'Otro líder', role: 'lideres-linea', active: true }
  };
  const snapshots = new Map([['1', snapshot]]);
  const state = { periods: [], captures: [], alerts: [], reads: new Set(), mappings: [{ userId: '104', moduleId: '1', assignedAt: '2026-12-09T12:00:00.000Z' }, { userId: '105', moduleId: '2', assignedAt: '2026-12-09T12:00:00.000Z' }] };
  // Existing captures retain the original calendar. New dates use published shifts.
  state.periods = clock.periods('2026-12-09', '680').map((row,index)=>({...row,id:String(index+1),dayId:'1',date:'2026-12-09'}));
  state.calendars = new Map([['1:2026-12-10',{version:1,config:{breakTime:'17:30',meals:[{moduleId:'1',time:'13:00'},{moduleId:'2',time:'14:00'}],cuts:['09:00','11:00','13:00','15:00','17:00','19:00']}}]]);
  state.deadlines = new Map(); state.closures = []; state.dayReports = []; state.reportReads = new Set();
  let time = new Date('2026-12-09T15:00:00.000Z'), tail = Promise.resolve();
  const modules = () => snapshot.areas.map(row => ({ ...row }));
  const methods = {
    transaction(_dayId, action) {
      const task = tail.then(async () => {
        const before = structuredClone(state), previousSnapshots = structuredClone([...snapshots]);
        try { return await action({ memory: true }); }
        catch (error) { Object.assign(state, before); for(const [id,value] of previousSnapshots)Object.assign(snapshots.get(id),value); throw error; }
      }); tail = task.catch(() => {}); return task;
    },
    async lockDay() {},
    async days() { return [...snapshots.values()].filter(value => value.day.active && value.orders.some(row => row.active)).map(value => ({ ...value.day, planningDate: value.day.date })); },
    async modules() { return modules(); },
    async lines() { return snapshot.modules.filter(row => row.active).map(row => ({ id: row.id, name: row.name, active: row.active })); },
    async leaders() { return state.mappings.flatMap(mapping => { const user = Object.values(actors).find(row => row.id === mapping.userId), module = modules().find(row => row.id === mapping.moduleId); return user?.active && user.role === 'lideres-linea' && module?.active ? [{ ...mapping, name: user.name, moduleName: module.name }] : []; }); },
    async user(id) { const user = Object.values(actors).find(row => row.id === id),mapping=state.mappings.find(row=>row.userId===id); return user ? { ...user, moduleId: mapping?.moduleId || null,lineId:mapping?.lineId||null } : null; },
    async saveModule(_scope, userId, moduleId, _actorId,lineId=null) {
      const current = state.mappings.find(row => row.userId === userId);
      if (current?.moduleId === moduleId&&(current?.lineId||null)===lineId) return;
      state.mappings = state.mappings.filter(row => row.userId !== userId);
      if (moduleId) state.mappings.push({ userId, moduleId,lineId, assignedAt: time.toISOString() });
    },
    async periods(dayId, date) { return structuredClone(state.periods.filter(row => row.dayId === dayId && row.date === date)); },
    async createPeriods(_scope, dayId, date, rows) { for (const row of rows) state.periods.push({ ...row, dayId, date, id: String(state.periods.length + 1) }); },
    async captures(dayId, date) { return structuredClone(state.captures.filter(row => state.periods.some(period => period.id === row.periodId && period.dayId === dayId && period.date === date))); },
    async saveCapture(_scope, periodId, value, userId) {
      const index = state.captures.findIndex(row => row.periodId === periodId && row.orderId === value.orderId && row.styleOperationId === value.styleOperationId && row.lineId === value.lineId);
      const current = state.captures[index], period = state.periods.find(row => row.id === periodId);
      if ((current?.version ?? null) !== value.version) throw Object.assign(Error('Conflicto'), { status: 409 });
      const record = { ...value, periodId, periodNumber: period.number, version: String(Number(current?.version || 0) + 1), userId, capturedBy: Object.values(actors).find(row => row.id === userId).name, workersJSON: JSON.stringify(value.workers), updatedAt: time.toISOString() };
      if (index < 0) state.captures.push(record); else state.captures[index] = record;
    },
    async findAlert(_scope, date, userId, opensAt) { return state.alerts.find(row => row.date === date && row.leaderId === userId && row.opensAt === opensAt) || null; },
    async alertCount(_scope, date, userId) { return state.alerts.filter(row => row.date === date && row.leaderId === userId).length; },
    async insertAlert(_scope, value) {
      const period = state.periods.find(row => row.id === value.periodId);
      state.alerts.push({ id: String(state.alerts.length + 1), date: value.date, dayId: period.dayId, leaderId: value.userId, leaderName: Object.values(actors).find(row => row.id === value.userId).name, moduleId: value.moduleId, moduleName: modules().find(row => row.id === value.moduleId).name, periodNumber: period.number, final: period.final, opensAt: period.opensAt, closesAt: period.closesAt, ordinal: value.ordinal, escalated: value.ordinal >= 3, missingJSON: JSON.stringify(value.missing) });
    },
    async alerts(date, actor) { return structuredClone(state.alerts.filter(row => row.date === date && (actor.role !== 'admin' || row.escalated)).map(row => ({ ...row, seen: state.reads.has(row.id + ':' + actor.id) }))); },
    async alertById(id) { return state.alerts.find(row => row.id === id) || null; },
    async readAlert(_scope, id, userId) { state.reads.add(id + ':' + userId); }
  };
  const shiftMethods = {
    async hasCalendar(dayId){return [...state.calendars.keys()].some(key=>key.startsWith(dayId+':'));},
    async calendar(dayId,date){return structuredClone(state.calendars.get(dayId+':'+date)||null);},
    async saveCalendar(dayId,date,config){const key=dayId+':'+date;state.calendars.set(key,{version:(state.calendars.get(key)?.version||0)+1,config:structuredClone(config)});},
    async replacePeriods(dayId,date,periods){const existing=state.periods.filter(row=>row.dayId===dayId&&row.date===date);state.periods=state.periods.filter(row=>row.dayId!==dayId||row.date!==date);for(const row of periods)state.periods.push({...row,dayId,date,id:existing.find(value=>value.number===row.number)?.id||String(state.periods.length+100)});},
    async normalizeLabor(dayId){const data=snapshots.get(dayId);data.day.minutes='675';for(const row of data.availability)if(!row.absent&&Number(row.minutes)>=675)row.minutes='675';},
    async deadlines(dayId){const ids=snapshots.get(dayId)?.orders.map(row=>row.id)||[];return[...state.deadlines].filter(([id])=>ids.includes(id)).map(([orderId,date])=>({orderId,date}));},
    async saveDeadline(orderId,date){state.deadlines.set(orderId,date);},
    async closures(dayId){const ids=snapshots.get(dayId)?.orders.map(row=>row.id)||[];return structuredClone(state.closures.filter(row=>ids.includes(row.orderId)).sort((a,b)=>b.closedAt.localeCompare(a.closedAt)));},
    async closeOrder(orderId,deadline,status,summary,userId,now){state.closures.push({id:String(state.closures.length+1),orderId,deadline,state:status,summary:structuredClone(summary),closedAt:now.toISOString(),closedBy:Object.values(actors).find(row=>row.id===userId)?.name});for(const data of snapshots.values()){const order=data.orders.find(row=>row.id===orderId);if(order)order.active=false;}},
    async dayReport(dayId,date){return state.dayReports.find(row=>row.dayId===dayId&&row.date===date)||null;},
    async saveDayReport(dayId,date,summary){state.dayReports.push({id:String(state.dayReports.length+1),dayId,date,dayName:snapshots.get(dayId).day.name,summary:structuredClone(summary)});},
    async dayReports(date,userId){return structuredClone(state.dayReports.map(row=>({...row,seen:state.reportReads.has(row.id+':'+userId)})).filter(row=>date?row.date===date:!row.seen));},
    async readDayReport(id,userId){state.reportReads.add(id+':'+userId);}
  };
  function install(t) {
    for (const [key, method] of Object.entries(methods)) t.mock.method(repository, key, method);
    for (const [key, method] of Object.entries(shiftMethods)) t.mock.method(shiftRepository, key, method);
    t.mock.method(daily, 'snapshot', async id => snapshots.has(id) ? structuredClone(snapshots.get(id)) : null);
    t.mock.method(daily, 'transaction', methods.transaction);
    t.mock.method(daily, 'orderDay', async id => [...snapshots].find(([,value])=>value.orders.some(row=>row.id===id))?.[0]||null);
    t.mock.method(daily, 'days', async()=>[...snapshots.values()].map(value=>({...value.day})));
    t.mock.method(admin, 'data', async () => structuredClone(records));
    t.mock.method(clock, 'now', () => new Date(time));
  }
  function useTwoLines() {
    snapshot.modules.forEach((line, index) => { line.name = 'Línea ' + (index + 1); line.areaId = null; });
    records.modulos.forEach((line, index) => { line.Nombre = 'Línea ' + (index + 1); line.AreaId = null; });
    snapshot.orders[1].moduleIds = ['2'];
    snapshot.routes.filter(row => row.orderId === snapshot.orders[1].id).forEach(row => { row.moduleId = '2'; });
  }
  return { snapshot, snapshots, records, state, actors, methods, shiftMethods, install, useTwoLines, setTime(value) { time = new Date(value); }, now() { return new Date(time); } };
}
async function capture(f, quantities, number = 1, lineId = '1') {
  const service = require('../src/services/progress.service');
  const input = { dayId: '1', date: '2026-12-09', moduleId: '1', lineId };
  const data = await service.context(input, f.actors.leader);
  return service.save({ ...input, periodId: data.periods.find(row => row.number === number).id, revision: data.revision,
    operations: Object.entries(quantities).map(([key, quantity]) => {
      const [orderId, styleOperationId] = key.split(':');
      return { orderId, styleOperationId, quantity, version: null };
    }) }, f.actors.leader);
}
module.exports = { fixture, capture };
