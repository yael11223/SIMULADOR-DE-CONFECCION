const { date: validDate, decimal } = require('../validators/input');
const TIME_ZONE = 'America/Mexico_City';
const local = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const fields = value => Object.fromEntries(local.formatToParts(value).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
function today(value = new Date()) {
  const part = fields(value); return part.year + '-' + part.month + '-' + part.day;
}
function startOfWork(date) {
  validDate(date);
  const [year, month, day] = date.split('-').map(Number), target = Date.UTC(year, month - 1, day, 7);
  let value = target;
  for (let index = 0; index < 3; index++) {
    const part = fields(new Date(value));
    const observed = Date.UTC(Number(part.year), Number(part.month) - 1, Number(part.day), Number(part.hour), Number(part.minute), Number(part.second));
    value += target - observed;
  }
  return value;
}
function periods(date, minutes) {
  const duration = decimal(minutes, 'Minutos de jornada', { scale: 4, max: '1440' });
  const [whole, fraction = ''] = duration.split('.');
  const milliseconds = Number(BigInt(whole + fraction.padEnd(4, '0')) * 6n);
  const start = startOfWork(date), interval = 120 * 60000, offsets = [];
  for (let offset = interval; offset <= milliseconds; offset += interval) offsets.push(offset);
  if (!offsets.length || offsets.at(-1) !== milliseconds) offsets.push(milliseconds);
  return offsets.map((offset, index) => ({
    number: index + 1, opensAt: new Date(start + offset).toISOString(),
    closesAt: new Date(start + offset + 10 * 60000).toISOString(),
    final: offset === milliseconds, duration
  }));
}
function state(period, now = new Date()) {
  const time = now.getTime();
  return time < Date.parse(period.opensAt) ? 'PENDIENTE' : time < Date.parse(period.closesAt) ? 'ABIERTO' : 'CERRADO';
}
module.exports = { TIME_ZONE, today, startOfWork, periods, state, now: () => new Date() };
