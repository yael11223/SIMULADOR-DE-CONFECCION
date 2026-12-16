# Depuración de SACOP — 16 de diciembre de 2026

Se revisaron el código local, las referencias entre módulos y páginas, las
dependencias declaradas y los metadatos de la base configurada `SACOP`.
El trabajo se realizó en `develop-Yael`, sobre los cambios locales existentes.

## Código retirado

| Archivo | Evidencia para retirarlo |
| --- | --- |
| `public/index.html` | Express redirige `/` e `/index.html` al login antes de servir archivos estáticos. |
| `public/dashboard.html` | Express redirige esta dirección a `/ordenes.html`; la pantalla anterior ya no se servía. |
| `public/cargas-operarios.html` | Su dirección ya redirige a Órdenes. La gráfica vigente se monta dentro de esa pantalla. |
| `public/js/home.js` | Solo lo cargaban las páginas anteriores de Inicio y Dashboard. |
| `public/js/styles.js` | No tenía referencias desde páginas, módulos ni pruebas. La administración vigente de estilos se carga con `admin.js`. |
| `src/services/production-engine.js` | El cálculo anterior solo se invocaba desde un controlador que ninguna ruta utilizaba. `POST /api/analyses` ya devolvía `409` y orientaba al análisis por jornada. |

Los seis archivos sumaban 31 936 bytes. También se retiraron el controlador,
servicio, validación y funciones de persistencia exclusivos de aquel cálculo,
así como el inicio automático de la antigua página independiente de gráficas.
El componente `worker-loads.js` sigue montándose desde Órdenes.

Las redirecciones de las direcciones antiguas se mantienen, incluidos los
parámetros válidos de jornada y orden. Las consultas de estilos, detalles,
análisis históricos e historial por estilo conservan sus rutas y respuestas.
El motor vigente `daily-engine.js` y sus fórmulas se conservaron.

## Base de datos

| Comprobación real | Resultado |
| --- | --- |
| Tablas revisadas | 45 |
| Relaciones de clave foránea | 90; todas habilitadas y confiables |
| `DBCC CHECKCONSTRAINTS` | 0 violaciones antes y después de la limpieza |
| Tablas con `FechaUltimaModificacion` | 45 de 45 |
| Índices con exactamente la misma definición | 0 detectados |
| Tablas vacías | 23; conservadas según su función y compatibilidad de esquema |
| Varias PO activas en una misma línea | 0 casos detectados |
| Sesiones caducadas eliminadas | 2 |

La única modificación de registros fue la eliminación de sesiones con fecha
de expiración cumplida o al menos 30 minutos de inactividad, utilizando el
mismo criterio que ya aplica el login. Se volvió a evaluar ese criterio al
ejecutar la limpieza. No había sesiones vigentes entre las eliminadas.

Los conteos anteriores y posteriores cambiaron únicamente en
`dbo.SesionUsuario`, de 2 a 0. Se conservaron las 45 tablas, las definiciones de
índices, relaciones, rutinas y disparadores, y los conteos de las demás tablas.

Una tabla vacía no basta para clasificarla como sobrante. Por ejemplo:

- `AsignacionOperacion` y `ResultadoOperario` todavía se consultan al validar
  la eliminación de habilidades y operarios para proteger sus referencias.
- `AnalisisProduccion` y `TareaProduccion` mantienen las consultas históricas.
- Las tablas de resultados anteriores forman parte del esquema de
  compatibilidad y de las migraciones; su retiro exige modificar ese contrato.
- Los análisis diarios, distribuciones, apoyos, alertas y resúmenes tienen
  tablas que se llenan al utilizar sus funciones correspondientes.
- `sysdiagrams` y sus ocho rutinas auxiliares pertenecen a la herramienta de
  diagramas de SQL Server; no son procedimientos del cálculo de SACOP.

Las tablas e índices reservaban aproximadamente 4,66 MiB durante la revisión.
Esta cifra corresponde a sus páginas reservadas, no al tamaño de los archivos
MDF/LDF. La revisión no encontró volumen de datos que justificara vaciar
catálogos o históricos.

## Dependencias y funciones conservadas

Las ocho dependencias declaradas tienen un uso identificado: Express, dotenv,
mssql, Bootstrap, Bootstrap Icons, nodemon, jsdom y el controlador opcional
msnodesqlv8 para autenticación integrada en Windows.

`produccion.html` no tiene un enlace desde la navegación principal, pero es
una página autenticada que aún permite consultar informes y escenarios del
análisis diario. Se conservó como función existente. Las migraciones SQL se
mantienen para preparar instalaciones y conservar compatibilidad.

## Verificación y recuperación

- `npm test`: **227 pruebas aprobadas, cero fallos**.
- Las pruebas nuevas verifican las redirecciones, el rechazo del contrato de
  cálculo retirado, sesión/CSRF y la consulta de estilos e históricos.
- Las consultas reales de estilos, detalle e historial pasaron después de la
  limpieza. La consulta de un análisis histórico inexistente devolvió ausencia
  de registro correctamente.
- `git diff --check` no encontró errores de espacios.

Antes de editar se copiaron los 12 archivos afectados a
`.local-backups/cleanup-2026-12-16/before/`. El manifiesto local incluye su
SHA-256. En esa carpeta también quedaron los metadatos SQL anteriores y
posteriores, el resultado de la limpieza de sesiones y la comparación de
preservación. Estos respaldos locales están excluidos de Git.

No se crearon ramas, commits ni se realizó push.
