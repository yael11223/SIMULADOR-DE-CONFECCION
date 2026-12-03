const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const app = require('../src/app');

test('Express sirve la interfaz SACOP y conserva aislados los archivos privados', async t => {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const resources = new Set();
  const pages = ['inicio', 'operaciones', 'operarios', 'modulos', 'ordenes', 'horarios', 'integracion', 'dashboard', 'diagnostico', 'recomendaciones', 'extraordinarios'];

  await t.test('La ruta de salud sigue respondiendo JSON con HTTP 200', async () => {
    const response = await fetch(base + '/api/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  });

  await t.test('La raíz abre Inicio', async () => {
    const response = await fetch(base + '/');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /data-page="inicio"/);
  });

  for (const page of pages) {
    await t.test('Pantalla accesible y con recursos separados: ' + page, async () => {
      const response = await fetch(base + '/pages/' + page + '.html');
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html/);
      const html = await response.text();
      assert.match(html, /<html lang="es">/);
      assert.match(html, /Vista de demostración/);
      assert.equal((html.match(/<h1\b/g) || []).length, 1);
      assert.doesNotMatch(html.replace(/<[^>]+>/g, ''), /[A-Za-z]\?[A-Za-z]/, 'Texto español sin caracteres dañados');
      assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)/);
      assert.doesNotMatch(html, /<style\b/);
      for (const match of html.matchAll(/(?:src|href)="(\/[^"#]+)"/g)) resources.add(match[1]);
    });
  }

  await t.test('El menú compartido enlaza las 11 pantallas', async () => {
    const response = await fetch(base + '/components/sidebar.html');
    assert.equal(response.status, 200);
    const html = await response.text();
    const links = new Set([...html.matchAll(/href="(\/pages\/[^"#]+\.html)"/g)].map(match => match[1]));
    assert.equal(links.size, 11);
    for (const page of pages) assert.ok(links.has('/pages/' + page + '.html'));
  });

  await t.test('Todos los recursos referenciados, componentes y fuentes se sirven localmente', async () => {
    ['/components/header.html', '/components/dialogs.html', '/assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2', '/assets/vendor/bootstrap-icons/fonts/bootstrap-icons.woff'].forEach(resource => resources.add(resource));
    for (const resource of resources) {
      const response = await fetch(base + resource);
      assert.equal(response.status, 200, resource);
      await response.arrayBuffer();
    }
  });

  for (const resource of ['/.env', '/package.json', '/node_modules/express/package.json']) {
    await t.test('Archivo privado no expuesto: ' + resource, async () => {
      const response = await fetch(base + resource);
      assert.equal(response.status, 404);
    });
  }
});
