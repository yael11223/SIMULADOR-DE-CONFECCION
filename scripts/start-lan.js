// Explicit presentation mode; the normal .env HOST remains unchanged.
process.env.HOST='0.0.0.0';
require('../src/server');
