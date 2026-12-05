# Caja: cobro, historial e informe del turno

## Cerrar caja sin pedidos abiertos

Antes del arqueo definitivo, el POS exige finalizar o cancelar todas las mesas, retiros y envíos abiertos, incluidos los borradores y los pendientes que hayan quedado de turnos anteriores. Una mesa pagada pero no cerrada todavía bloquea el cierre. El modal permite volver a **Salón** o **Pedidos** para resolverlos y el repositorio aplica la misma regla de forma transaccional.

El ajuste antiguo «Permitir cierre con pendientes» dejó de ser aplicable. El cierre forzado con PIN no salta este bloqueo: se conserva sólo como vía operativa para una **rendición pendiente de un envío ya finalizado**. Recuperar un pendiente anterior no vuelve a abrir su turno ni modifica la atribución de sus cobros.

Verificado en 19 escenarios E2E distintos: validación y carreras de cierre, pendientes heredados, reapertura, numeración por turno, reintegros entre cajas y rendiciones. Se reprodujo el bypass de cierre forzado en el renderer anterior; el recheck del flujo de pendientes, incluida la navegación al pedido heredado en Salón, pasó 2/2. Vitest web: 561/561. Chequeo de tipos y compilación: 11/11 paquetes cada uno.

## Deshacer cierre y cobro de Salón o Retiro

- Desde **Salón → Historial de mesas cerradas** o **Pedidos → Pedidos finalizados**, abrir el pedido y elegir **Deshacer cierre**. Requiere motivo y PIN de autorización, el mismo turno original abierto y, en Salón, que la mesa esté disponible.
- El pedido vuelve a estar abierto con el mismo número, productos, stock y antecedentes de impresión. **Deshacer también el cobro** es independiente y se ofrece al reabrir o después, una vez reabierto. Si se conserva el pago, la edición normal del consumo sigue protegida.
- Deshacer el cobro anula su registro local; no ordena una devolución ni vuelve a cobrar al cliente. El movimiento compensatorio queda vinculado al original y no entra en devoluciones. Un cobro posterior debe registrar sólo lo que realmente se recibió. Cuenta corriente, vuelto, señas y devoluciones existentes requieren el flujo correspondiente y no se anulan por esta vía.
- La API rechaza turno cerrado, otro turno, versión vieja, PIN inválido, mesa con otro pedido o cobros no conciliables; no quedan cambios parciales.

Validación: `pnpm typecheck` y `pnpm build` (11/11 paquetes cada uno); Vitest web (559/559); dominio (78/78); SQLite nativo en Electron, specs de reapertura, caja y auditoría (9/9). En Playwright, `reopen-closed-order`, `cash-split-shift-sales`, `open-table-dialog` y `modal-workspace-chrome` pasaron 13/13. Además se reforzó y ejecutó el caso de reapertura desde el historial real de Salón: al cerrar el editor, la mesa vuelve a quedar ocupada por el mismo pedido.

## Regresión: un pedido cobrado en dos turnos

En **Caja → Ventas** y **Resumen → Últimos pedidos con pago**, el importe y los medios de cada fila corresponden al turno, no al acumulado del pedido. La proyección usa la misma atribución de pagos, reintegros y vuelto que el total; no modifica movimientos.

Prueba: cobrar $4.500 en efectivo en A, reintegrar $2.250, cerrar A y cobrar los $2.250 restantes por transferencia en B. El informe de A indica $2.250 netos en efectivo; en B el informe, el encabezado y la fila indican $2.250, sólo por transferencia. Regresión: `tests/e2e/cash-split-shift-sales.spec.ts`. El historial registra los movimientos propios de cada cierre: un reintegro posterior no reescribe el turno anterior.

## Resultado local

Medianas en Windows con Ryzen 9 7900, Electron 39.8.10 y SQLite en archivos temporales. Se ejecutaron ambas implementaciones sobre copias de la **misma base sintética**. No se midió el tiempo de pintar la pantalla ni se usaron datos de un comercio.

| Flujo | Escenario | Antes | Después |
|---|---|---:|---:|
| Registrar un cobro exacto | 160 ventas cobradas, 161 movimientos del turno y 20.000 movimientos anteriores | 200,39 ms | 1,49 ms |
| Abrir el historial | 25 cierres, 5.000 movimientos; antes se traía todo, ahora se muestran 20 resúmenes por página | 1.475,31 ms | 0,66 ms |
| Obtener el informe | Mismo turno y volumen que el cobro; 160 ventas cobradas y un pedido confirmado pendiente | 484,14 ms | 6,14 ms |

El historial pasó de **1.271.909 a 4.552 bytes de JSON** para la carga inicial. El informe pasó de **2.255 a 12 sentencias preparadas**, con igualdad completa del resultado. Cada operación tuvo un calentamiento; se midieron 11 cobros (con rollback para repetir exactamente el pago) y cinco lecturas de historial/informe por versión. No son objetivos garantizados en una PC de caja.

## Qué preserva cada cambio

- **Cobro.** La migración 53 indexa los movimientos que apuntan a una operación anterior y el orden de los cierres. No cambia ningún importe guardado. Un cobro exacto sin pago inmediato al repartidor no necesita calcular el saldo previo; cuando hay vuelto o pago al repartidor, el saldo se obtiene antes de registrar los ingresos, como antes.
- **Historial.** La pantalla pide una página de cierres, con ventas netas del turno. Los importes respetan devoluciones, vuelto por otro medio y exclusión de pedidos cancelados. El detalle se pide al abrir un cierre. Se conserva el método de historial anterior para consumidores existentes.
- **Informe.** Se leen los pedidos y sus líneas en lotes dentro de una transacción de lectura. Se reutilizan los movimientos, la atribución de pagos al turno y las categorías históricas; no se reemplazan con el catálogo vigente. Una prueba con 1.005 pedidos evita volver a consultar cada pedido por separado.

## Reproducir

Desde la raíz del proyecto, con las dependencias instaladas y SQLite compilado para la ABI de Electron:

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
try {
  & '.\apps\desktop-shell\node_modules\electron\dist\electron.exe' scripts/benchmark-cash-workflows.cjs | Out-Host
} finally { Remove-Item Env:\ELECTRON_RUN_AS_NODE }
```

Por defecto se mide la versión actual. Para comparar, definir previamente `GASTRONOMY_CASH_BASELINE` con la ruta a una copia CommonJS **de confianza**, compilada antes del cambio y con export `SqliteGastronomyRepository`. El script genera y elimina sus propias bases; no necesita acceso a la caja instalada.

Las pruebas de `packages/database/src/cash-flow-parity.test.ts` verifican el vuelto por otro medio, devoluciones parcial y total, reversión de un ingreso, pedido anulado y arqueo. Incluyen un pedido con reintegro parcial que completa el saldo en el turno siguiente: cada cierre debe contener solo su importe. Con la variable de referencia también se comparan informes filtrados completos, identificadores y vínculos de reversión de la misma base antes y después de migrarla. La navegación entre páginas, apertura del informe y cierre se prueban en `tests/e2e/cash-session-report.spec.ts`.
