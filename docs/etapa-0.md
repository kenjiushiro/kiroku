# Etapa 0 · Referencia antes de cambiar Kiroku

El punto de partida es la aplicación en `b0c3367`, con migraciones hasta `007_document_pages`. El ensayo reproduce la versión del código que esté en el directorio al ejecutarlo. Guardá la primera copia válida para ensayar futuras migraciones.

## Ejecutar

Usá Node 22.21, Chrome, Docker Compose con PostgreSQL 17 Alpine, Python 3.11 o posterior y la utilidad `zip`. El puerto local 4317 debe estar libre. La base local en 55439 puede seguir en uso.

En una instalación nueva prepará las dependencias con `npm ci`, `npx prisma generate` y un entorno Python con `pydicom>=3`, `numpy` e `imagecodecs`. Si las bibliotecas ya están instaladas en `.local/dicom-inspect`, el ensayo las encuentra allí. Ejecutá desde la raíz del repositorio.

```sh
npm run test:baseline
```

El [orquestador](../scripts/baseline.py) copia código y pruebas a un directorio temporal, usa las dependencias locales y genera sus propias credenciales. Docker asigna un puerto de loopback nuevo y un proyecto de nombre aleatorio. Solo en la copia temporal se sustituye el puerto permitido en profile.ts y su prueba de esquema. El proceso termina si no reconoce la configuración. Las migraciones se aplican a los dos esquemas de esa base temporal. Al finalizar se retiran el proyecto de Docker y el directorio temporal.

## Qué debe pasar

- Compilación TypeScript y Vite. Recorridos de Chrome en escritorio y móvil, tabla, cronología, tema, duplicado rechazado, informe PDF y captura.
- Muestras DICOM generadas desde cero. Apertura local, guardado, cambio de serie y archivo, reintento, cancelación de cargas y reapertura tras reiniciar el servidor.
- [Recorrido de referencia](../scripts/baseline.mjs) con dos cuentas. La primera contiene seis estudios de demo, uno con DICOM y dos importados por ZIP. La segunda contiene un estudio propio. Se comprueban el orden sin fecha, la búsqueda por hombro, una edición con incremento de versión, la conservación de adjuntos y la URL directa.
- El login demo es real en la instalación temporal. El regreso de Google se simula en Chrome con una redirección local. Las pruebas de autenticación usan firmas de prueba. No se utilizan cuentas externas.
- Un invitado abre un único informe y queda fuera del catálogo privado. Se reutiliza el mismo enlace después del reinicio. El token se guarda solo en el directorio temporal. Los permisos se excluyen de las copias, así que la compatibilidad de un enlace durante una futura migración debe ensayarse sobre la misma instalación antes de descartarla.
- El inventario de las dos cuentas, sus búsquedas y los originales deben coincidir antes y después del reinicio. La copia debe contener exactamente los mismos IDs de archivo, tamaños y hashes.
- Restauración en PostgreSQL aislado y ensayo con datos sintéticos de demo y privado. El ensayo abre los originales recuperados y comprueba el rechazo de copias dañadas, truncadas o de otro perfil. Después se ejecuta la suite habitual `npm test`. El OCR opcional con Poppler y Tesseract queda fuera de esta referencia.

## Evidencia para comparar cambios

Solo una ejecución satisfactoria publica resultados en una carpeta nueva `.local/baseline-*`, fuera de Git. El ZIP de demo no está cifrado y contiene únicamente muestras sintéticas. Conservar juntos los siguientes archivos.

| Archivo | Uso |
|---|---|
| `kiroku-demo-*.zip` | Base y originales para ensayar la actualización desde el esquema anterior. El manifiesto incluye las migraciones y resúmenes por tabla. |
| `inventory.json` | Estudios, versiones, metadatos, búsquedas por cuenta, adjuntos, series y cortes con identificadores y hashes. |
| `timings.json` | Milisegundos de recarga del catálogo autenticado hasta la novena tarjeta y de apertura de la resonancia hasta que el lienzo del PDF supera los 400 px. Una muestra por fase, orientativa y sin umbral de rendimiento. |
| `desktop.png`, `mobile.png` | Capturas del catálogo de seis estudios antes de las importaciones. |

Los IDs, UIDs, fechas internas y hashes de muestras generadas pueden cambiar entre ejecuciones independientes. Para comprobar que una migración conserva los originales, usar el ZIP y el inventario **de la misma ejecución** en una base descartable. Comparar los campos existentes antes y después de migrar, sin exigir que las tablas nuevas tengan el mismo resumen. No reemplazar archivos ni esquemas de la instalación personal.

## Comportamientos observados

- Cerrar el detalle sin editar conserva la búsqueda. Guardar cambios limpia los filtros. La prueba registra esa diferencia para que una modificación posterior sea explícita.
- La carga duplicada devuelve un 400 esperado en el recorrido de Chrome. Vite advierte sobre tamaño de paquetes, directivas de Lucide y módulos de Node en códecs de Cornerstone. Registrar cualquier error nuevo por separado.

## Extensión de la etapa 1

El ensayo ahora arranca en modo clásico, reinicia en modo piloto y vuelve a iniciar en modo clásico sobre los mismos datos. [La prueba de navegación](../scripts/navigation.mjs) compara el catálogo, recorre el resumen por categorías y por fecha, busca en la tabla, vuelve con Atrás y Adelante y comprueba el desplazamiento en móvil. También verifica la recarga del detalle, la importación hasta abrir el editor y la separación de la invitación. Las capturas adicionales son `pilot-desktop.png` y `pilot-mobile.png`. Las mediciones de referencia siguen correspondiendo a los dos arranques clásicos.

## Resultado de referencia en el esquema 007

Compilación correcta, 18 de 18 pruebas aprobadas y recorridos de navegador completos. Dos cuentas, 10 estudios, 14 adjuntos y 139 cortes en 7 series. La recuperación verificó 153 originales en ambos esquemas sintéticos. Se rechazaron copias truncadas, contenido alterado, perfil incorrecto, destino existente y un original dañado.

| Medición local | Inicial | Tras reiniciar la aplicación |
|---|---:|---:|
| Catálogo de nueve estudios | 44 ms | 60 ms |
| Apertura de la resonancia | 119 ms | 111 ms |

## Historial en el esquema 010

[El recorrido de Historial](../scripts/history.mjs) crea cinco eventos y vincula una consulta con la resonancia de hombro. Comprueba la edición, los filtros combinados, el directorio, la vuelta desde el visor y el rechazo de acceso desde una invitación. Genera `history.png` y `history-mobile.png`. La verificación de la copia incluye los eventos y el vínculo. Después del respaldo, el ensayo cambia la fecha del estudio y comprueba su nueva posición, la conservación de la búsqueda al volver y la ausencia de duplicados incluso tras recargar.
