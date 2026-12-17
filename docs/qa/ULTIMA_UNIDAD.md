# Última unidad entre web, mesa y llamada

**Ensayo local · 16/12/2026.** Una hamburguesa clásica a $6.500, con una sola unidad disponible y control de stock activo. La web recibe una solicitud, el salón carga la mesa 6 y caja registra una llamada para retirar. Se preparan los tres pedidos antes de confirmar. Ninguno reserva mercadería. La existencia se descuenta al confirmar en el POS, no al cobrar.

## Qué se comprobó

| Caso | Confirmó | Recibieron alternativas | Unidades restantes | Cobros | Diferencia de caja |
| --- | --- | --- | ---: | ---: | ---: |
| Tres confirmaciones enviadas sin esperar la respuesta anterior | Web | Mesa y llamada | 0 | 1 × $6.500 | $0 |
| Mesa confirmada antes de los otros dos intentos | Mesa | Llamada y web | 0 | 1 × $6.500 | $0 |

El resultado de la primera fila es el observado, no una prioridad para la web. Se ensayaron también los seis órdenes de llegada en SQLite con una sesión de mozo, una de cajero móvil con origen **Teléfono** y un pedido de la bandeja web. Cada canal ganó cuando fue el primero en confirmar. Repetir los intentos y el cobro con los mismos identificadores no volvió a descontar, crear otra venta, duplicar pagos ni encolar otra comanda. La solicitud web perdedora quedó pendiente, no confirmada ni rechazada por su cuenta.

## Qué ve el operador

- **En salón y caja:** en el borrador, **Buscar** ubica la alternativa en el catálogo y no cambia la venta. El operador consulta al cliente, agrega la alternativa que aceptó y retira el faltante. En el celular se envía una sugerencia breve si falló la confirmación de una sola línea simple y el texto cabe en el aviso.
- **En Pedidos web:** se verificó que **Cambiar por** conserve la nota «Sin cebolla», muestre $7.300 por la doble y mantenga los $6.500 del original. Incluso al guardar el borrador, la solicitud sigue pendiente. El producto de pollo pausado en la web siguió disponible en el local y no se sugirió en la bandeja web.
- **En la carta:** después de sincronizar se dejó de ofrecer el producto agotado. Una nueva solicitud con la carta vieja se rechazó por cambio de catálogo. La prueba interpreta el reenvío idéntico de la solicitud anterior como un reintento, no como una nueva compra.
- **Al cerrar caja:** se simula que los otros dos clientes no concretan la compra. Se descartan sus borradores o se rechaza la solicitud pendiente explícitamente. Con apertura de $10.000 y un cobro de $6.500, el arqueo de $16.500 queda sin diferencia.

Las sugerencias son orientativas, no reservan existencias ni sustituyen productos por su cuenta. Solo se proponen productos simples activos de la misma categoría, con precio del canal y stock controlado suficiente para la línea y el consumo del resto del borrador. Se priorizan hasta dos por cercanía de precio. No se recomponen combos ni mitades. No hay notificaciones automáticas al consumidor. Ver [operación web](../PEDIDOS_WEB_OPERACION.md#cuando-se-agota-un-producto).

## Repetición

Con el proyecto compilado y SQLite preparado para Electron, desde la raíz en PowerShell:

```powershell
pnpm --filter @gastronomy/domain exec tsx --test src/stock-alternatives.test.ts
pnpm exec playwright test tests/e2e/last-unit-rush.spec.ts --workers=1 --trace=off --output=tmp/qa-ultima-unidad
Push-Location packages/database
$previous = $env:ELECTRON_RUN_AS_NODE
try {
  $env:ELECTRON_RUN_AS_NODE = '1'
  & ../../apps/desktop-shell/node_modules/electron/dist/electron.exe --import tsx --test --test-concurrency=1 src/last-unit-rush.test.ts src/web-commerce-rush.test.ts
} finally {
  $env:ELECTRON_RUN_AS_NODE = $previous
  Pop-Location
}
```

El ensayo de Electron usa una instalación temporal, un servidor de pedidos en la propia PC, un envío HTTP con catálogo publicado y las operaciones reales de la aplicación. Genera `ultima-unidad.json` y capturas de las alternativas. El de SQLite usa datos en memoria y las operaciones que procesan las tandas de mozo y los comandos móviles. No se probó una red física, teléfonos reales, pagos bancarios ni una impresora física. No se modificó la tienda pública.
