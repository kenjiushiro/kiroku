# Kiroku integral · Plan de implementación

[Probar el wireframe](kiroku-integral.html) · [Operación](nas.md) · [Agentes](agents.md) · [Recuperación](backups.md)

**Objetivo del primer lanzamiento.** Abrir el resumen de una persona, entender sus antecedentes y llegar a una resonancia existente desde su historial. El visor, la edición y la forma actual de compartir estudios siguen funcionando. La primera entrega termina en la etapa 3. No depende de IA, perfiles familiares ni de un visor nuevo.

**Alcance.** Propuesta de trabajo sobre el esquema que llega a `007_document_pages`. Cada etapa se integra en cambios chicos, primero en demo con datos sintéticos. Las etapas indican dependencias y criterios de salida, no fechas comprometidas.

## Qué conservamos

| Base actual | Cómo aprovecharla | Qué debe seguir funcionando |
|---|---|---|
| [Interfaz React](../apps/ui/main.tsx), [estilos](../apps/ui/style.css), Editor, Viewer y Stack | Extraer la pantalla de estudios sin reescribir sus controles. Montarla dentro de la navegación nueva. | Lista, tabla, filtros, tema, importación, edición, visor PDF, imágenes y DICOM. |
| [Catálogo](../apps/api/catalog.ts) y [modelo Prisma](../prisma/schema.prisma) | Mantener Study como fuente de verdad. Reutilizar profesional, institución, especialidad, región y lado. | Identificadores, versiones, deduplicación, series, archivos y relaciones originales. |
| [Cuenta](../apps/api/account.ts) y [entornos](../apps/api/profile.ts) | Separar la cuenta autenticada de la persona atendida. Reservar PatientProfile para esta última. | Login Google, cuenta original, separación de demo y privado, importador interno. |
| [Compartidos](../apps/api/sharing.ts) y [agentes](../apps/api/agents.ts) | Mantener los permisos existentes y versionar las nuevas modalidades de acceso. | Enlaces emitidos, vencimiento, revocación y alcance de credenciales antiguas. |
| [Documentos](../apps/api/documents.ts) y [MCP](../apps/api/mcp.ts) | Aprovechar el texto por página, OCR y candidatos de laboratorio ya disponibles. | Paginación, fuentes, permisos y reconstrucción del índice. |
| [Copias](../scripts/backup.py) y [ensayo de recuperación](../scripts/backup_drill.py) | Extender inventario y validación junto con cada cambio persistente. | Recuperar copias antiguas y nuevas sin reactivar enlaces ni credenciales. |

## Etapas y criterios de salida

### 0 · Fijar la referencia actual

**Completada sobre el esquema 007.** [Resultados y reproducción del ensayo](etapa-0.md).

- Preparar una instalación descartable con dos cuentas, estudios sin fecha, informes, imágenes, un ZIP, una serie DICOM persistida y un enlace emitido por la versión actual. Conservar una copia anterior a la migración para ensayar actualizaciones. Los permisos se prueban en la instalación actualizada en el lugar, ya que el respaldo los excluye.
- Registrar IDs, cantidad de archivos, hashes, versiones y resultados de búsquedas. Documentar fallas previas en vez de atribuirlas al rediseño.
- Automatizar el recorrido catálogo → detalle → editar → volver, apertura directa por URL, regreso del login y acceso de invitado. Medir tiempos de apertura con el mismo conjunto de estudios.

**Salida.** Se reproduce el comportamiento actual y se recuperan adjuntos y cortes desde una copia de demo. Si falla la recuperación se corrige antes de migrar.

### 1 · Incorporar la navegación sin cambiar los datos

**Implementada y verificada en demo.** [Activación y vuelta a la vista clásica](../README.md#navegación-opcional-de-la-etapa-1). El [recorrido de navegador](../scripts/navigation.mjs) se ejecuta entre dos arranques clásicos con el mismo inventario. En móvil se muestran Resumen, Estudios, Agregar y Compartidos. Documentos se incorporará en la etapa 5.

- Extraer la pantalla actual como Estudios. Introducir una opción de despliegue para activar la navegación nueva. Mantener la entrada clásica como predeterminada durante el piloto.
- Reemplazar la lectura genérica del tercer segmento del hash por rutas explícitas. Conservar `/#/study/<id>`, el retorno tras Google y el flujo separado de `/invitacion`. Guardar filtros, posición y vista al volver desde un estudio.
- Reutilizar la marca, colores, íconos y tema. En escritorio usar barra lateral y buscador. En móvil usar Resumen, Historial, Agregar, Documentos y Menú según disponibilidad. Mostrar solo secciones habilitadas.
- Empezar con un resumen de actividad reciente a partir de los estudios existentes. Mantener accesibles Compartidos y Conectar agente.

**Salida.** Los mismos estudios se abren en ambas interfaces, incluso al recargar, pegar una URL o usar Atrás. Desactivar la opción devuelve el catálogo clásico.

### 2 · Crear la ficha personal y el resumen clínico

**Implementada en el piloto.** [Uso y actualización](../README.md#perfil-médico-y-navegación-opcional) · [Ensayo desde 007](backups.md#ensayar-la-actualización-del-perfil-médico). La cuenta autenticada identifica al autor de cada registro en esta etapa de titular único. Los registros clínicos tienen fecha de alta y actualización, fuente y fecha clínica cuando se conoce. Se exige fecha para mediciones. No hay delegación ni caché sin conexión.

- Agregar un perfil principal por cuenta, incluido el alta de cuentas nuevas. Crear la relación de Study de forma inicialmente opcional. Completarla por cuenta en lotes repetibles, cubrir escrituras concurrentes y verificar huérfanos y cruces antes de exigirla. La asignación inicial representa el archivo actual pendiente de revisión, sin inferir identidad de PDFs o DICOM.
- Garantizar la pertenencia mediante claves compuestas de cuenta y perfil. Mantener compatibles las altas antiguas, MCP, ZIP y el importador interno mediante resolución del perfil principal en el servidor. Mantener un único perfil visible por cuenta en esta etapa.
- Entregar primero nombre, nacimiento, sexo, identidad, grupo y Rh, cobertura y contacto. Derivar edad. Registrar peso y altura con fecha y reutilizarlos para mediciones.
- Luego incorporar alergias y reacciones, condiciones, antecedentes personales y familiares, hábitos y medicación con dosis, períodos y estado. Separar «sin datos» de «ninguna conocida» y receta de medicación activa. Guardar fuente, fecha clínica, fecha de carga y autor.
- Componer Datos clave y una ficha de emergencia privada e imprimible. La vista sin conexión queda sujeta a una decisión explícita de almacenamiento y acceso.

**Salida.** Una cuenta existente conserva todos sus estudios y una nueva arranca vacía. Editar una alergia actualiza resumen y emergencia. La migración se puede repetir sin duplicar perfiles. El respaldo incluye los nuevos datos.

### 3 · Unificar el historial y registrar consultas

**Implementada en el piloto.** [Uso y actualización](../README.md#perfil-médico-y-navegación-opcional) · [Prueba de navegación](../scripts/history.mjs). El recorrido de hombro se verificó en una demo aislada con datos sintéticos. Queda pendiente validar el primer uso con usuarios de demo. La vista clásica sigue siendo la predeterminada.

- Construir una lectura cronológica que combine estudios y registros específicos por tipo. Cada entrada expone tipo, ID de origen, fecha, título, profesional, institución y región cuando existan. Evitar una segunda copia editable de Study. Orden estable por fecha, tipo e ID, con grupo «Sin fecha» y paginación.
- Incorporar consultas, síntomas, tratamientos, cirugías e internaciones. Distinguir notas personales de indicaciones documentadas. Vincular una consulta a estudios existentes.
- Implementar Agregar según contexto. Para estudios seguir abriendo el editor actual. Unificar búsqueda por metadatos, filtros por tipo, año, especialidad, profesional e institución, y directorio navegable. Incorporar la búsqueda por contenido en la etapa 9.

**Salida.** Registrar una consulta de hombro, encontrarla junto a la resonancia, editar la fecha de esta última y comprobar que aparece una sola vez. Al volver, se conserva el filtro. Validar el primer lanzamiento con usuarios de demo antes de cambiar la pantalla inicial.

### 4 · Resolver el recorrido por problema de salud

- Crear episodios con estado, rango de fechas y relaciones de muchos a muchos. Usar vínculos con integridad referencial hacia cada tipo de registro. Permitir agregar y quitar relaciones sin borrar originales.
- Mostrar cronología en ambos sentidos, consultas, estudios, tratamientos y próxima acción. El mismo laboratorio puede figurar en dos episodios y una sola vez en el historial.
- Derivar el mapa corporal de región y lateralidad de cada registro. Mantener una alternativa en lista, frente y espalda, y una categoría sin región. No asignar una zona a todo un chequeo por asociación.

**Salida.** Navegar desde hombro izquierdo al informe y a los cortes DICOM, y volver al episodio. Desvincular el estudio conserva sus archivos y sus demás vínculos.

### 5 · Vacunas, documentos y pendientes

- Modelar primero el carnet de vacunas con dosis, fecha, lote, lugar y próxima aplicación indicada. Ofrecer vistas por vacuna y por fecha, más impresión.
- Crear documentos independientes para recetas, órdenes, aptos, certificados, credenciales y epicrisis. El adjunto actual exige un estudio. Conservar ese contrato y agregar un vínculo propio para archivos de documentos, reutilizando almacenamiento, validación y lectura. Permitir referenciar un adjunto existente sin copiarlo y definir qué sucede al eliminar la fuente.
- Ampliar el inventario de archivos, la validación de hashes y la recuperación antes de permitir cargas. Aclarar la política de duplicados entre estudios y documentos.
- Separar vigencia de cumplimiento. Vincular una orden con su resultado, agregar pendientes manuales y derivar vencimientos con fechas explícitas. Evitar recordatorios duplicados. Las notificaciones externas quedan fuera de esta entrega.

**Salida.** Encontrar un apto vigente, imprimir el carnet y completar una orden con un estudio. Restaurar la copia y abrir los documentos desde sus fichas.

### 6 · Preparar una consulta y compartirla

- Entregar primero selección por especialidad o episodio, vista previa e impresión. Mostrar siempre persona, campos, notas y archivos incluidos. Excluir notas personales por defecto. La selección puede revisarse y vaciarse.
- Agregar una versión nueva del contenido compartido manteniendo el lector de enlaces anteriores. Congelar la selección y los textos autorizados al emitir. Verificar disponibilidad y permisos de archivos en cada acceso. Una edición posterior no agrega información al enlace.
- Reutilizar vencimiento, revocación, vista de invitado y registro de aperturas. El QR representa el mismo enlace temporal. Advertir sobre identificadores presentes en originales y copias descargadas. No incluir los permisos en respaldos.

**Salida.** Un invitado ve exactamente la selección. No accede a otros registros por vínculos relacionados. Probar revocación con sesión abierta, vencimiento, archivo retirado y enlaces previos. Poder detener la emisión nueva sin perder la capacidad de revocar.

### 7 · Laboratorio y mediciones

- Guardar observaciones con valor, unidad, muestra, método, referencia, fecha y fuente. Para resultados documentales conservar archivo, página y confirmación. Empezar con carga manual y revisión de candidatos provenientes del módulo de documentos.
- Crear tendencias y tablas comparativas por parámetro. Separar series incompatibles. Mostrar datos faltantes y permitir volver al informe. Incorporar presión, peso y otras mediciones con su origen.
- Alimentar resumen, gráficos y detalle desde los mismos registros. Mantener las observaciones confirmadas al reconstruir el índice OCR.

**Salida.** Comparar tres informes compatibles, abrir cada fuente y comprobar que un valor en otra unidad o pendiente de revisión queda fuera de la curva. Esta etapa puede avanzar después de la 3 en paralelo con episodios.

### 8 · Habilitar varios perfiles con aislamiento completo

- Inventariar accesos a listados, detalle, búsquedas, directorios, archivos, cortes, resultados, cargas, enlaces, cachés y agentes. Resolver cuenta autenticada y perfil autorizado en servidor en cada operación. Limpiar el estado y descartar respuestas tardías al cambiar de persona.
- Limitar las rutas y credenciales anteriores al perfil principal. Introducir permisos explícitos por perfil para agentes nuevos. Mantener el importador de compatibilidad en la cuenta original y su perfil principal.
- Revisar las restricciones actuales de duplicados por cuenta para archivos, estudios y series. Evitar que una coincidencia entre perfiles revele información o adjunte un archivo a otra persona. Exigir revisión del propietario para redistribuir estudios históricos. Tratar permisos previos antes de mover un estudio.
- Habilitar selector y alta de perfiles solo después de las pruebas cruzadas. Separar la administración de varios perfiles por una cuenta de la delegación entre cuentas. Para delegar, incorporar invitación, aceptación, alcance, auditoría y revocación en una entrega posterior.

**Salida.** Con dos cuentas y dos perfiles por cuenta, comprobar acceso correcto y rechazo de cruces en cada canal, incluso con URL directa, dos pestañas, cambio de perfil y agentes antiguos. Ante una falla, suspender el acceso afectado en servidor. Nunca volver a una versión que liste toda la cuenta sin distinguir perfiles.

### 9 · Búsqueda documental y asistencia

- Llevar a la interfaz la búsqueda de texto con página y fragmento. Distinguir informes pendientes, ilegibles y procesados. Aplicar los permisos antes de buscar.
- Ofrecer sugerencias de clasificación, fecha, profesional, episodio y resultados durante la carga. Exigir revisión antes de modificar datos. No enviar originales a proveedores externos por defecto.
- Implementar consultas sobre el historial con fuentes navegables, cobertura temporal y límites explícitos. Mantener permisos de lectura independientes de escritura y de compartir. Tratar el contenido de archivos como datos.

**Salida.** Una búsqueda encuentra la página correcta. Rechazar una sugerencia deja intacto el historial. Sin fuentes suficientes se informa el faltante. Desactivar la asistencia conserva carga manual, filtros y visor.

## Cómo desplegar y volver atrás

1. **Antes de escribir datos**, ensayar en una instalación aislada. [El migrador](../scripts/migrate.ts) recorre tanto demo como privado. No usar la instalación personal para probar una migración. Verificar copia recuperable de base y archivos del mismo momento.
2. **Expandir primero.** Agregar estructuras compatibles, desplegar lectores y escritores compatibles, completar históricos, comparar inventarios y recién después endurecer restricciones. Versionar el inventario del respaldo para poder verificar copias que todavía carecen de tablas nuevas.
3. **Habilitar por módulo.** Probar en demo, luego en una cuenta piloto y finalmente ampliar. Habilitar la escritura solo con recuperación comprobada. Los controles visuales no reemplazan la autorización del servidor.
4. **Si falla una entrega**, desactivar la función o congelar las escrituras afectadas y mantener lectores compatibles. Conservar datos nuevos. No ejecutar migraciones destructivas ni restaurar una copia sobre la instalación en uso como retroceso habitual. Si hay corrupción, recuperar en paralelo y reconciliar las escrituras posteriores.
5. **Detener el despliegue** ante cualquier acceso cruzado, diferencia de archivos no explicada, pérdida de registros, enlace que amplíe permisos o falla de recuperación. Mantener la interfaz clásica hasta validar equivalencia de los recorridos existentes.

## Verificación por entrega

| Cambio | Verificación mínima |
|---|---|
| Cualquier entrega | `npm run build` y `npm test` con demo activa y aislada. Incorporar las pruebas nuevas al conjunto existente. |
| Navegación o visor | [Recorridos de navegador](../scripts/browser.mjs), escritorio y móvil, tema claro y oscuro, teclado, URL directa y regreso. Probar [DICOM](../scripts/dicom-browser.mjs) y reapertura [tras reinicio](../scripts/dicom-saved.mjs) con muestras sintéticas. |
| Identidad o permisos | [Cuentas](../tests/accounts.test.ts), [Google](../tests/google.test.ts), [compartidos](../tests/sharing.test.ts), MCP e importador. Ejecutar las verificaciones privadas en un entorno aislado configurado para ello. |
| Migración o archivo | Instalación vacía y actualización desde la versión anterior. Comparar conteos, IDs, hashes y relaciones por cuenta y perfil. Ejecutar `npm run backup:drill` con demo que incluya adjuntos y DICOM. Probar además una copia anterior. |
| Despliegue NAS | Comprobar inicio, migración, login, acceso privado e invitado, recuperación y versión de retorno compatible según la [guía de operación](nas.md). |

## Primeros cinco cambios revisables

1. **Pruebas de referencia.** Agregar recorridos faltantes y un inventario reproducible de datos sintéticos. Sin cambios de producto.
2. **Extracción de Estudios.** Separar la pantalla actual de la raíz de React manteniendo su comportamiento y sus rutas.
3. **Navegación opcional.** Agregar rutas, menú responsive y actividad reciente. Probar habilitación y deshabilitación.
4. **Perfil principal.** Migración aditiva, asignación repetible, compatibilidad de altas, recuperación y pruebas de aislamiento. Sin selector familiar.
5. **Ficha editable.** Mostrar datos del perfil y estados vacíos. Continuar con alergias, medicación y antecedentes en entregas individuales antes de abrir el historial unificado.
