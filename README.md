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
La única ruta de API implementada es `GET /api/health`.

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

## Interfaz visual de SACOP

El frontend utiliza HTML5, CSS3, JavaScript, Bootstrap 5, Bootstrap Icons y
Chart.js. Express sirve la carpeta `public`; no requiere compilación ni un
servidor adicional. Después de `npm install`, iniciar con `npm run dev` y abrir
`http://localhost:3000`. En PowerShell se puede utilizar `npm.cmd run dev`.

### Pantallas disponibles

| Pantalla | Ruta |
| --- | --- |
| Inicio | `/` o `/pages/inicio.html` |
| Desglose de operaciones | `/pages/operaciones.html` |
| Operarios | `/pages/operarios.html` |
| Módulos | `/pages/modulos.html` |
| Órdenes de producción | `/pages/ordenes.html` |
| Horarios y disponibilidad | `/pages/horarios.html` |
| Integración de datos | `/pages/integracion.html` |
| Dashboard general | `/pages/dashboard.html` |
| Diagnóstico por módulo | `/pages/diagnostico.html` |
| Recomendaciones | `/pages/recomendaciones.html` |
| Casos extraordinarios | `/pages/extraordinarios.html` |

El menú se contrae en escritorio y se despliega en dispositivos móviles. Los
buscadores y selectores filtran los ejemplos en el navegador. Los modales
muestran actividades naturales completas, eficiencias, personal y otros detalles
de consulta. El dashboard incluye cuatro gráficas y su tabla de referencia.

### Datos de ejemplo y límites

Todas las vistas identifican los registros como ejemplos visuales. El interruptor
**Mostrar ejemplos** permite revisar estados vacíos; su valor y el estado del
menú se conservan en `sessionStorage` durante la sesión. Los filtros sin
coincidencias también muestran estados vacíos.

Los indicadores, diagnósticos, recomendaciones y comparaciones extraordinarias
son valores estáticos precargados. Los escenarios solo consultan combinaciones
de ejemplo; no se implementan fórmulas productivas ni simulaciones. Las tareas
diarias de las PO son independientes de las tareas estándar de las operaciones.

En Integración se puede seleccionar un archivo y retirar su selección con una
confirmación. Solo se conserva temporalmente su nombre y tamaño en memoria:
no se lee, envía, valida ni procesa su contenido. Las vistas previas y errores
están rotulados como ejemplos independientes del archivo. El botón de integración
permanece deshabilitado.

No se implementan CRUD, API de negocio, persistencia, conexión a SQL Server,
generación de horarios ni reasignación de personal.

### Organización del frontend

```text
public/
├── pages/        # Las 11 pantallas HTML
├── css/          # Estilos comunes y por área de interfaz
├── js/           # Componentes, adaptador de lectura y scripts por pantalla/área
├── components/   # Menú, encabezado y diálogos compartidos
├── images/       # Identidad SACOP y esquema vectorial del proceso
└── assets/vendor/# Bibliotecas y fuentes locales, con sus licencias
scripts/
└── sync-assets.js
tests/
└── frontend.test.js
```

`public/js/demo-data.js` contiene exclusivamente ejemplos.
`public/js/data-provider.js` concentra el acceso de lectura para sustituirlo por
las futuras API. `components.js` reutiliza tablas, tarjetas, indicadores, modales
y mensajes; `app.js` carga el menú y el encabezado compartidos. Los demás scripts
resuelven únicamente navegación, filtrado y presentación.

Las bibliotecas se copian desde `node_modules` mediante `postinstall`. No se
utilizan CDN ni fuentes externas. Para volver a sincronizarlas:

```sh
npm run assets:sync
```

### Pruebas

```sh
npm test
```

Las pruebas utilizan el ejecutor nativo de Node.js y un puerto temporal para
comprobar las 11 pantallas, los enlaces del menú, los recursos locales, la ruta
de salud y el aislamiento de los archivos privados. En PowerShell se puede
utilizar `npm.cmd test`.

Para una revisión manual: recorrer las vistas desde el menú, cambiar filtros,
abrir los detalles de operarios y módulos, desactivar los ejemplos y comprobar
el menú móvil. En Integración, seleccionar un archivo no debe generar ninguna
petición de subida. En Casos extraordinarios, una combinación sin ejemplo debe
mostrar un estado vacío.

La revisión automática HTTP y de sintaxis se completó correctamente. La
inspección visual, las interacciones y la consola en un navegador quedaron
pendientes porque el entorno de Computer Use no pudo conectarse al navegador
ni al servicio nativo. Las comprobaciones HTTP no sustituyen esa revisión.
