const clock = require('../utils/production-clock');
const { object, date: validDate, integer, failure } = require('../validators/input');
const { big } = require('../validators/daily');
const repository = require('../repositories/shift.repository');
const progress = require('../repositories/progress.repository');
const daily = require('../repositories/daily.repository');
const canManage = actor => ['admin', 'administrativos'].includes(actor?.role);
const denied = () => Object.assign(Error('Solo el Coordinador de área y el Administrador pueden configurar la jornada.'), { status: 403 });
function minute(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw failure('Indica una hora válida.');
  const [hours, minutes] = value.split(':').map(Number); return hours * 60 + minutes;
}
const at = (date, value) => new Date(clock.startOfWork(date) + (value - 420) * 60000);
function validate(value) {
  object(value, ['dayId', 'date', 'breakTime', 'meals', 'cuts', 'version']);
  const breakStart = minute(value.breakTime);
  if (breakStart < 420 || breakStart + 15 > 1140) throw failure('El descanso debe quedar dentro de las 07:00–19:00.');
  if (!Array.isArray(value.meals) || !value.meals.length || value.meals.length > 500) throw failure('Define la comida de cada módulo.');
  const meals = value.meals.map(row => { object(row, ['moduleId', 'time']); const start = minute(row.time); if (start < 420 || start + 30 > 1140 || start < breakStart + 15 && start + 30 > breakStart) throw failure('La comida de 30 minutos debe quedar dentro de la jornada y no coincidir con el descanso común.'); return { moduleId: integer(row.moduleId), time: row.time }; });
  if (new Set(meals.map(row => row.moduleId)).size !== meals.length) throw failure('No repitas un módulo.');
  if (!Array.isArray(value.cuts) || !value.cuts.length || value.cuts.length > 12) throw failure('Define entre 1 y 12 horarios de captura.');
  let previous = 420;
  for (const cut of value.cuts) { const current = minute(cut); if (current < previous + 10 || current > 1140) throw failure('Ordena los bihorarios entre las 07:00 y las 19:00, dejando al menos 10 minutos entre capturas.'); previous = current; }
  if (previous !== 1140) throw failure('El último corte debe ser a las 19:00.');
  return { dayId: big(value.dayId), date: validDate(value.date), version: value.version == null ? null : Number(integer(value.version)), config: { breakTime: value.breakTime, meals, cuts: value.cuts } };
}
function periods(date, config) {
  return config.cuts.map((cut, index) => ({ number: index + 1, opensAt: at(date, minute(cut)).toISOString(), closesAt: at(date, minute(cut) + 10).toISOString(), duration: '675', final: index === config.cuts.length - 1 }));
}
function worked(date, instant, config, moduleId) {
  const meal = config.meals.find(row => row.moduleId === moduleId); if (!meal) return null;
  const end = Math.max(420, Math.min(1140, 420 + (Date.parse(instant) - clock.startOfWork(date)) / 60000));
  const overlap = (start, length) => Math.max(0, Math.min(end, start + length) - start);
  return String(end - 420 - overlap(minute(meal.time), 30) - overlap(minute(config.breakTime), 15));
}
async function settings(input, actor) {
  object(input, ['dayId', 'date']); const dayId = big(input.dayId), date = validDate(input.date);
  const modules = (await progress.modules()).filter(row => row.active), saved = await repository.calendar(dayId, date);
  return { dayId, date, canManage: canManage(actor), modules, version: saved?.version || null, config: saved?.config || { breakTime: '', meals: modules.map(row => ({ moduleId: row.id, time: '' })), cuts: ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00'] }, start: '07:00', end: '19:00', netMinutes: '675' };
}
async function save(input, actor) {
  if (!canManage(actor)) throw denied(); const value = validate(input);
  if (value.date < clock.today(clock.now())) throw failure('No se pueden modificar horarios de días anteriores.');
  return progress.transaction(value.dayId, async scope => {
    const snapshot = await daily.snapshot(value.dayId, scope); if (!snapshot) throw Object.assign(Error('La jornada ya no existe.'), { status: 404 });
    const modules = (await progress.modules(scope)).filter(row => row.active);
    if (modules.length !== value.config.meals.length || modules.some(row => !value.config.meals.some(meal => meal.moduleId === row.id))) throw failure('Define el horario de comida de todos los módulos activos.');
    const saved = await repository.calendar(value.dayId, value.date, scope);
    if ((saved?.version || null) !== value.version) throw Object.assign(Error('Otro usuario cambió el horario. Actualiza antes de guardar.'), { status: 409 });
    const existing = await progress.periods(value.dayId, value.date, scope), proposed = periods(value.date, value.config);
    for (const period of existing.filter(row => Date.parse(row.opensAt) <= clock.now().getTime())) {
      if (proposed[period.number - 1]?.opensAt !== period.opensAt) throw Object.assign(Error('No puedes cambiar ni retirar un bihorario que ya abrió. Conserva sus horas o configura una fecha posterior.'), { status: 409 });
    }
    await repository.saveCalendar(value.dayId, value.date, value.config, actor.id, scope);
    await repository.replacePeriods(value.dayId, value.date, proposed, scope);
    await repository.normalizeLabor(value.dayId, scope);
    return { saved: true, netMinutes: '675' };
  });
}
module.exports = { canManage, minute, at, validate, periods, worked, settings, save };
