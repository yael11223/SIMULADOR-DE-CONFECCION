# SIMULADOR-DE-CONFECCION
Sistema web de análisis, simulación y balanceo de líneas de producción en el área de confección, orientado a optimizar la asignación de operarios, evaluar capacidades productivas, reducir tiempos muertos y mejorar el cumplimiento de las metas de producción.

## Entorno inicial del backend SACOP

### Requisitos

- Node.js y npm instalados. Entorno verificado con Node.js v24.18.0 y npm 11.16.0.
- Ejecutar los comandos desde la raíz del repositorio.

### Instalación

```sh
npm install
```

Las dependencias de ejecución son `express` y `dotenv`. `nodemon` es una
dependencia de desarrollo.

Se fija `nodemon` en `3.1.11` para evitar los avisos de su dependencia
`minimatch` detectados durante la instalación.

Si aún no existe `.env`, copiar `.env.example`. En PowerShell:

```powershell
Copy-Item .env.example .env
```

Configurar el puerto en `.env`:

```dotenv
PORT=3000
```

El servidor carga `.env` con `dotenv`. Una variable `PORT` definida en el entorno
tiene prioridad; si no se configura, el puerto predeterminado es `3000`.
Reiniciar el servidor después de cambiar `.env`.

`node_modules/` y `.env` están excluidos de Git. `.env.example` y
`package-lock.json` se conservan en el repositorio para compartir la configuración
y las versiones de dependencias.

### Ejecución

Desarrollo, con reinicio automático al cambiar archivos JavaScript:

```sh
npm run dev
```

Inicio sin nodemon:

```sh
npm start
```

Si PowerShell bloquea `npm.ps1`, utilizar `npm.cmd install`, `npm.cmd run dev`
y `npm.cmd start`, respectivamente.

El servidor queda disponible en `http://localhost:3000` con la configuración de
ejemplo. Para detenerlo, presionar `Ctrl+C` en la terminal.

### Verificación

Con el servidor en ejecución, abrir otra terminal y ejecutar:

```sh
curl.exe -i http://localhost:3000/api/health
```

Si se cambió `PORT`, ajustar el puerto de la URL. La respuesta esperada es
HTTP `200`, con contenido JSON:

```json
{"status":"ok"}
```

Express está configurado para recibir cuerpos JSON mediante `express.json()`.
La única ruta implementada es `GET /api/health`.

### Estructura

```text
src/
├── app.js
├── server.js
├── config/
├── routes/
├── controllers/
├── services/
├── repositories/
├── middlewares/
├── validators/
└── utils/
```

`app.js` configura Express y la ruta de salud. `server.js` carga las variables
de entorno e inicia el servidor. Las carpetas incluyen `.gitkeep` para conservar
la estructura vacía en Git.
