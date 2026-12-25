# Modo Mozo: continuidad del turno

## PWA y continuidad · validación local, sin publicar

Pruebas sobre perfiles descartables. No se usaron datos de caja real, impresora física ni el sitio público. No se agregó transporte directo por Wi-Fi.

Resultados acumulados, sin sumar repeticiones: typecheck y build correctos en 11 paquetes, 110 pruebas del servicio, 40 de base de datos y escritorio, 1 circuito de integración con pérdida de confirmación y 98 recorridos por motor (Chromium y WebKit). Los motores de escritorio no reemplazan la prueba en celulares físicos.

- `waiter-pwa.spec.ts`: servicio local, instalación del worker, caché de seis recursos públicos y reapertura de `/waiter` y `/waiter/` al cortar las conexiones del servidor. La API, las invitaciones y Cajero quedan fuera de la caché.
- `waiter-stability.spec.ts`: corte durante consultas, 503, dos mesas, respuesta perdida, cancelación, turno cambiado, sesión revocada y recuperación. Antes de cerrar, esperar **Guardado en este teléfono**: aceptar el diálogo todavía no confirma el guardado.
- `waiter-offline-pos.spec.ts`: con indicador de app instalada simulado, QR emitido por la caja de laboratorio, PIN, cierre del móvil, reapertura sin servicio, otra mesa y recuperación. Comprobar una comanda de la mesa 41, el borrador de la 42 y la incidencia en Accesos activos. La impresora es simulada.
- Los recorridos antiguos `waiter-mobile` y `waiter-shift-continuity` bloquean el worker sólo para interceptar respuestas perdidas con Playwright. Los recorridos PWA lo dejan activo y cortan el transporte en el servidor.

Para repetir: `pnpm typecheck`, `pnpm build`, `pnpm --filter @gastronomy/orders-service test` y `pnpm exec playwright test waiter-stability.spec.ts waiter-pwa.spec.ts waiter-offline-pos.spec.ts --browser=chromium`. Repetir con `--browser=webkit`. El circuito con caja requiere los módulos nativos de Electron.

**Pendiente antes del despliegue:** instalar desde un origen HTTPS de prueba en Android y iPhone físicos. Comprobar la vinculación desde el ícono, suspensión y reapertura, cambio de red, corte superior a un minuto, revisión desde Salón y una sola impresión física. No asumir que el sistema entrega pedidos con la app cerrada.

## Carta directa · 24/12/2026, 20:47:16 ART

Se publicó `mozo-directo-131c841a9e45-20261224-r1` únicamente para GET/HEAD de `/waiter` y `/waiter/`. Se validó que el único cambio en las rutas del proxy fuera la carpeta de HTML y su CSP. El servicio de personal y el proxy mantuvieron sus tiempos de inicio, Cajero siguió en `93fb8343cf68` y los 35 controles HTTPS durante el cambio devolvieron 200. La sesión sin credenciales sigue respondiendo 401 sin emitir cookies.

- Cuatro toques para un producto visible y la impresión predeterminada: mesa, nombre del producto, Ver pedido, Confirmar e imprimir. Se mantienen las opciones de alcance, el envío sin impresora y la reimpresión sin agregar líneas.
- Typecheck y build correctos. 100 pruebas del servicio, 142 recorridos Chromium/WebKit y 2 integraciones WebKit con POS de laboratorio (incluyen pérdida de respuesta, impresión, revisión en caja, nueva vinculación y cierre). Los tamaños táctiles incluyeron 280×568, 320×568, 360×640, 390×844, 430×932 y 667×320.
- La compilación aislada reprodujo exactamente el HTML aprobado, sin incorporar trabajo concurrente sobre cobros. Pasaron 26 pruebas de esa fuente y 50 con la CSP candidata. En la copia obtenida por HTTPS, un primer intento agotó el tiempo al abrir el servidor local de pruebas en WebKit; al repetir la suite completa con dos trabajadores, pasaron 50/50. No se generaron pedidos reales ni se usó una impresora de producción.
- Evidencia local: `tmp/mozo-directo-2412/`. En el servidor, el directorio de operaciones de esta publicación conserva el comprobante, la versión anterior y el procedimiento de reversión con control de cambios concurrentes. Queda la evaluación de uso por el equipo en teléfonos físicos.

## Interfaz para teléfonos · 24/12/2026, 19:10:21 ART

Se publicó `mozo-responsive-87a56c484c02-20261224-r1` en GET/HEAD de `/waiter` y `/waiter/`. El archivo anterior coincidía con la base de la mejora. Se ensayó la ruta de forma aislada y se verificó que el único cambio de enrutamiento fuera la página de Mozo. Había 0 sesiones en la comprobación previa. No se reinició el proxy ni se cambió la instancia de personal del 22/12. Los 35 sondeos HTTPS durante la publicación devolvieron 200.

Los GET/HEAD externos coincidieron con el compilado y la CSP en ambas variantes de Mozo y Cajero. La consulta de sesión sin credenciales siguió respondiendo 401 sin emitir cookies en ambos modos. Los recorridos de pedido, impresión y reconexión se hacen con caja simulada, sin ingresar pedidos de prueba en producción. Falta prueba de uso en teléfonos físicos.

## Publicación · 22/12/2026, 14:27:36 ART

Se publicó `mozo-respaldo-772fece86148-20261222-r1` con 0 sesiones de personal al conmutar y sin cambios en los datos operativos. Se verificaron la copia, el cambio de esquema y la lectura con la imagen anterior en aislamiento. Pasaron 16 pruebas en la nueva imagen sin red externa. El proxy se recargó sin reiniciar: 35/35 sondeos HTTPS dieron 200. A las 14:29:47 ART se detuvo el servicio anterior tras comprobar que estaba sin tráfico.

Los GET y HEAD públicos de Mozo y Cajero con y sin barra final coincidieron con el compilado y la CSP; sin credenciales no se obtuvo acceso ni cookie. La página pública con su CSP pasó 60 pruebas de sesión y dos recorridos integrados (Chromium y WebKit) contra servicios de laboratorio. No se ingresaron usuarios ni pedidos de prueba en producción. Falta comprobar teléfonos físicos.

## Pérdida de pestaña y cookie · 22/12/2026 · laboratorio

Antes del cambio se reprodujo **«Este navegador no conserva la vinculación. Escaneá un QR nuevo en caja para continuar.»** con caja abierta. Tres pruebas fallaron: cuatro omisiones consecutivas de la cookie al recargar (con y sin marcador) y pérdida de pestaña más cookie con una caja Electron aislada. Esto reproduce el síntoma; no identifica la causa particular en los teléfonos del local.

Después del cambio:

- `pnpm --filter @gastronomy/orders-service test`: 100/100. El comprobante no funciona solo, la firma no se reutiliza, el desafío vence, y no se reemplaza una cookie de otra persona. Se comprobó reinicio del relay con SQLite, cierre de caja, denegación del POS y separación de Cajero. Conector de escritorio: 18/18. Typecheck y build: 11/11 cada uno.
- Chromium y WebKit: 65 casos web en cada motor, incluyendo las cuatro omisiones, una cabecera de pestaña ausente, falta total de credenciales y bloqueo de IndexedDB. El marcador sin prueba de identidad no permite ver mesas.
- `pnpm exec playwright test 'waiter-(mobile|shift-continuity)\.spec\.ts$' --workers 1 --browser chromium` y repetir con `webkit`: 2/2 en cada motor. Una sola vinculación de Mozo aunque se pierdan la pestaña, la cookie y la primera respuesta de recuperación. Se conservó el borrador sin enviarlo, se verificaron comandas simuladas, y la revocación de un mozo no cortó al otro.
- Ensayo adicional con cierre total del proceso del navegador y reapertura del mismo perfil persistente sin cookie: pasó en ambos motores. En Windows, WebKit no pudo crear el respaldo en una ruta profunda de resultados. Usar un perfil temporal corto para ese ensayo. Si el navegador no guarda el respaldo, la pestaña y la cookie siguen siendo los medios disponibles.

Prueba de campo pendiente: en cada tipo de teléfono, al iniciar turno, comprobar **Recuperación del turno configurada** en el menú del mozo. Bloquear, volver a abrir Comandas desde el mismo navegador y cambiar entre Wi-Fi y datos. Registrar la hora y el texto si fallara, nunca QR, PIN, recibos ni cookies. No borrar cookies ni datos de teléfonos operativos.

Referencias de implementación: [MDN: tipos compatibles con clonación estructurada](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm#supported_types), [MDN: firma en Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/sign) y [OWASP: límites de persistencia en el navegador](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#indexeddb). La clave no exportable no sustituye la protección del perfil ni la prevención de scripts maliciosos.

## Comprobación adicional · 20/12/2026, 12:34 ART

Se reprodujeron otras salidas con el mismo mozo y turno aún válidos. Los fallos de red y de almacenamiento fueron inducidos de forma controlada, no observados en teléfonos de clientes.

| Caso | Verificación posterior |
| --- | --- |
| Faltaba la cookie en una consulta pero seguía en el navegador | Se recupera sin PIN ante omisiones transitorias en sesión, estado y enlace original. La pérdida efectiva de ambas credenciales sigue exigiendo identificación. |
| Se perdió el marcador local y otra pestaña reabrió Comandas | La pestaña original conserva al mismo mozo. Cambiar de persona sí bloquea el acceso anterior. |
| El navegador rechaza el acceso al almacenamiento de pestaña o de sitio | La página carga con una cookie válida; se advierte si no se puede guardar. No se omite la persistencia obligatoria antes de enviar. |
| El teléfono sigue indicando «sin red» pese a recuperar la conexión | Se rehabilita la confirmación tras respuesta válida de caja; no se envía nada automáticamente. |

Se validaron 61 casos web y 2 integrados con Electron en cada motor (Chromium y WebKit), 98 pruebas del servicio y 18 del conector de escritorio, además de typecheck y compilación. Las pruebas de dos pestañas y credencial omitida se repitieron con caja, QR y servicio reales del laboratorio: una sola vinculación en todo el recorrido. Se publicó por recarga del proxy, sin reiniciar los procesos de personal ni del proxy. 30/30 sondeos de disponibilidad correctos.

Tras publicar, 52 pruebas de sesión con el HTML y la CSP públicos contra un servicio de pruebas pasaron en los dos motores. Se verificó también que el servidor deniega sesiones sin credenciales y que se mantuvieron los procesos de personal y del proxy. La validación en un turno con teléfonos físicos queda pendiente.

## Corrección de cierres selectivos · 20/12/2026

Se reprodujeron tres fallos con el HTML anterior: abrir Cajero sin PIN borraba el vínculo de Mozo del mismo navegador, dos rechazos HTTP genéricos daban por terminado un turno vigente y el QR original pedía PIN si faltaban los datos JS aunque quedase la cookie. No se atribuyó a un incidente concreto del local.

| Prueba | Resultado |
| --- | --- |
| `waiter-shift-continuity.spec.ts`: Electron, SQLite, dos navegadores móviles con usuarios distintos y caja abierta | Reconexión, recuperación del mismo QR con cookie, otro QR solicita PIN, dos 401 transitorios se recuperan solos. Abrir y vincular Cajero conserva al mozo. Revocar B bloquea sólo a B. |
| Ciclo de sesión y descubrimiento | Dos rechazos genéricos no borran el acceso. Sin ambas credenciales no hay ingreso. Cambiar de turno o revocar sigue bloqueando. |
| `waiter-mobile.spec.ts` y flujo de mesa | Tras perder la respuesta se consulta la misma tanda, sin duplicar pedido ni impresión. Se verificaron entrega sin impresora, revisión y revocación. |
| Servicio y base | Separación de cookies y métodos, modo y huella tras reinicio, cierre por terminal, acceso tras 13 horas simuladas, desvinculación fallida y credencial de pestaña obsoleta. |

Resultados locales: 98 pruebas del servicio, 54 web y 4 integradas con Electron por motor (Chromium y WebKit), dos pruebas adicionales de foco en Salón, typecheck y compilación. Los perfiles fueron temporales, sin pedidos reales ni impresión física. Para repetir el recorrido integrado: `pnpm exec playwright test waiter-shift-continuity.spec.ts waiter-mobile.spec.ts waiter-enrollment.spec.ts --workers=1 --browser chromium` y repetir con `webkit`.

Publicación en paralelo con cero sesiones persistidas en el corte, sin cambio de datos operativos. 35/35 sondeos HTTPS respondieron 200. Los GET y HEAD de Mozo y Cajero, con y sin barra final, coincidieron con el compilado y la política CSP. Acceso anónimo rechazado en ambos modos. Pasaron 40 comprobaciones de sesión con el HTML y la CSP publicados, en Chromium y WebKit contra un servicio simulado local. Tras 136 segundos sin tráfico en la instancia anterior, se la detuvo y se volvió a verificar la versión pública. Falta la comprobación en teléfonos físicos durante un turno real.

## Cambios de red durante el servicio · 18/12/2026

Prueba **local**. El HTML de partida coincidió con la página pública (SHA-256 `7204c747…`). Los fallos se simularon sin enviar PIN ni pedidos al local. No se registró lo que pasó en los teléfonos físicos.

| Interrupción | Resultado comprobado |
| --- | --- |
| Una denegación HTTP 401 genérica durante la recuperación por pestaña, cookie o consulta inicial | El 18/12 se cubrió un único rechazo. La corrección del 20/12 conserva el vínculo también ante rechazos genéricos repetidos. |
| La red se corta durante la recarga y el navegador pierde el aviso de reconexión | La pantalla ofrece reintentar y recupera las mesas automáticamente con la página visible. |
| Cambio de red o actualización manual con una consulta trabada | Se reemplaza la lectura anterior sin esperar su vencimiento. La respuesta vieja no desvincula. |
| Denegación temporal al confirmar y al consultar el recibo | Se comprueba el turno sin postergar la consulta por cada error. Se recupera la misma tanda con un solo envío. |
| Caja Electron de prueba, con la cookie como única credencial | Al desconectar y reconectar el navegador, el borrador sigue en revisión sin enviarse. Tras confirmar, perder la respuesta no duplica el pedido. Revocar desde caja impide volver a entrar. |

Con los comandos del apartado siguiente pasaron 53 casos por navegador (Chromium y WebKit), uno integrado con Electron, las 96 pruebas del servicio, el chequeo de tipos y la compilación del workspace.

## Navegación y pedidos · 18/12/2026

Prueba local, sin ventas reales. Se probaron los controles visibles y Atrás del navegador en Chromium y WebKit, con pantallas móviles simuladas desde 320 × 568. No se usó un teléfono físico.

| Escenario | Resultado comprobado |
| --- | --- |
| Volver de revisión a carta, detalle y mesas; abrir otra mesa y recargar | Los dos borradores conservan por separado las cantidades, notas y mitades. Confirmar el primero no borra el segundo. |
| Atrás en notas, impresión y sesión; doble toque sobre Revisar | Se cierra el diálogo o se muestra la revisión, sin confirmar ni imprimir. Si otra pestaña ya confirmó, la revisión anterior deja de ser utilizable. |
| Mesa no disponible, pedido cambiado o caja ocupada | Se puede salir sin reasignar líneas. Actualizar la mesa y volver son acciones distintas. No se confirma contra un pedido distinto. |
| Respuesta tardía, consulta fallida, rechazo o aceptación parcial | Mesas permite reabrir el seguimiento. No se repite el envío por volver o recargar. Sólo permanecen las líneas no aceptadas. El reintento manual requiere verificar que la misma solicitud no llegó en este turno. |
| QR y caja Electron aislada | Se retomó el borrador antes de confirmar. Al perder el recibo se consultó el mismo pedido y se registró una unidad. Se salió y volvió al seguimiento antes de aprobar en caja. Se verificaron los tickets, el fallo de impresión, la recuperación y la revocación. |

**Resultados:** 46 casos por navegador, un flujo completo con Electron y 96 pruebas del servicio. Pasaron el typecheck y el build del workspace.

**Para repetir en PowerShell** con Electron y los navegadores de Playwright preparados:

```powershell
pnpm typecheck
pnpm build
pnpm --filter @gastronomy/orders-service test
foreach ($browser in "chromium", "webkit") {
  pnpm exec playwright test 'waiter-(half-and-half-qr|redesign|table-workflow|simple-product-note|mobile-half-and-half|table-number-and-pizza-search|session-lifecycle|reconnect-session|pin-submit|quick-entry|mobile-search|paged-menu|rendering-performance)\.spec\.ts$' --browser $browser --workers=3
}
$env:PWTEST_CACHE_DIR = Join-Path $env:TEMP "gastronomy-qr-electron-$PID"
pnpm exec playwright test 'waiter-mobile\.spec\.ts$'
```

## Recuperación de sesión · 27/11/2026

Validación local del 27/11/2026. El criterio es conservar **el mismo mozo y turno** tras una interrupción. Recordar el teléfono no autoriza a operar: el POS debe seguir aceptando la sesión. No se emitieron pedidos de producción.

| Escenario | Resultado comprobado |
| --- | --- |
| Se bloquea el teléfono con una consulta de sesión sin respuesta | Al volver a primer plano o restaurar la página desde la caché de navegación, llega una lectura nueva antes de liberar la anterior. No se vuelve a enviar el PIN ni una operación de pedido. |
| Se recarga sin datos de JavaScript, pero con la cookie del turno | El navegador consulta al servicio y la caja valida el acceso. Un 404 temporal sin respuesta de autenticación ofrece reintentar; no exige otro QR. |
| Caja devuelve un estado sin la identidad completa del mozo | No se instala ese estado ni se borra el vínculo. Al reconectar se recupera el mismo mozo. |
| Caja cambia de turno o revoca el dispositivo | No se recupera el acceso anterior. Se pide un QR nuevo. La prueba con Electron comprueba que recargar después de revocar tampoco permite entrar. |

**Evidencia:** los cuatro casos de `waiter-session-lifecycle.spec.ts` fallaban ante una copia del HTML publicado antes de la corrección y pasan con el candidato. La suite de 35 casos de Modo Mozo en Chromium incluye QR de una caja de prueba, notas, mitades y confirmación con y sin impresión. Los 13 casos de PIN, reingreso y ciclo de vida pasan también en WebKit con cookies emitidas por HTTP. Las 79 pruebas del servicio, el typecheck y el build del workspace pasaron.

**Repetir:** con los prerrequisitos habituales de Playwright y Electron, ejecutar `pnpm build`, `pnpm exec playwright test "waiter-.*\.spec\.ts$"` y `pnpm exec playwright test --browser webkit "waiter-(session-lifecycle|reconnect-session|pin-submit)"`.

**Control manual en un celular:** usar el mismo navegador y una caja de prueba. Ingresar una vez por QR, agregar una línea sin enviarla, bloquear el celular y volver primero sin señal y luego con conexión. Recargar y comprobar que siguen el mismo mozo, la mesa y la línea. Revocar desde caja y recargar: ahora sí debe pedir un QR. Los eventos de suspensión se simularon en los navegadores de escritorio; no se probó un teléfono físico.
