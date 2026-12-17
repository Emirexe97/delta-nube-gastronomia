# Señas, IVA mixto y descuentos · simulador de Gastronomía

**Sólo pruebas locales.** No se envía nada a ARCA ni se registra otro cobro. El registro de seña del pedido no es por sí mismo prueba de una factura. El simulador no decide si una seña congela precios ni cuándo corresponde emitir. Antes de usar comprobantes reales hay que validar el caso comercial y el criterio de reparto con el responsable fiscal. Referencia: [Ley de IVA, texto actualizado, arts. 5 y 10](https://www.argentina.gob.ar/normativa/nacional/decreto-280-1997-42701/actualizacion).

## Uso

- **Antes del cobro:** si el pedido está confirmado y tiene una seña parcial registrada, aparece **Revisar seña** junto a **Cobrar**. Verificar receptor, revisar y, con permiso, simular el importe de la seña. No es un segundo cobro.
- **Después del cobro:** en **Revisar factura**, si existe una seña simulada aprobada y coincidente, se propone sólo el saldo. Si no hay comprobante vinculado, usar **Incluir seña sin facturar** únicamente si se sabe que no fue facturada. Si hay una factura externa o dudas, cerrar la revisión: no se valida ni descuenta un comprobante externo.
- Si la seña cubre el 100 %, el pedido ya no tiene saldo: se permite una única factura por la venta completa previa confirmación, nunca una segunda factura de importe cero. Un excedente, una solicitud pendiente, una nota contra la seña o un cambio de receptor o composición requieren revisión.
- **Detalle por concepto** muestra alícuotas e importes por línea. La pantalla principal muestra total, descuentos y seña sólo cuando corresponden. En **Pedidos → Comprobantes** se distinguen factura de seña, factura de saldo y factura única.

Ejemplo probado: $33.000 con 10 % de descuento = $29.700. Seña facturada de $5.000 + saldo de $24.700 = $29.700. Si no se facturó antes la seña, la factura única sería de $29.700, no de $24.700.

## Criterios de cálculo

1. Para nuevos combos y mitades mixtos se congela el precio asignado por componente al agregar la línea. El precio único se reparte proporcionalmente a los precios individuales de la misma lista, ponderados por cantidad. Los extras del combo se conservan a su precio efectivo. El método es una política del simulador, no una regla fiscal general. Si faltan referencias, cambia el precio sin un reparto coherente o sólo existe la marca histórica de mezcla, no se inventan importes.
2. Primero se aplican descuentos de línea, luego el global. No se confunde el anticipo con un descuento. Se agrupan 0 %, alícuotas positivas, exento y no gravado por separado. El prorrateo usa acumulados en centavos. La seña toma una parte de la venta ya descontada y el saldo retiene las diferencias exactas de bases e IVA. No se vuelve a sumar impuesto al total. En clase C no se presenta desglose de IVA.
3. La migración 70 conserva los ensayos antiguos como ventas. Se permite una aprobación de seña y una de venta por pedido y una serie compartida por emisor, clase y punto. La venta sólo deduce una seña local con respuesta coincidente. Se verifican huellas de la composición comercial y del receptor sin guardar sus datos en claro. Si el cobro ocurre durante un corte, se permite recuperar la seña mientras la composición no haya cambiado. Los intentos bloqueados no se reenvían a ciegas.
4. Las copias muestran importes históricos, sin sustituirlos con el catálogo actual. Una nota contra el saldo no puede superar ese comprobante. La seña previa es un documento independiente.

## Verificación sin intervención

- `packages/domain/src/fiscal-vat.test.ts`: reparto de precios y todos los importes de seña posibles para un caso de 400 centavos con distintas tasas y descuento.
- `packages/database/src/fiscal-deposits.test.ts` y `fiscal-vat.test.ts`: estados, pagos, cambios de perfil, recuperación, migraciones e historial.
- `apps/desktop-shell/src/fiscal-copy.test.ts`: copias sin impresión física.
- `tests/e2e/fiscal-deposits.spec.ts`: escritorio con perfil descartable, datos ficticios, red fiscal e impresión física bloqueadas. Cubre seña parcial, saldo, descuentos, IVA mixto y seña completa.

Quedan pendientes la homologación autenticada, la impresión física y cualquier validación que requiera al titular. No se habilitó producción.
