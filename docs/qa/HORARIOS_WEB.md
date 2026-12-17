# Horarios de pedidos web

## Configuración en caja

En una tienda activada, entrá a **Configuración → Página web → Operación de tienda**.

1. En **Horarios semanales**, usá **Agregar franja** en cada día de atención. Por ejemplo, el viernes de 12:00 a 15:00 y de 19:00 a 02:00. El indicador **+1 día** significa que el cierre cae el sábado.
2. En **Excepciones por fecha**, elegí **Agregar excepción**. Para un feriado, dejá **Cerrado todo el día**. Para atender con otros horarios, elegí **Horario especial** y cargá todas las franjas de esa fecha.
3. Seleccioná **Guardar operación**. El cambio se guarda en la caja y llega a la carta cuando se sincroniza. Verificá la sincronización antes de darlo por publicado.

## Qué horario se aplica

- Se usa la hora de Argentina, no el reloj del cliente. Se puede pedir desde la hora de apertura hasta **antes** de la hora de cierre. En el ejemplo, a las 15:00 ya no se aceptan pedidos y a las 19:00 se vuelven a aceptar.
- Si hay al menos una franja semanal, los días sin franjas están cerrados salvo que continúe un turno anterior o haya una excepción. **Quitar todas las franjas semanales vuelve al horario de 24 horas todos los días.** Para suspender los pedidos, usá la pausa manual.
- Cada excepción reemplaza el día entero desde las 00:00. Si el sábado del ejemplo es un feriado cerrado, el turno del viernes se corta a medianoche, no a las 02:00. Una franja especial también puede pasar al día siguiente, salvo que ese día tenga su propia excepción.
- Se admiten hasta 6 franjas por día y 100 fechas distintas. No repitas fechas ni superpongas franjas en un mismo día. Dos franjas pueden tocarse a la hora de cierre.
- La pausa manual y la pausa por falta de conexión, si está habilitada, tienen prioridad sobre la apertura.
- Fuera de horario la carta sigue visible e indica la próxima apertura. Si el turno termina mientras se envía el pedido, el servidor comprueba el horario. Ante un rechazo por cierre, la selección se conserva en la página; el cliente debe revisar y volver a enviar cuando abra. No hay reenvío automático.

## Actualización y verificación

Actualizar primero el servicio de pedidos y luego la caja. El servicio anterior rechazaba más de una franja por día y no reconocía las excepciones. Los horarios anteriores siguen siendo válidos sin migración de SQLite en la caja. El servidor se verificó el 15/12/2026; la habilitación pública es un paso separado.

Con el proyecto compilado, verificar el contrato y el servidor en local:

```sh
node --test packages/web-orders/test/schedule.test.mjs apps/orders-service/test/storefront-rules.test.mjs apps/orders-service/test/storefront-hours.test.mjs
```

Con Chromium, Electron y el módulo SQLite para Electron disponibles:

```sh
pnpm exec playwright test tests/e2e/web-store-hours.spec.ts tests/e2e/storefront-discovery.spec.ts --workers=1
```

Las pruebas usan datos de prueba y no publican una tienda real. La prueba HTTP comprueba cortes, reapertura sin republicar, feriado, horario especial y reintento de un pedido ya aceptado. La de caja simula una tienda activada y verifica guardado y recarga en un perfil temporal.

Para comprobar además la sincronización desde la caja hasta la carta con un comercio descartable, ver el [procedimiento del piloto local o HTTPS](../../scripts/hosting/temporary-store/README.md#ensayo-de-sincronización-de-horarios). El ensayo público requiere autorización y no sustituye la prueba del dominio definitivo.
