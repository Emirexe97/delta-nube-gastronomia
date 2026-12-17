# IVA por producto · Vista previa local

**17/12/2026.** Etapa autónoma de preparación. Todo el ensayo usa datos ficticios. No hay emisión, reserva de numeración ni acceso a cuentas de ARCA. Queda pendiente la [prueba identificada de homologación](ARCA_HOMOLOGACION.md).

## Recorrido

1. Con permiso de configuración, entrar a **Configuración → General → IVA por producto** en el POS de desarrollo. Buscar por producto, grupo o código. **Solo sin asignar** permite detectar faltantes. Hay una entrada para **Envío del local** y otras para los adicionales. No se asigna una tasa general.
2. Elegir para cada concepto el tratamiento que corresponda a sus precios finales: gravado al 0 %, 2,5 %, 5 %, 10,5 %, 21 % o 27 %, exento o no gravado. Son opciones del piloto, no una determinación legal de la alícuota del comercio. **Sin asignar** no equivale ni a exento ni a 0 %. **Guardar cambios** persiste sólo las diferencias y rechaza el lote completo si otro operador modificó un valor que se intenta guardar.
3. Activar la revisión y guardar el emisor en **Configurar facturación**. Con un pedido confirmado y cobrado, abrir **Revisar factura**, indicar receptor y tocar **Ver sugerencia**. Para A y B se muestra el IVA total. Al desplegar el detalle aparecen importes por alícuota y, cuando corresponda, exento y no gravado. **Detalle por concepto** muestra cómo queda cada importe tras los descuentos. Para C no se calcula el desglose de IVA.
4. Si una parte no se puede determinar, se indica el motivo sin mostrar un impuesto parcial. Si el importe de la operación sí es verificable, se conserva el total a título informativo. Una seña sin resolver, una devolución, la cuenta corriente, un envío ajeno al comercio o un descuadre mantienen las restricciones previas sobre el total.

## Qué queda guardado

- Migración SQLite 67: `fiscal_vat_rules` y campos históricos anulables de `order_items`, `order_item_modifiers` y `orders`. Sin actualización retroactiva. Ninguna tasa se deduce de importes, pagos o del catálogo actual.
- Cada nueva línea y cada extra toman la regla vigente al agregarse, aunque esté oculta la revisión de pedidos. Una línea con otra tasa no se fusiona con la anterior. Editar cantidad, precio o notas no sustituye la regla de una línea existente. El envío se fija al crear el pedido con costo de envío o cambiar ese importe.
- Los combos y las mitades tienen precio único. Si sus componentes y los extras cobrados dentro del combo tienen el mismo tratamiento, se conserva ese valor. Si difieren, la migración 70 permite guardar el [reparto por precio de referencia y cantidad](SENAS_IVA_DESCUENTOS.md). Las mezclas antiguas sin ese reparto siguen requiriendo revisión. El adicional cobrado por separado conserva su propia regla, independientemente de la base.
- La regla congelada y los precios históricos no son un comprobante fiscal. El perfil del emisor sigue siendo el de la revisión actual. No se guarda un borrador de emisión, una autorización ni la identificación del receptor.
- `settings.manage` administra reglas y deja auditoría. `payments.collect` permite la revisión local sin modificar la venta. No se incluyen las nuevas reglas en los datos de catálogo móvil o web.

## Cálculo y límites

Se usa el precio final en centavos. Primero se aplica el descuento de línea a la base y sus extras; después el descuento global, que en este POS incluye el envío. Se prorratea por acumulados redondeados con enteros de precisión arbitraria y se agrupa por tratamiento antes de repartir el descuento global entre conceptos. Por alícuota, el neto se redondea una vez y el IVA es la diferencia contra el total gravado. Se verifican tanto la suma de descuentos como la suma del neto, IVA, exentos y no gravados. No se suma otro impuesto al cobrar.

Se tomó como referencia el manejo por tratamiento y tasa del POS Tienda (`packages/domain/src/fiscal-vat.ts`) y la [documentación técnica de WSFEv1 de ARCA](https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp). Esto no implementa percepciones, otros tributos, regímenes especiales ni validación fiscal del comercio.

## Comprobaciones automatizadas

- `packages/domain/src/fiscal-vat.test.ts`: combinación de tasas, separación de 0 % y exento/no gravado, descuentos por línea y pedido, línea bonificada, fraccionamiento, montos grandes y datos incompletos.
- `packages/database/src/fiscal-vat.test.ts`: operación atómica, concurrencia, conservación histórica tras cambiar el catálogo, migración desde v66, combos, mitades, adicionales y envío. Los tests de vista previa y permisos cubren los roles y la ausencia de escrituras al consultar.
- `tests/e2e/fiscal-preview.spec.ts`: perfil temporal, transporte fiscal simulado. Se configura 21 %, se registra el pedido y se cambia la regla a exento. La venta original de $15.000 sigue mostrando $12.396,69 de neto y $2.603,31 de IVA. No se cambia el cobro ni el contador de impresiones.
