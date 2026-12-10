const service = require('./progress.service');
function start({ interval = 30000 } = {}) {
  let running = null, stopped = false, warned = false;
  function tick() {
    if (stopped || running) return;
    running = Promise.resolve().then(() => service.scanAlerts()).then(() => { warned = false; }).catch(() => {
      if (!warned) console.error('SACOP: no fue posible revisar las alertas de captura. Revisa el servicio de datos.');
      warned = true;
    }).finally(() => { running = null; });
  }
  const timer = setInterval(tick, interval); timer.unref(); tick();
  return async () => { stopped = true; clearInterval(timer); if (running) await running; };
}
module.exports = { start };
