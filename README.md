# Kiroku

**MVP local con datos sintéticos.** Abrí [Kiroku](http://127.0.0.1:4317) y elegí «Entrar a la demo». Cualquier persona con acceso local puede iniciar esta sesión. No uses información médica real ni expongas el servicio a una red. El modo demo no comprueba la identidad del dueño.

## Ejecutar en la Mac

Con Node 22.21 o compatible, npm y Docker Compose v2, desde la raíz del repositorio.

```sh
npm ci
npm run setup
npm run dev
```

`setup` genera un .env privado si no existe, levanta PostgreSQL 17 en 127.0.0.1:55439 y aplica las migraciones. `dev` compila y sirve la interfaz y la API en 127.0.0.1:4317. No hay recarga automática. Al iniciar con la base vacía se generan seis estudios, con PDF y capturas abstractas. Tras la primera compilación, podés volver a arrancar con `docker compose up -d --wait && npm start`. Detené Node con Ctrl+C y la base con `docker compose stop`. El volumen kiroku-local_data y la carpeta privada .local/files deben conservarse juntos.

### Despliegue y copias ZIP

Para un NAS usá la [guía de producción con Cloudflare Tunnel y Google](docs/nas.md). El túnel se activa por separado. Las copias ZIP se guardan sin cifrar.

Seguí la [guía de copia y recuperación](docs/backups.md) para probar con `npm run backup:drill` y recuperar una instalación. `npm run backup` usa el perfil privado incluso si la interfaz está en modo demo. Para copiar sólo ejemplos usá `npm run backup -- --profile demo`. Las copias son manuales.

Para probar una versión sin modificar la base local, ejecutá `npm run test:baseline`. Consultá los [requisitos y la referencia de regresión](docs/etapa-0.md).

### Perfil médico y navegación opcional

**Si venís de la etapa 2**, esta versión requiere la migración 010. Desde la etapa 1 también se aplican 008 y 009. La actualización es necesaria incluso en la vista clásica. Con PostgreSQL activo y el servidor detenido, [creá y verificá las copias](docs/backups.md) de los esquemas que uses. En una actualización local ejecutá lo siguiente antes de iniciar la app.

```sh
npx prisma generate
npm run migrate
npm run build
```

El migrador local actualiza demo y privado. Se crea un perfil principal por cuenta. Los estudios conservan sus IDs y se asocian a ese perfil sin interpretar los archivos. Si archivaste estudios de personas distintas, revisá su pertenencia antes de usar el resumen. Todavía no hay perfiles familiares ni traslado entre personas.

En el piloto, **Perfil** permite editar datos personales, cobertura, contacto, alergias y reacciones, medicación, condiciones, antecedentes y hábitos. Registrá peso y altura en **Mediciones** con su fecha. El resumen toma los últimos valores de cada tipo y calcula el IMC cuando hay ambos. Las fechas visibles permiten distinguir mediciones de días distintos.

**Emergencia** muestra una versión para imprimir con identidad, grupo, alergias, medicación activa, condiciones actuales, contacto y cobertura. Revisá los datos y las notas incluidas antes de imprimir. No se almacena una copia sin conexión. La ficha está limitada a la sesión del titular y no forma parte de los enlaces a estudios ni de las herramientas de agentes. En demo cualquier usuario local puede entrar como titular. Usá exclusivamente datos sintéticos.


En **Historial** se ordenan los estudios, los registros del perfil y los eventos por fecha, con los registros sin fecha al final. El navegador arma páginas de 12 resultados a partir de los datos cargados. Desde **Agregar** podés registrar consultas, síntomas, tratamientos, cirugías e internaciones, o abrir el editor habitual de estudios. Podés indicar la fuente, separar indicaciones documentadas de notas personales y vincular estudios existentes a una consulta. Si editás la fecha del estudio, cambia de lugar en la cronología.

La búsqueda del Resumen abre el Historial. Buscá por metadatos y combiná filtros de tipo, año, especialidad, profesional e institución. El **Directorio** permite ir a los registros de un profesional o una institución. La búsqueda por contenido de documentos queda para la etapa 9. En celular, accedé a **Compartidos** desde **Estudios**.

La vista clásica sigue siendo la predeterminada. Con la base local ya preparada, iniciá el piloto con el servidor anterior detenido.

```sh
KIROKU_NAVIGATION=pilot npm run dev
```

Después de iniciar sesión, abrí **Resumen** para consultar los cinco últimos estudios con fecha, acceder a los que todavía no tienen fecha o buscar por categoría. **Estudios** mantiene el catálogo, los filtros, la tabla, el editor y el visor. En pantallas angostas, **Agregar** abre el importador. **Compartidos** permite administrar enlaces. El acceso a agentes sigue en la cabecera de sesiones privadas.

El piloto tiene las rutas `/#/summary`, `/#/history`, `/#/studies`, `/#/profile` y `/#/emergency`. Los enlaces `/#/study/<id>` y `/invitacion` mantienen su formato. Al cerrar un estudio o volver con Atrás se conserva el estado de la lista en la pestaña. Al recargar se vuelve a abrir el detalle de la URL. Las búsquedas y los filtros se mantienen en memoria y se reinician al recargar.

Para volver al catálogo clásico, reiniciá con `KIROKU_NAVIGATION=classic npm start`. Si configurás la variable en `.env`, alcanza con quitarla y reiniciar. Esta opción se aplica a todas las sesiones del servidor una vez recargada la página. Cambiar de vista no revierte migraciones ni elimina datos.

### Qué podés probar

- Filtrá por «Hombro», abrí la resonancia, alterná entre informe y captura y consultá la radiografía anterior. Probá tabla, tema oscuro y edición. Los enlaces privados usan el formato `/#/study/<id>`.
- Ejecutá `npm run samples` para crear un PDF y un ZIP de ejemplo en `.local/ejemplos` (requiere el comando zip). Probá importarlos por separado y repetir la carga para ver el rechazo por SHA-256.
- Hasta 8 PDF, JPEG y PNG de 12 MiB cada uno forman un estudio. Para varios estudios, subí un único ZIP de hasta 12 MiB con `inventario.csv` o `inventario.json` en la raíz. Máximo 50 archivos, 40 MiB expandidos. Se guarda todo el lote o se rechaza entero. El inventario debe cubrir cada archivo exactamente una vez.
- CSV UTF-8 o lista JSON de objetos equivalentes. Fecha ISO, etiquetas separadas por | en CSV, categorías y lados tal como figuran en la UI. Omití los datos desconocidos.

```csv
studyKey,path,date,category,type,region,side
ejemplo,docs/informe.pdf,2025-03-10,Imágenes,Resonancia,Hombro,Izquierdo
ejemplo,docs/captura.png,,,,,
```

### ZIP de un solo estudio DICOM

En **Nuevo estudio** o **Editar**, seleccioná un ZIP y elegí **Resonancia con cortes DICOM** si aparece el selector. Se envía en partes de 8 MiB. Se admiten hasta 512 MiB tanto comprimidos como expandidos, 1500 archivos y 20 MiB por corte. Podés incluir hasta 50 informes PDF, JPG o PNG de 12 MiB cada uno y 48 MiB en conjunto. Quitá ejecutables y visores del archivo. Si se corta la carga, volvé a enviar el ZIP completo.

### Visor DICOM local con Cornerstone3D

Desde el detalle elegí **Abrir carpeta DICOM** y seleccioná un directorio de un solo estudio. Chrome puede pedir que confirmes la selección de todos los archivos. El selector incluye subcarpetas. La vista previa se procesa en el navegador. Confirmá que las imágenes correspondan al estudio abierto antes de pulsar **Guardar series**. En la demo usá únicamente archivos sintéticos.

Al guardar, se envían los cortes compatibles al servidor local. La migración 002_dicom registra las series y los cortes en PostgreSQL y los originales se conservan en .local/files. Para volver a verlos, abrí **DICOM guardado**. Al abrir el visor DICOM se descargan todas las series en segundo plano, hasta seis cortes en paralelo. Se prioriza el centro de la serie activa. El visor reutiliza los cortes al alternar con el informe y descarta la caché al cerrar el estudio. Cada petición valida la sesión y el vínculo con el estudio. Si falla una descarga, elegí **Reintentar** para recuperar los cortes pendientes. Si no hay otros adjuntos, abre la primera serie automáticamente.

Cada registro admite una resonancia por StudyInstanceUID. Podés completar una carga con más series de la misma resonancia. La API vuelve a leer los archivos, omite cortes idénticos y rechaza identificadores en conflicto o vinculados a otro estudio. No intenta identificar al paciente ni corregir los metadatos del estudio. Una carga fallida revierte las filas del lote. Tras un cierre abrupto podrían quedar temporales u originales huérfanos en disco. Conservá la base y los originales juntos.

- Cambiá de serie en el selector. Cada serie arranca por el corte central. Navegá con el deslizador, las flechas, la rueda o un gesto vertical. Con zoom, arrastrá para desplazar. Ventana y nivel ajustan el contraste y el brillo. Restablecer vuelve al encuadre y ventana iniciales.
- Podés alternar entre DICOM y las pestañas PDF e imagen. Cerrar la carpeta libera la vista previa. Las series guardadas siguen disponibles tras reiniciar. No hay acceso a los cortes por MCP. No está validado para diagnóstico.
- Alcance de esta versión: DICOM Part 10 monocromático, 8 o 16 bits asignados, una imagen por archivo, little endian explícito o implícito sin compresión, JPEG Lossless .57 y .70. Agrupación por UID de serie y orden por posición proyectada sobre la normal del plano. Si falta geometría consistente, se usa InstanceNumber. Se omiten duplicados y formatos incompatibles. Máximo 1500 archivos, 512 MiB en total, 20 MiB y 4 megapíxeles por imagen. Abrí solo carpetas de confianza.
- El visor se carga bajo demanda. Se probó en Chrome de escritorio con dimensiones de pantalla móvil. El selector de directorios depende del navegador y del dispositivo. Una dependencia opcional del códec JPEG XL indica Node 24 como mínimo. Usá Node 24 para evitar el aviso de npm. JPEG XL está fuera del alcance actual.

Para reproducir las pruebas con la demo activa, instalá pydicom, numpy e imagecodecs en un entorno Python aislado y ejecutá desde la raíz:

```sh
python3 scripts/dicom_samples.py
node scripts/dicom-browser.mjs
```

Para crear el estudio persistente de ejemplo una vez en una demo nueva, ejecutá `node --env-file=.env --import tsx scripts/dicom-saved.mjs --import`. Repetí sin `--import` tras reiniciar para verificar la reapertura de los cortes junto al PDF y JPEG. El generador asigna UID nuevos en cada ejecución.

El generador crea siete series sintéticas con 139 cortes de 12 bits y JPEG Lossless SV1 en `.local/dicom-samples`. El test usa un perfil temporal de Chrome y compara píxeles en el orden espacial esperado, inverso al nombre de archivo.

### Compartir estudios con un médico

En una instalación existente ejecutá `npm run migrate` y recompilá. En el historial elegí **Compartir** o usá el ícono de compartir en el detalle de un estudio. Seleccioná estudios individuales, los resultados filtrados o todo el historial actual. Elegí de 1 minuto a 365 días, revisá el contenido y generá el enlace. Copialo antes de cerrar. **Compartidos** permite consultar la última apertura y revocar el permiso.

Cualquier persona que reciba el enlace puede abrirlo sin cuenta y guardar los originales, incluidos los datos identificatorios dentro de PDF, imágenes y DICOM. Las etiquetas y fuentes internas se omiten. El enlace conserva los metadatos y la selección de archivos de ese momento. Un adjunto eliminado o movido deja de estar disponible en el estudio original. Para compartir cambios, revocá y generá otro enlace.

Cada apertura inicia una sesión de hasta 30 minutos. Si se cierra, volvé a abrir el enlace mientras siga vigente. El servidor verifica el permiso en cada solicitud. Las copias ya recibidas no se pueden retirar. Los ZIP de respaldo excluyen los permisos para evitar reactivar enlaces revocados al restaurar. Los enlaces de loopback solo funcionan en el mismo equipo.

### Login privado local con Google

1. En Google Cloud elegí un cliente OAuth de **Aplicación web** y agregá `http://127.0.0.1:4317` como origen autorizado de JavaScript. Si el proyecto está en prueba, agregá la cuenta autorizada como usuario de prueba.
2. Configurá GOOGLE_CLIENT_ID, OWNER_EMAIL y AUTH_MODE=google en .env. El botón de Google Identity Services usa una ventana emergente. No hace falta un secreto, un JSON ni una URI de redirección.
3. Conservá la configuración de PostgreSQL. Corré `npm run setup` para aplicar las migraciones a ambos esquemas y luego `npm run dev` sin otra instancia escuchando. El modo Google falla si faltan datos. La demo sólo sirve para pruebas sintéticas.
4. Abrí [Kiroku](http://127.0.0.1:4317), elegí Continuar con Google e identificá tu cuenta. La primera vez no se emite una sesión. Si el correo verificado coincide, tenés diez minutos para aprobar desde una segunda terminal del repositorio con `npm run google:approve`. Hacelo sólo después de iniciar el flujo vos mismo. Luego ingresá otra vez. El identificador estable de Google queda fijado en PostgreSQL. Las siguientes sesiones requieren el mismo identificador y correo. Cambiar OWNER_EMAIL no transfiere el acceso.
5. Antes de usar datos reales verificá en privado el ingreso correcto y el rechazo de otra cuenta, la denegación de /auth/demo y de archivos directos tras cerrar sesión. Activá el segundo factor en Google. Kiroku no puede garantizar que Google pida un segundo factor en cada ingreso.

El modo privado usa el esquema kiroku_private y la carpeta .local/private/files. Deshabilita el MCP de demo y la siembra de ejemplos. La demo usa public y .local/files. Ambos esquemas comparten el mismo rol PostgreSQL y la misma cuenta del sistema operativo. No aíslan frente a un administrador del dispositivo o de la base de datos. El servidor escucha en loopback HTTP. No lo publiques mediante proxy ni túnel. Los originales permanecen sin cifrado propio de la app. El cifrado del dispositivo, una copia protegida y una restauración verificada siguen siendo importantes.

La página de acceso carga [Google Identity Services](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token). El botón entrega un ID token al navegador y la página lo envía por POST al backend local. Se comprueban origen, cabecera personalizada, cookie de intento, nonce de un uso, firma, emisor, audiencia, vigencia, correo verificado y dueño autorizado. El historial no carga scripts de Google. La sesión local dura una hora, se invalida al reiniciar y se descarta al salir. La app no conserva tokens de Google. Las pruebas de `npm run test:google` emplean claves sintéticas y no contactan Google. Ejecutá `npm test` sólo con la demo activa.

### Agentes

Cada cuenta puede [conectar agentes MCP](docs/agents.md) con permisos independientes de lectura y escritura. El registro de nuevas cuentas está cerrado por defecto. El importador privado anterior sigue disponible para la cuenta original. El servidor MCP de desarrollo está desactivado en modo Google y viene apagado en la demo. Para ensayar en esta Mac, generá un secreto aleatorio de 32 bytes por credencial, conservá su representación hexadecimal en el cliente y configurá en .env sólo el SHA-256 hexadecimal de esa representación en `MCP_READ_HASH` o `MCP_WRITE_HASH`. Reiniciá Node. Usá Streamable HTTP en `http://127.0.0.1:4318/mcp` con `Authorization: Bearer <secreto>`. Si ambos hashes son iguales, esa credencial recibe ambos permisos. Para revocar, quitá el hash y reiniciá.

- Lectura expone search_studies (filters con q, from, to y campos de catálogo, offset y limit), get_study y get_study_url por id.
- Escritura expone create_study con meta, update_study con id, version y meta parcial, y upload_attachment con id, version, name y base64. Usá la versión devuelta para la operación siguiente. No permite modificar campos verificados.
- Pruebas con la demo corriendo en otra terminal mediante `npm test` y `node scripts/browser.mjs` (requiere Chrome). El segundo comando guarda capturas sintéticas en .local.

### Diferencias respecto del diseño objetivo

Este primer incremento usa React y CSS, NestJS y Prisma. La búsqueda carga metadatos en memoria. Un estudio admite una región, un profesional y una institución. La extracción local reconoce campos etiquetados en la primera página del primer PDF de una carga nueva. Quedan pendientes OCR, aislamiento de parsers, auditoría completa, reintentos idempotentes, modo de invitado sin descarga y la prueba externa en el NAS. En producción se exige Google. Falta revisar todos los controles antes de salir del entorno sintético.

El [wireframe inicial](docs/wireframe.html) conserva la propuesta de invitados. Las siguientes secciones describen el objetivo de arquitectura, no el estado del servidor local.

## Decisiones propuestas

| Tema | Elección y motivo |
|---|---|
| Organización | npm workspaces con TypeScript en `apps/ui` y `apps/api`. Compartir esquemas Zod cuando haya dos consumidores. |
| Interfaz | React, Vite, React Router, TanStack Query en memoria, Tailwind y Vitest. Sin persistir informes en el navegador. |
| Backend | NestJS modular. REST y MCP llaman a los mismos casos de uso y políticas. Una imagen de aplicación, sin servicios por entidad. |
| Datos | Prisma. Migraciones SQL versionadas, aplicadas una sola vez antes del arranque. PostgreSQL dedicado para aislar roles, red y restauración del resto del NAS. |
| Archivos | Volumen privado. Un adaptador local con operaciones de escritura por flujo, lectura por rango, consulta de tamaño y limpieza de huérfanos. El dominio sólo conoce claves opacas. |
| Procesamiento | Como punto de partida, PDF.js y Tesseract con idioma español local. Sin CDN, telemetría, modelos remotos ni base vectorial. |
| Login del dueño | Google directo en local y en el NAS con acceso limitado a la cuenta del dueño. El backend valida la identidad en cada solicitud. |
| Acceso | Mantener Compose y Tailscale del entorno. Omitir los puertos LAN que publican otras apps. Separar dueño, invitado y agente desde el primer día. |

## Recorrido

1. **Historial.** Al entrar sin sesión, iniciar sesión con Google y volver a la pantalla solicitada. Abrir en el último estudio fechado, cambiar categoría con un toque y combinar búsqueda con filtros avanzados. Tabla en escritorio y tarjetas en móvil. Los estudios sin fecha tienen un grupo propio.
2. **Detalle.** Leer el informe primero, cambiar de archivo, ampliar imágenes y consultar anteriores por región. Al volver, conservar filtros y posición en memoria. Los filtros médicos no viajan en la URL.
3. **Importar.** Elegir archivos o arrastrarlos. Revisar agrupación, duplicados y procedencia antes de guardar. Poder guardar campos desconocidos y corregirlos después.
4. **Compartir.** Seleccionar estudios, revisar contenido exacto, vencimiento y descarga. Mostrar el enlace una sola vez. Desde Compartidos ver alcance, último acceso y revocar. La vista de invitado omite navegación privada y relacionados fuera del permiso.

## Orden de construcción y criterios de salida

| Entrega | Qué tiene que funcionar con datos sintéticos |
|---|---|
| 1 · Corte vertical local | Compose aislado, migración inicial, identidad de prueba firmada y controles de dueño. Subir un PDF, reiniciar, encontrarlo y leerlo en móvil. Probar que tanto un cliente anónimo como otra cuenta de Google queden fuera. Validar el flujo real de Google con datos sintéticos antes del uso personal. |
| 2 · Catálogo | Lotes, imágenes, edición, procedencia por campo, tags, tabla, filtros, anteriores, ZIP e inventarios. Verificar integridad de originales, reintentos y límites. Incorporar extracción local tras la carga manual. |
| 3 · Agentes | Probar las seis herramientas desde red privada, con tokens de lectura y escritura separados. Una carga repetida no duplica archivos y el enlace exige identidad del dueño. |
| 4 · Invitados | Probar selección congelada, código opcional, vencimiento, revocación y auditoría, incluyendo rangos y miniaturas. Revisar con el dueño la matriz de acceso y los resultados. |
| 5 · DICOM | Prototipo local con dos series sintéticas. Evaluar Cornerstone3D en móvil antes de decidir sobre PACS. Mantener independiente el visor de capturas. |
| 6 · NAS | Preparar Compose de producción, ejemplo de variables, instrucciones de instalación, actualización y recuperación. Ensayar restauración aislada. La publicación y los datos reales requieren revisión previa y autorización expresa. |

Ver [diseño técnico y pruebas propuestas](docs/arquitectura.md).

## Decisiones pendientes

No bloquean el desarrollo local.

- **Tránsito de datos.** El proxy HTTPS de Cloudflare termina TLS en su red y establece otra conexión hacia el origen. El túnel evita abrir puertos, pero Cloudflare puede procesar el contenido. Antes de usar documentos reales, decidir si se acepta ese tránsito para dueño e invitados. Mientras tanto, sólo local. Si se exige que el contenido quede entre dispositivo y NAS, priorizar acceso privado directo por Tailscale y revisar el canal de invitados. [Modelo TLS de Cloudflare](https://developers.cloudflare.com/ssl/concepts/).
- **Agentes.** El modelo es externo. Revisar periódicamente quién puede acceder al bot y qué se conserva en el historial y los registros.
- **Invitados.** Propongo un subdominio separado, 24 horas por defecto, descarga desactivada y código opcional enviado por otro canal. Confirmar si el código debe ser obligatorio.
- **Operación.** Definir destino externo protegido de las copias y capacidad disponible para OCR y DICOM antes de fijar límites definitivos.
