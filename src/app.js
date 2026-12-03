const express = require('express');
const path = require('node:path');

const app = express();

app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

const publicDirectory = path.join(__dirname, '..', 'public');

app.use(express.static(publicDirectory));
app.get('/', (_req, res) => {
  res.sendFile(path.join(publicDirectory, 'pages', 'inicio.html'));
});

module.exports = app;
