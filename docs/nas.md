# Kiroku en un NAS

Destino público previsto `https://kiroku.example.org`. El dueño puede habilitar acceso temporal a estudios seleccionados mediante enlaces de invitación. El Compose del NAS arranca sin túnel. No publiques el puerto 4317, el de PostgreSQL ni el servidor de desarrollo de la Mac.

## Preparar sin publicar

1. Desde la carpeta padre, usá una cuenta con Git, Bash, flock, Docker Compose v2 y OpenSSL. Para una instalación nueva ejecutá

   ```sh
   mkdir -m 700 kiroku
   git clone --branch main "$KIROKU_REPOSITORY" kiroku
   cd kiroku
   ```

2. Ejecutá `sh scripts/nas-init.sh` una sola vez. Crea la carpeta privada y dos contraseñas aleatorias. Conservá el archivo con permisos 600. Completá en `.env.nas` el cliente de Google, el correo inicial y KIROKU_ORIGIN con el origen HTTPS sin barra final. Si usás el importador, definí KIROKU_AGENT_NETWORK con la red externa existente.
3. Para `GOOGLE_CLIENT_ID` usá el ID del cliente web de Kiroku y para `OWNER_EMAIL` la cuenta autorizada. Google Identity Services usa el origen JavaScript HTTPS ya configurado. No hace falta un secreto para ese botón.
4. Activá la verificación en dos pasos de Google. Conservá las directivas de caché privadas del servidor y el encabezado X-Forwarded-Proto del túnel. La pantalla de ingreso es pública. La API exige una sesión de Google del dueño aprobada en el NAS.
5. En la raíz, ejecutá los siguientes comandos. Revisá que la app y PostgreSQL estén saludables, que las migraciones terminen con código 0 y que no haya asignaciones de puertos al host. La prueba interna espera un 403 sin token.

```sh
./deploy.sh
sh scripts/nas.sh ps -a
```

## Navegación y perfil médico

La etapa 3 requiere las migraciones hasta 010 inclusive tanto en modo clásico como en piloto. Seguí el procedimiento de actualización con respaldo verificado antes de iniciar la imagen nueva. Revisá que el servicio de migraciones haya terminado bien. Cambiar la opción de navegación deja los datos y las relaciones intactos. No borres las columnas para volver a la vista clásica.

Con la versión actual instalada, agregá `KIROKU_NAVIGATION=pilot` a `.env.nas` para abrir Resumen al iniciar sesión. Para volver a la vista clásica, quitá esa línea o usá `classic`. En ambos casos recreá solo la aplicación con `sh scripts/nas.sh up -d --no-deps --no-build --force-recreate app`. El reinicio termina las sesiones activas. La opción no modifica la base ni el formato de las invitaciones.

## Publicación después de revisar los controles

Creá un [Cloudflare Tunnel administrado](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) exclusivo para Kiroku. En la ruta de aplicación publicada apuntá `kiroku.example.org` a **HTTP** `http://app:4317`. Mantené el Host original. Forzá HTTPS en el borde. El conector corre en la misma red Docker que la app. No uses localhost como destino.

Guardá únicamente el valor del token de ese túnel en `.local/nas/tunnel.token` con permisos 600 y el mismo dueño que creó `.env.nas`. Usá un editor privado. No lo pegues en el chat, en Git ni como argumento de terminal.

```sh
chmod 600 .local/nas/tunnel.token
sh scripts/nas.sh --profile tunnel up -d --no-build cloudflared
```

- Para probar el contenedor ejecutá `sh scripts/nas.sh exec -T app node --input-type=module < scripts/check-nas.mjs`. Desde una máquina con Node podés comprobar el dominio con `node scripts/check-nas.mjs --public`.
- Desde otra red, en incógnito, comprobá que la raíz muestra el ingreso y `/api/studies` responde 401. Otra cuenta debe quedar afuera.
- Completá el login de Google dentro de Kiroku. Sólo en la primera instalación vacía, cuando la pantalla pida aprobación y después de iniciar vos el flujo, ejecutá `sh scripts/nas.sh exec -T app node --import tsx scripts/approve.ts` antes de diez minutos. Volvé a entrar con Google.
- Probá un estudio sintético con un informe y DICOM, reiniciá la app y comprobá lectura, cierre de sesión y restauración. Revisá el [límite de carga de Cloudflare](https://developers.cloudflare.com/network/maximum-upload-size/) antes de enviar carpetas grandes. La importación DICOM actual envía la carpeta en una sola solicitud.
- Para cortar el acceso público ejecutá `sh scripts/nas.sh --profile tunnel stop cloudflared` y deshabilitá la ruta en Cloudflare. Esto conserva el catálogo y los originales.

## Migrar instalaciones de una sola cuenta

Antes de actualizar generá y verificá una copia con la versión instalada según Operación. La migración 005 reserva la cuenta 1 para el propietario aprobado y mantiene los identificadores y originales existentes. Para ensayarla con una copia anterior ejecutá con el código nuevo `python3 scripts/check-accounts.py RUTA.zip prisma/migrations/005_accounts/migration.sql`. Trabaja en una base temporal. No uses el servidor anterior con el esquema nuevo.

Agregá KIROKU_ORIGIN a .env.nas y, si había importador, KIROKU_AGENT_NETWORK con la red de Docker del cliente. Conservá KIROKU_IMPORT_HASH. El perfil Compose del importador se llama agent. La variable KIROKU_REGISTRATION queda en closed por defecto. Con open, una vez aprobado el propietario inicial, cada nueva identidad verificada de Google obtiene un catálogo vacío. Volver a closed impide altas y conserva las cuentas existentes. Configurá también la audiencia de Google según el acceso deseado.

## Actualizar desde main

Después del push, ejecutá desde la Mac

```sh
ssh "$NAS_HOST" 'cd ~/kiroku && git pull --ff-only origin main && ./deploy.sh'
```

El despliegue es manual. El script compila el commit, prueba la imagen con PostgreSQL temporal y datos sintéticos, aplica las migraciones y actualiza la app y el importador si está configurado. Conserva el túnel y los volúmenes. Verifica el acceso interno y, si el túnel está activo, el dominio público. Registra la última revisión verificada en `.local/deployed-revision`. El reinicio puede cerrar sesiones. No hay reversión automática.

## Operación

La base vive en el volumen `kiroku-nas_pgdata` y los archivos en `.local/nas/private/files`. No uses `down -v` sobre la instalación. Las copias ZIP están sin cifrar. Con Python 3.11+ y Docker ejecutá desde la raíz lo siguiente y sustituí NOMBRE por el archivo generado.

```sh
python3 scripts/backup.py create --nas
python3 scripts/backup.py verify .local/backups/NOMBRE.zip
```

Antes de actualizar, verificá la copia y guardala en almacenamiento privado fuera del NAS. Detené túnel y app, actualizá el código sin reemplazar `.env.nas` ni `.local`, repetí el build y el arranque privado y revisá las migraciones antes de reactivar el túnel.

Para recuperar usá una instalación limpia sin volumen previo. Inicializá la configuración con la misma identidad, arrancá sólo `sh scripts/nas.sh up -d --wait db` y restaurá antes de migrar. Cada comando debe terminar correctamente. El destino files debe estar ausente.

```sh
(
  set -eu
  test ! -e .local/nas/private/files
  python3 scripts/backup.py restore /ruta/NOMBRE.zip --out .local/recuperado
  sh scripts/nas.sh exec -T db pg_restore -U kiroku -d kiroku --single-transaction --exit-on-error --no-owner --no-acl < .local/recuperado/database.dump
  mv .local/recuperado/files .local/nas/private/files
)
```

Volvé a la fase de arranque privado. Conservá el ZIP en un lugar restringido y retirá el volcado temporal después de validar la recuperación.
