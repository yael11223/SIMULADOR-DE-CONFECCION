# SACOP — Entorno de Node.js

Base del backend con Node.js y Express.

## Requisitos e instalación

- Node.js 24 o superior.
- npm.

Desde la carpeta del proyecto:

```sh
npm install
```

Si todavía no existe `.env`, crearlo a partir de `.env.example`.

| Variable | Valor inicial | Uso |
| --- | --- | --- |
| `PORT` | `3000` | Puerto del servidor HTTP. |
| `HOST` | `127.0.0.1` | Dirección de escucha para desarrollo local. |

`.env` y `node_modules` están excluidos mediante `.gitignore`.

## Ejecución

Desarrollo, con reinicio automático al cambiar el código:

```sh
npm run dev
```

Ejecución normal:

```sh
npm start
```

Detener con `Ctrl+C`. Reiniciar el servidor después de modificar `.env`.

## Comprobación

Abrir <http://localhost:3000/api/health> o ejecutar en PowerShell:

```powershell
Invoke-RestMethod -Uri http://localhost:3000/api/health
```

Respuesta HTTP 200:

```json
{"status":"ok"}
```

Express está preparado para recibir cuerpos de solicitud en formato JSON.

## Estructura

```text
src/
  app.js
  server.js
  config/
  routes/
    health.routes.js
  controllers/
    health.controller.js
  services/
  repositories/
  middlewares/
  validators/
  utils/
```

Dependencias: `express`, `dotenv` y `nodemon` para desarrollo.
