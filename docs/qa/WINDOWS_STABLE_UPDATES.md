# Windows x64: actualizaciones estables con firma propia

**Estado:** herramientas listas para preparar la distribución. No se generaron claves de producción, instaladores ni publicaciones con este cambio. No dar el canal por activo sin validar la actualización real **N → N+1** desde el servidor. Un push sólo mueve código.

- **Instalaciones sin el canal, incluida la 0.1.54 manual:** una última instalación manual sobre la instalación existente, con caja cerrada y copia previa. No borrar el perfil, la base ni la licencia.
- **N y siguientes:** compilar siempre con `dist:stable:win`, la **misma clave pública** y su huella autorizada. El POS consulta a los 30 segundos de abrir, cada seis horas o desde **Configuración → Actualizaciones**. Descarga en segundo plano; instalar requiere permiso, caja cerrada, operaciones terminadas, confirmación y copia previa validada.
- **No hay Authenticode:** Ed25519 autentica el manifiesto y vincula el instalador por tamaño y SHA-512. No certifica al editor ante Windows. El primer instalador se debe entregar por un medio de confianza, verificando su SHA-256 por separado. No desactivar protecciones del sistema.
- **Build común y Mac:** continúan manuales. No editar `updates-config.json`, usar el piloto ni saltarse controles de `dist:update:win` (ruta distinta, para Authenticode).

Ejemplos en PowerShell desde la raíz del repo, Node.js 24 y pnpm del proyecto. Usar rutas locales absolutas. **0.1.55 es la candidata de transición; 0.1.56 ilustra el ensayo siguiente**, no implica que se haya creado o publicado. Revisar el código en una copia limpia y usar la misma revisión para empaquetar y firmar.

**Equipo responsable:** la PC de Emir centraliza la preparación de versiones, la generación de instaladores, la firma y la gestión de la publicación. No se requiere otra PC para compilar ni firmar el instalador de Windows. El instalador de Mac se gestiona desde aquí mediante el flujo de macOS y se distribuye manualmente.

## 1. Una sola vez: clave del canal en la PC de Emir

**Antes de empezar:** si ya existe una clave estable, no crear otra. Cada caja confiará en la clave pública incorporada al instalador. Para distribuir una clave distinta sin la anterior podría ser necesaria otra instalación manual. La privada sólo se usa al firmar y comprobar el respaldo; nunca se entrega a las cajas. El número de versión, por sí solo, no activa nada.

Preparar dos medios cifrados independientes: uno para el original y otro para la copia. La letra `D:` es un ejemplo, no un requisito. Si no hay almacenamiento cifrado que puedas bloquear, parar aquí. No usar la clave del piloto, carpetas sincronizadas ni una carpeta del repositorio. Desconectar la PC de la red **antes de desbloquear el medio de firma**. Abrir PowerShell en la raíz de una copia limpia del proyecto. No ejecutar estos pasos en una caja que esté trabajando.

### Crear el original sin conexión

Reemplazar `D:` por la unidad cifrada del original. El directorio padre debe existir, pero la carpeta de destino debe ser **nueva**.

```powershell
$claves = 'D:\GastronomiaEstable'
node .\apps\desktop-shell\scripts\windows-stable-key.mjs init --out-dir $claves
if ($LASTEXITCODE) { throw 'No continuar: la creación de la clave no se completó' }
```

Ingresar dos veces una contraseña larga y única (mínimo 16 bytes, entrada oculta). Se crean `stable-private.pem` (PKCS#8 cifrada) y `stable-public.pem` (SPKI). Registrar la **huella SHA-256 de la SPKI DER** impresa en un registro independiente y autorizado. No es el hash del archivo PEM. Respaldar la privada cifrada fuera de línea y guardar la contraseña por separado. No compartirlas ni subirlas al repo, hosting ni chat.

### Probar la copia sin conexión

Copiar los dos archivos al segundo medio cifrado y comprobar la copia, no el original. En este ejemplo el respaldo está en `E:\RespaldoGastronomia`. Usar la huella anotada al crear la clave, no una obtenida del respaldo.

```powershell
$cli = '.\apps\desktop-shell\scripts\windows-stable-release.mjs'
$publica = Join-Path $claves 'stable-public.pem'
$privada = 'E:\RespaldoGastronomia\stable-private.pem'
$huella = Read-Host 'Huella autorizada de 64 caracteres hexadecimales en minúscula'
node $cli recovery-check --public-key $publica --fingerprint $huella --private-key $privada
if ($LASTEXITCODE) { throw 'No continuar: falló la recuperación' }
```

Si la comprobación fue correcta, dejar **sólo la pública** para la compilación:

```powershell
$destino = 'C:\Distribucion'
New-Item -ItemType Directory -Path $destino -Force | Out-Null
$copiaPublica = Join-Path $destino 'stable-public.pem'
[IO.File]::Copy($publica, $copiaPublica, $false) # nunca sobrescribir otra clave
```

Bloquear o desmontar ambos medios antes de volver a conectar la PC. Para continuar, sólo hace falta indicar la ruta de la copia pública y su huella autorizada. No enviar la contraseña, la privada ni capturas del proceso. No regenerar el par para cada versión. Ante pérdida o compromiso, parar las publicaciones y planificar un nuevo instalador de confianza distribuido manualmente. No tomar otra clave del servidor.

## 2. Compilar el instalador Windows x64 en la PC de Emir

Traer la versión de release autorizada. `package.json` y `apps/desktop-shell/package.json` deben declarar la misma versión estable, **mayor que 0.1.50** y que la última distribuida. El comando rechaza 0.1.50; no incrementa versiones. Usar la copia local de la clave pública y cotejar su huella con el registro independiente. Mantener inaccesible la clave privada durante toda la compilación.

```powershell
$publica = 'C:\Distribucion\stable-public.pem'
$huella = Read-Host 'Huella autorizada de la clave estable'
pnpm install --frozen-lockfile
if ($LASTEXITCODE) { throw 'Falló la instalación de dependencias' }
pnpm --filter @gastronomy/desktop-shell dist:stable:win --public-key $publica --fingerprint $huella
if ($LASTEXITCODE) { throw 'No distribuir este build' }
```

El comando recompila la interfaz y SQLite, compila el pin en un bundle aislado, crea NSIS x64 y comprueba en el ASAR la versión, el bundle y la configuración. No publica ni sobrescribe. Salida:

```text
apps/desktop-shell/release/<versión>/windows-stable/
  DeltaNubeGastronomia-<versión>.exe
  build-metadata.json
```

Conservar ambos archivos juntos en la carpeta de salida local. Registrar el SHA-256 del EXE junto a la versión, el commit y la huella bajo control independiente. El JSON local protege contra errores operativos; no reemplaza la revisión del instalador. No renombrar ni modificar el EXE.

## 3. Firmar una publicación y verificarla sin red

En la misma PC, cerrar los procesos de compilación y desconectar la red antes de desbloquear el medio original; el respaldo queda guardado aparte. Ajustar la letra de la unidad. Comparar el EXE con el registro independiente. Ejemplo de la primera publicación:

```powershell
$cli = '.\apps\desktop-shell\scripts\windows-stable-release.mjs'
$publica = 'C:\Distribucion\stable-public.pem'
$privada = 'D:\GastronomiaEstable\stable-private.pem'
$huella = Read-Host 'Huella autorizada de la clave estable'
$version = '0.1.55'
$anterior = '0.1.54' # base de comparación; la 0.1.54 manual no descarga actualizaciones
$secuencia = '1'
$carpeta = (Resolve-Path ".\apps\desktop-shell\release\$version\windows-stable").Path
$exe = Join-Path $carpeta "DeltaNubeGastronomia-$version.exe"
$manifest = Join-Path $carpeta "release-$secuencia.json"
Get-FileHash $exe -Algorithm SHA256
$ahora = [DateTime]::UtcNow
$desde = $ahora.ToString("yyyy-MM-ddTHH:mm:ss'Z'")
$hasta = $ahora.AddDays(21).ToString("yyyy-MM-ddTHH:mm:ss'Z'")
$opciones = @('--public-key', $publica, '--fingerprint', $huella,
  '--key-id', 'gastronomia-stable-01', '--installed-version', $anterior, '--artifact', $exe)
node $cli sign @opciones --private-key $privada --version $version --sequence $secuencia --issued-at $desde --expires-at $hasta --out $manifest
if ($LASTEXITCODE) { throw 'Falló la firma' }
node $cli verify @opciones --manifest $manifest
if ($LASTEXITCODE) { throw 'No publicar' }
```

- Al terminar de firmar, bloquear o desmontar el volumen de la clave privada antes de reconectar la red.
- El firmador comprueba el recibo de compilación y verifica el manifiesto y los bytes del EXE antes de escribir. No sobrescribe. La clave privada y contraseña nunca se pasan como contenido por línea de comandos.
- `--installed-version` simula una instalación **anterior** para poder verificar una oferta. En la próxima versión del ejemplo: 0.1.56, anterior 0.1.55 y secuencia 2. No reutilizar una secuencia para otro contenido. Mantener un registro creciente y añadir `--last-accepted <checkpoint.json>` a las opciones cuando se disponga del checkpoint validado del cliente de prueba. No borrar ni alterar el estado de los clientes para aceptar una versión anterior.
- **Vencimiento:** máximo 30 días. Agendar la renovación antes de cada vencimiento incluso sin una versión nueva. Para renovar la misma versión conservar su EXE intacto y la base de comparación anterior, usar fechas nuevas y secuencia mayor. El cliente ya actualizado reconocerá la misma versión sin reinstalar. No volver a publicar un EXE distinto bajo una versión existente.

## 4. Entrega HTTPS y aceptación antes de distribuir

Los comandos anteriores no escriben en el servidor. Sólo con autorización de publicación, en la [raíz HTTPS configurada](UPDATE_HTTPS_DEPLOYMENT_20261116.md), servir exclusivamente:

```text
https://actualizaciones.deltanubeweb.com/gastronomia/windows/x64/
  versions/<versión>/DeltaNubeGastronomia-<versión>.exe
  release.json
```

1. Subir el EXE inmutable **primero**, descargarlo por HTTPS desde la PC de Emir y comprobar su hash. Reemplazar **al final**, de forma atómica, `release.json` con los bytes exactos de `release-<secuencia>.json`, sin caché. No subir claves, recibos, rutas de trabajo ni credenciales.
2. Descargar por HTTPS ambos archivos públicos sin redirecciones y ejecutar `verify` sobre las copias descargadas con la pública y la huella autorizada. Ejemplo con el volumen de la privada bloqueado o desmontado, con `$cli`, `$version`, `$anterior`, `$publica` y `$huella` definidos:

```powershell
$raiz = 'https://actualizaciones.deltanubeweb.com/gastronomia/windows/x64'
$tmp = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$nombre = "DeltaNubeGastronomia-$version.exe"
$remoto = Join-Path $tmp.FullName $nombre
$json = Join-Path $tmp.FullName 'release.json'
curl.exe -fsS --max-time 30 --max-filesize 65536 "$raiz/release.json" -o $json
if ($LASTEXITCODE) { throw 'No se pudo descargar release.json' }
curl.exe -fsS --max-time 600 --max-filesize 1073741824 "$raiz/versions/$version/$nombre" -o $remoto
if ($LASTEXITCODE) { throw 'No se pudo descargar el instalador' }
node $cli verify --public-key $publica --fingerprint $huella --key-id gastronomia-stable-01 --installed-version $anterior --artifact $remoto --manifest $json
if ($LASTEXITCODE) { throw 'La publicación no pasó la verificación' }
```

3. Cuando se autoricen las pruebas, en una VM aislada de la PC de Emir con datos de prueba, instalar N manualmente. Confirmar licencia, ventas, pedidos, impresión, caja y datos. El manifiesto firmado de N debe indicar «actualizada». Un 404, firma incorrecta, vencimiento o fallo TLS **no** demuestran que esté al día. El POS debe seguir operando.
4. Sin entregar todavía el canal a clientes, repetir los pasos 2–4 para N+1 con la misma clave. Verificar descarga en segundo plano, bloqueo con caja abierta, cancelación, confirmación con caja cerrada, copia previa, reinicio en N+1 y conservación de los datos y licencia. Confirmar que no vuelve a ofrecer N+1. Conservar evidencia y comprobar recuperación en una copia de prueba.
5. Sólo tras el ensayo, distribuir manualmente la última versión de transición validada a los clientes anteriores. En adelante, publicar el manifiesto estable **afecta a todos los clientes de ese canal**. Ensayar versiones posteriores en el [piloto separado](WINDOWS_ED25519_PILOT_RUNBOOK.md) antes de publicar. Si hay problemas, detener la entrega y emitir una corrección hacia adelante; no forzar downgrades ni desactivar verificaciones.
