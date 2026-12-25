# Diseño técnico propuesto

Para el modelo de cuentas actual y el acceso MCP consultá [operación](nas.md) y [agentes](agents.md). Los escenarios de propietario único de esta propuesta corresponden al registro cerrado.

## Límites de confianza

```text
Dueño    → kiroku.example.org   → Tunnel → Google en Kiroku → web privada → API dueño
Invitado → visita.example.org   → Tunnel          → web visita  → API invitado
Agentes   → red interna o Tailscale → MCP autenticado
                                                        ↓
                                  casos de uso + política de acceso
                                          ↙                ↘
                                  PostgreSQL         originales privados
```

Un backend NestJS con entradas HTTP separadas por puerto y rutas permitidas explícitas. La misma imagen web puede servir los dos sitios con configuraciones distintas. Cada proxy sólo apunta a su entrada. El túnel no enruta MCP, PostgreSQL, health checks ni almacenamiento. Denegar hosts desconocidos. Nunca seleccionar el rol con un encabezado reenviado. Sin rutas comodín hacia la API privada.

- **Dueño.** Kiroku usa Google Identity Services. La pantalla de inicio de sesión se sirve por Cloudflare Tunnel. No se solicitan permisos de Drive ni Gmail.
- **Validación del dueño.** El backend verifica firma, emisor, audiencia, vigencia y nonce del token de Google. Requiere correo verificado y el identificador estable del dueño aprobado en el servidor. La primera vinculación necesita aprobación explícita en el NAS. La API exige una sesión vigente.
- **Navegador.** Mismo origen por sitio, sin CORS abierto. Comprobar origen y token CSRF para mutaciones. Cookies de sesión propias host-only con Secure, HttpOnly y SameSite estricto. CSP restrictiva, sin HTML de documentos, sin scripts de PDF, sin contenido incrustado externo. Usar PDF.js local y formatos de imagen rasterizados. Aplicar `Cache-Control: private, no-store`, `nosniff` y `Referrer-Policy: no-referrer`. Desactivar caché del proxy para ambos sitios.
- **Archivos.** La operación de lectura recibe actor, estudio, adjunto y variante. Autoriza antes de resolver la clave y antes de responder a GET, HEAD, Range o solicitudes condicionales. Comprobar asociación real, permiso vigente y variante permitida. Denegar por defecto. Ninguna ruta estática al volumen. Responder igual para objetos ausentes y fuera del permiso.
- **Registros.** Sólo ruta parametrizada, resultado, duración e identificador aleatorio de solicitud. Sin cuerpos, parámetros, nombres de archivo, credenciales, cabeceras sensibles ni SQL con valores. Revisar también proxies, errores, trazas y logs de Agentes. La auditoría de accesos queda en la base privada.

## Modelo relacional

IDs opacos UUID. Instantes en UTC, fecha del estudio como DATE nullable independiente de la fecha de carga. Sin tabla de pacientes en la primera versión.

| Entidad | Datos y restricciones |
|---|---|
| Study | id, fecha, categoría, tipo, especialidad, institución opcional, tags, versión, creación y modificación. Categorías laboratorio, imágenes, endoscopías y otros. Desconocido se representa con null. |
| Physician, Institution | Nombre visible y clave normalizada de búsqueda. StudyPhysician vincula varios profesionales por rol. No fusionar homónimos automáticamente. |
| AnatomicalRegion, StudyRegion | Catálogo con alias. Cada vínculo lleva lateralidad izquierda, derecha, bilateral, no aplicable o desconocida. Un estudio puede incluir varias regiones. |
| Attachment | id, studyId, clave única, nombre original, MIME validado, bytes, SHA-256 único, estado y fecha de alta. Original inmutable. Derivados regenerables asociados por id. |
| FieldEvidence | Estudio, campo o vínculo, valor candidato, adjunto y página opcionales, método, estado, actor y momento. Separar propuesta de valor aceptado. |
| ServiceCredential | Hash del secreto, permisos, vencimiento y revocación. No guardar el token recuperable. |
| ShareGrant | Hash único del token, creación, vencimiento, revocación, descarga y hash opcional del código. ShareSession enlaza una sesión corta al permiso. |
| ShareItem | grantId, studyId, proyección congelada de campos visibles y lista de adjuntos inmutables mediante ShareAttachment. Sin rutas físicas, notas privadas ni evidencias internas. |
| AuditEvent | Instante, clase de actor, permiso o credencial, acción, ids afectados y resultado. Sin texto clínico. Registrar también creación, apertura, consulta de archivos, descarga y revocación. |

**Búsqueda.** Combinar filtros con AND y alternativas del mismo filtro con OR. Región y lado deben coincidir en el mismo vínculo. «Hombros» sin lado incluye todos, «bilateral» exige ambos en un estudio. Incluir bilaterales al filtrar un lado. Orden por fecha descendente, nulos al final y desempate por id. Para «última» excluir fechas desconocidas. Anteriores comparten región y tienen fecha estrictamente menor. Si falta fecha, mostrar «Relacionados» sin asumir orden.

Empezar por índices de fecha e id, claves foráneas y SHA-256. Buscar en metadatos y etiquetas normalizados, con alias explícitos como RM y resonancia. Medir antes de agregar índices de texto. No indexar OCR completo al inicio.

## Importación y lectura

1. Recibir flujos en un directorio temporal privado con cuota y claves generadas. Admitir PDF, JPEG y PNG, además de ZIP sólo para importación. Verificar firma, tipo y decodificación. Nunca usar el nombre recibido como ruta. No aceptar URLs remotas.
2. Límites iniciales ajustables para pruebas de MVP de 50 MiB por documento, 200 MiB por ZIP, 500 entradas, 500 MiB expandidos y 40 megapíxeles por imagen. Cortar por bytes reales durante la lectura. Rechazar ZIP anidado, cifrado, rutas absolutas, retrocesos, enlaces, colisiones normalizadas y expansión excesiva. Limitar memoria, CPU, páginas y tiempo de parsers aislados sin red. [Guía OWASP](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).
3. Calcular SHA-256 durante la escritura. Detectar también carreras con restricción única. Mostrar coincidencias al dueño y permitir resolver la agrupación. No mover ni vincular automáticamente un duplicado a otro estudio.
4. Inventario en raíz, UTF-8, JSON como lista de objetos o CSV con encabezado. Una fila por archivo. Agrupar por `studyKey` local al lote. Validar todo antes de confirmar. Señalar referencias ausentes, contradictorias o sin inventariar. Sin inventario pedir agrupación explícita.

```csv
studyKey,path,date,category,type,region,side
demo1,docs/informe.pdf,2025-03-10,Imágenes,Resonancia,Hombro,Izquierdo
demo1,docs/captura.png,,Imágenes,Resonancia,Hombro,Izquierdo
```

5. Extraer texto local primero y aplicar OCR si hace falta. Cada campo puede quedar desconocido, propuesto o verificado por el dueño. Inventario y agente proponen, nunca verifican. No usar fecha del archivo, fecha de carga ni contexto para rellenar ausencias. Una nueva extracción no pisa correcciones. Si falla, conservar el original válido y ofrecer catalogación manual.
6. Mover el archivo en el mismo volumen a su clave definitiva antes de confirmar en PostgreSQL. Ante fallo limpiar huérfanos tras un margen de seguridad, sin tocar claves referenciadas. Publicar sólo registros completos. Reintentos con clave de idempotencia. Generar miniaturas locales bajo la misma política.

## Agentes

MCP Streamable HTTP privado con SDK TypeScript, lista de hosts y orígenes permitidos, autenticación por credencial de servicio en cada solicitud y límites por credencial. No confiar en un id de sesión como autorización. [Transporte MCP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports).

| Herramienta | Permiso | Contrato resumido |
|---|---|---|
| search_studies | read | Texto, filtros de UI, orden, cursor y límite → resúmenes paginados. |
| get_study | read | id → metadatos, procedencia y descriptores de adjuntos. Sin binarios por defecto. |
| get_study_url | read | id → URL del dueño construida desde origen fijo, sin token. |
| create_study | write | Campos opcionales y clave de idempotencia → id y versión. |
| upload_attachment | write | id, nombre, tipo y contenido base64 acotado → recibo. Mismas validaciones que la UI. |
| update_study | write | id, versión esperada y parche permitido → nueva versión. Conflicto si cambió. |

Con sólo escritura no devolver registros, URLs ni identificadores de duplicados ajenos. Proteger campos verificados contra sobreescritura por agentes. Para «guardá y pasame el link» hacen falta ambos permisos. Ningún permiso MCP permite compartir, borrar, gestionar credenciales o marcar como verificado. Tratar texto extraído como datos no confiables. Para archivos grandes evaluar un flujo privado por partes fuera del contexto del modelo.

## Compartir

En una transacción consistente, resolver ids individuales, selección completa filtrada o todo el historial. Mostrar cantidad y archivos antes de confirmar. Si la selección cambió, pedir nueva revisión. Congelar campos y adjuntos. Correcciones posteriores requieren revocar y volver a compartir.

Generar 32 bytes aleatorios criptográficos y almacenar sólo SHA-256. Entregar el secreto en el fragmento del enlace. La página pública vacía lo retira del historial y lo canjea por POST tras una acción del invitado. Si hay código adicional, validarlo con Argon2id y limitar intentos. Nunca guardar el secreto en almacenamiento web. Sesión opaca corta con hash en servidor. Consultar permiso y sesión en cada solicitud, sin caché de autorización. Revocar bloquea la siguiente solicitud incluso con sesión abierta.

Sin descarga, entregar sólo páginas o imágenes renderizadas, sin endpoint del original. Esto no impide capturas ni recupera bytes ya enviados. El último acceso indica uso del permiso, no prueba quién leyó el informe.

## Pruebas que bloquean la publicación

| Caso | Resultado exigido |
|---|---|
| Otra cuenta de Google válida o método de inicio alternativo | El backend rechaza un JWT válido de otro usuario. |
| Sin JWT, firma falsa, otra audiencia, emisor, sujeto o token vencido | Sin acceso privado incluso con encabezado de email correcto. |
| Host invitado intenta API privada, MCP o mutaciones | Ruta ausente o denegada. Probar también acceso directo al backend. |
| Invitado cambia id, combina estudio y archivo ajenos o solicita miniatura, HEAD o Range | Sin bytes ni metadatos ajenos. |
| Expira o se revoca durante la sesión | Siguiente petición denegada, incluso reapertura de URL directa. |
| Estudio o adjunto nuevo, edición posterior, descarga desactivada | La selección permanece fija y el original queda inaccesible sin permiso. |
| Tokens MCP read, write, ambos, vencidos y revocados | Ejecutar matriz completa por herramienta, incluyendo llamadas directas a herramientas ocultas. |
| ZIP malicioso, imagen gigante, MIME falso, nombres con HTML, OCR fallido, duplicados concurrentes | Sin escape, ejecución ni publicación parcial. Comprobar cuotas y limpieza. |
| Marcadores sintéticos en documentos y secretos | Ausentes de logs, cachés y solicitudes externas. |

## NAS y recuperación

Compose con redes privadas, sin `ports` de host. Volúmenes separados para PostgreSQL y originales. Contenedores sin privilegios. Variables para orígenes, identidad, audiencia, conexión, límites y directorios. Secretos montados fuera de Git. Health checks internos de proceso y disponibilidad de base, migraciones y volumen. Fallar cerrado si faltan controles.

El [procedimiento local de copia y recuperación](backups.md) usa una instantánea compartida de PostgreSQL y originales inmutables verificados antes de publicar el ZIP sin cifrar. El ensayo recupera ambos perfiles con ejemplos en bases desechables sin red.

Para el NAS queda definir destino externo, restringir los permisos y automatizar la retención. Se proponen siete copias diarias y cuatro semanales con un ensayo trimestral de recuperación. Antes de habilitar un túnel hay que revisar permisos y revocar sesiones, enlaces y credenciales que pudieran haberse restaurado.

## Fase DICOM

Agregar Series y DicomInstance, agrupar por StudyInstanceUID y SeriesInstanceUID, distinguir instancias por SOPInstanceUID. Conservar los originales y validar conflictos. Evaluar Cornerstone3D con carga progresiva, orden espacial, selector, scroll, swipe, slider, zoom, pan y window/level. Medir primera imagen, memoria y estabilidad en el teléfono objetivo. Aplicar autorización también a frames, metadatos y previews. Revisar datos identificatorios en cabeceras y píxeles antes de permitir compartir. Considerar Orthanc sólo si se necesita interoperabilidad PACS o la solución local no cumple las pruebas.
