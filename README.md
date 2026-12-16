# SACOP — Órdenes diarias y cargas acumuladas

SACOP utiliza Node.js, Express, SQL Server, Bootstrap y Bootstrap Icons para administrar
la información de confección y analizar conjuntamente
las órdenes activas de una jornada. La disponibilidad pertenece a cada persona:
no se reinicia al consultar otro estilo, orden o línea.

La interfaz usa **Módulos** para clasificar las operaciones (Preparación delantero,
Preparación trasero y Ensamble) y **Líneas** para los grupos que las ejecutan
(Línea 1 y Línea 2). Los nombres anteriores eran Áreas y Módulos, respectivamente.
Para mantener la compatibilidad, se conservan las rutas de la API y los campos
internos: AreaId identifica el módulo y ModuloId identifica la línea.

En **Estilos**, el campo opcional **Marca** permite registrar hasta 100 caracteres.
Está disponible al crear y editar estilos, en el listado, la búsqueda y el detalle
del estilo. Los estilos anteriores quedan sin marca hasta que se capture su valor.
La migración `018-style-brand.sql` añade `Estilo.Marca` conservando los registros
y las operaciones relacionadas.

Las operaciones incluyen la casilla **SAM por confirmar** al crearlas y editarlas,
tanto desde Operaciones como desde un estilo. Conserva el SAM provisional y permite
seguir calculando con él. La etiqueta se muestra en el catálogo, las rutas de
estilo, las órdenes y las gráficas del operario; las estimaciones que lo utilizan
se identifican como **provisionales**. En Operaciones, el filtro de SAM distingue
**por confirmar**, **sin SAM** y **confirmados**. Después de revisar el valor,
desmarca la casilla para confirmar su estado.

Un SAM vacío mantiene los cálculos que lo requieren pendientes; la casilla no
completa datos ni admite SAM de cero o negativos. La migración
`019-operation-sam-confirmation.sql` añade `Operacion.SAMPorConfirmar` conservando
los valores existentes. Las confirmaciones desde la edición con personal validan
el valor y su estado juntos para detectar cambios concurrentes. Los análisis
guardados conservan la indicación provisional de los datos utilizados en su momento.

## Instalación y ejecución

Los buscadores permiten combinar palabras en cualquier orden, omitir acentos y
usar espacios o guiones entre términos. También toleran un error de escritura en
palabras de al menos cinco letras (incluido intercambiar dos letras contiguas).
Por ejemplo, `trasera bolsa` encuentra `BOLSA TRASERA` y `costdos` encuentra
`COSTADOS`. Todas las palabras deben coincidir; los códigos y números no reciben
correcciones aproximadas. Se conservan los filtros de estado, módulo y línea,
las selecciones pendientes y el acceso permitido a cada usuario.

Requisitos: Node.js 24 o superior, npm y Microsoft SQL Server. La autenticación
de Windows requiere el paquete opcional msnodesqlv8 y ODBC Driver 18 for SQL Server.

```sh
npm install
```

Si no existe, crear .env a partir de .env.example y configurar una conexión real.
Conservar las credenciales existentes. .env y node_modules están excluidos de Git.

| Variable | Uso |
| --- | --- |
| PORT | Puerto HTTP; 3000 inicialmente. |
| HOST | Dirección HTTP; 127.0.0.1 para desarrollo local. |
| NODE_ENV | development o production. |
| DB_AUTHENTICATION | sql o windows. |
| DB_SERVER | Servidor o instancia SQL Server real. |
| DB_PORT | Puerto TCP; 1433 por defecto. Una instancia nombrada o lpc: utiliza su transporte configurado. |
| DB_DATABASE | SACOP. |
| DB_USER, DB_PASSWORD | Credenciales reales en modo sql; no se requieren en modo windows. |
| DB_ENCRYPT | Cifrado configurable, true por defecto. |
| DB_TRUST_SERVER_CERTIFICATE | false por defecto; confiar en un certificado local solo corresponde a desarrollo. |
| DB_ODBC_DRIVER | ODBC Driver 18 for SQL Server por defecto. |

En esta computadora se comprobó la instancia MSSQLSERVEREXP mediante la sesión
de Windows y el transporte local lpc:. No se inventan usuarios ni contraseñas.
En producción el backend exige cifrado y validación de certificados.

```sh
npm run db:migrate
npm run dev
```

Abrir <http://localhost:3000/>. También está disponible `npm start`.
Detener con Ctrl+C cierra el servidor y el pool. Reiniciar después de cambiar .env.
Bootstrap y [Bootstrap Icons](https://icons.getbootstrap.com/) se sirven desde sus
paquetes instalados, sin depender de una CDN. Esta ampliación incorpora
bootstrap-icons 1.13.2 y conserva las gráficas SVG existentes.

## Presentar desde un celular en la misma red

Conectar la computadora y el celular a la misma Wi-Fi. También funciona si la
computadora se conecta a la zona Wi-Fi compartida por el celular.

Desde la carpeta del proyecto, detener la instancia anterior y ejecutar:

```sh
npm run start:lan
```

Para desarrollar con reinicio automático y acceso desde la red:

```sh
npm run dev:lan
```

Ambos comandos escuchan en 0.0.0.0 y muestran en la consola las direcciones
**Red local**, con el nombre de cada interfaz. En el celular, abrir en su navegador
la dirección de **Wi-Fi**, incluyendo http:// y el puerto configurado. Esa dirección
es la IP de la computadora; localhost sigue siendo el acceso desde la propia PC.
Mantener la computadora encendida y el servidor en ejecución durante la presentación.

Para conservar el acceso por red también al iniciar con `npm start` o `npm run dev`,
configurar `HOST=0.0.0.0` en el archivo local `.env`. Con `HOST=127.0.0.1` esos comandos
solo permiten entrar desde la propia computadora. Si se comparte la zona móvil
desde Windows, utilizar la IP de su adaptador Wi-Fi Direct para los dispositivos
conectados a esa zona.

El modo LAN conserva .env y las credenciales existentes. La conexión a SQL Server
continúa en la computadora; el celular utiliza la misma aplicación y los mismos datos.
La API acepta las solicitudes del mismo origen en las direcciones locales de la PC,
manteniendo el bloqueo de sitios externos y puertos distintos. Al cambiar de red,
volver a ejecutar el comando para consultar la dirección vigente en la consola.

Si Windows bloquea el acceso, permitir Node.js en la red utilizada. Para crear una
regla limitada a la subred local, ejecutar una vez en PowerShell como administrador
(ajustar 3000 si PORT es diferente):

```powershell
New-NetFirewallRule -Name 'SACOP-LAN-3000' -DisplayName 'SACOP - red local (3000)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -RemoteAddress LocalSubnet -Profile Private,Public -Program (Get-Command node.exe).Source
```

Una Wi-Fi de invitados puede impedir la comunicación entre sus dispositivos. En
ese caso, utilizar una red que permita esa comunicación o la zona Wi-Fi del celular.
Estos comandos preparan el acceso en la misma red; el acceso desde redes externas
requiere una publicación con autenticación y HTTPS.

## Usuarios e inicio de sesión · versión 0.2

La dirección principal (`/` o `/index.html`) muestra primero el selector de perfiles.
También está disponible en `/login.html`, por ejemplo
`http://localhost:3000/login.html`. Cada perfil tiene su propia pantalla:

| Perfil | Pantalla |
| --- | --- |
| Administrador | `/login/admin` |
| Coordinador de área | `/login/administrativos` |
| Ingeniería | `/login/ingenieria` |
| Líderes de línea | `/login/lideres-linea` |

El servidor valida usuario, contraseña y rol. Una cuenta de Ingeniería no puede
iniciar sesión desde el login de Administrador, aunque la contraseña sea correcta.
**Cambiar perfil** vuelve al selector. Las pantallas se adaptan a computadora y celular.

### Primera cuenta de administrador

1. Configurar la conexión existente a SQL Server y ejecutar `npm run db:migrate`.
   La migración `008-user-access.sql` añade `UsuarioSistema` y `SesionUsuario`,
   sin cuentas predeterminadas ni cambios en los registros de producción.
2. Iniciar el servidor y abrir **http://localhost:3000/login/admin** desde la
   computadora donde se ejecuta SACOP. Usar el puerto configurado si es distinto.
3. Cuando todavía no existen cuentas, aparece **Primera configuración**. Escribir
   el nombre de la persona, su usuario y una contraseña de 8 a 128 caracteres,
   y confirmarla. Se puede utilizar una frase. La pantalla marca en tiempo real
   qué requisitos se cumplen y habilita la creación cuando la contraseña es válida
   y coincide con su confirmación. La contraseña no se solicita por chat.
4. Pulsar **Crear cuenta de administrador**. La cuenta queda autenticada y se
   abre **Usuarios y accesos**. Esta configuración se deshabilita al existir una cuenta.

La creación inicial está limitada a conexiones locales de la computadora y se
serializa en SQL para impedir dos administradores iniciales por solicitudes simultáneas.
Para el acceso posterior desde celular, utilizar la dirección de red y el login de
Administrador con la misma cuenta. Cada dirección mantiene su propia cookie de sesión.

### Funciones del administrador

El administrador conserva las funciones existentes del sistema. En **Usuarios y
accesos** (`/usuarios.html`) puede consultar cuentas, buscar por nombre o usuario,
filtrar por rol y crear usuarios con nombre de persona, usuario, contraseña y rol.
El nombre de usuario es único y no distingue mayúsculas. Se ofrecen los cuatro
perfiles de la tabla anterior. Las contraseñas no aparecen en la lista ni en las API.
El registro de usuarios está reservado al administrador, tanto en la pantalla como
en las peticiones directas al servidor. La columna **Conexión** muestra **En línea**
o **Sin conexión**, con la última actividad de una sesión válida. Se puede filtrar
por conexión y actualizar manualmente. La lista se consulta cada 30 segundos;
las páginas abiertas confirman su sesión cada minuto mientras están visibles.
Una cuenta deja de figurar en línea tras dos minutos sin solicitudes válidas,
al cerrar sesión o al desactivarse. No se exponen tokens ni contraseñas.

Cada cuenta incluye **Editar**, **Contraseña** y **Activar / Desactivar**:

- **Editar** cambia el nombre, el usuario de acceso y el rol. Cambiar el usuario
  o el rol cierra todas las sesiones de la cuenta; cambiar solo el nombre las conserva.
- **Contraseña** establece una nueva clave de 8 a 128 caracteres, con confirmación
  y requisitos visibles. No permite consultar la anterior. Al guardarla se revocan
  todas las sesiones y la persona debe ingresar con la nueva contraseña.
- **Desactivar** suspende el acceso inmediatamente y cierra sus sesiones.
  **Activar** permite iniciar sesión de nuevo, sin recuperar sesiones anteriores.
  Ambas acciones conservan las asignaciones y el historial de producción.
- El filtro **Activas y desactivadas** muestra las cuentas registradas. **Cuentas
  eliminadas** permite consultar las retiradas del sistema.

Estas funciones están reservadas al Administrador y requieren CSRF también en las
API: `PUT /api/auth/users/:id`, `PUT /api/auth/users/:id/password` y
`PATCH /api/auth/users/:id/status`. No se puede desactivar ni cambiar el rol de
la propia cuenta, ni dejar el sistema sin un administrador activo. Las operaciones
se serializan con la eliminación de usuarios y vuelven a comprobar los permisos
del administrador dentro de la transacción. Si cambia sus propias credenciales,
el administrador vuelve al login.

Una reactivación de líder conserva sus módulos y líneas, y retoma la responsabilidad
de captura desde ese momento, sin generar faltas por cortes cerrados mientras
estuvo desactivado. Los cambios de cuenta aprovechan las tablas existentes y sus
fechas de última modificación; no requieren una nueva migración ni modifican
contraseñas existentes hasta que el administrador confirme una nueva.

Cada cuenta incluye **Eliminar**. La confirmación muestra la persona, el usuario
y su rol. Al confirmar, la cuenta desaparece de la lista, se revocan todas sus
sesiones y se retira su módulo a cargo, si lo tenía. Se conserva su identidad en
SQL para mantener las capturas, alertas y demás historial de producción; el usuario
de acceso permanece reservado. No se puede eliminar la propia cuenta ni dejar
el sistema sin un administrador activo. Estas reglas se comprueban también en
el servidor y se aplican en una transacción ante solicitudes simultáneas.

Si al registrar un usuario aparece que su nombre ya existe pero no está en la
lista habitual, revisa **Cuentas eliminadas**. La cuenta retirada conserva su
identidad y su nombre de acceso para mantener el historial. El mensaje de registro
identifica este caso, y distingue también una cuenta que solo está desactivada.
El Administrador puede pulsar **Restaurar cuenta** y confirmar: se conserva la
misma identidad, rol, contraseña e historial, y vuelve **desactivada y sin
sesiones**. Antes de permitirle entrar, se pueden revisar sus datos y cambiar la
contraseña. La activación sigue siendo una acción separada y explícita.

`GET /api/auth/users?includeDeleted=true` y
`POST /api/auth/users/:id/restore` están reservados al Administrador; restaurar
requiere JSON vacío y CSRF. La transacción vuelve a comprobar que el administrador
sigue activo. Restaurar no crea una cuenta nueva, no inicia sesión y no recupera
asignaciones de líder retiradas durante la eliminación. No requiere migraciones.
Al crear o restaurar una cuenta, la lista ajusta sus filtros para mostrarla.

La migración `011-user-removal.sql`, incluida en `npm run db:migrate`, añade la
marca `EliminadoEnUTC` sin eliminar cuentas ni modificar sus accesos existentes.
`DELETE /api/auth/users/:id` requiere sesión de Administrador, token CSRF y JSON
del mismo origen. Las cuentas eliminadas no pueden volver a iniciar sesión.

**Ingeniería** puede consultar las órdenes, editar órdenes activas y trabajar con
operaciones, operarios y habilidades, estilos, módulos y líneas e integración de
datos. No puede crear, eliminar ni reactivar órdenes: estas acciones corresponden
al Administrador y al Coordinador de área. La creación y eliminación se bloquean
también en las API, aunque se intente enviar una solicitud directa. **Usuarios y accesos** no aparece en su
menú; el servidor impide abrir esa pantalla, consultar cuentas o crear usuarios.
La plantilla de usuarios se sirve desde `src/views`, fuera de los archivos estáticos,
para impedir su acceso mediante enlaces alternativos. El Coordinador de área recibe todas
las alertas de captura. Líderes de línea ingresa a la captura del módulo asignado,
sin permisos para gestionar cuentas o cambiar la planeación y los catálogos.

Cada línea tiene **una PO en producción y su propia cola de PO en espera**,
incluidas las de otras jornadas. El Administrador y el Coordinador de área pueden
registrar las siguientes aunque la línea esté ocupada. Inicio muestra por separado
las secuencias de Línea 1 y Línea 2 y la posición de cada PO pendiente.

En **Nueva orden**, el campo **ID de PO** se captura manualmente y es obligatorio.
Admite hasta 50 caracteres y conserva letras, signos y ceros iniciales, por ejemplo
`000123-A`. El identificador es único en todo SACOP, incluso entre distintas líneas,
jornadas y PO concluidas; no distingue mayúsculas. Los espacios al inicio y al final
se eliminan. Un duplicado conserva abierto el formulario para corregirlo.

Las PO existentes permiten capturarlo desde **Editar**. Hasta hacerlo, se identifican
como **PO (ref. interna #…)**; no se les inventa un ID comercial. El campo se conserva
al editar una PO y cambiarlo no altera su clave interna, relaciones ni turno en la
cola. La API utiliza `poNumber` para el ID capturado; el `id` técnico continúa en las
URLs. Las tarjetas, preparación, cargas previstas, gráficas, avance por bihorario y
nuevos resúmenes muestran el ID capturado cuando está disponible. Los informes
históricos conservan los datos guardados originalmente.

La migración `021-order-po-number.sql` añade `OrdenDiaria.FolioPO` y un índice único
para los valores capturados. Las PO anteriores quedan con el campo vacío y mantienen
su información. Las altas y cambios de ID verifican duplicados con la misma
transacción que protege la secuencia de PO, además de la restricción de SQL Server.

Al pulsar **Concluir PO** y confirmar su cierre, se activa automáticamente la
siguiente de esa línea, sin esperar que la otra línea termine. El cierre conserva
el compromiso, los responsables y las capturas de la PO anterior. Se puede definir
la fecha compromiso de una PO mientras espera. Las PO en espera aparecen en la
previsión de trabajo; las cargas activas y los bihorarios siguen correspondiendo
a las PO en producción. Las pendientes no solicitan capturas ni se presentan como concluidas.

Para anticipar el personal, pulsa **Preparar operarios** en la línea de una PO en
espera. Se abre la ruta de su propio estilo. Puedes cambiar responsables, repartir
unidades y pulsar **Guardar preparación de PO**. Esta acción guarda únicamente
las asignaciones de esa PO; conserva su posición y estado en la cola y sus
operarios pasan a producción cuando se activa automáticamente. La preparación
está disponible para Administrador, Coordinador de área e Ingeniería. Se valida
el estado y la revisión dentro de una transacción; si la PO acaba de activarse,
se solicita actualizar y se conservan los cambios pendientes en la pantalla.

Al pulsar **Asignar / cambiar operario**, o **Cambiar** junto a una persona,
aparece una ventana que oscurece el fondo e identifica PO, línea y operación.
Incluye búsqueda por nombre, apellidos o número de empleado y muestra solo
personas con habilidad activa registrada para esa operación. Las personas sin
eficiencia válida no pueden seleccionarse. Selecciona y confirma para aplicar
el cambio al borrador; cambiar una persona conserva sus unidades. **Ver sus
operaciones** permite revisar su carga y regresar al selector con la búsqueda
y elección conservadas. Cancelar no cambia la asignación.

Las barras existentes de cada operario integran la carga actual y la de las
próximas PO. Los tramos **Siguiente** usan una versión más tenue del color de su
línea, conservan el detalle de cada operación y respetan la secuencia de la cola.
El tiempo restante y el exceso previsto consideran ambas cargas; no se añade
una gráfica separada. La ventana del operario muestra el mismo total y distingue
las operaciones siguientes en su tabla y gráfica existente. La previsión suma las
PO de la jornada seleccionada sobre una sola disponibilidad individual, incluso
si la persona participa en ambas líneas. Conserva el reparto activo y utiliza
las asignaciones preparadas o la distribución habitual existente de las PO
pendientes. Si faltan eficiencia o unidades, se identifica como parcial y el
saldo queda por definir. El detalle muestra PO, estilo, línea y operación. Las
estimaciones de la cola no son registros de producción ni minutos trabajados.
**Guardar preparación de PO** no guarda un análisis; **Guardar análisis**
conserva su acción explícita sobre las asignaciones activas y mantiene los
borradores de las PO pendientes. Se utilizan las tablas de asignación existentes.

Las PO en espera incluyen **Subir**, **Bajar** y **Hacer siguiente**. El
Administrador o Coordinador de área puede confirmar un nuevo turno para dar
prioridad a una PO imprevista. Antes de confirmar se consulta la secuencia actual
y se muestra el cambio de posición. **Hacer siguiente** la coloca al principio
de la cola de su línea, conservando la PO que está en producción.

El movimiento mantiene los ID de PO, cantidades, fechas compromiso, operarios
preparados y borradores que todavía no se guardaron. Las posiciones consideran
también las PO de otras jornadas. Una PO de una sola línea no cambia el orden
relativo de la otra; una PO compartida informa y requiere confirmar su prioridad
compartida. Si el cambio libera una línea y permite arrancar una PO válida, se
activa automáticamente respetando la disponibilidad de todas sus líneas.

La reorganización valida el rol vigente, la revisión de la cola y que la PO siga
en espera, en la misma transacción que protege altas y cierres. Un cambio
concurrente exige volver a seleccionar el movimiento. Las posiciones usan
enteros `bigint`, y se conservan los índices únicos existentes. Si falla una
actualización se revierte toda la reorganización. No requiere una migración.

Por defecto, el orden de registro se conserva con `SecuenciaProduccion`; editar cantidad o
compromiso no cambia la posición. Reactivar una PO inactiva o cambiarla de línea
la incorpora al final. La activación valida jornada, estilo y líneas activos y
se realiza en la misma transacción que el cierre. Una PO antigua que usa varias
líneas espera a que todas estén disponibles. Las demás líneas siguen siendo
independientes. Las PO detenidas por un catálogo inactivo requieren corregir ese
catálogo y guardar de nuevo la PO o su jornada.

La migración `017-order-queue.sql` añade `EnEspera`, `SecuenciaProduccion`,
`IniciadaEnUTC` y la secuencia SQL `dbo.SecuenciaPO`, sin borrar órdenes ni capturas.
Las órdenes anteriores conservan su estado; no se presupone que una inactiva
estaba pendiente. Los registros simultáneos se serializan en SQL Server y solo
una PO puede activarse por línea. Una nueva PO no genera faltas de bihorarios
anteriores a su inicio. El avance esperado descuenta el tiempo anterior al inicio
y respeta comida y descanso del calendario publicado; sin ese calendario, la
referencia de una PO que inicia a mitad de jornada queda como no calculable.

En **Operarios y habilidades**, pulsa el nombre de una persona para abrir una
consulta de sus **Operaciones naturales** y **Otras operaciones que sabe realizar**.
Cada grupo muestra módulo y eficiencia; las habilidades inactivas se identifican
como tales. La búsqueda no modifica registros y el enlace al perfil permite
continuar con la administración de sus habilidades.

La barra superior muestra el **nombre**, **rol** y la hora de Ciudad de México,
actualizada cada segundo a partir de la hora del servidor. **Cerrar sesión** revoca
el acceso en el servidor y devuelve al login del perfil utilizado.

### Sesiones y protección del acceso

Las páginas de trabajo y las API de negocio requieren una sesión válida. La salud
básica (`/api/health`), las pantallas de login y sus recursos estáticos son públicos.
Sin sesión, las páginas redirigen al login y las API responden **401**. La gestión
de usuarios responde **403** si la cuenta autenticada no es administrador.

Las contraseñas se guardan mediante `scrypt` de `node:crypto`, con sal individual
y parámetros N=131072, r=8, p=1. Las sesiones utilizan un token aleatorio de 256 bits;
SQL conserva únicamente su huella SHA-256. La cookie es `HttpOnly`, `SameSite=Strict`
y `Secure` con HTTPS o en producción. No se guardan contraseñas ni tokens de sesión
en localStorage. La sesión vence a las 8 horas o después de 30 minutos sin peticiones
autenticadas; reiniciar Node no convierte el cierre de sesión en un acceso válido.

Cada escritura autenticada envía `X-CSRF-Token`, obtenido de `/api/auth/session`;
también se conserva la validación de JSON y del mismo origen. El login limita los
intentos por dirección IP y por usuario durante 15 minutos. Las respuestas no
revelan si falló el usuario, la contraseña o el perfil. La configuración de producción
requiere HTTPS; no se debe publicar el acceso con contraseñas mediante HTTP.

No se añadieron dependencias: se utiliza `node:crypto` y la conexión SQL existente.
El desarrollo corresponde a **0.2.0**; la versión publicada **v0.1** se conserva.

## Captura diaria de producción por módulo

**Avance de producción** (`/avances.html`) registra prendas acumuladas por operación
y orden. La migración `009-production-progress.sql`, incluida en `npm run db:migrate`,
añade las asignaciones de líderes, cortes, capturas y alertas. No añade cuentas,
responsables, cantidades ni reportes de ejemplo.

### Preparar el acceso de un líder

1. Como Administrador, crear una cuenta con el rol **Líderes de línea** en
   **Usuarios y accesos**.
2. En su fila, pulsar **Asignar módulo / línea**, seleccionar el módulo a cargo
   (Preparación delantera, Preparación trasera o Ensamble) y elegir Línea 1, Línea 2
   o ambas, según la responsabilidad real de esa persona.
3. El líder entra por `/login/lideres-linea`. El sistema abre directamente la captura
   y muestra únicamente las operaciones del módulo asignado.

Los módulos corresponden a `AreaProduccion`; Línea 1 y Línea 2 siguen siendo las
líneas de ejecución. La captura muestra pestañas separadas para **Línea 1** y
**Línea 2**. Cada pestaña contiene únicamente sus órdenes, operaciones, responsables,
metas y acumulados. Un cambio de módulo entra en vigor
en el servidor y no requiere crear otra cuenta. Sin asignación no se puede capturar.

**Ensamble sigue siendo un solo módulo.** Puede asignarse a un líder de Línea 1 y
a otro de Línea 2. Un líder con línea específica solo consulta y captura las
operaciones activas de los estilos de las órdenes de esa línea. El servidor rechaza
peticiones a otra línea y calcula las faltas de captura únicamente dentro de su
responsabilidad. Una modificación de línea entra en vigor en el servidor aunque
el líder ya tuviera abierta la pantalla.

La migración `013-leader-line-scope.sql` añade `LineaId` a la asignación del líder.
Las asignaciones anteriores con `NULL` conservan acceso a ambas líneas hasta que
el administrador elija una. Enviar una actualización que omite `lineId` conserva
la línea ya configurada; `lineId: null` selecciona ambas de forma explícita.

El estado de cada corte y su número de operaciones reportadas se calculan por línea.
Completar Línea 1 no completa Línea 2. Los borradores se conservan al cambiar de
pestaña; **Guardar avance** guarda solo la línea que se está viendo. Si una línea
no tiene operaciones activas para ese módulo, se muestra vacía. Las operaciones
sin una línea definida no se copian a ambas y necesitan configurarse en la orden.
Las alertas identifican la línea de cada operación pendiente y conservan la regla
de una falta por líder y corte, con escalamiento desde la tercera falta del día.

La migración `010-progress-lines.sql` conserva los reportes existentes y permite
guardar por separado una misma operación de una orden si se ejecuta en otra línea.
Las cantidades, versiones y validaciones de acumulado se mantienen por línea.

### Avance de producción en Inicio

**Inicio** (`/ordenes.html`) incorpora el seguimiento de producción de hoy junto
a las órdenes. Las pestañas de **Línea 1** y **Línea 2** muestran por separado las
tarjetas de cada módulo y su gráfica por bihorario. La vista se actualiza cada
30 segundos y se puede contraer. **Ver capturas** abre el módulo y la línea
seleccionados; los líderes conservan su pantalla de captura y sus permisos.

La gráfica usa únicamente capturas guardadas, sin requerir ni guardar un análisis:

- **Todo el módulo:** avance de operaciones en porcentaje, calculado como la suma
  de sus acumulados dividida entre la suma de sus metas por operación, por 100.
  Este porcentaje no es eficiencia global ni representa prendas terminadas únicas.
- **Una operación:** prendas acumuladas y producidas en cada periodo para esa
  operación de la orden seleccionada.
- **Producido en el periodo:** acumulado actual menos acumulado del corte anterior;
  el primer corte parte de cero. Si falta un reporte o un corte anterior, el
  resultado queda pendiente. Un reporte explícito de cero sí es válido.
- **Meta del periodo:** referencia de avance uniforme desde las 07:00, proporcional
  a los minutos productivos de ese periodo respecto a los 675 netos de la jornada
  publicada. Descuenta la comida del módulo y el descanso común; no estima capacidad.
  Los horarios anteriores conservan sus referencias originales.
- **Ritmo frente al corte anterior:** cambio porcentual de la producción por minuto,
  para comparar periodos de distinta duración. Sin un periodo anterior válido o
  con una base de cero, se muestra por definir.

La consulta `GET /api/progress/overview?dayId=…&lineId=…` establece la fecha actual
del servidor, respeta el módulo asignado a cada líder y no crea cortes, reportes
ni análisis. Las operaciones de órdenes concluidas no se incluyen en el avance
activo; sus capturas guardadas se conservan.

### Retraso de producción por bihorario

El Líder de línea ve en **Capturas** la barra de avance de su módulo y de cada
operación activa de la línea seleccionada. **Producción con retraso** identifica
una cantidad acumulada guardada inferior a la meta acumulada del bihorario:
`meta de la orden × minutos productivos transcurridos al corte / minutos netos`.
El horario publicado descuenta la comida del módulo y el descanso común de los
675 minutos netos; los horarios anteriores mantienen su referencia original.
La barra compara el avance de la orden con esa referencia, sin estimar eficiencia.

El **Coordinador de área** y el Administrador consultan el mismo cálculo en
Capturas e Inicio, incluyendo el estado de cada bihorario, las operaciones con
retraso y su brecha en prendas. Un adelanto en otra operación no oculta un retraso.
El aviso desaparece del corte actual cuando sus acumulados alcanzan la referencia;
los bihorarios anteriores conservan su resultado para consulta.

Una captura ausente no se convierte en cero ni se arrastra desde el corte anterior.
Un módulo con capturas parciales no presenta un porcentaje total confirmado,
pero sí identifica los retrasos de las operaciones que tienen datos. El resumen
de Inicio corresponde al último bihorario abierto, aunque todavía no tenga datos.
**Sin captura** o **Captura parcial** se distinguen del retraso de producción; sin
horario publicado la meta se muestra pendiente. Se mantienen las ventanas de diez
minutos, el alcance por módulo y línea, los borradores y las alertas de captura
existentes. Los indicadores son visuales y no generan sonidos ni nuevos registros.

### Cortes y ventana de captura

El reloj y las fechas usan **America/Mexico_City**. La jornada es de **07:00 a
19:00**: 720 minutos, menos 30 de comida por módulo y 15 de descanso común,
para un total de **675 minutos netos**. El **Coordinador de área** o Administrador
publica los horarios desde **Inicio → Jornada y bihorarios** o desde Capturas.
La propuesta inicial de bihorarios es:

| Corte | Abre | Cierra |
| --- | --- | --- |
| Primer bihorario | 09:00 | 09:10 |
| Segundo bihorario | 11:00 | 11:10 |
| Tercer bihorario | 13:00 | 13:10 |
| Cuarto bihorario | 15:00 | 15:10 |
| Quinto bihorario | 17:00 | 17:10 |
| Cierre de jornada | 19:00 | 19:10 |

La ventana incluye la hora de apertura y excluye la hora de cierre: a las 09:10 ya
no se puede guardar el primer corte. El servidor aplica esta regla aunque se cambie
la hora del celular. La comida se define por módulo y el descanso de 15 minutos es
común. No pueden superponerse. La referencia de las gráficas descuenta los descansos
de ese módulo; no convierte 675 minutos netos en una salida anticipada.

Publicar el horario ajusta la jornada y las disponibilidades completas a 675
minutos; conserva ausencias, jornadas parciales y asignaciones. Los cortes sin
capturas ni alertas pueden corregirse o retirarse, aunque ya haya pasado su hora,
si su ventana no está abierta. Los que tienen registros o están abiertos conservan
su hora y numeración. La ventana indica el motivo de cada bloqueo y mantiene
obligatorio el cierre de las 19:00. Los horarios de días anteriores y los que ya
tienen un resumen final quedan disponibles para consulta.

El Administrador y el Coordinador de área pueden usar **Eliminar horario** dentro
de **Jornada y bihorarios**. Se pide confirmación con la fecha seleccionada y solo
se retira su calendario y sus cortes si no hay capturas, alertas, resumen final
ni una ventana abierta. Las órdenes, operarios, asignaciones y tiempos disponibles
se conservan. `DELETE /api/progress/calendar` exige sesión, perfil autorizado,
CSRF y la versión vigente. La revisión y la eliminación se ejecutan en la misma
transacción que serializa las capturas; no hay eliminaciones en cascada de registros.

Para un día nuevo sin horario publicado, la captura queda pendiente de configuración
y no se generan faltas por ventanas que todavía no fueron habilitadas.

El día de captura es independiente de la fecha original del plan de trabajo: las
órdenes que permanecen activas pueden reportarse cada día y sus acumulados se
reinician al cambiar la fecha. Las capturas anteriores quedan conservadas.
La pantalla establece automáticamente el día actual según el reloj del servidor
en Ciudad de México; el líder no tiene que seleccionarlo ni puede cambiarlo. Si la
pantalla permanece abierta al pasar al día siguiente, carga los cortes de la nueva
fecha sin trasladar cantidades pendientes del día anterior. El selector de fechas
solo se habilita para consultar alertas anteriores, sin permitir capturas atrasadas.

### Edición de operaciones desde estilos y copia de rutas

En **Estilos → Asignar operaciones**, Ingeniería y Administrador pueden pulsar el
nombre de una operación, tanto en la ruta como en el catálogo disponible, y guardar
su nombre desde esa misma pantalla. El cambio es global: se actualiza `Operacion.Nombre`
y se muestra en todos los estilos que utilizan ese mismo ID. El SAM, las habilidades,
las eficiencias y los identificadores se conservan. Las repeticiones, el orden y
las selecciones pendientes de la ruta no se pierden al renombrar.

La cantidad elegida en **Registros por página** se conserva al reordenar, quitar,
guardar, buscar o recibir actualizaciones. Cada tabla recuerda su propia cantidad
en el navegador, también al volver a abrir la pantalla. Las flechas de secuencia
conservan la página actual; las búsquedas comienzan en la primera página manteniendo
la cantidad seleccionada. El selector y los botones del paginador permanecen en
el DOM al actualizar las filas, para evitar que se cierre el desplegable mientras
se está utilizando. Si el navegador bloquea el almacenamiento local, la cantidad
se conserva durante el trabajo en la pantalla.

Para retirar una operación de un estilo, se puede pulsar **Quitar del estilo** en
la primera columna o desmarcar **En el estilo**. Sale inmediatamente de la ruta
pendiente y vuelve al **Catálogo disponible**. El cambio se confirma con
**Guardar ruta del estilo**. Antes de guardar puede añadirse otra vez, conservando
las ejecuciones por prenda que se estaban editando. Quitar una operación recién
añadida sin guardar no crea una relación inactiva innecesaria.

La pantalla muestra únicamente las relaciones activas. Las que ya estaban
inactivas vuelven a estar disponibles para añadir, si la operación del catálogo
continúa activa. Al guardar un retiro se desactiva `EstiloOperacion`, conservando
su ID y las referencias históricas; la operación, sus habilidades y los demás
estilos se conservan. Al añadirla de nuevo se reactiva la misma relación, sin
duplicarla. Las relaciones inactivas se sitúan después de las secuencias activas
para permitir reordenar y reutilizar posiciones de la ruta visible.

`PUT /api/admin/styles/:id/operations` admite `removedOperationIds` junto con
`operations`. Los retiros deben ser explícitos y pertenecer al estilo; omitir una
relación sin solicitar su retiro conserva la relación existente. No puede
enviarse la misma operación para añadir y quitar simultáneamente. El guardado,
las desactivaciones y los cambios de secuencia comparten una transacción: un fallo
revierte todo. También puede guardarse una ruta vacía retirando sus operaciones.

En esa misma pantalla, **Crear operación** permite registrar nombre,
descripción, SAM y **módulo donde se realiza**, con un código automático. Solo Ingeniería y Administrador
pueden usar esta acción. El módulo es obligatorio y debe estar activo; el SAM
puede dejarse vacío cuando aún no se conoce, sin inventar un tiempo estándar.
La operación se guarda inmediatamente en el catálogo y se añade al borrador de
la ruta. Hay que pulsar **Guardar ruta del estilo** para guardar esa relación.
Cancelar el formulario no crea registros. Los cambios pendientes y las selecciones
del catálogo se conservan al crearla.

El campo **Código automático** propone un código según el módulo y las iniciales
del nombre, seguido de un consecutivo. Por ejemplo, **Ensamble** y
**DESHEBRAR Y REVISAR PRENDA COMPLETA** generan `ENS-DRPC-001`; si ya existe, se
utiliza `ENS-DRPC-002`. Preparación delantero usa `PD`, Preparación trasero `PT`;
el prefijo se obtiene del nombre del módulo y también admite módulos nuevos.
Las palabras de enlace y los acentos se omiten en las iniciales. El editor
compatible y las altas por la API del catálogo sin módulo definido utilizan `GEN`.
El código de una operación ya guardada no se recalcula al cambiar su nombre o
módulo, para conservar sus referencias.

`GET /api/admin/operations/code?name=...&moduleId=...` ofrece únicamente la
propuesta y no reserva códigos ni crea registros. Al guardar sin `Codigo` (o con
valor vacío), el servidor genera el código definitivo dentro de la transacción
compartida de administración, considerando los códigos activos e inactivos.
Esto evita repeticiones entre altas simultáneas desde estilos o el catálogo.
El código mostrado puede cambiar si otra persona registra la misma propuesta
antes de guardar; la respuesta y la lista muestran el código definitivo.
Las integraciones pueden seguir enviando códigos explícitos.

El **ID interno `OperacionId`** lo asigna SQL Server mediante `IDENTITY` al
insertar. No se captura ni se calcula a partir de otros campos. Esta diferencia
permite generar un código descriptivo y mantener estables las relaciones con
estilos, habilidades y registros históricos. La generación automática está
disponible al crear desde estilos, Operaciones y el editor compatible de catálogos.

Pulsar el **nombre del módulo** de una operación abre su selector, tanto en la ruta
como en el catálogo disponible. Este cambio también es global: modifica únicamente
`Operacion.AreaId` y se refleja en todos los estilos que usan ese ID, sin duplicar
la operación ni alterar SAM, habilidades o eficiencias. Se verifica el módulo
anterior para detectar ediciones simultáneas. Las nuevas API son
`POST /api/admin/operations` y `PUT /api/admin/operations/:id/module`, protegidas
por sesión, CSRF, origen y permisos de Ingeniería/Administrador.

El contador **Módulos en la ruta** se actualiza al cambiar el módulo. Los avisos de
cambios recibidos desde otra pestaña se conservan mientras haya una ventana abierta
y se aplican cuando se cierra, sin descartar los borradores de la ruta, sus
repeticiones, búsquedas o selecciones. Si llega otro aviso durante una consulta,
se realiza una actualización posterior para no perder el cambio más reciente.

Los formularios de edición de operaciones envían únicamente los campos modificados.
Editar una descripción no vuelve a guardar el módulo que tenía el formulario al
abrirse. Las ediciones simples y el editor compatible que modifican `AreaId`
mediante `PUT /api/catalogs/operaciones` requieren `previousModuleId` con el módulo
anterior (o `null` si estaba pendiente).
El servidor compara ese valor y guarda dentro de la misma transacción que usan
los cambios desde estilos y módulos. Si otro usuario ya cambió el módulo, devuelve
HTTP 409 y no guarda ningún campo de ese formulario. La ventana conserva lo escrito
para revisarlo; al cerrarla y volver a abrirla se obtiene el módulo vigente. El
editor compatible de catálogos utiliza la misma protección.

Para **Ingeniería** y **Administrador**, **Operaciones → Nueva operación** y
**Crear operación** desde un estilo utilizan el mismo formulario completo:
código automático, nombre, descripción, SAM opcional, módulo obligatorio y personal
con eficiencia individual. Ambas entradas usan el mismo guardado transaccional
`POST /api/admin/operations`. Al crear desde Operaciones, el catálogo y los perfiles
quedan actualizados inmediatamente; desde Estilos se añade además al borrador de
la ruta, que se confirma con **Guardar ruta del estilo**. Las demás autorizaciones
de los perfiles se conservan.

**Editar operación**, para esos mismos perfiles, abre también el formulario
completo y precarga el módulo, los datos del catálogo, las actividades naturales,
las habilidades adicionales y sus eficiencias actuales. Permite añadir personal,
cambiar su clasificación o porcentaje y retirar habilidades desde una sola ventana.
El código existente y el ID interno se conservan al cambiar el nombre o módulo;
el código solo cambia si se edita explícitamente su campo.

La edición completa utiliza `PUT /api/catalogs/operaciones` con `key`, los `values`
modificados y una copia `previous` de la operación y sus habilidades al abrirla.
Se envía `skills` únicamente cuando cambió la selección, clasificación o eficiencia.
El servidor compara los campos editados y las habilidades afectadas dentro de la
misma transacción. Una descripción puede guardarse conservando un módulo cambiado
externamente; si hay un conflicto en un campo que se intenta cambiar o en las
habilidades editadas, responde HTTP 409 y la ventana conserva lo escrito.

Al retirar una habilidad se desactiva su relación y su responsabilidad habitual
en líneas, conservando las claves y los registros históricos. Reactivar una
habilidad reutiliza su clave y propone el porcentaje que ya estaba registrado.
Los porcentajes existentes sin medición permanecen **Pendientes** hasta que se
capturen; no se completan automáticamente. Las habilidades activas de personal
inactivo se muestran para poder conservarlas o retirarlas, con sus valores y
clasificación protegidos mientras el operario siga inactivo. Cancelar no guarda
cambios; un error de guardado revierte también los cambios del catálogo.

El personal se puede registrar en
tres tablas: **Saben realizarla** a la izquierda (habilidades adicionales),
**Todos los operarios** al centro y **Operarios naturales** a la derecha.
Cada tabla tiene un buscador por nombre completo o número de empleado. La tabla
central muestra el personal activo que todavía no se ha seleccionado; sus botones
**Habilidad** y **Natural** permiten clasificarlo. En cada selección se captura la
**eficiencia individual para esta operación**, expresada como porcentaje: `80`
significa 80 %. No se completa automáticamente ni se toma de otra operación.
Se admiten porcentajes medidos superiores a 100 %, cero y hasta seis decimales,
siguiendo el formato existente de habilidades.

Una persona aparece una sola vez para la operación, como actividad natural o
habilidad adicional. Se puede cambiar su clasificación conservando el porcentaje,
o quitarla para devolverla a la tabla central. Buscar u ocultar una fila no elimina
la selección ni su eficiencia. Cada persona seleccionada debe tener porcentaje,
incluso si su fila queda oculta por el buscador. Es posible crear la operación sin
seleccionar personal cuando todavía no está definido.

`POST /api/admin/operations` acepta `skills` con `OperarioId`, `EficienciaActual`
y `EsNatural`. El servidor valida personal activo, porcentajes y duplicados; guarda
la operación y sus habilidades en una sola transacción. Si alguna habilidad falla,
revierte el alta completa. Cancelar el formulario no crea registros. Se reutilizan
los perfiles existentes y sus habilidades previas se conservan. Las nuevas
relaciones quedan en `HabilidadOperario` y se consultan desde el perfil de cada
operario; los responsables por línea y el reparto diario siguen definiéndose en
las órdenes. En celular las tablas se acomodan verticalmente y los botones de
guardar y cancelar permanecen visibles.

La autorización se comprueba en `PUT /api/admin/operations/:id/name`, en las
actualizaciones del catálogo y en importaciones que cambien nombres existentes.
El renombrado directo detecta cambios simultáneos mediante el nombre anterior.
Los dos buscadores de esta pantalla permanecen visibles dentro de su sección al
desplazarse y cuentan con **Ir arriba**, sin reiniciar filtros ni borradores.

Al **Registrar estilo** se puede elegir **Copiar operaciones de otro estilo**.
La copia crea el estilo y sus nuevas relaciones en una sola transacción; si algo
falla, se revierte todo. Copia las relaciones activas con operaciones activas,
conservando secuencia y ejecuciones por prenda. Cada ruta puede modificarse sin
alterar la otra. Los nombres y SAM siguen compartidos en el catálogo, como corresponde
a la edición global. No se duplican habilidades, eficiencias ni órdenes diarias.

### Compromisos, cierre de órdenes e informe de las 19:10

**Coordinador de área** sustituye al nombre visible Administrativos. Las cuentas y
la clave interna `administrativos` se conservan para mantener sus accesos existentes.
Este perfil y el Administrador pueden **Definir compromiso** en cada tarjeta de
orden: el plazo termina a las 19:00 de la fecha elegida. Una orden sin compromiso
queda identificada como pendiente de definir; no se inventa una fecha límite.

**Concluir orden** requiere confirmación y fecha compromiso. Registra al responsable,
la hora, la producción reportada por línea/módulo/operación y el estado **Concluida
a tiempo** o **Concluida con retraso**. Las solicitudes duplicadas no crean varios
cierres. Ingeniería y los líderes no pueden cerrar o desactivar órdenes. El
desplegable **Órdenes concluidas y cierres registrados** permite revisar esos datos.
Las órdenes inactivas anteriores sin cierre se muestran sin inventar quién o cuándo
las concluyó. La confirmación del cierre corresponde al coordinador/administrador;
las capturas ausentes quedan por verificar y no se convierten en producción cero.

A las **19:10**, después de la ventana final de captura, el servidor genera un
informe para el Administrador por jornada. Incluye las órdenes concluidas, concluidas
con retraso, no concluidas cuyo compromiso venció, en proceso con compromiso futuro
y pendientes de compromiso, con el detalle de producción reportada por línea y módulo.
El informe es una captura del estado a esa hora y permanece en **Notificaciones →
Resumen de fin de jornada**. Incluye también las órdenes terminadas durante el día
aunque ya no queden órdenes activas. Se genera una sola vez y cada administrador
marca sus lecturas por separado. Las primeras dos faltas de captura continúan
notificándose al Coordinador de área y desde la tercera también al Administrador.

La migración `012-shifts-and-order-closing.sql` añade calendarios, compromisos,
cierres, informes y lecturas sin inventar horarios de comida ni modificar registros
existentes. El servicio de alertas debe estar ejecutándose para generar los avisos.

### Cantidad y responsables por operación

El líder escribe el **total acumulado de prendas del día hasta ese corte**. Por
ejemplo, si lleva 200 prendas en el primero y 350 en el segundo, registra 200 y 350;
el segundo corte no suma nuevamente las 200. Un acumulado no puede ser menor que
el de un corte anterior del mismo día. La captura no cambia la meta de la orden
ni modifica las fórmulas de capacidad, eficiencia o análisis de cargas.

Se puede guardar un avance parcial durante la ventana y corregirlo mientras esté
abierta. **0** es un reporte válido; un campo vacío sigue pendiente. Las versiones
impiden que dos ventanas sobrescriban una captura sin actualizar sus datos. Si una
petición falla o la ventana termina durante el guardado, se revierte la transacción.

Solo se muestran operaciones activas del estilo y catálogo, pertenecientes a órdenes
activas y al módulo autorizado. Los responsables proceden de la asignación guardada
de la orden o de la distribución habitual que ya utiliza SACOP; la pantalla indica
su origen. No se guardan nuevas asignaciones de personal al consultar o capturar.
Si hay varios operarios, se muestra su lista y se registra un único total por
operación y corte. Cuando no existe un responsable definido, se indica expresamente.
Cada reporte conserva los responsables que mostraba al guardarse.

En celular, las operaciones se presentan como tarjetas con sus responsables y
cantidad. El botón de guardado y el tiempo restante permanecen disponibles durante
la captura. Administrador, Ingeniería y Coordinador de área pueden consultar los avances.
El Administrador puede registrar cantidades de cualquier módulo y de ambas líneas
desde **Captura de bihorarios** en el menú. El líder conserva únicamente su módulo,
línea y preparaciones externas asignadas. Ambos respetan los diez minutos de
captura, la fecha del servidor y las validaciones de acumulados y edición
simultánea. Cada guardado conserva el nombre de quien lo registró. Ingeniería y
Coordinación continúan en consulta de las cantidades.

### Autorizar una captura fuera de horario

Solo un **Administrador activo** puede conceder otros **10 minutos** para un
bihorario cerrado. En **Captura de bihorarios**, selecciona el plan, módulo,
línea y corte, pulsa **Autorizar 10 minutos**, indica el motivo y confirma.
La ventana empieza al autorizar y vence automáticamente; si ya hay una
autorización vigente, repetir la solicitud no prolonga su vencimiento.

La autorización se limita a ese bihorario, módulo y línea del día actual, con
jornada y operaciones activas. No cambia el horario original, las asignaciones
de líderes ni las fechas de inicio de las PO. El líder conserva su alcance
habitual; Coordinación e Ingeniería no autorizan ni capturan cantidades.
Las autorizaciones de días anteriores y las jornadas inactivas no habilitan
capturas. Una autorización vencida necesita una nueva confirmación explícita.

El líder recibe el permiso en la actualización de su pantalla (cada 30 segundos),
incluidos los casos con cantidades pendientes de guardar. Se conservan los
borradores, el foco y el desplazamiento. El contador muestra el tiempo adicional,
el motivo y quién autorizó. Cada guardado queda identificado como **Fuera de
horario**, con la autorización utilizada, y mantiene las validaciones de
versiones y cantidades acumuladas. Si el plazo termina mientras se guarda,
se revierte toda la captura.

La captura tardía no borra las alertas originales ni elimina el antecedente de
la falta de captura. Una corrección autorizada de un reporte que sí se entregó
a tiempo no crea una falta nueva. Los horarios con autorizaciones quedan
protegidos frente a cambios de hora, numeración o eliminación. El avance de
producción sigue comparándose con el bihorario original.

La migración `020-late-capture-authorization.sql` crea el historial
`AutorizacionCapturaExtemporanea` y enlaza cada captura con su autorización,
conservando los registros anteriores. Las autorizaciones requieren sesión
vigente de Administrador, CSRF y comprobación de su cuenta dentro de la
transacción; no se crean permisos de ejemplo durante la migración.

### Alertas por falta de captura

Al cerrar un corte, si falta reportar alguna operación del módulo, se genera **una
alerta de ese corte para el líder**. Varias operaciones u órdenes sin reportar no
se convierten en varias faltas del mismo corte.

- **Primera y segunda falta del día:** recibe la alerta el Coordinador de área.
- **Desde la tercera:** reciben la alerta el Coordinador de área y el Administrador.
- La cuenta de faltas se reinicia cada día y se calcula por líder.
- Repetir la revisión no duplica alertas. No se generan faltas por cortes que ya
  habían cerrado antes de asignar el módulo al líder, ni por módulos sin operaciones
  activas que reportar.

Las notificaciones aparecen en la campana de la barra superior y en **Alertas de
captura**, dentro de Avance de producción. Incluyen líder, módulo, corte y operaciones
pendientes. Cada usuario puede marcar sus propias alertas como leídas; esto no cambia
las lecturas de los demás destinatarios. Las alertas no reabren la ventana de captura.

Con **Captura de producción** abierta, el líder ve un aviso preventivo desde
**10 minutos antes** de cada bihorario publicado. Incluye módulo, línea, hora de
apertura y cierre, y una cuenta regresiva en minutos y segundos. El aviso ámbar
cambia a verde al abrir la captura y ofrece **Ir a capturar** para seleccionar
el plan, módulo, línea y bihorario correctos. Desaparece al completar las operaciones
del corte correspondiente o al cerrarse su ventana de diez minutos.

Los avisos consideran únicamente las operaciones de sus órdenes y estilos activos,
incluidas las Preparaciones externas asignadas. Cada línea es independiente.
Usan la hora del servidor en Ciudad de México y el horario publicado por el
Coordinador de área; no crean ventanas con horarios supuestos. La consulta
`GET /api/progress/reminders` exige una sesión de líder y devuelve solo su alcance.
No modifica calendarios, análisis, capturas ni las alertas de incumplimiento.

El horario se comprueba cada 30 segundos y al volver a la pestaña, y la cuenta
regresiva avanza cada segundo. El aviso no cambia de vista ni modifica cantidades
en edición. Si se solicita otra captura con cambios sin guardar, se mantiene la
confirmación existente antes de descartarlos. Al guardar el corte, sus avisos se
actualizan de inmediato.

Al pulsar la campana se abre un **desplegable dentro de la pantalla actual**.
Cuando no hay avisos muestra **No tienes notificaciones**. El Administrador y el
Coordinador de área reciben también el nombre, perfil y hora de quienes inician
sesión correctamente; no reciben avisos de su propio acceso ni de los latidos
automáticos de sesión. Un aviso registra el inicio de sesión, no garantiza que
esa persona continúe conectada; el estado actual se consulta en Usuarios y accesos.

El contador indica los avisos **sin leer**: es verde cuando solo hay conexiones
o avisos positivos y rojo si hay alguna alerta pendiente. Cada aviso conserva
su color dentro del desplegable. Es posible marcar uno o todos como leídos;
el contador se actualiza sin salir de la pantalla. **Ver alertas de producción**
abre el detalle existente cuando se necesita consultar una incidencia.
Los informes de cierre siguen siendo exclusivos del Administrador.

La migración `016-access-notifications.sql`, incluida en `npm run db:migrate`,
crea el almacenamiento de avisos de acceso con lectura por destinatario y fecha
de última modificación. Los avisos se guardan junto con la sesión en una misma
transacción, sin contraseñas ni tokens. La nueva API `/api/notifications` exige
sesión, los perfiles autorizados y CSRF para marcar lecturas.

El Coordinador de área y el Administrador tienen un botón de volumen junto a la
campana. **Activar sonido de notificaciones** habilita el audio y reproduce una
prueba breve; también se habilita con la primera interacción en la página si no
está silenciado. Una notificación nueva emite un tono corto de dos notas. El
Administrador también lo recibe por informes nuevos de fin de jornada. Varias
notificaciones recibidas juntas generan un solo sonido; actualizar, navegar o
marcar avisos como leídos no repite sonidos anteriores.

**Silenciar notificaciones** conserva esa preferencia por usuario en el navegador.
Los identificadores ya conocidos se conservan localmente para evitar repeticiones
al recargar; no se almacenan los contenidos de las alertas ni credenciales. Si el
navegador impide el audio, el botón permite volver a habilitarlo y los avisos
visuales siguen funcionando. La campana se actualiza cada **30 segundos** mientras
la pestaña está visible, al volver a ella y al abrir el desplegable.

Con Node en ejecución, un servicio revisa los cortes cada **30 segundos** y también
al iniciar el servidor; recupera los cortes vencidos del día en curso. La pantalla
actualiza las notificaciones periódicamente. El cierre del servidor detiene la
revisión y espera la tarea en curso antes de cerrar el pool SQL. Las notificaciones
se entregan dentro de SACOP; no se envían correos ni mensajes externos.

### Fecha de última modificación y documentación SQL

La migración `014-last-modification-and-procedure-docs.sql`, incluida en
`npm run db:migrate`, agrega **FechaUltimaModificacion** (`datetime2(3) NOT NULL`)
a todas las tablas de usuario de SACOP, incluida `dbo.sysdiagrams` si existe.
La fecha se asigna en UTC al insertar y un trigger `AFTER UPDATE` la renueva al
modificar cada fila, también en actualizaciones de varias filas y claves compuestas.
No es necesario enviar este campo desde las interfaces. La migración se puede
repetir; los registros anteriores se inicializan con la fecha de su primera
aplicación y no se reconstruyen fechas históricas que no estaban registradas.

Los procedimientos actuales `sp_alterdiagram`, `sp_creatediagram`,
`sp_dropdiagram`, `sp_helpdiagramdefinition`, `sp_helpdiagrams`,
`sp_renamediagram` y `sp_upgraddiagrams` pertenecen al soporte de diagramas de
Microsoft. Se documentan mediante las propiedades extendidas **MS_Description**,
**AutorOriginal** y **AutorDocumentacion**; esta última indica
**Yael Aldemar Lila Lara**. Sus definiciones y permisos se conservan. Estas
propiedades se pueden consultar en SSMS, en las propiedades de cada procedimiento.
No se crean procedimientos de negocio adicionales.

Las consultas de renovación de sesión y cierre de órdenes usan `OUTPUT INTO`
para conservar sus resultados al trabajar con los triggers de actualización.

### API de seguimiento

| Ruta | Uso |
| --- | --- |
| `GET /api/progress/meta` | Planes activos, fecha del servidor y módulos permitidos. |
| `GET /api/progress/context?dayId=…&date=…&moduleId=…&lineId=…` | Cortes y operaciones de la línea y módulo autorizados. |
| `POST /api/progress/captures` | Guardar acumulados como Líder de línea o Administrador, en la ventana original o con autorización vigente. |
| `POST /api/progress/late-capture-authorizations` | Autorizar otros 10 minutos para un corte, módulo y línea; solo Administrador. |
| `GET /api/progress/alerts?date=…` | Alertas visibles para Coordinador de área o Administrador. |
| `POST /api/progress/alerts/read` | Marcar alertas autorizadas como leídas para la sesión actual. |
| `GET /api/auth/users/:id/module` | Consultar la asignación de un líder, solo Administrador. |
| `PUT /api/auth/users/:id/module` | Asignar o retirar el módulo, solo Administrador. |

Las escrituras requieren sesión, JSON, origen permitido y `X-CSRF-Token`. El módulo,
rol y autor se validan en el servidor; no se aceptan relojes ni identidades enviados
por el cliente para eludir las restricciones. Las consultas SQL son parametrizadas.

## Flujo de uso

1. Para Administrador, Ingeniería y Coordinador de área, **Inicio** abre **Órdenes**.
   Líderes de línea ingresa directamente a la captura de producción de su módulo.
   En Órdenes, elegir la jornada; si todavía no existe, registrar
   su fecha, nombre y minutos netos.
2. Pulsar **Nueva orden** para abrir el formulario en una ventana. Elegir estilo,
   cantidad de prendas y línea de producción, y confirmar con **Crear orden**.
   **Cancelar**, la cruz o Escape cierran la ventana sin guardar. La edición usa
   la misma ventana; los errores conservan los datos capturados dentro de ella.
   Al crearla se abren sus operaciones en esa misma pantalla. Una cantidad distinta
   para otra línea se registra como otra orden.
3. Pulsar **Línea 1** o **Línea 2** en una tarjeta para desplegar las operaciones
   que pertenecen al estilo. Los responsables naturales habituales aparecen
   asignados. Si varias personas comparten una operación, repartir sus unidades.
4. Abrir **Asignar / cambiar operario** para ver personas con una habilidad activa
   en esa operación, su eficiencia y las barras de carga y saldo de la jornada.
   Seleccionar una persona y ajustar sus unidades. Una habilidad adicional puede
   utilizarse como asignación manual para esa orden sin cambiar su marca natural.
5. Los cambios recalculan las cargas de todas las órdenes activas. Las barras
   incluyen las demás operaciones de cada persona; su disponibilidad se cuenta
   una sola vez. Si falta un reparto, se muestra carga parcial y saldo por definir.
   La barra distingue **Línea 1 en azul** y **Línea 2 en naranja**, con porcentajes
   y saldo libre visibles en el detalle y en las opciones de asignación. Si la carga
   supera el 100 %, conserva ambos colores, indica el déficit para completar la tarea y escala la barra.
   La cantidad solicitada de la orden se presenta como **Meta**.
   Cada operación muestra **100 % en jornada completa**: las unidades completas
   que realizaría una persona dedicando toda la jornada a esa operación al 100 %,
   calculadas como piso(minutos de jornada / SAM). La ventana individual y la
   pestaña de gráficas incluyen esa referencia por operación. Es independiente de
   las unidades asignadas, el saldo de tiempo y la eficiencia medida del operario.
   Debajo de la barra de cada persona y en su ventana individual aparece el
   **Tiempo por asignar** en minutos y segundos, descontando las cargas de todas sus
   órdenes y líneas. Si rebasa la jornada, muestra **Tiempo excedido**; si falta
   información, indica **Por definir**. Los segundos se redondean solo al mostrarse.
6. Pulsar el nombre de una persona para abrir una ventana con su gráfica individual
   y todas sus actividades asignadas en la jornada, incluidas otras órdenes, estilos
   y líneas. También se puede consultar a una persona desde las opciones antes de
   asignarla. Cerrar la ventana conserva la búsqueda, el borrador y el punto de trabajo.
   La pestaña **Gráficas por operario** sigue disponible para la consulta de la orden.
   El buscador de operaciones permanece fijo al desplazarse y ofrece **Ir arriba**.
   Los encabezados usan **% realidad**, **SAM realidad** y **Minutos realidad** en
   lugar de ajustado; se conservan los cálculos y la comparación con el estándar.
7. Pulsar **Guardar análisis** únicamente cuando se quiera conservar el resultado.
   Este botón guarda las asignaciones manuales del borrador y una captura del
   análisis en una transacción. Abrir una orden, cambiar de vista, elegir operarios
   y calcular no guarda análisis automáticamente.
8. Para revisar capturas anteriores, desplegar **Consultar análisis que guardaste**.
   La configuración de disponibilidad individual y ausencias se encuentra en
   **Configurar jornada**. Los catálogos permanecen en Administración.
9. Al terminar una orden, pulsar **Concluir orden** en su tarjeta. Se abre una
   ventana con su número, estilo, cantidad y líneas para confirmar la acción.
   **Cancelar** o cerrar la ventana conserva la orden activa; solo el botón
   **Concluir orden** de la ventana envía la solicitud. Después queda marcada
   como **Concluida**, deja de contar en las órdenes activas y en las cargas de
   las personas. Se conservan la meta, las líneas, las asignaciones y los análisis
   anteriores. La conclusión cambia únicamente Activa a false, sin generar otro
   análisis. Para corregir una conclusión accidental, abrir Editar y marcar Activa.

El menú ya no tiene un dashboard ni una página separada de carga por operario.
Las direcciones anteriores redirigen a Órdenes, conservando jornada y orden.
La creación y edición de órdenes se guardan al enviar su formulario; los cambios
de distribución muestran **Cambios sin guardar** hasta guardar el análisis.
Cerrar o recargar la página antes de guardar descarta ese borrador.

Las migraciones no crean personas, estilos, órdenes, eficiencias ni producción
de ejemplo. Las pruebas automatizadas utilizan datos sintéticos en memoria.
La información proporcionada por el usuario se incorpora mediante importaciones
validadas. Las cargas reales realizadas se documentan más adelante.

| Pantalla | Dirección | Función |
| --- | --- | --- |
| Inicio / Órdenes | / o /ordenes.html | Crear órdenes, desplegar sus líneas, asignar personas y consultar cargas y gráficas. |
| Direcciones anteriores | /dashboard.html y /cargas-operarios.html | Redirigen a Órdenes. |
| Operaciones | /operaciones.html | Registro, edición, desactivación, SAM, módulos, búsqueda y tarea estándar de referencia. |
| Operarios y habilidades | /operarios.html | Perfiles y habilidades, módulos derivados de las actividades naturales y asignación a una o ambas líneas. |
| Detalle de operario | /operario.html?id=ID | Selección múltiple de operaciones, eficiencia individual, naturales y retiro seguro de habilidades. |
| Estilos | /estilos.html | Administración de estilos y acceso a sus operaciones. |
| Ruta de estilo | /estilo-operaciones.html?id=ID | Secuencia, repeticiones, estado, filtros por módulo y SAM acumulado. |
| Módulos y líneas | /areas-modulos.html | Administración de módulos/líneas y consulta de trabajadores, operaciones, estilos y órdenes. |
| Responsables de una línea | /linea.html?id=ID | Operaciones del estilo seleccionado y sus responsables habituales en esa línea. |
| Integración | /integracion.html | Lectura CSV, mapeo, validación, vista previa y autorización de escrituras. |
| Detalle de estilo/orden | /estilo.html?id=ID&orderId=ORDEN | Distribución por operación/persona y consulta de actividades naturales. |
| Configuración de jornada | /jornada.html?id=JORNADA | Disponibilidad individual, minutos considerados y autorizaciones. |
| Análisis por línea | /produccion.html?view=modulos | Tarea diaria, producción estimada y carga de cada línea. |
| Cuellos de botella | /produccion.html?view=cuellos | Restricciones naturales, sobrecargas y datos pendientes. |
| Recomendaciones | /produccion.html?view=recomendaciones | Apoyos autorizados, sin reasignaciones automáticas. |
| Casos extraordinarios | /produccion.html?view=escenarios | Historial y creación de escenarios independientes de ausencias. |
| Informe completo | /analisis.html?id=ANALISIS | Órdenes, líneas, trabajadores, gráficas, apoyo y escenarios. |
| Catálogos compatibles | /catalogos.html | Se conserva el editor original de catálogos. |

## Órdenes, tarea diaria y jornada única

- **Orden diaria**: cantidad solicitada de un estilo en una jornada.
- **Tarea diaria de la línea**: suma de cantidades de las órdenes activas vinculadas
  a esa línea, contando cada orden una vez. Ejemplo: 400 + 1000 = 1400 prendas.
- La tarea diaria acumulada nunca se aplica a todas las operaciones. Cada orden
  utiliza sus propias operaciones, cantidades, SAM y repeticiones.
- Una orden puede pasar por distintos módulos y líneas. Cada operación tiene una línea
  de ejecución activo por orden; varias personas pueden compartir sus unidades.
- Las unidades requeridas son prendas de la orden × ejecuciones por prenda.
  Las cantidades de todos los operarios deben cubrir ese total sin excederlo.
- Una actividad natural no asigna automáticamente toda la orden. Las cantidades
  vacías quedan pendientes. Si otros operarios cubren el total, los candidatos
  sin asignación quedan con cero unidades únicamente en el resultado.
- Todas las órdenes activas de una jornada participan en el cálculo individual.
  Seleccionar algunas destaca el informe, conservando el contexto de las otras.
  Para retirar trabajo se desactiva explícitamente su orden.
- Para reducir una orden por debajo de sus cantidades ya distribuidas, reducir
  primero esas asignaciones.
- No hay un límite de negocio fijo de líneas, órdenes, operaciones o personas;
  se conservan los límites técnicos de los tipos SQL y de cada solicitud HTTP.

Cada orden ofrece **Eliminar** junto a Editar. La confirmación muestra su número,
estilo y cantidad. Si no tiene análisis guardados, elimina solo esa orden, sus
líneas, rutas, asignaciones y distribuciones de minutos considerados. Conserva
la jornada, disponibilidad individual, autorizaciones de apoyo y catálogos.
La lista, su conteo y el formulario se actualizan después del borrado; al borrar
la última orden se deshabilita el análisis y sigue disponible crear otra.

Si la orden participa en un análisis base o escenario guardado, responde 409 y
conserva sus datos. Para retirarla de la carga activa, abrir Editar, desmarcar
Activa y guardar. Los informes históricos mantienen sus capturas originales.
La operación usa el bloqueo de la jornada y una transacción; cualquier error
revierte también el borrado de sus dependencias.

Un operario puede participar en varias líneas mediante OperarioLinea. Sus asignaciones
diarias se derivan de sus operaciones; no requiere otra disponibilidad al trabajar
en otras líneas. El antiguo ModuloId de Operacion se conserva como referencia,
mientras que el análisis conjunto usa AreaId y la ruta explícita de cada orden.

## Fórmulas del backend

Sean Q las unidades asignadas, S el SAM original, E la eficiencia porcentual medida
y D la disponibilidad individual única de la jornada.

| N.º | Indicador | Fórmula |
| --- | --- | --- |
| 1 | Tarea estándar al 100 % | D / S |
| 2 | Minutos estándar requeridos | Q × S |
| 3 | Porcentaje estándar requerido | (minutos estándar / D) × 100 |
| 4 | SAM ajustado | S / (E / 100) |
| 5 | Minutos ajustados requeridos | Q × SAM ajustado |
| 6 | Porcentaje ajustado requerido | (minutos ajustados / D) × 100 |
| 7 | Carga acumulada por trabajador | suma de porcentajes ajustados de todas sus órdenes y líneas |
| 8 | Minutos restantes | D − suma de minutos ajustados; pueden ser negativos |
| 9 | Capacidad disponible | máximo(0, 100 − carga acumulada) |
| 10 | Sobrecarga | máximo(0, carga acumulada − 100) |
| 11 | Deficiencia respecto al estándar | máximo(0, 100 − E) |
| 12 | Tiempo adicional por eficiencia | minutos ajustados − minutos estándar |

El tiempo adicional puede ser negativo cuando E supera 100 %. Deficiencia, carga,
capacidad disponible, cumplimiento y eficiencia global son indicadores separados.
Una eficiencia inferior al 100 % puede coexistir con capacidad disponible.

src/services/daily-engine.js ejecuta las fórmulas. Las fracciones BigInt mantienen
operaciones y comparaciones exactas. La API conserva numerador/denominador en
metrics.exact y una representación decimal de hasta 40 posiciones. La interfaz
redondea solo para presentar cifras; Number se usa en la gráfica únicamente para
posiciones SVG. El SAM y las habilidades no se modifican al analizar.

Con D=0 no se divide entre cero. Una eficiencia cero con unidades asignadas indica
capacidad cero conocida. Cuando falta eficiencia, SAM, ruta, distribución o
disponibilidad no se inventa un 100 % ni un saldo libre confirmado.

Los estados distinguen capacidad disponible, jornada completamente requerida,
sobrecarga, ausencia, falta de disponibilidad, operación sin cobertura, distribución
pendiente y datos incompletos. La deficiencia individual aparece por separado.

## Producción estimada y cumplimiento

Si son completos y válidos los minutos operativos de todas las actividades positivas
de una persona, el cálculo utiliza esos minutos:

unidades estimadas = mínimo(unidades asignadas, minutos operativos / SAM ajustado).

Cuando faltan esos tiempos, se utiliza un **prorrateo teórico de la carga natural**:
todas sus cantidades se multiplican por el mismo factor
mínimo(1, disponibilidad / carga ajustada total). Este modelo conserva las
proporciones y limita conjuntamente todas sus órdenes a la jornada única.
Si falta información necesaria, la estimación correspondiente no es calculable.

Por operación se suman las unidades estimadas de los operarios y se dividen por
las ejecuciones por prenda. La producción de una orden es el mínimo de todas sus
operaciones obligatorias. La producción de una línea usa sus operaciones de esa
orden; su cumplimiento es producción estimada / tarea diaria × 100.

La producción final de planta suma cada orden **una sola vez**, tomando su operación
limitante. Las etapas consecutivas de delantero, trasero y ensamble no crean prendas
adicionales que se puedan sumar entre sí. También se muestran prendas completas
por orden.

Es una estimación de capacidad diaria, sin secuenciación, transferencias ni tiempos
de arranque. No es un horario de terminación garantizado ni una medición de prendas
ya producidas. Los tiempos teóricos no se usan como minutos trabajados para la
eficiencia global y no modifican asignaciones.

## EFICIENCIA GLOBAL ESTIMADA

La fórmula es provisional y **está pendiente de validación por ingeniería**.
Se conserva en el servicio independiente src/services/global-efficiency.service.js:

```text
EFICIENCIA_GLOBAL_ESTIMADA =
  SUMA(MINUTOS_ASIGNADOS × EFICIENCIA_ACTUAL_DECIMAL)
  / TOTAL_MINUTOS_MANO_DE_OBRA_CONSIDERADOS × 100
```

- MinutosAsignados es un tiempo operativo registrado explícitamente por asignación.
  No se toma de la carga requerida, del prorrateo teórico ni de una jornada supuesta.
- DistribucionManoObra registra una sola cantidad de minutos considerados por
  persona/orden/línea. El denominador suma esas distribuciones una vez.
- Los minutos de varias operaciones se acumulan dentro de esa distribución.
  La disponibilidad de una persona no se duplica entre líneas.
- Las sumas de minutos considerados y de minutos operativos de cada persona deben
  caber en su disponibilidad única. Por persona/orden/línea, los minutos operativos
  no deben exceder los considerados.
- Se utilizan las eficiencias individuales medidas; no se supone un 100 % faltante.
- Sin distribución válida, tiempos completos o eficiencia medida, o si se exceden
  o duplican minutos, el resultado es **No calculable**, con motivos concretos.
- No se sustituye el indicador por el promedio de cargas, capacidad o cumplimiento.

Las otras fórmulas se pueden analizar aunque esta eficiencia no sea calculable.

## Apoyo y escenarios independientes

src/services/support.service.js recomienda apoyo si existen habilidad activa,
eficiencia medida positiva, SAM válido, saldo confirmado y autorización explícita
para la persona, jornada y línea de destino. Las asignaciones naturales indican
sus líneas actuales; la línea habitual es una referencia para personas sin carga
natural asignada.

Para una operación: capacidad adicional = minutos restantes / SAM ajustado.
Para varias operaciones de una orden, se suman sus tiempos ajustados por prenda
incluyendo repeticiones. Las alternativas son mutuamente excluyentes: utilizan
el mismo saldo y no se suman ni modifican las asignaciones reales.

Un escenario de ausencias guarda su entrada y resultado separados del análisis
base. No modifica la disponibilidad real. Se calcula con los datos actuales de
la jornada, conservando los informes históricos.

## Migraciones y persistencia SQL Server

npm run db:migrate aplica, en orden:

1. scripts/sql/001-production-analysis.sql: catálogos y análisis original por estilo.
   Sus tablas, registros y consultas históricas se conservan.
2. scripts/sql/002-daily-orders.sql: modelo conjunto de jornada, órdenes, rutas,
   asignaciones, disponibilidad, minutos considerados, autorizaciones y resultados.
3. scripts/sql/003-admin-interface.sql: AreaId opcional en Operario y su llave foránea,
   más ImportacionDatos para auditar importaciones confirmadas. Solo deriva el módulo
   desde la línea cuando el módulo del operario está vacío.
4. scripts/sql/004-two-production-modules.sql: configura Línea 1 y Línea 2 para
   toda la planta. Retira únicamente las seis líneas de la semilla anterior sin
   referencias; cualquier fila con uso histórico se conserva desactivada.
5. scripts/sql/005-production-terminology.sql: cambia los nombres Módulo 1 y
   Módulo 2 a Línea 1 y Línea 2, conservando sus IDs y relaciones. Los informes
   históricos presentan la terminología actual sin modificar las capturas guardadas.
6. scripts/sql/006-worker-lines.sql: crea OperarioLinea, con una fila por pareja
   operario/línea y estado Activa. Copia las referencias únicas anteriores al crear
   la tabla; repetir la migración conserva las asignaciones retiradas por el usuario.
7. scripts/sql/007-line-operation-workers.sql: crea OperacionLineaOperario, con una
   fila por línea, operación y operario. Sus llaves foráneas requieren la participación
   y habilidad existentes. No genera responsables automáticamente.

La segunda migración agrega AreaProduccion y AreaId en Modulo/Operacion;
JornadaProduccion y DisponibilidadIndividual; OrdenDiaria y OrdenDiariaModulo;
RutaOperacionDiaria y AsignacionDiaria; DistribucionManoObra y AutorizacionApoyo;
AnalisisJornada, AnalisisJornadaOrden y resultados por persona, operación y línea.

Las llaves y restricciones mantienen cantidades, relaciones, JSON y rutas activas
únicas. La tarea diaria se obtiene de órdenes vinculadas y no se guarda como otro
total redundante. La configuración tiene tres módulos y dos líneas generales.
No se reconstruyen tablas ni se elimina información real de producción.

Las modificaciones de una jornada usan transacciones serializables y un bloqueo
de aplicación por jornada. Las rutas y asignaciones reemplazadas se desactivan,
conservando las filas anteriores. Un error revierte toda la escritura. La
administración de múltiples relaciones e importaciones tiene un bloqueo específico.

Las consultas son parametrizadas. Los decimales viajan como texto y se convierten
en SQL Server; los identificadores bigint se transportan como texto. Los resultados
y sus fracciones se guardan como JSON validado sin reducir su precisión a una escala
decimal de resumen. El pool es reutilizable y los errores HTTP no exponen credenciales.

Cada análisis conserva entrada, versión, huella SHA-256, resultados y detalle por
orden/operación/persona/línea. Repetir la misma entrada reutiliza el resultado.
Cambiar una eficiencia, cantidad o disponibilidad genera un nuevo análisis.
Editar los catálogos no altera las capturas anteriores.

## API de producción y catálogos

| Método y ruta | Función |
| --- | --- |
| GET /api/health | Salud HTTP; conserva {"status":"ok"}. |
| GET /api/health/database | Comprobación de SQL Server. |
| GET /api/styles y /api/styles/:id | Estilos, operaciones y candidatos naturales. |
| GET /api/catalogs/meta y /api/catalogs/:nombre | Metadatos y catálogos permitidos. |
| POST/PUT /api/catalogs/:nombre | Registro/edición mediante JSON y claves permitidas. |
| GET/POST /api/days | Consultar/crear jornadas. |
| GET/PUT /api/days/:id | Consultar/editar jornada. |
| PUT /api/days/:id/availability | Disponibilidad única por persona. |
| PUT /api/days/:id/labor-minutes | Distribución de minutos considerados. |
| PUT /api/days/:id/support-authorizations | Autorización explícita de apoyo. |
| POST /api/daily-orders | Registrar una PO con poNumber único, dayId, styleId, quantity y moduleIds. Si su línea está ocupada, queda en espera. Solo Administrador y Coordinador de área. |
| POST /api/daily-orders/:id/queue-position | Mover una PO en espera con lineId, position y revision; allowShared confirma una PO de varias líneas. Solo Administrador y Coordinador de área, con sesión y CSRF. |
| POST /api/daily-orders/:id/conclude | Concluir la PO con JSON {}, conservar su historial y activar la siguiente disponible de la línea en una sola transacción. Repetir la solicitud no duplica cierres ni adelanta la cola. |
| GET/PUT /api/daily-orders/:id | Detalle/edición de orden. |
| DELETE /api/daily-orders/:id | Eliminar orden y distribución sin análisis; conserva historia y responde 409 si tiene referencias. |
| PUT /api/daily-orders/:id/allocations | Operaciones, cantidades y minutos registrados. |
| POST /api/daily-analyses | Calcular conjuntamente todas las órdenes activas. |
| GET /api/daily-analyses/:id | Informe histórico inmutable. |
| GET /api/days/:id/analyses | Últimos 20 análisis base o escenarios de la jornada. |
| GET /api/styles/:id/analyses y /api/analyses/:id | Historial anterior por estilo. |

La solicitud de análisis contiene dayId y orderIds. orderIds destaca órdenes, pero
no libera cargas de otras órdenes activas. Se admiten opcionalmente
scenario: {name, absentWorkerIds} y
support: {workerId, moduleId, orderId, styleOperationIds}.

styleOperationIds distingue pasos concretos del estilo. operationIds también se
admite cuando no es ambiguo; ambas listas son excluyentes.

El antiguo POST /api/analyses responde 409 indicando usar jornadas. Se conserva la
lectura histórica y el motor anterior para compatibilidad. Las escrituras requieren
JSON y el origen local permitido. Valores inválidos responden 422; registros
inexistentes, 404; duplicados, 409; errores de SQL, 503 controlado.
Los catálogos se desactivan; las habilidades tienen un retiro seguro específico.
Los operarios sin registros de jornada o producción también pueden eliminarse
desde su lista o perfil, con confirmación.
La versión 0.2 añade autenticación multiusuario. Las escrituras autenticadas también
requieren el token CSRF de la sesión; ver la sección de usuarios e inicio de sesión.

## Administración y relaciones compartidas

Se revisó el historial local disponible (5767baa y c75dfcc). Solo contiene el
entorno inicial y el vaciado anterior, sin una interfaz administrativa recuperable.
La ampliación mejora la interfaz actual y conserva las funciones compatibles,
sin revertir el checkout ni sustituir la arquitectura.

Todas las pantallas utilizan la misma navegación lateral contraíble, encabezado,
estados, formularios modales, confirmaciones, tablas paginadas y diseño responsivo.
Los componentes se comparten en public/js/ui.js y public/css/admin.css.
El emblema transparente se sirve desde public/images/sacop-emblema.png y se muestra
en tamaño compacto junto al nombre SACOP en la barra lateral de todas las pantallas.
Al contraer el menú permanece el emblema; en móvil también aparece en la cabecera.
Sobre el menú oscuro se utiliza su presentación monocromática clara mediante CSS.
El logotipo completo y el emblema transparente se conservan en output/imagegen/.
La paginación es de presentación; no limita la cantidad de relaciones SQL.

Operación, trabajador, estilo, módulo y línea se relacionan por sus IDs y llaves
foráneas. El nombre/SAM de una operación se obtiene del catálogo; la eficiencia y
el indicador natural se obtienen de HabilidadOperario. Las habilidades adicionales
se distinguen de las actividades naturales y comienzan sin marca natural.

Después de guardar se vuelven a consultar los catálogos. Los selectores se actualizan
al volver a la pestaña o cuando otra pestaña del mismo origen guarda datos.
Los clics y el foco no recargan la pantalla. Las selecciones y cambios pendientes
de la ruta se conservan durante las actualizaciones del catálogo.
La ruta de un estilo conserva una sola relación por operación y representa las
repeticiones mediante EjecucionesPorPrenda. Su SAM acumulado se calcula en backend
con fracciones, incluyendo esas repeticiones. Reordenar usa secuencias temporales
dentro de una transacción para evitar colisiones con las restricciones únicas.

Para añadir operaciones se puede abrir /estilo-operaciones.html sin un ID y
seleccionar el estilo en la parte superior. Después se marcan las operaciones,
se pulsa Añadir seleccionadas y se guarda la ruta. Cambiar de estilo con cambios
pendientes requiere confirmar el descarte; cancelar conserva la ruta editada.
Cuando existe un único estilo activo, queda seleccionado automáticamente y sus
casillas están habilitadas. La búsqueda ignora espacios repetidos, saltos y espacios
no separables del Excel. Al añadir se indica que falta pulsar Guardar ruta del estilo.
La ruta se presenta por Secuencia. Al regresar a una pestaña sin ediciones pendientes
se recargan las relaciones guardadas externamente; las selecciones y ediciones
pendientes conservan su estado.

Desde Operaciones, cada fila activa también ofrece Añadir a estilo. Su formulario
permite elegir un estilo registrado, secuencia y ejecuciones por prenda. Guarda
solo esa relación y conserva los otros pasos. Si ya existe activa, dirige a su
ruta sin duplicarla; una relación desactivada puede reactivarse con el mismo ID.
Cuando no hay estilos registrados, la interfaz indica dónde registrarlos y mantiene
deshabilitado el guardado hasta elegir uno.

El retiro de una habilidad nunca elimina la operación:

- Si existen asignaciones o resultados históricos del trabajador, se desactiva.
- Si no tiene ese uso ni referencias, se permite eliminar solo la relación.
- Las operaciones y demás catálogos se conservan mediante desactivación.

**Eliminar operario** está disponible en la lista de operarios y en su perfil.
La confirmación identifica a la persona y su número de empleado. El borrado elimina
su perfil, habilidades y vínculos de líneas en una transacción, conservando las operaciones.
Si existen disponibilidades, asignaciones, distribuciones de mano de obra,
autorizaciones o resultados, responde 409 con un mensaje para desactivar el perfil.
Ese rechazo conserva todos los registros. Los bloqueos de SQL y la transacción
protegen frente a referencias nuevas durante el borrado; cualquier fallo revierte
los cambios. Un ID inexistente responde 404.

En **Módulos y líneas**, cada módulo ofrece **Asignar operaciones**, con búsqueda,
selección múltiple y paginación. Guardar cambia únicamente la clasificación AreaId.
Desmarcar una operación del módulo la deja pendiente; marcar una que pertenece a
otro módulo la mueve al seleccionado. Los SAM, rutas de estilos y habilidades
se conservan.

Cada línea ofrece **Asignar operarios**. En la lista de operarios y en cada perfil
también está **Asignar líneas**, para marcar Línea 1, Línea 2 o ambas. Retirar una
participación conserva las demás. El perfil mantiene una sola identidad y las
mismas habilidades y eficiencias. Los módulos mostrados en el perfil se obtienen
de las actividades naturales y de la clasificación de sus operaciones.

Los controles de personal utilizan la relación múltiple. El campo anterior
Operario.ModuloId se mantiene como referencia de compatibilidad cuando existe una
sola línea y queda vacío cuando hay cero o varias. Las escrituras validan la revisión
leída al abrir la ventana y rechazan con 409 cambios concurrentes. Toda la selección
se guarda en una transacción.

La pertenencia a una línea configura la participación del operario. Las cantidades,
minutos operativos y autorizaciones de apoyo siguen registrándose por jornada y
orden, conservando una sola DisponibilidadIndividual y las fórmulas existentes.

En cada línea, **Operaciones y responsables** abre directamente el estilo activo;
no presenta todo el catálogo como si perteneciera a ese estilo. Se puede cambiar
de estilo y definir responsables por operación. Sin responsables aparece
**Operario por definir**. Participar en ambas líneas no copia sus operaciones.
La selección admite habilidades medidas adicionales sin convertirlas en naturales.
Retirar una participación desactiva únicamente los responsables de esa línea;
el retiro seguro de habilidades y operarios también limpia esta configuración.

## Gráficas de carga por operario y estilo

En **Inicio → Órdenes**, abrir la línea de una orden y pulsar el nombre del
operario o la pestaña **Gráficas por operario**. El estilo y la línea se obtienen
de esa orden. La vista cruza las operaciones del estilo con las actividades naturales y los
responsables habituales de la línea de cada orden. Las habilidades adicionales
solo participan cuando se seleccionan explícitamente para esa operación. Presenta SAM, eficiencia individual, unidades, porcentajes estándar
y ajustado, minutos requeridos, carga acumulada, minutos restantes y una gráfica
circular con las contribuciones de las líneas y la capacidad disponible.

La proyección usa el motor conjunto existente, con estas reglas:

- Una operación que cabe en un puesto al 100 % y tiene un solo responsable habitual
  utiliza la cantidad de su orden por las ejecuciones de esa operación. Una
  eficiencia individual baja mantiene visible el déficit para completar la tarea y no activa por sí
  sola puestos adicionales.
- Cuando la meta exige varios puestos incluso al 100 %, las propuestas habituales
  nuevas reparten las unidades entre los responsables elegidos, según sus eficiencias
  medidas y las otras cargas conocidas. Si el saldo no se puede determinar, el
  reparto queda pendiente. Nunca se asigna la orden completa a cada persona.
- Las demás operaciones con varios responsables requieren indicar su reparto;
  la gráfica identifica las cantidades desconocidas como carga parcial.
- Las rutas y cantidades capturadas en la orden prevalecen sobre las propuestas.
  Si una orden admite varias líneas y no hay una línea inequívoca por operación,
  queda pendiente definir su ejecución.
- Cada persona conserva una sola disponibilidad para todas las líneas y órdenes.
  Se utiliza su disponibilidad individual; si falta, se identifica el tiempo de
  referencia de la jornada como base de la proyección. Las ausencias siguen en cero.
  La disponibilidad y las ausencias se configuran desde la jornada.
- Filtrar un estilo muestra sus actividades en la tabla y conserva las otras cargas
  activas de la persona en el total. No libera artificialmente su disponibilidad.
- Una clasificación de módulo todavía pendiente no impide estimar el tiempo de
  una actividad cuyo SAM, persona y línea general ya son conocidos. Esto no completa
  ni modifica la clasificación requerida por el análisis de producción registrado.

Las operaciones pendientes muestran sus opciones de asignación y unidades en
el mismo detalle de la orden. La proyección conserva el historial, las cantidades originales,
los SAM, las eficiencias y la fórmula de eficiencia global estimada.

### Ocupación por operación y área de mejora

En Inicio → Órdenes, cada operario conserva una sola jornada como referencia del
100 % de tiempo. La barra de ocupación usa azul para Línea 1 y naranja para Línea 2.
Cada línea se divide en tramos numerados por operación, con tonos de su mismo color;
el gris corresponde al tiempo por asignar. Pulsar un tramo, el nombre o **Ver operaciones**
abre sus actividades de todas las órdenes activas. Los números coinciden con los
de la tabla de esa ventana. La gráfica circular conserva los colores de cada línea.
Una sobrecarga mantiene los porcentajes reales y muestra la escala ampliada.

Ambas barras usan los mismos colores por línea y los mismos tonos y números por
operación: azul claro para Línea 1 y naranja para Línea 2. Cada línea muestra también
cuántas operaciones tiene asignadas el operario. La primera conserva la ocupación
por línea. La segunda, **Área de mejora**, toma **toda la jornada como 100 %** y
colorea el **Trabajo al estándar** con esos mismos colores. El tramo restante gris
rayado representa el **Área de mejora** de la jornada: suma la **Mejora por
eficiencia** y el **Tiempo por asignar** en un solo tramo y porcentaje. El tiempo
por asignar ya está incluido en ese total y se suma una sola vez. La ventana del
operario conserva el desglose de ambas causas y la leyenda por línea. Cada tramo de
operación de la segunda barra muestra su porcentaje respecto a toda la jornada.
Los indicadores debajo repiten el número de operación y su porcentaje para poder
leer también los tramos pequeños; conservan el acceso al detalle del operario.
Debajo de cada operación se muestra su **Área de mejora**, también como porcentaje
de la jornada: los minutos proyectados de esa operación menos su trabajo al
estándar, divididos entre la disponibilidad diaria. La suma de estas mejoras es
la parte por eficiencia del total. El tiempo por asignar se añade una sola vez al
total del operario. Por ejemplo, una operación que ocupa el 60 % de la jornada
con eficiencia del 80 % tiene 12 % de área de mejora de la jornada.

El cálculo considera únicamente las operaciones con unidades asignadas de los
estilos en órdenes activas, incluyendo las dos líneas. No incorpora otras habilidades
sin asignación ni operaciones con cero unidades. Está separado en
`src/services/worker-improvement.service.js`:

```text
TIEMPO_REQUERIDO_i = UNIDADES_i × SAM_i / (EFICIENCIA_i / 100)
FACTOR = mínimo(1, MINUTOS_DISPONIBLES / SUMA(TIEMPO_REQUERIDO_i))
MINUTOS_PROYECTADOS_i = TIEMPO_REQUERIDO_i × FACTOR
MINUTOS_AL_ESTANDAR_i = MINUTOS_PROYECTADOS_i × mínimo(EFICIENCIA_i, 100) / 100
MEJORA_OPERACION_PCT_i = (MINUTOS_PROYECTADOS_i - MINUTOS_AL_ESTANDAR_i) / MINUTOS_DISPONIBLES × 100
TRABAJO_AL_ESTANDAR_PCT = SUMA(MINUTOS_AL_ESTANDAR_i) / MINUTOS_DISPONIBLES × 100
MEJORA_EFICIENCIA_PCT = (SUMA(MINUTOS_PROYECTADOS_i) - SUMA(MINUTOS_AL_ESTANDAR_i)) / MINUTOS_DISPONIBLES × 100
TIEMPO_POR_ASIGNAR_PCT = (MINUTOS_DISPONIBLES - SUMA(MINUTOS_PROYECTADOS_i)) / MINUTOS_DISPONIBLES × 100
AREA_DE_MEJORA_TOTAL_PCT = MEJORA_EFICIENCIA_PCT + TIEMPO_POR_ASIGNAR_PCT
```

Los minutos proyectados se limitan proporcionalmente a una sola disponibilidad
diaria. No son minutos registrados ni se guardan como tiempo realmente trabajado.
La mejora por eficiencia depende del tiempo de cada operación; no se promedian las
eficiencias sin ponderarlas. El trabajo al estándar y el área de mejora suman
exactamente el 100 % de la jornada;
las cifras visibles se redondean únicamente para su presentación.

Por ejemplo, si las órdenes ocupan el 60 % de la jornada y la eficiencia es del
80 %, la segunda barra muestra **48 % de trabajo al estándar y 52 % de área de mejora**. El desglose de la ventana muestra **12 % por eficiencia + 40 % por asignar**.
El tiempo por asignar también se muestra en minutos y segundos. Representa falta
de carga registrada para las órdenes, no una medición de inactividad real.

Si faltan unidades, SAM, eficiencia o una distribución válida, el conjunto muestra
**Por definir**; los tiempos desconocidos no se consideran automáticamente sin
asignar. Ausencias, falta de disponibilidad y eficiencia cero se identifican sin
inventar porcentajes. Si existe jornada y no hay unidades asignadas, se muestra
100 % por asignar, sin suponer una eficiencia. Si hay sobrecarga, el tiempo por
asignar es cero y la primera barra mantiene visible el exceso.

Las eficiencias mayores al 100 % conservan sus cifras en las operaciones; su aporte
en la segunda barra se limita al tiempo asignado de cada operación. No absorben
tiempo sin carga ni ocultan la mejora pendiente de otra operación. La tabla mantiene
la mejora de eficiencia individual respecto al 100 % de cada operación, mientras
que la barra expresa sus contribuciones respecto a toda la jornada.
Cambiar unidades recalcula la proyección;
solo **Guardar análisis** confirma las modificaciones.

Este indicador individual de rendimiento proyectado no modifica la fórmula
**EFICIENCIA GLOBAL ESTIMADA** pendiente de validación por ingeniería. Esta última
continúa requiriendo minutos explícitamente registrados y una distribución válida
de mano de obra por línea.

### Avisos de deficiencia y sobrecarga de trabajo

En Órdenes y en las gráficas del operario, cuando falta tiempo para completar la
tarea aparece un aviso visible con el motivo y los minutos faltantes:

- **Deficiencia para completar la tarea** si alguna de sus operaciones asignadas
  tiene eficiencia menor al 100 %.
- **Sobrecarga de trabajo** si todas esas operaciones tienen eficiencia del 100 %
  o más y la carga todavía excede la jornada.

El aviso de deficiencia muestra la **eficiencia actual estimada**, la **eficiencia
requerida** y el **incremento de eficiencia requerido**, expresado en puntos
porcentuales. Para el conjunto de operaciones asignadas:

```text
EFICIENCIA_ACTUAL_ESTIMADA = MINUTOS_ESTANDAR / MINUTOS_REQUERIDOS_ACTUALES × 100
EFICIENCIA_REQUERIDA = MINUTOS_ESTANDAR / MINUTOS_DISPONIBLES × 100
INCREMENTO_REQUERIDO_PP = máximo(0, EFICIENCIA_REQUERIDA - EFICIENCIA_ACTUAL_ESTIMADA)
TIEMPO_FALTANTE = máximo(0, MINUTOS_REQUERIDOS_ACTUALES - MINUTOS_DISPONIBLES)
```

Por ejemplo, una tarea de 600 minutos estándar, eficiencia del 50 % y una jornada
de 680 minutos requiere una eficiencia media de **88.24 %**: faltan **38.24 puntos
porcentuales** y, con la eficiencia actual, **520 minutos**. Es una referencia media
del conjunto de sus operaciones; no significa aumentar todas ellas en los mismos
puntos. No corresponde a la fórmula de eficiencia global por línea de ingeniería.

La clasificación revisa cada eficiencia individual sin redondearla previamente;
un promedio del 100 % no oculta operaciones inferiores al estándar. Si la eficiencia
requerida supera el 100 %, se conserva el resultado y se indica revisar la
distribución de la carga. Si la tarea ya cabe en la jornada, no aparece este aviso.
Los datos incompletos, las ausencias, la falta de disponibilidad y las eficiencias
cero conservan sus estados específicos; no se inventa una brecha calculable.
Los cálculos de carga, producción y área de mejora conservan sus valores.

### Puestos en paralelo y equilibrio de la meta

El servicio independiente src/services/operation-capacity.service.js determina
primero si una operación necesita varios puestos con eficiencia de referencia del
100 %. Utiliza las unidades requeridas del estilo, incluyendo sus ejecuciones por
prenda, y los minutos de la jornada:

```text
UNIDADES_COMPLETAS_POR_PUESTO = piso(MINUTOS_JORNADA / SAM)
PUESTOS_MINIMOS = techo(UNIDADES_REQUERIDAS / UNIDADES_COMPLETAS_POR_PUESTO)
```

Solo si el mínimo supera uno aparece el aviso y **Equilibrar reparto** en esa
operación. El mínimo supone puestos disponibles durante toda la jornada al 100 %;
las eficiencias medidas, ausencias y las otras cargas pueden exigir más personas.
Si un puesto no completa ni una unidad en la jornada, no se inventa un número de
puestos que resuelva esa limitación.

Por ejemplo, DESHEBRAR Y REVISAR PRENDA COMPLETA, con SAM 2.4637 y 680 minutos,
permite 276 unidades completas por puesto al 100 %. Para 1000 prendas necesita
al menos cuatro puestos. Con eficiencias 95 %, 95 %, 85 % y 95 %, y sin otras
cargas, el reparto propuesto es 257, 257, 229 y 257: suma las mismas 1000 prendas.

**Equilibrar reparto** actúa solo sobre las personas seleccionadas con habilidad
registrada. Su capacidad es el saldo de su única disponibilidad diaria, después
de descontar las otras operaciones y líneas, dividido entre SAM / eficiencia
decimal. Distribuye unidades enteras para equilibrar su ocupación total sin
rebasar ese saldo. Si la capacidad no alcanza, muestra las unidades faltantes;
si faltan eficiencias o repartos necesarios, deja el cálculo pendiente.

Las cantidades capturadas y los borradores manuales se conservan hasta pulsar
**Equilibrar reparto**. Tanto el reparto automático de nuevas propuestas como el
solicitado con el botón se guardan únicamente al pulsar **Guardar análisis**.
Añadir puestos conserva una sola operación del estilo y no cambia su SAM, sus
ejecuciones por prenda, las habilidades ni los minutos realmente trabajados.

Al elegir un estilo en Órdenes diarias se consulta su ruta existente y se presentan
su resumen y líneas de los módulos correspondientes. No se vuelven a capturar sus
operaciones. La fecha y los minutos de referencia se editan en la jornada compartida;
la disponibilidad efectiva sigue siendo individual y única.

Los informes históricos de líneas, cuellos y recomendaciones presentan capturas guardadas con
fecha e ID. Calcular con datos actuales crea/reutiliza el análisis conjunto del
motor existente. Los cambios de catálogo no reescriben capturas anteriores.

## Importación CSV controlada

1. Abrir Integración de datos y seleccionar el tipo de archivo.
2. Seleccionar un CSV de hasta 2 MB y su codificación (UTF-8 o Windows-1252).
3. Leer sus columnas. El sistema detecta coma, punto y coma o tabulador como
   delimitador y admite BOM, celdas entre comillas, comillas escapadas y saltos internos.
4. Relacionar columnas con campos. Las columnas no mapeadas se ignoran.
5. Indicar separador decimal y unidad de eficiencia: porcentaje (42 / 42 %) o
   fracción decimal (0.42 equivale a 42 %). No se infiere una eficiencia faltante.
6. Para estilos, autorizar expresamente el uso del orden de filas como secuencia
   o del valor 1 como ejecuciones por prenda, si faltan esas columnas.
7. Validar y revisar nuevos registros, existentes, cambios, duplicados y errores.
8. Corregir todos los errores. Cada actualización existente comienza sin autorizar.
9. Marcar únicamente las actualizaciones deseadas, confirmar la revisión y aceptar
   la ventana de confirmación. La escritura se realiza en una transacción.

| Tipo | Información y referencias |
| --- | --- |
| Operaciones | Código y nombre reales, SAM obligatorio; módulo y estado opcionales. No genera códigos faltantes. |
| Personal y habilidades | Operario existente o número/nombres/apellidos de uno nuevo; una operación por fila con eficiencia medida para habilidades nuevas. |
| Actividades naturales | Operario y operación existentes; reutiliza una eficiencia medida o exige proporcionarla. |
| Operaciones, módulos y líneas | Operación y módulo/línea existentes; actualiza módulo y referencia de catálogo, sin crear rutas de órdenes. |
| Estilos y operaciones | Estilo existente o código/nombre para crearlo; operación existente, secuencia y ejecuciones por prenda. |
| Responsables por operación y línea | Operario, línea y habilidad existentes; participación y responsable activos o inactivos; eficiencia opcional sujeta a revisión. |

Las referencias del CSV pueden ser ID, código o un nombre inequívoco; se resuelven
a IDs antes de persistir relaciones. Para resolver coincidencias ambiguas se admiten
prefijos ID:, CODIGO: y NOMBRE:. No se utiliza coincidencia aproximada para adivinar
una operación. Los nombres que no existan se informan para revisión.

Las filas idénticas de la misma clave se consideran una sola vez. Claves duplicadas
con datos contradictorios, referencias inválidas, secuencias repetidas, SAM inválido
o una eficiencia necesaria faltante impiden importar. Una habilidad puede aparecer
en varias filas de personal, manteniendo un solo trabajador.

Un archivo con varias columnas de habilidades se puede mapear por pares de
operación/eficiencia en validaciones separadas, o normalizar a una relación por fila.
No se interpretan instrucciones presentes en celdas; solo datos de campos mapeados.

La vista previa no escribe. El backend firma la validación y verifica otra vez el
estado de los catálogos al confirmar. Si cambiaron, exige validar de nuevo. La firma
de vista previa deja de ser válida al reiniciar el servidor. ImportacionDatos guarda
huella, tipo, fecha y conteos de la operación confirmada; repetir una confirmación
ya registrada reutiliza el resultado sin duplicar escrituras.

## Endpoints administrativos nuevos

| Método y ruta | Función |
| --- | --- |
| GET /api/admin/data | Catálogos compartidos desde SQL Server. |
| GET /api/admin/overview | Indicadores administrativos reales. |
| POST /api/admin/worker-loads/preview | Calcula el borrador y las opciones con carga global sin escribir datos. |
| POST /api/admin/worker-loads/balance | Recibe input, orderId, styleOperationId y revision; devuelve un reparto en borrador sin escribir datos. |
| POST /api/admin/worker-loads/preparation | Guarda la distribución de una PO en espera con input, orderId y la revisión de su previsión; requiere Administrador, Coordinador de área o Ingeniería, sesión y CSRF. |
| POST /api/admin/worker-loads/save | Exige confirmación y revisión vigente; guarda los repartos confirmados y el análisis en una transacción. |
| GET /api/admin/operations?minutes=VALOR | Operaciones y tarea estándar de referencia calculada en backend. |
| GET /api/admin/workers/:id | Perfil y habilidades con datos del catálogo. |
| DELETE /api/admin/workers/:id | Eliminar perfil y habilidades sin uso; rechaza registros de jornada o producción con 409. |
| PUT /api/admin/workers/:id/skills | Añadir/editar múltiples habilidades en una transacción. |
| DELETE /api/admin/workers/:id/skills/:operationId | Retirar relación sin uso o desactivarla conservando historia. |
| GET /api/admin/styles/:id/operations | Ruta, repeticiones y SAM acumulado. |
| PUT /api/admin/styles/:id/operations | Guardar relaciones y reordenar sin duplicar operaciones. |
| GET /api/admin/modules/:id?dayId=ID | Línea, trabajadores, operaciones, estilos y órdenes vinculadas. |
| GET/PUT /api/admin/areas/:id/operations | Consultar/asignar operaciones de un módulo; PUT recibe operationIds y revision. |
| GET/PUT /api/admin/modules/:id/workers | Consultar/asignar operarios de una línea; PUT recibe workerIds y revision. |
| GET/PUT /api/admin/workers/:id/lines | Consultar/asignar las líneas de un operario; PUT recibe lineIds y revision. |
| GET /api/admin/analyses?dayId=ID | Historial de análisis base y extraordinarios. |
| GET /api/imports/meta | Tipos de importación y campos admitidos. |
| POST /api/imports/inspect | Leer encabezados y proponer mapeo, sin escrituras. |
| POST /api/imports/preview | Validar y generar vista previa firmada. |
| POST /api/imports/commit | Aplicar solo inserciones y actualizaciones autorizadas. |

El CRUD individual reutiliza POST/PUT /api/catalogs/:nombre. Las escrituras múltiples
y las importaciones son transaccionales y parametrizadas. No se sustituyen los
servicios daily-engine, global-efficiency ni support.

## Pruebas y validación

```sh
npm test
```

Resultado de esta entrega: **207 pruebas automatizadas aprobadas, sin fallos**.
Se conservan las pruebas del motor y se amplían las administrativas, de importación
y de flujos completos entre la interfaz, API y repositorios en memoria.
El borrado de operarios verifica confirmación/cancelación, selección de una sola
persona, conservación del catálogo e historial, validación del ID, origen permitido
y reversión de la transacción ante errores.
El borrado de órdenes cubre cancelación, actualización de conteos y formulario,
la última orden, IDs bigint, protección del historial, parámetros, dependencias
y reversión completa ante conflictos o fallos de SQL.
La estructura verifica clasificación de operaciones, selección entre páginas y
búsquedas, participación de una persona en ambas líneas, retiro de una sola
participación, actualización de lista/perfil y rechazo de cambios concurrentes.
El flujo unificado verifica creación de 500 prendas para Línea 1, selección de
habilidades adicionales, gráfica dentro de la orden, ausencia de guardado automático
y confirmación explícita. El caso 60 % ocupado + 30 % asignado = 10 % libre se
comprueba con dos órdenes y una sola jornada. También verifica responsables
independientes por operación y línea, importación
atómica de MM1/MM2, eficiencias actualizadas solo con autorización, exclusión de
operaciones ajenas al estilo y gráficas por operario sin escrituras operativas.

Se verifican las doce fórmulas, acumulación entre órdenes/estilos/líneas, tres o
más actividades, repeticiones, cantidades compartidas, ausencia, eficiencia
faltante/cero/superior a 100, SAM inválido, sobrecarga, recálculo y precisión exacta.
También se prueban eficiencia global, minutos duplicados, autorizaciones, apoyo,
snapshots, rollback, parámetros, pool, certificados y los escenarios independientes.

Caso obligatorio: **ambas órdenes contienen ambas operaciones**. Con órdenes de
1000 y 200 prendas, 680 minutos, SAM 0.2508 al 92 % y SAM 0.238 al 100 %:

| Indicador | Resultado aproximado |
| --- | ---: |
| Tarea diaria acumulada | 1200 prendas |
| Carga estándar | 86.2588 % |
| Minutos ajustados | 612.7304 |
| Carga acumulada | 90.1074 % |
| Minutos restantes | 67.2696 |
| Capacidad disponible | 9.8926 % |
| Sobrecarga | 0 % |

Si cada estilo solo contiene una operación distinta, el cálculo usa únicamente
esa operación para su orden; ese caso tiene su propia prueba.

Se verificaron SQL Server, las páginas y endpoints administrativos, así como la
migración y estructura: **29 tablas y 52 llaves foráneas**.
Se compilaron otras **29 consultas** mediante metadatos SQL, sin ejecutar sus
escrituras, y se comprobó el bloqueo administrativo real.
La escritura real de un operario en ambas líneas se comprobó dentro de una
transacción revertida obligatoriamente, preservando las asignaciones reales.

La revisión visual utiliza Chrome headless con un perfil temporal, en escritorio
y móvil de 390 píxeles, sin usar la pantalla ni el perfil del usuario. Las pruebas
de interfaz verifican registro de operaciones compartidas, selección múltiple,
habilidades individuales, ruta de estilos, paginación, confirmaciones CSV,
dashboard y creación de casos extraordinarios.

La ampliación administrativa original conservó los servicios de cálculo y .env.
La versión daily-load-2 mantiene las fórmulas y separa la clasificación de módulo
de la línea ejecutora. Las pruebas
automatizadas usan datos sintéticos únicamente en memoria. La carga posterior
del catálogo real de operaciones se detalla a continuación.

## Corrección de selección y líneas de producción

La paginación procesa únicamente botones de página. El estado de la tabla también
usa data-grid-page, por lo que buscar cualquier ancestro con ese atributo confundía
el clic en una casilla con un cambio de página. Se corrigió el selector de eventos
y se verificó con clics físicos simulados en Chrome headless, además de pruebas DOM.
Las casillas, selectores y campos de repeticiones conservan su estado.

Línea 1 y Línea 2 pueden ejecutar operaciones de distintos módulos. El módulo se
obtiene de la operación; no se deduce de la línea ni se inventa cuando falta.
Las líneas con una restricción de módulo anterior siguen validándola por compatibilidad.
Las órdenes, asignaciones, perfiles y vistas admiten las líneas generales.
Se comprobó una sola disponibilidad de 680 minutos y la carga de 90.1074 % del caso
obligatorio al trabajar con módulos distintos en una o dos líneas.

La migración se repitió sin recrear las seis líneas anteriores. Se conservaron
133 operaciones, el estilo registrado y el historial de importación.

## Catálogo de operaciones importado

Se incorporó Operaciones.xlsx, hoja Sheet1, rango A2:D134, mediante el flujo
transaccional de importación existente. Se conservaron los códigos, nombres,
descripciones proporcionadas y valores de SAM; el Excel original no se modificó.

- Importación auditada: ID 1, tipo operaciones.
- Operaciones nuevas: 133; actualizaciones de registros existentes: 0.
- Códigos y nombres únicos: 133; ninguna diferencia en la comparación de los SAM.
- Descripciones proporcionadas: 2; las 131 vacías permanecen sin inventar contenido.
- El archivo no contiene módulos o líneas: sus relaciones quedan pendientes.

Durante esta carga se corrigió la lectura de catálogos de admin.service.js para
mantener un orden determinista de claves. La huella de validación ya no depende
del orden de finalización de consultas SQL paralelas. Una prueba reproduce esa
variación y verifica que coincida con la lectura dentro de una transacción.
Se mantiene el rechazo cuando los datos realmente cambian después de validar.

## Operaciones del estilo CABALLERO

Se relacionaron las 68 operaciones de Libro1.xlsx, Hoja1, A2:A69, con el estilo
MBYAR4D4T50---OWHI CABALLERO indicado en A1. La importación auditada ID 2 creó
68 relaciones EstiloOperacion, con secuencias 1 a 68 y una ejecución por prenda.
El «(2)» del nombre se trató como el texto accidental que el usuario había aclarado,
sin multiplicar las ejecuciones. No hubo operaciones repetidas en el archivo.

Se reutilizaron los registros y SAM del catálogo: 64 nombres coincidieron al
normalizar espacios y cuatro se relacionaron explícitamente por su escritura
y por el contexto CABALLERO:

| Nombre del archivo | Registro del catálogo |
| --- | --- |
| MARCAR VISTAS | DM-008 · MARCAR VISTA |
| PRESILLAR SECRETA | CB-007 · PRESILLAR SECRETA CABALLERO |
| PEGAR VISTA A MANTA (2) | DM-010 · PEGAR VISTA EN MANTA |
| CORTAR EN DOBLADILLO DE BOLSA TRASERA | DM-017 · CORTAR DOBLADILLO DE BOLSA TRASERA |

Se comprobaron por ID la secuencia completa y cada relación. El SAM estándar
acumulado es 28.4648 minutos por prenda. El catálogo conserva sus 133 operaciones
y sus SAM; el archivo de origen permanece intacto.

## Personal, habilidades y actividades naturales importadas

Se importó la hoja PERSONAL HABILIDADES de Machote_Original_Con_Ejemplos
actualizado.xlsx, A3:I291. La carga auditada ID 3 creó 76 perfiles y 281 habilidades,
sin modificar perfiles existentes ni los demás catálogos.

- Personal: 74 activos y 2 desactivados, respetando H259 y H261.
- Habilidades: 127 naturales y 154 adicionales; 2 habilidades quedan inactivas
  junto con los perfiles desactivados.
- Las actividades naturales se identificaron por el relleno amarillo de la celda
  que contiene la operación, incluida la información al margen en G. El amarillo
  de una nota no se aplica a otra operación de la misma fila.
- Los números de empleado se conservaron como texto, con ceros iniciales y los
  identificadores provisionales proporcionados en el archivo.
- Se respetaron los encabezados: C es apellido materno y D es apellido paterno.
  El apellido materno vacío permanece vacío.
- Las eficiencias con formato porcentual real se convirtieron de decimal a
  porcentaje. F64, F65 y F70 ya contienen 95, 90 y 100 con un símbolo % literal;
  se conservaron esos valores. Para F124 se aplicó el 42 % confirmado por el usuario.
- Se incluyeron cuatro habilidades adicionales de las anotaciones G134, G143,
  G208 y G268, con sus eficiencias y marcas naturales.

Las 292 relaciones candidatas (284 filas principales y 8 anotaciones) se
reconciliaron con 281 relaciones guardadas y 11 correspondencias pendientes,
según la indicación expresa del usuario. De las pendientes, 5 están marcadas
como naturales. Sus ubicaciones son E83:E84, E92:E94, E256, E282, G150,
G155:G156 y G166. Revisar entrepierna se conserva pendiente y separada de
Revisar engargolado de entrepierna.

Se verificaron por número de empleado y por ID de operación todas las eficiencias,
estados y marcas naturales guardadas. Los números de empleado y las parejas
operario/operación son únicos. El archivo original conserva su contenido y formato.

## Clasificación de operaciones por módulo

Se aplicó la columna G de la hoja OPERACIONES del mismo archivo. La importación
auditada ID 4 actualizó únicamente AreaId de 90 operaciones existentes:

| Módulo | Operaciones |
| --- | ---: |
| Preparación delantero | 30 |
| Preparación trasero | 35 |
| Ensamble | 25 |

Por la corrección expresa del usuario, las 18 operaciones rotuladas PANEL DELANTERO
pertenecen a Preparación trasero, junto con las otras 17 indicadas para ese módulo.
Las 38 PREPARACIONES EXTERNAS permanecen sin módulo. También se dejaron pendientes,
con autorización del usuario, las cinco operaciones sin clasificación en el archivo:
pegado de bolsa en desembragable, pegar vista en cover, planchar bolsa secreta,
control de entregas y moldes y control de agujas.

Las dos filas repetidas sin código ni módulo se resolvieron contra sus operaciones
existentes y conservaron la clasificación proporcionada en las filas completas.
Se conservaron los 133 registros del catálogo, sus SAM, 76 trabajadores,
281 habilidades y 68 relaciones del estilo. El archivo fuente permanece intacto.
Ese archivo anterior no distribuía operarios entre líneas. La distribución posterior
se cargó desde el archivo PARA YAEL descrito a continuación, usando los mismos perfiles.

### Distribución habitual MM1 / MM2 — 7 de diciembre de 2026

Fuente de solo lectura: Machote_Original_Con_Ejemplos actualizado PARA YAEL.xlsx,
hoja PERSONAL HABILIDADES, A1:H294. La marca de la columna G corresponde a cada
operación: MM1 es Línea 1, MM2 es Línea 2 y MM1 MM2 participa en ambas. Las celdas
sin marca no se propagan desde otra operación. Se conservó el archivo original.

- 141 asignaciones activas por operación: 77 en Línea 1 y 64 en Línea 2.
- 55 personas en Línea 1 y 31 en Línea 2; 12 comparten ambas con un solo perfil.
- Las cuatro relaciones de las dos personas desactivadas se conservaron inactivas.
- La participación anterior de Angélica en Línea 2 se retiró para respetar las marcas
  actuales del archivo, que solo le asignan operaciones en MM1.
- Se actualizó al 100 % la eficiencia de la empleada 00014637 para DM-037,
  PEGAR BOLSA DELANTERA, con autorización expresa del usuario. Las demás eficiencias
  y las marcas naturales existentes no se modificaron durante esta carga.
- REVISAR ENTRE PIERNA, Salvador Pizana Cruz, E258:G258, sigue pendiente: no se
  equipara a REVISAR ENGARGOLADO DE ENTREPIERNA porque son actividades distintas.

Importación auditada 5, tipo distribucion-lineas: 234 relaciones insertadas,
dos actualizaciones autorizadas y una relación existente conservada. No generó
perfiles, habilidades, órdenes, unidades diarias ni minutos de trabajo adicionales.
Los campos CSV son OperarioId, ModuloId, OperacionId, ParticipaEnLinea, Activa y
EficienciaActual. Un registro sin OperacionId puede retirar la participación.
Las actualizaciones necesarias deben autorizarse; si falta una participación
requerida, se revierte la importación completa.

Verificación de las gráficas con las órdenes reales de 1000 y 400 prendas:
71 operarios con actividades del estilo, 46 con carga completa calculable; las
restantes gráficas señalan la distribución pendiente. Se revisó la selección de
una persona y ambas líneas mediante DOM y solicitudes GET, sin usar la pantalla
del usuario ni escribir asignaciones de prueba en la base.

## Preparaciones externas

La migración `015-external-preparations.sql` registra **Preparaciones externas**
como módulo y clasifica allí las operaciones que todavía no tenían módulo.
Conserva sus identificadores, SAM, estilos, habilidades y eficiencias. No asigna
personas ni líderes automáticamente.

En **Inicio**, el apartado **Preparaciones externas** aparece únicamente cuando
una orden activa usa un estilo con operaciones activas de este módulo. Separa
Línea 1 y Línea 2 y muestra la orden, el estilo, los operarios y el líder de captura.
Las operaciones se administran desde ese apartado; sus cargas siguen incluidas
en la jornada única del operario y en sus gráficas.

1. Incluye las operaciones necesarias en la ruta del estilo y crea o activa su orden.
2. En Inicio, selecciona la línea y pulsa **Asignar responsables**.
3. Elige personas con habilidad y eficiencia registradas, distribuye sus unidades
   y elige una cuenta activa de **Líderes de línea** para los bihorarios.
4. Confirma con **Guardar responsables**. Esta acción guarda la asignación;
   no crea un análisis. Los análisis siguen guardándose mediante su botón propio.

Para que una sola persona reporte **todas las Preparaciones externas de una línea**,
selecciona Línea 1 o Línea 2 y pulsa **Asignar líder a toda la línea**. Elige una
cuenta activa de Líderes de línea y confirma con **Asignar a toda la línea**. El
botón abarca todas las operaciones externas activas de esa línea en la jornada
seleccionada, incluidas las ocultas por la búsqueda. La otra línea conserva su
responsable. El selector por operación sigue disponible para las excepciones.

Esta acción cambia el líder de captura y conserva los operarios, sus unidades,
sus eficiencias y la distribución habitual. El líder mantiene su módulo habitual
y recibe únicamente las externas de la línea asignada. La asignación valida la
revisión vigente y se guarda completa en una transacción mediante
`PUT /api/progress/external-preparations/leader`, con sesión autorizada y CSRF.
Reutiliza `ResponsablePreparacionExterna`; las cuentas de Administrador, Ingeniería
y Coordinador de área pueden administrarla.

Ingeniería, el Administrador y el Coordinador de área pueden administrar estas
asignaciones. El líder conserva su módulo habitual y, al elegir Preparaciones
externas en su pantalla de captura, recibe exclusivamente las operaciones,
órdenes y líneas que se le asignaron. El permiso se retira al cambiar de líder,
desactivar la cuenta, retirar la operación del estilo o concluir la orden.
Las capturas anteriores conservan quién reportó y qué operarios estaban asignados.

Se mantienen los acumulados diarios, los diez minutos de captura, la separación
por línea, el avance por bihorario y las alertas existentes. No se generan faltas
de cortes cerrados antes de asignar al líder. El Coordinador de área configura
la comida de Preparaciones externas en **Jornada y bihorarios** cuando este
módulo está en uso; sin esa comida, su meta temporal queda pendiente de cálculo.
Si no hay cuentas activas de líderes, la ventana explica que el Administrador debe
activar, restaurar o crear la cuenta antes de seleccionarla. El Administrador tiene
un enlace a **Usuarios y accesos**; las cuentas eliminadas se recuperan desde su
filtro y vuelven desactivadas hasta que se confirme su activación.

## Solución de problemas

- **503 / SQL no disponible**: revisar .env, instancia, autenticación, permisos y
  controlador ODBC. Reiniciar después de cambiar .env.
- **Faltan tablas/columnas**: ejecutar npm run db:migrate con permisos suficientes.
- **Certificado**: configurar uno válido; producción no permite omitir su validación.
- **Sin estilos/órdenes**: registrar datos reales; la instalación no agrega ejemplos.
- **Ruta incompleta**: indicar módulo de la operación y una línea ejecutora vinculada
  a la orden.
- **Distribución pendiente/excesiva**: registrar unidades que cubran prendas ×
  repeticiones. Una marca de actividad natural no equivale a cantidad asignada.
- **Disponibilidad faltante**: registrarla una vez en la configuración de jornada.
- **Eficiencia global no calculable**: completar tiempos y eficiencias; corregir
  sumas que excedan la disponibilidad o los minutos considerados.
- **Informe desactualizado**: recalcular; el historial conserva las entradas originales.
- **Sin apoyo**: revisar saldo confirmado, habilidad, eficiencia y autorización.
- **CSV inválido**: revisar codificación, delimitador, mapeo, referencias y unidades.
  Corregir todas las filas con error y validar de nuevo.
- **Validación CSV vencida**: volver a previsualizar después de cambios de catálogo
  o de reiniciar el servidor.
- **Cambios pendientes en una ruta**: guardar antes de cambiar de página. Los filtros
  no eliminan las operaciones ocultas de la ruta.

## Archivos principales

- src/config/database.js y src/config/catalogs.js: conexión y metadatos.
- src/services/daily-engine.js, global-efficiency.service.js, support.service.js:
  motor existente; conserva las fórmulas y la jornada única.
- src/services/daily.service.js y src/repositories/daily.repository.js:
  validaciones y persistencia de producción.
- src/services/admin.service.js, src/repositories/admin.repository.js,
  src/controllers/admin.controller.js, src/routes/admin.routes.js: administración.
- src/services/import.service.js, src/utils/csv.js y src/routes/import.routes.js:
  lectura, validación y confirmación de CSV.
- public/*.html, public/js/ui.js, admin.js, orders.js, reports.js, imports.js y
  public/css/admin.css: navegación, captura y presentación.
- public/js/detail.js, day-settings.js, worker-loads.js, analysis.js y analysis-view.js:
  interfaces de producción conservadas e integradas al diseño compartido.
- scripts/migrate.js y scripts/sql/*.sql: migraciones de estructura
  y configuración con conservación de referencias históricas.
- tests/*.test.js y tests/*.fixture.cjs: pruebas de permisos, producción,
  cálculos, captura, cola de PO, interfaz y compatibilidad con direcciones anteriores.

Se trabaja en develop-Yael, conservando el entorno existente, sin crear ramas,
commits ni push.

La [depuración del 16 de diciembre de 2026](docs/DEPURACION_2026-12-16.md)
documenta los archivos retirados, la conservación de las direcciones antiguas,
el retiro del cálculo anterior y la revisión de integridad de SQL Server.
Los cálculos vigentes utilizan `daily-engine.js`; las consultas de análisis
históricos conservan su compatibilidad.
