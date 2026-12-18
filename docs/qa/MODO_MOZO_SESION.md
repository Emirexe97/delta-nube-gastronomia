# Modo Mozo: continuidad del turno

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
