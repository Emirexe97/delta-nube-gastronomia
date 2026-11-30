# Modo Mozo: continuidad del turno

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
