# Licencias manuales: operación y límites del MVP

Implementado el permiso firmado y su control en Electron, con autoridad separada en el VPS. **DNS/HTTPS, piloto público positivo y respaldo cifrado fuera del VPS con simulacro de recuperación aprobados el 2026-10-13. Fuente0.1.22 publicada y DMG de prueba Intel/Apple Silicon con licencias compilados/descargados. Todavía no habilitado para venta:** faltan custodia portátil/segunda copia, monitoreo y validación física/firma del instalador comercial. Los DMG0.1.21 anteriores no incluyen licenciamiento; evidencia y hashes0.1.22 en `docs/MACOS_BUILD.md`.

## Regla de acceso acordada

| Situación                                                             | Comportamiento                                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Período abonado vigente                                               | Opera incluso sin internet. La verificación demorada no acorta el período.                              |
| Siete días desde la última verificación                               | Aviso y reintento; no es un vencimiento.                                                                |
| Vencimiento del pago                                                  | Tres días adicionales de gracia, todavía operativos.                                                    |
| Fin de prueba o de gracia                                             | Bloquea ventas nuevas; permite finalizar el turno previo, consultas, informes, exportación, copias, restauración y renovación. |
| Suspensión recibida                                                   | Bloquea la operación, incluido el cierre excepcional. No cambia por registrar un pago.                  |
| Código sin activar, firma inválida o configuración ausente en paquete | Modo consulta/recuperación, sin operaciones nuevas.                                                     |
| Retroceso de reloj mayor a cinco minutos                              | Bloqueo operativo hasta corregir fecha/hora; verificar online no elimina ese ajuste pendiente.          |

Las fechas de la API son instantes UTC ISO **exclusivos**. `paidThrough` inicia la gracia; `graceUntil = paidThrough + 3 × 24 horas` inicia el bloqueo. En una prueba, ambos límites coinciden con el fin de la prueba; no hay gracia. Mi cuenta muestra las fechas en hora local. Ejemplo: si quedan veinte días abonados, siete días sin conexión no los cancelan.

### Final de turno con vencimiento natural (cambio local, 11/12/2026)

En estado `EXPIRED` con sesión del negocio o instalación anterior, Electron comprueba en SQLite que la caja actual se abrió **antes** del límite firmado. Sólo admite finalizar pedidos creados antes de ese instante (incluidos pendientes arrastrados): confirmar o descartar borradores, cobrar, avanzar el estado, entregar o cancelar, imprimir el ticket y resolver repartos del turno. El cierre mantiene el arqueo, los permisos, el PIN cuando corresponda y los controles de pendientes. No admite pedidos, artículos o movimientos manuales nuevos, ni abrir otra caja. Al cerrar desaparece la excepción. No se extiende la licencia ni se habilitan la web o los mozos.

Pruebas: `apps/desktop-shell/src/expired-shift.test.ts` y `tests/e2e/expired-open-shift.spec.ts`. El segundo usa un perfil temporal y una autoridad local: cruza el final de gracia, usa el panel privado por HTTP para suspender, reactivar y registrar pagos ficticios, y verifica el estado del POS sin reiniciar sesión.

## Arquitectura y seguridad

- `packages/licensing`: esquema y firmas Ed25519, producto e instalación vinculados, revisión, vencimientos y lista explícita de métodos permitidos al vencer.
- `apps/licensing-service`: HTTP Node y SQLite propia; alta y renovación manual autenticadas, fecha absoluta e idempotencia, códigos aleatorios guardados como hash. No conecta PSP ni DB del POS.
- `apps/desktop-shell/src/licensing.ts`: valida con clave pública, conserva permiso offline, reloj efectivo monotónico y persistencia serializada/atómica fuera del backup del POS.
- `main.ts`: comprueba permiso antes de ejecutar cada operación IPC. Un método nuevo no admitido expresamente queda bloqueado al vencer. No depende del banner del renderer.
- En el cliente nuevo se inicia sesión al abrir el POS. Configuración → Licencia permite consultar la vigencia o verificar un cambio de plan; el ingreso no se hace desde allí. La UI conserva navegación; algunos controles de escritura siguen visibles pero el backend rechaza su ejecución.
- Paquetes Electron requieren configuración HTTPS válida; desarrollo/demo tienen estado DEVELOPMENT. No hay variable de entorno para omitir el control en paquetes.

El cliente no incluye clave privada ni credencial administrativa. Las respuestas online tienen timeout, límite de tamaño y rechazo de redirecciones/revisiones antiguas. Esto dificulta manipulación, **no vuelve inviolable un equipo controlado por su dueño**. Una renovación/suspensión no conocida todavía por un cliente offline sólo puede conocerse al reconectar. No hay revocación instantánea offline.

## Despliegue privado verificado — 2026-10-13

| Recurso              | Valor                                                                    |
| -------------------- | ------------------------------------------------------------------------ |
| VPS                  | `145.223.121.144`, usuario SSH `deploy`                                  |
| Raíz exclusiva       | `/home/deploy/gastronomy-licensing`                                      |
| Compose / contenedor | `gastronomy_licensing` / `gastronomy_licensing-api-1`                    |
| Red                  | `gastronomy_licensing_private`, interna, alias `gastronomy-license-api`  |
| Datos / secretos     | `licensing-data/` y `licensing-secrets/`, sólo de este servicio          |
| Endpoint interno     | Puerto 8097, **sin puertos publicados**                                  |
| Dominio HTTPS        | `gastronomia.deltanubeweb.com`, sin tilde                                |
| Runtime              | Node 22.23.3, imagen fijada por digest, usuario no-root, FS sólo lectura |
| Presupuesto          | 128 MiB, 0,25 CPU; observación puntual 13,36 MiB, no prueba de carga     |

Health interno HTTP200, listado administrativo vacío y protocolo/servicio 11/11 dentro de la imagen real. Los contenedores POS y staging siguen saludables; no se modificaron sus bases, APIs ni secretos. Posteriormente se añadió únicamente el nuevo host al edge Caddy y se conectó ese edge a la red privada de licencias, con respaldo y recarga validada, sin reiniciar los servicios. Las claves se generaron en el VPS y nunca se imprimieron; sólo la pública está en el cliente. La red Docker `internal` impide usar una publicación loopback como acceso; administrar mediante `docker exec` por SSH.

### Alta y renovación del operador

Dentro de una sesión SSH autenticada, ejecutar desde la raíz aislada. Los ejemplos no contienen secretos; el CLI los lee desde un archivo montado:

```sh
cd /home/deploy/gastronomy-licensing
docker compose -p gastronomy_licensing -f docker/licensing/compose.yml exec -T api node apps/licensing-service/dist/admin-cli.js list /run/credentials/admin-token
docker compose -p gastronomy_licensing -f docker/licensing/compose.yml exec -T api node apps/licensing-service/dist/admin-cli.js create /run/credentials/admin-token "Negocio de ejemplo" 2027-01-01T00:00:00.000Z
docker compose -p gastronomy_licensing -f docker/licensing/compose.yml exec -T api node apps/licensing-service/dist/admin-cli.js renew /run/credentials/admin-token LICENCIA_ID 2027-02-01T00:00:00.000Z "Pago manual recibido" pago-2027-01-001
```

El alta devuelve un código una sola vez: entregarlo al negocio por canal privado; no copiar a tickets, memoria, logs ni Git. Primera activación vincula una instalación; repetir allí es seguro, otra instalación recibe conflicto. Renovar usa la nueva fecha absoluta y una clave de idempotencia por pago: repetir exactamente la misma solicitud no duplica extensión. No puede acortarse el período existente.

## DNS y HTTPS habilitados — 2026-10-13

DNS A `gastronomia` → `145.223.121.144` confirmado en resolvers1.1.1.1/8.8.8.8 y desde VPS (TTL14400). Se aplicó el bloque de `docker/licensing/Caddyfile.snippet` al Caddyfile existente, preservando todas las rutas anteriores. `caddy validate` antes de publicar y después de escribir; `caddy reload`, no reinicio. [Procedimiento oficial de Caddy](https://caddyserver.com/docs/command-line).

| Comprobación pública con TLS confiable                     | Resultado                                           |
| ---------------------------------------------------------- | --------------------------------------------------- |
| `https://gastronomia.deltanubeweb.com/health`              | 200, `{"status":"ok"}` desde VPS y Windows          |
| GET `/admin` y `/admin/licenses`                           | 404                                                 |
| POST `/admin/licenses/test-license/renew`                  | 404                                                 |
| POST `/v1/activate` y `/v1/verify` con credencial inválida | 401, rechazo esperado                               |
| POS y staging antes/después                                | 302 en sus URLs habituales; contenedores saludables |

Backups y recibo del cambio en `/home/deploy/gastronomy-licensing/operations/https-20261013T231109Z/`: `Caddyfile.before`, `Caddyfile.candidate` y `receipt.json`, sin claves de licencia. Caddyfile activo `/opt/pos/delta-nube-pos/docker/Caddyfile`, bloque delimitado `BEGIN/END gastronomy-licensing isolated service`. Se preservó el inode del archivo porque es un bind mount individual. Un primer intento de transferir candidate con DockerCP fue rechazado por rootFS sólo lectura antes de cualquier cambio; se transfirió por stdin a `/tmp` tmpfs para validar.

En la primera comprobación pública no se crearon licencias. Tras aprobar el usuario avanzar, se ejecutó un **piloto positivo con Electron verdaderamente empaquetado y UI contra esta URL real**, sin cambiar el bundle de configuración ni deshabilitar TLS. Se creó exactamente una licencia etiquetada `PILOTO TECNICO — NO CLIENTE`, ligada a un perfil POS desechable (no un negocio instalado ni un cobro): activación en gracia, firma con la clave pública real, otro equipo rechazado, vencimiento real, ingreso bloqueado sin mutación, renovación manual idempotente y nuevo ingreso permitido. El perfil/fixture temporal se eliminó; la licencia técnica y su renovación quedan como evidencia en la autoridad (ID `jbgL9sLMbCERSd_GobsftA`). No borrarla ni acortar su vigencia mediante SQL.

Comando opt-in: `node scripts/licensing/public-pilot.mjs --run-public-pilot`. No ejecutarlo en una suite regular: **cada ejecución crea otra licencia técnica**. No se registran códigos, tokens ni credenciales; recibo sanitizado local `.licensing-local/public-pilot-receipt.json` (23:23:56UTC / 20:23:56 Argentina). No es NSIS, instalador comercial ni smoke físico Mac.

### Reinicio y recreación del edge

La conexión runtime se conservaba al reiniciar, pero no al recrear el edge desde el compose anterior. **El usuario autorizó añadir únicamente esa red al despliegue POS**, y se declaró `services.caddy.networks.gastronomy_licensing_private` y `networks.gastronomy_licensing_private` externa en `/opt/pos/delta-nube-pos/docker-compose.central.yml`. Se conservaron default, deltanube_edge y alias prod-caddy; comparación profunda del compose resuelto demostró sólo esas dos adiciones, sin leer env_files ni interpolar credenciales. No se reinició ni recreó el POS.

Backup/recibo: `/home/deploy/gastronomy-licensing/operations/edge-network-20261013T232712Z/`. Fragmento equivalente versionable `docker/licensing/edge-network.override.yml`. **El próximo despliegue del proyecto POS debe conservar estas declaraciones en su fuente**; este chat no hace commit/push al repositorio de ese otro proyecto. No se afirma haber probado una recreación real del edge, porque no se reinició producción.

Si un despliegue externo elimina la declaración/conexión, verificar nombre/red y reaplicar únicamente lo faltante:

```sh
docker network connect gastronomy_licensing_private delta-nube-pos-caddy-1
```

Ese comando sólo corresponde si falta la conexión (Docker rechaza una conexión duplicada). Comprobar HTTPS health200, admin404 y POS/staging saludables después. No publicar8097 ni conectar el servicio de licencias a redes de bases del POS como reemplazo. Monitorear estas comprobaciones antes de una distribución comercial.

Rollback acotado: comparar configuración actual con el candidate respaldado antes de sobrescribir; restaurar `Caddyfile.before` sobre el mismo inode y recargar Caddy. Desconectar únicamente su conexión a `gastronomy_licensing_private` si la creó esta operación. No revertir cambios concurrentes ni detener POS/staging.

No exponer8097 ni abrir administración pública como atajo. El rate-limit usa IP del socket (no confía en X-Forwarded-For): detrás de un único proxy comparte cupo30/min por ruta; validar capacidad antes de escalar clientes. Falta monitoreo operacional externo.

## Respaldo y recuperación de la autoridad

**Primer respaldo cifrado fuera del VPS y simulacro aprobados.** Usuario eligió carpeta privada de esta PC: `C:\Users\Emir\AppData\Local\DeltaNube\LicensingBackups`. Archivo `authority-20261013T232615Z.dnbak`, 41190bytes, con receipt de SHA256 de texto original y cifrado. Directorio limitado al usuario actual y SYSTEM; no guarda un tar, clave privada ni token sin cifrar en Windows. Se transmite por SSH a RAM, se cifra con Windows DPAPI CurrentUser y se publica de forma atómica sin sobrescribir. [DPAPI oficial de Microsoft](https://learn.microsoft.com/en-us/dotnet/standard/security/how-to-use-data-protection).

`scripts/licensing/authority-backup.ps1 Backup` pausa sólo api de licencias bajo lock, toma SQLite+WAL/SHM y claves coherentes, y garantiza reinicio/health en cleanup. **Durante esa breve ventana las activaciones/verificaciones online pueden fallar; clientes ya activados conservan tiempo abonado offline.** No se detiene POS/staging. Límites: archivo64MiB, operaciones120s, salida de validator y stderr64KiB; stderr nunca se imprime.

```powershell
pwsh -NoProfile -File scripts/licensing/authority-backup.ps1 Backup
pwsh -NoProfile -File scripts/licensing/authority-backup.ps1 ValidateRestore -Archive "$env:LOCALAPPDATA\DeltaNube\LicensingBackups\authority-20261013T232615Z.dnbak"
pwsh -NoProfile -File scripts/licensing/authority-backup.test.ps1
```

ValidateRestore descifra en RAM y envía el archivo al VPS por stdin SSH: **contenedor aislado sin red, sin montar datos productivos, sólo tmpfs**. Admite únicamente miembros tar de autoridad conocidos (sin symlinks/traversal/extensiones), comprueba integridad SQLite, pareja privada/pública y API de alta/activación/verificación/renovación en la copia. Resultado: `production_changed:false`, una licencia y una renovación recuperadas; clave pública recuperada coincide con cliente (SHA256 `b62b2bdcc111f217abb41758e60489009c284a67de2e078c30122dccbde9ed67`). No se realizó restauración sobre autoridad activa. Los fixtures temporales se eliminan al terminar.

**Limitación de custodia:** DPAPI CurrentUser depende de este usuario/perfil de Windows. La copia permite recuperar el VPS desde esta cuenta, pero no se considera recuperación garantizada si se pierde también la PC/perfil. Falta copia portátil cifrada con custodio independiente y una segunda ubicación. No borrar/resetear el perfil esperando que la copia siga abriendo en otra PC. No es un backup programado ni monitoreado.

Un backup del POS no contiene licencias ni permite recuperar la autoridad. Deben conservarse juntos SQLite, clave privada, clave pública y credencial administrativa protegida. Cambiar la clave privada rompe la confianza de los clientes actuales; no regenerarla como recuperación. El operador Windows no tiene modo de restauración en vivo: requiere un procedimiento de mantenimiento aprobado.

Procedimiento para una futura restauración en vivo (no ejecutado; requiere aprobación y verificación de rutas):

1. Confirmar rutas absolutas bajo `/home/deploy/gastronomy-licensing`; definir destino protegido fuera de los datos activos y fuera de Git. No incluir archivos de POS/staging.
2. Detener **sólo `api` del compose `gastronomy_licensing`**, nunca `down` global ni volúmenes. El permiso offline abonado de clientes ya activados se conserva durante la ventana.
3. Copiar todo `licensing-data/` (incluidos WAL/SHM si existen) y `licensing-secrets/` con permisos restrictivos; cifrar y enviar fuera del VPS. No copiar sólo SQLite mientras está escribiendo.
4. Iniciar únicamente ese servicio y confirmar health200. Verificar respaldo cifrado, integridad y acceso con credenciales del custodio.
5. Ensayar en directorio/red/container aislados: recuperar misma clave y copia DB, comprobar integridad y vínculo/renovación sin tocar autoridad activa ni DB del POS.

## Criterios antes de distribución comercial

- [x] DNS + HTTPS público y administración inaccesible públicamente.
- [x] Piloto positivo de activación/renovación pública y red del proxy declarada en despliegue actual.
- [x] Primer respaldo cifrado fuera del VPS y recuperación ensayada en aislamiento.
- [ ] Segunda copia/custodia portátil independiente y monitoreo definidos; conservar declaración de red al actualizar fuente POS.
- [x] Fuente0.1.22 publicada y DMG de prueba con esta implementación para Intel/Apple Silicon; guard de configuración ASAR y SQLite/DMG aprobados.
- [ ] Actualización compatible y prueba en equipo Mac limpio/negocio, con código de activación preparado antes de actualizar; no se ha generado Windows NSIS0.1.22.
- [ ] En Mac: smoke físico, persistencia, impresión, firma Developer ID y notarización para distribución confiable.
- [ ] Flujo de soporte para reinstalación/cambio de equipo y condiciones comerciales aprobadas.

Fuera del MVP inicial quedaron cobro automático, webhooks PSP, panel web administrativo, suspensión, transferencia autoservicio y rotación coordinada de claves. El panel y la suspensión tienen ahora implementación local en la sección siguiente, aún sin despliegue. Una licencia por instalación; no modificar directamente SQL para simular pagos.

## Panel privado y aprobación sin códigos — 2026-10-15

**Publicado0.1.24 y desplegado por HTTPS el 2026-10-15.** El usuario eligió y autorizó un panel web privado con inicio de sesión, accesible desde cualquier PC. La licencia productiva de Pitt Burgers no se modificó durante la implementación, despliegue ni piloto. El cliente debe actualizar la app para solicitar acceso sin código.

### Uso previsto

1. En una instalación anterior con habilitación manual, el cliente ingresa el nombre del negocio en Configuración → Licencia y pulsa **Solicitar habilitación**. Se muestran el identificador del equipo y la huella de su identidad.
2. El propietario ingresa a `/manage/`, compara la huella con el cliente por un canal confiable y revisa la solicitud. Puede asignar una licencia existente compatible o crear una con fecha o **Sin vencimiento**.
3. Tras aprobar, el equipo obtiene un permiso firmado al verificar (automáticamente cada 60 segundos mientras está conectado, o con **Verificar habilitación**). Sólo entonces se habilitan las operaciones.
4. El panel permite rechazar/revisar nuevamente, suspender, reactivar y extender la vigencia; exige motivo y registra auditoría. La suspensión se observa en la próxima verificación: no es bloqueo instantáneo de un equipo offline.

**Pitt Burgers:** seleccionar expresamente su licencia existente, no crear un duplicado. La asociación requiere el mismo equipo o una licencia aún no vinculada; no hay transferencia silenciosa. Confirmar la huella que muestre el nuevo cliente antes de aprobar. No alcanza conocer el UUID.

### Fronteras de seguridad y compatibilidad

| Área | Comportamiento |
| --- | --- |
| Propietario | Contraseña scrypt en archivo privado; sesión de 8 horas con cookie HttpOnly/SameSite=Strict, Secure en HTTPS; origen exacto y CSRF en mutaciones. El bearer administrativo nunca se envía al navegador. |
| Equipo | Identidad Ed25519 por instalación; clave privada cifrada por safeStorage del sistema operativo. Challenges de 2 minutos, de un solo uso, ligados a propósito, equipo, huella y nombre solicitado. Identidad corrupta falla cerrada, no se reemplaza silenciosamente. |
| Escrituras | Aprobación y cambios transaccionales; revisiones esperadas impiden sobrescribir cambios concurrentes; auditoría sin códigos, permisos ni claves privadas. |
| Límites | Hasta 10000 solicitudes pendientes, con límites de red; expiran pendientes/rechazadas no asociadas después de 7 días. Nunca se purgan identidades aprobadas ni historial de auditoría por esa limpieza. |
| Compatibilidad | Se conservan permisos schema 1 y APIs v1 para clientes anteriores. FIFO en el cliente evita confundir refresh con solicitud/activación. |
| Offline | Los permisos válidos y el tiempo abonado sobreviven a fallos de red y reinicios. Una suspensión ya conocida persiste; una orden nueva requiere que el cliente vuelva a conectarse. |

### Configuración para un despliegue futuro

El panel permanece deshabilitado si no se configuran juntas `PANEL_USERNAME`, `PANEL_PASSWORD_HASH_FILE` y `PANEL_ORIGIN`. El origen debe ser el HTTPS exacto del panel. `docker/licensing/panel.override.yml` es un fragmento opt-in, no una modificación del VPS actual. Los assets se incluyen en `dist/panel` durante el build.

Generar el hash con `node apps/licensing-service/scripts/set-panel-password.mjs <ruta-absoluta-privada-fuera-del-repo>` después del build; entregar la contraseña por stdin desde un gestor/canal protegido, nunca como argumento, historial, log ni archivo versionado. Exige 12–1024 bytes y no sobrescribe destinos existentes. En Windows aplicar ACL del usuario y SYSTEM; el modo POSIX por sí solo no limita una ACL de Windows.

**Antes de publicar:** autorización explícita, respaldo nuevo de SQLite y claves de la autoridad y simulacro aislado de recuperación; configurar credenciales privadas; exponer solamente `/manage/` y `/v2/devices/*` además de las rutas públicas existentes, manteniendo `/admin/*` bloqueado por el edge. No abrir el puerto interno ni trasladar secretos al frontend. Probar login/CSRF/solicitud/permiso con una licencia técnica, no con Pitt Burgers. Una restauración debe recuperar la copia coherente completa, nunca recrear la clave de firma.

### Validación y límites de entrega

- `pnpm typecheck`, `pnpm build` y `pnpm test`: 9 tareas aprobadas en cada comando. Servicio 14 pruebas, protocolo 7, desktop 46, base 222 y web 286.
- Pruebas negativas cubren login/origen/CSRF, challenge usado/ajeno/caducado, petición no aprobada, vínculo incorrecto, revisiones obsoletas y recuperación explícita de solicitudes rechazadas.
- E2E 5/5 (53.8s): solicitud → aprobación desde navegador → Electron empaquetado activo → suspensión/reactivación → offline/reinicio, más compatibilidad v1 y desarrollo. Evidencia en `docs/qa/LICENSING_E2E_AUDIT.md`.
- Demo local aislada en `http://127.0.0.1:8098/manage/`; credenciales/datos fuera de Git en `%LOCALAPPDATA%\DeltaNube\PanelPreview`, ACL usuario actual/SYSTEM. No controla producción ni representa al cliente real.

**Pendiente:** instalación/prueba física Mac, notarización y custodia portátil independiente. La app anterior0.1.23 no puede obtener por sí sola una aprobación sin código: actualizar a0.1.24, sin borrar los datos del negocio. No se implementó cobro automático, transferencia de equipo ni MFA.

**Rollback local del cambio:** retirar de forma coordinada el cliente de inscripción y panel/API v2 manteniendo v1, helpers compartidos y contratos coherentes; antes de revertir un despliegue respaldar DB y claves. El esquema es aditivo: no borrar solicitudes/identidades ni acortar licencias con SQL como atajo. El POS y sus datos no se migran por este cambio.
### Publicación autorizada0.1.24 — 2026-10-15

Usuario autorizó commit/push, despliegue productivo y nuevo DMG M1. Respaldo previo `authority-20261015T200622Z.dnbak`, cifrado DPAPI fuera de Git; recuperación aislada sin red aprobada (SQLite íntegra, misma clave,2licencias/1renovación), sin cambiar producción. Helpers de backup/validación pasan a usar la imagen del contenedor activo; recuperación admite opcionalmente sólo `panel-password.hash` con formato scrypt estricto además del allowlist previo. No incluye contraseña plana en backup del VPS. Credenciales de propietario se custodian en carpeta Windows privada fuera del repo, nunca en código ni navegador cliente.

Fuente publicada en `main`, commit `cf9626803f815e6c455f0caa8dcee77504e43198`. Imagen `gastronomy-licensing:panel-0.1.24-cf96268` activa; compose conserva volúmenes/red/recursos y fija el contexto al release desplegado para no reconstruir fuentes anteriores. No se modificó Caddy, POS ni staging. Recibo y rollback acotado en `/home/deploy/gastronomy-licensing/operations/panel-20261015T201026Z/`: compose previo, snapshot consistente, candidato y digest de filas. Se ensayó migración aditiva sobre copia antes de actualizar. Las2licencias originales y clave pública conservaron exactamente sus valores. `/health`200, `/manage/`200, overview anónimo401, `/admin/licenses`404; POS/staging302 y saludables como antes. Pruebas aisladas Node22 del release en VPS20/20.

**Panel:** `https://gastronomia.deltanubeweb.com/manage/`. Usuario/contraseña sólo en `%LOCALAPPDATA%\DeltaNube\PanelOwner\Acceso-panel-produccion.txt`, carpeta con ACL usuario actual/SYSTEM. No compartir ese archivo con el cliente. La autoridad guarda únicamente el hash scrypt, no la contraseña plana.

Piloto HTTPS único aprobado: login/cookie segura, solicitud firmada pendiente, aprobación, permiso ACTIVE verificado con clave pública original, suspensión/reactivación y suspensión final. Registro `wDGen6A5gdAo1xP4EPcZyA`, etiquetado `PILOTO PANEL — NO CLIENTE`, final SUSPENDED; no negocio/pago real. Se compararon las2licencias originales antes/después sin cambios. Navegador real por HTTPS validó login, dashboard, móvil390px sin desborde/erroresJS y logout; Pitt figura Activa/Sin vencimiento en la autoridad, no prueba todavía que su app haya recibido el permiso.

Respaldo posterior `authority-20261015T201156Z.dnbak` (102630bytes), cifrado DPAPI CurrentUser fuera de Git, incluye nuevo esquema y hash del panel. Recuperación aislada sin red aprobada:3licencias (incluye piloto técnico),1renovación, SQLite y misma clave; ninguna restauración sobre producción. Los helpers siguen la imagen activa. Conservar custodia del perfil Windows; esto no reemplaza la segunda copia portátil pendiente.

CI Mac `38799556716` desde `cf96268`: success arm64+x64 con firma/arranque, SQLite y nuevo guard ASAR de inscripción cifrada. Artefacto M1 y hash en `MACOS_BUILD.md`. El operador debe comparar la huella de la solicitud real del cliente y seleccionar su licencia existente; no duplicar Pitt ni aprobar sólo por UUID.
