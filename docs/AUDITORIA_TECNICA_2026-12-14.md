**Auditoría técnica de SACOP — 14 de diciembre de 2026**

Se revisó la versión 0.2 en la rama `develop-Yael`, con base en `22cd7ea` y los cambios locales del refresco de la interfaz. El alcance comprende código, dependencias, controles de acceso, configuración local de ejecución, metadatos SQL y conteos de integridad.

Las comprobaciones contra la base configurada fueron de solo lectura. Las reproducciones que crean operaciones, asignaciones o reportes utilizaron datos simulados y bloquearon el acceso a SQL real. Los hallazgos se documentan para su corrección; durante esta auditoría se creó este informe y evidencia local.

**Resultado: ocho hallazgos confirmados, dos de prioridad alta y seis de prioridad media.** Los controles de sesión y las comprobaciones de integridad revisadas funcionan, pero hay riesgos de despliegue y rutas que omiten reglas del negocio.

| ID | Prioridad | Hallazgo |
| --- | --- | --- |
| A01 | Alta | La conexión SQL revisada tiene permisos de administrador de la instancia |
| A02 | Alta | El acceso directo por red está preparado para HTTP sin TLS |
| A03 | Media | El catálogo permite activar responsables con habilidad inactiva y sin eficiencia |
| A04 | Media | Los reportes desplegados se cierran al refrescar, aunque sus datos no cambien |
| A05 | Media | Los resúmenes pendientes de una fecha anterior no se recuperan al reiniciar |
| A06 | Media | La configuración local omite validar el certificado de SQL Server |
| A07 | Media | La validación de origen bloquea el despliegue habitual detrás de un proxy HTTPS |
| A08 | Media | Los errores inesperados pierden el diagnóstico y se presentan como indisponibilidad de datos |

La prioridad alta indica un control que debe resolverse antes del uso permanente con información real en red. La prioridad media corresponde a fallos funcionales, integridad o preparación operativa que requieren corrección planificada.

1. **A01 — La cuenta de ejecución tiene privilegios excesivos en SQL Server.**

   La conexión Windows abierta con la configuración local devolvió `IS_SRVROLEMEMBER('sysadmin') = 1`, `IS_MEMBER('db_owner') = 1` y permisos `CONTROL` y `ALTER` sobre la base. La aplicación utiliza esa conexión desde [database.js](../src/config/database.js#L16). Una cuenta con estos privilegios amplía el impacto de un fallo en el backend a la administración de SQL Server.

   Corrección recomendada: ejecutar el backend con una identidad de servicio y permisos mínimos sobre SACOP; utilizar una identidad separada para migraciones y administración. La autenticación integrada puede mantenerse. Este hallazgo describe la conexión local examinada. La separación y los permisos mínimos siguen la [guía de seguridad de bases de datos de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Database_Security_Cheat_Sheet.html#creating-secure-permissions).

2. **A02 — El acceso directo desde la red utiliza HTTP.**

   [server.js](../src/server.js#L15) inicia un servidor HTTP y la configuración local permite escuchar en red con un entorno distinto de producción. [login.js](../public/js/login.js#L58) envía la contraseña en el cuerpo JSON; [auth.controller.js](../src/controllers/auth.controller.js#L4) añade `Secure` a la cookie cuando la solicitud usa HTTPS o se activa producción. En el acceso HTTP directo documentado, el navegador y Node no tienen cifrado TLS de extremo a extremo.

   Corrección recomendada: publicar el sistema mediante HTTPS con un certificado válido y cookies seguras, coordinando el cambio con A07. El cifrado de la conexión a SQL no protege este tramo navegador–backend. [OWASP recomienda proteger toda la sesión con HTTPS](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#transport-layer-security).

3. **A03 — Las reglas para asignar responsables se pueden omitir desde el catálogo genérico.**

   La ruta especializada valida pertenencia a la línea, habilidad activa y eficiencia medida en [structure.service.js](../src/services/structure.service.js#L99). La ruta `POST /api/catalogs/operaciones-linea` pasa por [catalog.service.js](../src/services/catalog.service.js#L6) y valida la estructura de los campos, sin ejecutar esas mismas reglas.

   Reproducción con una habilidad existente, inactiva y con eficiencia nula: la ruta especializada respondió `422`; el catálogo genérico respondió `201`. Las referencias de trabajador, línea y habilidad existían en la simulación, cumpliendo las claves foráneas de [007-line-operation-workers.sql](../scripts/sql/007-line-operation-workers.sql#L5). Esas claves verifican existencia; el estado activo y la eficiencia requieren validación adicional. Los conteos reales revisados dieron cero asignaciones activas en esa condición.

   Corrección recomendada: centralizar las reglas de asignación para todas las rutas de escritura, o restringir la edición genérica de esta relación y canalizarla por el servicio especializado.

4. **A04 — El refresco de los reportes de fin de jornada cierra los desplegables abiertos.**

   [progress.js](../public/js/progress.js#L167) vuelve a consultar los reportes durante la actualización automática. [shift-tools.js](../public/js/shift-tools.js#L130) reemplaza todo su contenido con `innerHTML`, recreando los elementos `details` en estado cerrado.

   Reproducción: abrir un reporte y volver a cargar exactamente los mismos datos produjo `open: true → false` y sustituyó el nodo. Esto interrumpe la lectura y puede reducir la altura de la página, provocando otro salto en esa vista. El arreglo previo de Inicio conserva correctamente la posición en el caso de la gráfica de avance probado; este comportamiento pertenece al desplegable de reportes.

   Corrección recomendada: conservar los nodos cuando el contenido sea idéntico y preservar los reportes y órdenes desplegados cuando haya cambios reales.

5. **A05 — Un reinicio al día siguiente deja sin generar el resumen anterior de las 19:10.**

   [order-lifecycle.service.js](../src/services/order-lifecycle.service.js#L63) procesa únicamente la fecha actual, después de las 19:10. [progress.service.js](../src/services/progress.service.js#L222) también revisa las faltas de captura de la fecha actual. El temporizador de [progress-scheduler.js](../src/services/progress-scheduler.js#L2) no registra un historial de ejecuciones pendientes por fecha.

   Reproducción simulada: omitir la ejecución del 10 de diciembre, reiniciar el 11 por la mañana y ejecutar nuevamente el 11 después de las 19:10 generó solo el reporte del día 11. El del día 10 quedó ausente. La misma limitación temporal impide revisar faltas de captura de una fecha anterior mediante el escaneo actual.

   Corrección recomendada: registrar tareas pendientes por fecha, recuperarlas al iniciar y procesarlas de forma idempotente, conservando la información histórica necesaria para cada resumen.

6. **A06 — SQL cifra la conexión, pero la configuración local omite validar su certificado.**

   Se confirmó `encrypt_option = TRUE`. Al mismo tiempo, la configuración local establece `DB_TRUST_SERVER_CERTIFICATE=true`, utilizado por [database.js](../src/config/database.js#L21). Por tanto, el tráfico está cifrado y la identidad del certificado del servidor se acepta sin su validación normal. El código ya rechaza esta combinación con `NODE_ENV=production`; el entorno examinado no está en ese modo.

   Corrección recomendada: instalar un certificado verificable y configurar `DB_ENCRYPT=true` con `DB_TRUST_SERVER_CERTIFICATE=false` antes del despliegue permanente. [Microsoft explica el efecto de omitir la validación del certificado](https://learn.microsoft.com/en-us/sql/connect/odbc/major-version-differences?view=sql-server-ver17).

7. **A07 — Las escrituras fallan detrás de un proxy HTTPS habitual.**

   [json-write.js](../src/middlewares/json-write.js#L8) compara el origen externo con `req.secure`, una lista local de hosts y `req.socket.localPort`. En un proxy que recibe HTTPS en 443 y reenvía HTTP al puerto interno de Node, esos datos pueden diferir. [app.js](../src/app.js) tampoco configura un proxy de confianza.

   Reproducción aislada: una solicitud con origen `https://localhost` y cabeceras de reenvío devolvió `403: Origen de solicitud no permitido`. Activar únicamente la confianza del proxy de loopback siguió dando `403`, porque el puerto del socket interno no era el puerto externo 443.

   Corrección recomendada: definir el origen público permitido y los proxies concretos de confianza, manteniendo la protección CSRF y la verificación de origen. Validar el flujo completo de login y guardado a través del proxy antes de publicar HTTPS.

8. **A08 — Falta diagnóstico interno de los errores inesperados.**

   [error.js](../src/middlewares/error.js#L7) convierte los errores no clasificados en `503` y un mensaje genérico, sin registrar su causa ni un identificador de solicitud. [database.js](../src/config/database.js#L36) también sustituye el error de conexión por un mensaje genérico. Así, un error de programación puede verse igual que una caída de SQL y resultar difícil de investigar.

   Corrección recomendada: registrar eventos estructurados con fecha, ruta, identificador de solicitud y códigos seguros; diferenciar errores internos de indisponibilidad real. Conservar respuestas controladas al usuario y aplicar redacción de credenciales, cookies y datos personales en los registros. Esto corresponde a los [eventos de diagnóstico recomendados por OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#which-events-to-log).

**Comprobaciones que pasaron**

| Comprobación | Resultado |
| --- | --- |
| Suite automatizada | 90 pruebas aprobadas; cero fallos |
| `npm audit --json` | Cero vulnerabilidades conocidas reportadas en el árbol auditado |
| API sin sesión | `401` |
| Líder consultando administración fuera de su alcance | `403` |
| Escritura autenticada sin CSRF | `403` |
| Contraseñas | Derivación `scrypt`, sal aleatoria y comparación segura en el código revisado |
| Variables privadas en Git | `.env` excluido; el archivo versionado de referencia es `.env.example` |
| Conexión SQL | Conectada y cifrada |
| Fecha de última modificación | Presente en las 44 tablas revisadas, con 44 triggers de actualización habilitados |
| Responsables activos sin habilidad activa y eficiencia positiva | 0 |
| Responsables activos sin pertenencia activa a su línea | 0 |
| Órdenes activas sin línea | 0 |
| Operaciones sin SAM válido en las órdenes activas revisadas | 0 |
| Claves foráneas deshabilitadas o sin confianza | 0 |

Estos conteos corresponden al momento de la revisión y a las condiciones concretas de cada consulta. Las pruebas aprobadas y el resultado de dependencias no sustituyen las reproducciones de los hallazgos anteriores.

**Puntos que requieren verificación adicional**

- **Respaldos:** `msdb` registra dos respaldos para la base consultada; el más reciente es del **7 de diciembre de 2026**. Conviene comprobar la política vigente y realizar una restauración de prueba en un destino separado. Los respaldos externos, de otra réplica o de infraestructura requieren revisión con TI.
- **Matriz de permisos para crear operaciones:** el Coordinador obtiene `403` en la creación completa con personal y `201` en la creación básica por catálogo. La interfaz de Operaciones conserva un formulario básico para ese perfil. Esta diferencia necesita una política explícita por acción; no se contabilizó como escalación de privilegios confirmada.
- **Cobertura y validación de fórmulas:** la medición del backend cargado por la suite reportó 51,33 % de líneas y 57,55 % de funciones. El motor diario alcanzó 100 % de líneas; el motor de producción anterior tuvo 0 % de funciones ejecutadas. Se recomienda cubrir los flujos vigentes y los endpoints anteriores que sigan publicados, además de automatizar integraciones SQL. La eficiencia global estimada conserva su condición de pendiente de validación por Ingeniería.
- **Trazabilidad:** las fechas de última modificación ayudan a detectar cuándo cambió un registro. Una bitácora de cambios de SAM, módulos y habilidades, con responsable y valores anteriores, ampliaría la capacidad de investigar modificaciones.

**Orden recomendado de trabajo**

Preparar una cuenta SQL de servicio con privilegios mínimos y un respaldo restaurable; corregir la validación compartida de responsables; conservar los reportes abiertos durante el refresco; implementar recuperación de resúmenes pendientes; completar HTTPS junto con la adaptación del proxy y la validación del certificado SQL; añadir diagnóstico y ampliar las pruebas de estos casos.

La revisión del despliegue externo, firewall, router, certificados publicados y funcionamiento desde otros equipos requiere verificar esa infraestructura. La auditoría realizada proporciona evidencia local de código, API simulada y consultas SQL de solo lectura.

**Evidencia local**

Los siguientes archivos están en `.local-backups/`, excluidos de Git:

- `auditoria-npm-2026-12-14.json`: resultado del análisis de dependencias.
- `auditoria-cobertura-2026-12-14.txt`: ejecución de las 90 pruebas y cobertura.
- `auditoria-sql-2026-12-14.json`: permisos, cifrado, respaldos y conteos de integridad.
- `auditoria-api-2026-12-14.json`: respuestas comparadas de rutas y prueba de proxy.
- `auditoria-recuperacion-2026-12-14.json`: reproducción de la falta de recuperación del resumen anterior.
- `auditoria-reportes-2026-12-14.json`: reproducción del cierre del reporte al actualizar.

Las reproducciones tienen sus scripts `.cjs` junto a los resultados. Los datos de creación y asignación utilizados en ellas son simulados.
