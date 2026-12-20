# Modo Mozo: continuidad del turno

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
