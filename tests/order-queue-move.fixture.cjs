const { queueFixture } = require('./queued-workload.fixture.cjs');
const queue = require('../src/services/order-queue.service');
function moveFixture(t) {
  const f = queueFixture(t);
  for (const id of ['4', '5', '6', '7']) f.snapshot.orders.push({ id, poNumber: 'TEST-' + id.padStart(4, '0'), styleId: Number(id) % 2 ? '1' : '2', quantity: '100', moduleIds: [Number(id) % 2 ? '1' : '2'], active: false, waiting: true, sequence: id });
  const request = async (lineId = '1', position = 1, extra = {}) => ({ lineId, position, revision: (await queue.schedule())[0].revision, ...extra });
  const waiting = async lineId => (await queue.schedule()).filter(row => row.waiting && row.moduleId === lineId).sort((a, b) => a.position - b.position).map(row => row.orderId);
  return { ...f, request, waiting };
}
module.exports = { moveFixture };
