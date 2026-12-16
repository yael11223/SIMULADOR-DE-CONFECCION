const { fixture } = require('./external-preparations.fixture.cjs');
const repository = require('../src/repositories/daily.repository');
function orders(t) {
  const f = fixture(t); let sequence = 2n;
  t.mock.method(require('../src/repositories/production.repository'), 'snapshot', async id => ({ style: f.snapshot.styles.find(style => style.id === id) }));
  t.mock.method(repository, 'saveOrder', async (_scope, value, id) => {
    const row = id ? f.snapshot.orders.find(row => row.id === id) : { id: String(Math.max(...f.snapshot.orders.map(row => Number(row.id))) + 1) };
    Object.assign(row, structuredClone(value)); if (!id || value.newSequence) row.sequence = String(++sequence);
    if (!id) f.snapshot.orders.push(row); return { id: row.id };
  });
  return f;
}

module.exports={orders};
