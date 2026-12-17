# Comandas de modificación desde caja

## Qué recibe cocina

Después de imprimir una comanda, editá un pedido abierto y elegí **Enviar cambios** (F7).
Revisá la mesa o el número de pedido, la revisión y el detalle. **Imprimir cambios**
envía únicamente las diferencias con la última comanda de cocina que figura como impresa.
Guardar una edición no imprime nada por sí solo.

- **CANCELAR**: unidades a descontar, con la preparación anterior. No es la cantidad final.
- **CAMBIAR**: unidades ya enviadas cuya preparación se corrige. Se muestran **ANTES** y **AHORA**.
- **AGREGAR**: unidades nuevas, con sus observaciones y adicionales.
- **NOTA GENERAL**: cambio o eliminación de la observación del pedido.

Ejemplo: si se enviaron dos pizzas y queda una sin ajo, el ticket cancela una y cambia
la otra. No pide dos pizzas nuevas. Las líneas se identifican por su renglón, no
solo por el nombre del producto. Una baja y una carga nueva pueden aparecer separadas.

Si solo sumaste productos o cantidades, usá **Sólo lo agregado** como hasta ahora.
**Comanda completa** reemplaza la referencia con todo el pedido actual, sin indicar bajas;
coordiná con cocina antes de elegirla. En una impresión antigua sin suficiente detalle
es necesario imprimir una completa una vez. Este flujo no anula pedidos ni hace devoluciones.

## Ante una interrupción

1. Si cancelaste la vista previa, volvé a abrir el pedido. Los cambios siguen pendientes.
2. Si falló el envío, consultá primero a cocina. Si recibió el papel, elegí **Ya salió**
   y confirmá sin reenviar. En caso contrario, reintentá el trabajo original.
3. Si el pedido cambió mientras tanto, enviá después la siguiente modificación.
   El reintento conserva el contenido original. Imprimir la cuenta del cliente no afecta la comanda.

## Verificación del local

Con un pedido de prueba comprobá legibilidad en la comandera real, corte del papel, copias
y recuperación sin duplicados. Para el recorrido automatizado en un perfil temporal, con
vista previa real y controlador de impresión simulado, ejecutá `pnpm build` y luego
`pnpm exec playwright test tests/e2e/kitchen-additions.spec.ts --workers=1` con el
módulo SQLite compilado para Electron.
