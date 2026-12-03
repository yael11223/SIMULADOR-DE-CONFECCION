const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const files = [
  ['bootstrap/dist/css/bootstrap.min.css', 'bootstrap/bootstrap.min.css'],
  ['bootstrap/dist/js/bootstrap.bundle.min.js', 'bootstrap/bootstrap.bundle.min.js'],
  ['bootstrap/LICENSE', 'bootstrap/LICENSE'],
  ['bootstrap-icons/font/bootstrap-icons.min.css', 'bootstrap-icons/bootstrap-icons.min.css'],
  ['bootstrap-icons/font/fonts/bootstrap-icons.woff2', 'bootstrap-icons/fonts/bootstrap-icons.woff2'],
  ['bootstrap-icons/font/fonts/bootstrap-icons.woff', 'bootstrap-icons/fonts/bootstrap-icons.woff'],
  ['bootstrap-icons/LICENSE', 'bootstrap-icons/LICENSE'],
  ['chart.js/dist/chart.umd.min.js', 'chartjs/chart.umd.min.js'],
  ['chart.js/LICENSE.md', 'chartjs/LICENSE.md'],
];

for (const [source, destination] of files) {
  const sourcePath = path.join(root, 'node_modules', source);
  const targetPath = path.join(root, 'public', 'assets', 'vendor', destination);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (/\.(css|js)$/.test(source)) {
    const content = fs.readFileSync(sourcePath, 'utf8')
      .replace(/\/\*[#@]\s*sourceMappingURL=[\s\S]*?\*\//g, '')
      .replace(/\/\/[#@]\s*sourceMappingURL=.*$/gm, '');
    fs.writeFileSync(targetPath, content.trimEnd() + '\n');
  } else {
    fs.copyFileSync(sourcePath, targetPath);
  }
}

console.log('Recursos locales de Bootstrap, Bootstrap Icons y Chart.js sincronizados.');
