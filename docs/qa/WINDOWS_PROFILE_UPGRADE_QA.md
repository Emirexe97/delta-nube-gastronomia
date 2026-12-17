# Windows: primera instalación y actualización del POS · 12/12/2026

> **Actualización del 17/12:** [ensayo desde 0.1.50, restauración y límites de la vuelta atrás](ACTUALIZACION_0_1_50_RECUPERACION.md). El informe histórico de abajo corresponde al salto anterior.

**Resultado de la simulación:** aprobado para el cambio de aplicación y de esquema de datos. No es una aprobación de distribución. La actualización automática de la versión de trabajo continúa desactivada (`apps/desktop-shell/updates-config.json`).

## Qué se probó

El laboratorio usó **Café Jacarandá · QA**, una cuenta ficticia y otra independiente de control. Se ejecutó en Windows con Electron, perfiles temporales vacíos y una autoridad de licencias efímera en 127.0.0.1. Se utilizaron el código de aplicación y la interfaz archivados en el ASAR de Windows 0.1.47 y la compilación de trabajo 0.1.49. Ambas se abrieron con el runtime y los módulos nativos del proyecto. La prueba no usa perfiles preexistentes ni cambia la versión del repositorio.

| Situación | Verificación |
| --- | --- |
| Primera apertura en blanco | La pantalla exigió la cuenta antes de dar acceso a los datos. Se ingresó por el formulario, se configuró el PIN inicial y se eligió abrir un negocio nuevo en vez de restaurar. Se omitió el tutorial y se comprobó que no había productos ni cierres de demostración. |
| Cierre de sesión voluntario | El perfil de control volvió al ingreso al abrirse de nuevo. No accedió a la caja del otro perfil. |
| Preparación en 0.1.47 | Se crearon una categoría, un producto con stock y precios, un cliente y una mesa. Se atendió la mesa 12 y se cobraron $6.000 en efectivo y $3.000 con débito. Caja cerrada con diferencia $0. Se creó una copia manual desde el POS antes del cambio. |
| Reemplazo del programa | Con la aplicación detenida, se reemplazó sólo su carpeta de QA. El hash de la base no cambió durante el reemplazo. Se conservó el directorio de datos y se apagó la autoridad local antes del primer inicio actualizado. |
| Primer inicio actualizado | Misma cuenta, correo e identificador de instalación; licencia vigente utilizable sin volver a iniciar sesión. No repitió la configuración inicial. Se compararon preferencias existentes, terminal, impresora, copias de comanda, plantilla de ticket, administrador, tutorial, cliente, mesa, producto, precios, stock, pedido, pagos e informe de caja. |
| Puesto compartido | Se activó el cambio de operador. Tras reiniciar, el negocio seguía conectado, pero el puesto no permitió operar hasta ingresar el PIN original. Se mantuvieron las preferencias de copias configuradas en 0.1.49. No se agregó ningún PIN al flujo normal. |
| Venta posterior | Un retiro por $4.500. Segunda caja cerrada con diferencia $0 y copia al cierre. Dos cierres, tres pagos, ventas totales por $13.500; stock de 20 a 18 y finalmente 17. El reinicio no duplicó las migraciones. |
| Actualizador por separado | Pruebas de descarga local sobre TLS, validación de firma y archivo, interrupciones, rechazo de descargas corruptas, cancelación, permisos, caja abierta y revalidación al confirmar. Se simuló el lanzamiento del instalador. La prueba de interfaz usa estados de actualización simulados. |

## Fallo deliberado y recuperación

En un tercer perfil se abrió **una copia** de la base, no el perfil del comercio. Un disparador de prueba abortó el registro de la migración 63 después de ejecutar la 62. Se comprobó que el arranque falló por esa causa, que la base seguía en la 61 y que no quedaron las columnas nuevas, pagos de más ni cambios de caja. Al quitar la falla y volver a abrir, se completaron las dos migraciones. La copia inicial conservó su hash y el perfil de recuperación no heredó la sesión comercial. Los controles de integridad y claves foráneas pasaron.

Esto verifica la reversión de la transacción de base de datos, **no** la reinstalación automática del ejecutable anterior. La copia previa fue creada por la prueba con la acción de copia manual del POS, no por el actualizador.

## Evidencias locales

**Validación:** 6/6 pruebas de extremo a extremo, 49/49 pruebas de actualización (incluido el servidor TLS de prueba), 22/22 tareas de compilación y tipos, y verificación estricta adicional del caso de migración. Sin omisiones. [Canal inactivo](evidence/windows-actualizacion-20261212/updates-disabled.png) · [Aviso de caja abierta simulado](evidence/windows-actualizacion-20261212/updates-ready-refusal.png).

Se leyó, sin ejecutarlo, el instalador archivado de Windows 0.1.47 (99.691.758 bytes). Su SHA-256 `6DB45940B864F295FC0ED62C1DC3C1A13C1A3B601208BCAFA0F2681F77A4BEE4` coincide con el recibo local del 10/12. Es un control de coincidencia con ese archivo, no de firma ni una instalación nueva.

[Resultados en JSON](evidence/windows-actualizacion-20261212/actualizacion.json) (importes en centavos) · [Primer ingreso](evidence/windows-actualizacion-20261212/primer-inicio.png) · [Nuevo o restaurar](evidence/windows-actualizacion-20261212/nuevo-o-restaurar.png) · [Cierre migrado](evidence/windows-actualizacion-20261212/caja-migrada.png) · [Puesto compartido](evidence/windows-actualizacion-20261212/puesto-compartido.png) · [Ambos cierres](evidence/windows-actualizacion-20261212/dos-cierres.png).

El directorio de evidencia no se versiona. No se guardaron copias de bases, cuentas, PIN, tokens ni claves en el informe.

## Reproducción local

En Windows con Node 24, dependencias del proyecto y módulo SQLite compatible con Electron. Se requiere el ASAR de 0.1.47 en `apps/desktop-shell/release/0.1.47/windows/win-unpacked/resources/app.asar`. Si falta, el caso se omite sin descargar nada. Si su SHA-256 no coincide, se rechaza antes de ejecutarlo. Revisar que el caso figure aprobado y no omitido.

```powershell
corepack pnpm exec turbo run build typecheck --output-logs=errors-only
if ($LASTEXITCODE) { throw "Revisar build y tipos" }
$out = Join-Path $PWD ('test-results/windows-qa-' + [guid]::NewGuid())
$cases = 'windows-profile-upgrade','automatic-updates','operator-session','pos-resilience' |
  ForEach-Object { "tests/e2e/$_.spec.ts" }
corepack pnpm exec playwright test @cases --workers=1 --trace=off --reporter=list --output="$out"
if ($LASTEXITCODE) { throw "Revisar la simulación" }
$tests = 'app-updater','update-runtime','update-install-gate','windows-signed-update','windows-signed-update-adapter' |
  ForEach-Object { "apps/desktop-shell/src/$_.test.ts" }
node --test @tests
```

## Siguiente etapa: copia única y recuperación guiada (12/12/2026)

La simulación 0.1.47 → 0.1.49 de arriba partió de una versión sin esta función. La protección nueva se aplica **cuando la aplicación que inicia una futura actualización de Windows ya incluye este cambio**. No interviene en instalaciones manuales desde un EXE externo.

- Al buscar o descargar no se crea ninguna copia. Tras confirmar la instalación, con permiso, caja cerrada y sin otras operaciones, se bloquean las escrituras sólo durante la preparación y el traspaso al instalador. No hay un PIN adicional para actualizar.
- El archivo local `update-recovery/antes-de-actualizar.sqlite` se reemplaza después de validar y sincronizar el temporal. No se suma una copia por versión. Se calcula el tamaño lógico de SQLite incluyendo páginas del WAL y se comprueba que quede un margen de 512 MiB, también después de preparar el archivo. Temporalmente deben caber la copia anterior y la nueva. El margen no se ocupa ni garantiza el espacio necesario para todo el instalador.
- Si no hay espacio o falla la copia, la instalación no arranca y se puede volver a trabajar. Ante un arranque fallido con instalación pendiente se ofrecen un reintento explícito e instrucciones de recuperación. Si vuelve a abrir la versión anterior, se muestra un aviso no bloqueante. No se abre ni restaura una base de forma automática.
- Para recuperar: revisar primero **Caja → Historial**. Si hace falta volver atrás, **Configuración → Copias de seguridad → Usar copia previa a la actualización**. Revisar la fecha, cerrar la caja y confirmar con PIN de ADMIN. No mezcla ventas posteriores; la restauración guarda aparte el estado que va a sustituirse. La copia única no reemplaza ni cambia la retención de copias diarias, de cierre, manuales o de rescate.

Se simularon cinco reemplazos, falta de espacio antes y durante la escritura, validación fallida, escritura parcial, limpieza de temporales, cancelación, instalación fallida y reintento. Con Café Jacarandá QA se confirmó que un PIN inválido y cancelar no modificaron los dos cierres. Al restaurar explícitamente volvió el primer turno y la copia de rescate conservó ambos. El cuadro de arranque fallido se verificó con respuestas simuladas, no con un instalador real.

Pruebas por grupos: 31 casos E2E únicos aprobados, 84 pruebas de escritorio aprobadas, una omitida por permisos de enlaces simbólicos en Windows y 22/22 tareas de compilación y tipos. En la primera pasada una espera de inicio de restauración excedió 5 segundos; los 18 casos de restauración pasaron juntos al repetir. Incluir `tests/e2e/update-recovery.spec.ts` y `apps/desktop-shell/src/windows-update-recovery.test.ts` en las regresiones de actualización.

[Falta de espacio](evidence/windows-copia-unica-20261212/updates-no-space.png) · [Caja abierta](evidence/windows-copia-unica-20261212/updates-ready-refusal.png) · [Restauración protegida](evidence/windows-copia-unica-20261212/recuperar-copia-previa.png).

## Antes de distribuir

**Prueba complementaria:** [instalación y actualización NSIS en Windows 11, reinicio y reinstalación](WINDOWS_VM_NSIS_QA_20261212.md). Se ejecutaron los instaladores privados 0.1.38 → 0.1.39 con activación sintética. No corresponden a las versiones de esta simulación ni validan la sesión por correo o la copia única actual.

Resta probar los instaladores finales en una VM nueva y descartable (instalación inicial, permisos, rutas, accesos directos, reemplazo y relanzamiento). En la simulación 0.1.47 → 0.1.49 no se generó ni ejecutó NSIS, no se alteró el registro del equipo para instalar el POS y no se publicó ningún archivo. Para activar el canal hacen falta el feed autorizado, su firma y la actualización instalada de punta a punta. Distinguir la [lista del canal Authenticode](WINDOWS_UPDATE_ACTIVATION_CHECKLIST.md) del [piloto privado Ed25519](WINDOWS_ED25519_PILOT_RUNBOOK.md).
