# Importar desde Hermes

En el chat privado del perfil principal o en el tema General del grupo personal de Telegram, pedí «Guardá en Kiroku esta ergometría del 12/03/2024. Te mando varios archivos, esperá a que diga listo». Adjuntá originales y terminá con «listo». Para una resonancia podés enviar un ZIP de una sola práctica más el PDF del informe. Si es posible mandá el ZIP y el pedido en el mismo mensaje. Cada fecha de laboratorio va en su propio estudio.

Si la herramienta está diferida, Hermes puede localizarla con la consulta exacta `kiroku` y usar `mcp__kiroku__import_study`. Para un único PDF basta con adjuntarlo y pedir «Cargá este análisis de sangre en Kiroku».

La agrupación entre mensajes depende del contexto de Hermes. Para evitar mezclas indicá qué archivos corresponden a cada práctica. El importador valida que los cortes tengan el mismo StudyInstanceUID. No comprueba que el paciente o la fecha de un PDF coincidan con las imágenes. Revisá el resultado en Kiroku. Los metadatos cargados por Hermes quedan marcados como Agente.

El perfil principal tiene sólo la herramienta MCP `import_study`. Devuelve el ID nuevo y conteos para armar el enlace privado. No consulta el historial, no modifica estudios previos y no comparte ni borra. La política de conversación está en SOUL.md. El token identifica al conector, no autentica al remitente de cada mensaje. Conservá restringido el acceso al bot. Telegram, el modelo externo, el historial y las copias de Hermes pueden contener información sensible. Para evitar ese circuito usá la web de Kiroku.

## Archivos

- PDF original completo, PNG y JPEG. Hasta 50 documentos, 12 MiB cada uno y 48 MiB sumados.
- DICOM reconocible por contenido, incluidos .dci y .dcm compatibles con el visor. Hasta 20 MiB por corte. Un ZIP puede incluir subcarpetas. No incluyas ejecutables, otros ZIP ni archivos cifrados.
- Hasta 200 rutas de entrada, 1500 archivos al expandir y 512 MiB en total. El adaptador estándar de Telegram de esta instalación aplica un límite previo de 20 MiB por documento. Para grupos mayores, separá en ZIP independientes menores al límite y pedí una sola importación al final. Evitá partir un único ZIP en volúmenes.
- Un error de validación o un documento ya registrado cancela la operación completa. Los cortes idénticos dentro del lote se deduplican. Si se corta la conexión después de guardar, revisá el historial antes de reenviar.

## Operación en KenjiNAS

El cliente stdio vive en /opt/data/kiroku dentro de Hermes. Usa el Python del entorno receipt-bridge. Sólo admite adjuntos bajo /opt/data/cache/documents e images y sus alias de SSH. Arma un multipart en un temporal privado y autentica la solicitud a kiroku-ingest por la red Docker hermes_default. El servicio comparte con Kiroku el volumen de originales y la red de datos. No hay puertos de host ni rutas del túnel para ese servicio.

Desde /volume2/docker/kiroku en el NAS con la instalación principal ya operativa, para una instalación inicial del conector:

```sh
(
  set -eu
  umask 077
  digest=$(docker exec -i -u hermes hermes /opt/hermes/.venv/bin/python - < hermes/setup.py)
  test "${#digest}" = 64
  if ! grep -q '^KIROKU_IMPORT_HASH=' .env.nas; then
    printf '\nKIROKU_IMPORT_HASH=%s\n' "$digest" >> .env.nas
  fi
  grep -qx "KIROKU_IMPORT_HASH=$digest" .env.nas
  docker exec -i -u hermes hermes sh -c 'umask 077; cat > /opt/data/kiroku/kiroku.py' < hermes/kiroku.py
  sh scripts/nas.sh --profile hermes build kiroku-ingest
  sh scripts/nas.sh --profile hermes up --no-deps --no-build -d kiroku-ingest
  docker exec -i -u hermes hermes /opt/hermes/.venv/bin/python - < hermes/configure.py
  docker exec -u hermes hermes hermes mcp test kiroku
)
```

El configurador guarda los archivos previos en /opt/data/kiroku/before-* y se detiene si ya existe la integración. Recargá el gateway principal al cambiar herramientas o instrucciones. En una actualización normal conservá la clave, omití configure.py y repetí la copia de kiroku.py y los pasos de build y up del importador. Para cortar la escritura ejecutá `sh scripts/nas.sh --profile hermes stop kiroku-ingest`. Al rotar la clave actualizá el hash y recreá el contenedor.

Para el ensayo local generá los ejemplos con `npm run samples` y `scripts/dicom_samples.py` según el README. Ejecutá `docker build -t kiroku:local-test .` y `python3 tests/ingest.py`. Se crea un proyecto temporal con credenciales aleatorias, PostgreSQL aislado y puerto de prueba en loopback. El ensayo verifica permisos, rutas, creación, archivos, duplicados y reversión.


## Verificar la detección de la herramienta

Desde la carpeta de Kiroku en el NAS ejecutá el ensayo con la versión instalada de Hermes. Pide el esquema por MCP y usa el buscador de Hermes con siete consultas en español e inglés. No carga archivos ni invoca el modelo.

```sh
docker exec -i -u hermes hermes /opt/hermes/.venv/bin/python - /opt/data/kiroku/kiroku.py < hermes/check_discovery.py
```

Para actualizar las instrucciones de una instalación anterior del perfil principal, revisá primero los cambios locales de SOUL.md y del tema General. El comando `docker exec -i -u hermes hermes /opt/hermes/.venv/bin/python - --upgrade < hermes/configure.py` reemplaza la sección de Kiroku y agrega la ayuda del tema General. Conserva una copia previa en el perfil. Actualizá también kiroku.py y recargá el gateway.
