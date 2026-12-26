# Copia y recuperación local

Desde la raíz necesitás Python 3.11+, Docker Compose y la imagen local `postgres:17-alpine`. El ensayo usa las dependencias de Node instaladas con `npm ci`. Para el NAS seguí la [guía de despliegue](nas.md).

**Los ZIP contienen los datos sin cifrar.** Cualquiera que tenga el archivo puede leerlo sin iniciar sesión. Guardalos en almacenamiento privado con acceso restringido y fuera de cualquier directorio publicado. Las copias antiguas `.zip.age` aún se pueden verificar y restaurar con age y la clave original en `~/.config/kiroku/backup.agekey` o mediante `--identity`. Los ZIP nuevos no requieren esa clave.

## Ensayar sin tocar el perfil privado

Con la demo sintética cargada, incluidos los adjuntos y la resonancia JPEG Lossless de ejemplo, ejecutá `npm run backup:drill`. Se copia la demo, se recupera en una base aislada y se abren los PDF, JPEG, PNG y cortes DICOM. Luego se simula el esquema privado y su dueño en otra base descartable y se repite el ciclo. Se comprueba el rechazo de copias dañadas, perfiles, destinos y datos inválidos. Las copias de ensayo se eliminan al finalizar.

Para conservar una copia de la demo y comprobarla por separado, reemplazá NOMBRE por el archivo generado.

```sh
npm run backup -- --profile demo
npm run backup:verify -- .local/backups/NOMBRE.zip --profile demo
```

## Ensayar la actualización del perfil médico

Las copias nuevas incorporan al inventario las filas de `PatientProfile` y `ClinicalEntry` cuando existen. La verificación sigue admitiendo copias anteriores. El perfil clínico de un paciente es distinto del esquema de instalación (demo o privado). Los ZIP también incluyen los datos clínicos sin cifrar.

Con un ZIP **sintético** de demo del esquema 007 o 009, ejecutá `python3 scripts/check-patients.py RUTA.zip`. El ensayo verifica la copia y restaura su base en un contenedor sin red. Desde 007 ejecuta 008 y 009, repite la asignación, compara el inventario histórico sin la columna nueva y verifica que haya un perfil por cuenta. Desde ambos orígenes aplica 010 y comprueba que el inventario de la etapa 2 permanezca intacto. No registra las migraciones en la instalación ni reemplaza la ejecución normal de Prisma.

## Copiar el perfil privado

```sh
npm run backup
npm run backup:verify -- .local/backups/NOMBRE.zip
```

El perfil predeterminado siempre es `private`. Incluye el esquema `kiroku_private`, el dueño autorizado, las migraciones y los originales referenciados en `.local/private/files`. Excluye las credenciales MCP, las invitaciones, el texto regenerable de documentos, la demo, sesiones en memoria, claves, configuración de Google y `.env`. Conservá por separado la configuración necesaria para volver a iniciar sesión y la versión del código.

El inventario y [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) comparten una instantánea de lectura. Cada original se coteja con su tamaño y SHA-256 registrado. Evitá migraciones y cambios manuales de archivos durante la copia. El ZIP final aparece sólo al completar la escritura.

Las copias son manuales y locales por defecto. Conservá además una copia del ZIP en otro dispositivo y verificá esa copia. Podés indicar una carpeta externa ya montada con `--dir /Volumes/Respaldo/Kiroku` o exportar `KIROKU_BACKUP_DIR` en la terminal. El destino directo debe admitir enlaces físicos. En otros dispositivos copiá el archivo terminado. Conservá la última copia verificada hasta comprobar la nueva.

## Verificar y extraer

Usá sólo copias propias de procedencia confiable. Un [volcado de PostgreSQL](https://www.postgresql.org/docs/17/app-pgrestore.html) puede ejecutar SQL durante la restauración.

`backup:verify` extrae en temporales privados, valida el manifiesto y los archivos, restaura en PostgreSQL 17 sin red ni puertos publicados y compara los conteos y hashes de todas las filas de las tablas del catálogo, incluidas las cuentas en la versión multiusuario. Luego elimina el entorno temporal. La base temporal dispone de 1 GiB para datos y 1500 MiB de memoria. Los originales quedan fuera de PostgreSQL. Reservá espacio local para dos veces el tamaño del archivo más margen y usá un volumen cifrado. Una interrupción abrupta puede dejar temporales sin cifrar.

```sh
npm run restore -- /ruta/NOMBRE.zip --out .local/recuperado
```

Este comando realiza la misma verificación y deja `database.dump` y `files/` **sin cifrar** en un directorio nuevo. La carpeta padre debe existir. No reemplaza destinos ni modifica la instalación activa. Para una copia de demo agregá `--profile demo`.

## Recuperar el perfil privado en una Mac limpia

1. Usá otra instalación sin datos, sin volumen Docker `kiroku-local_data` previo y sin servidor activo. Instalá la versión correspondiente del proyecto y ejecutá `npm ci` y `docker pull postgres:17-alpine`.
2. Ejecutá `mkdir -p .local` y extraé la copia privada como se indica arriba.
3. Ejecutá `node scripts/setup.mjs` para generar credenciales locales nuevas. Configurá `AUTH_MODE=google`, `GOOGLE_CLIENT_ID` y el mismo `OWNER_EMAIL` en `.env`. El identificador de Google autorizado se recupera de la copia. Esperá a restaurar antes de ejecutar migraciones.
4. En esa instalación vacía ejecutá el bloque siguiente. Si algo falla, detenete y conservá la copia original. El esquema privado debe estar ausente al comenzar.

```sh
(
  set -eu
  mkdir -p .local/private
  test ! -e .local/private/files
  test -d .local/recuperado/files
  docker compose up -d --wait db
  docker compose exec -T db pg_restore -U kiroku -d kiroku \
    --single-transaction --exit-on-error --no-owner --no-acl < .local/recuperado/database.dump
  mv .local/recuperado/files .local/private/files
  npx prisma generate
  npm run migrate
  npm run dev
)
```

5. Desde otra terminal corré `npm run check:private`. Iniciá sesión con la misma cuenta, revisá el catálogo y abrí informes y series. Tras comprobar el resultado retirá el volcado descifrado del directorio de recuperación. Conservá el ZIP en almacenamiento restringido.
