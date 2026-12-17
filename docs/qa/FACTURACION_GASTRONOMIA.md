# Facturación gastronómica · Punto 12: preparación y homologación

**17/12/2026 · Sin emisión fiscal.** La revisión de pedidos es opcional y local. Por separado, el asistente de [homologación ARCA](ARCA_HOMOLOGACION.md) permite comprobar la conexión y consultar un punto de venta de prueba. No hay acceso a producción, reserva de numeración, CAE ni impresión de comprobantes con validez fiscal. No se reemplaza la cuenta no fiscal. La instalación del comercio no fue actualizada.

## Recorrido en el POS de desarrollo

1. En **Configuración → General → Configurar facturación**, con permiso de configuración, completar razón social, CUIT, punto de venta y condición del emisor. Activar la revisión y guardar el emisor. Usar datos ficticios en QA. Se controla el formato y dígito del CUIT y el rango local del punto; esto **no** comprueba inscripción ni habilitación.
2. Antes de cargar líneas nuevas, usar [IVA por producto](IVA_GASTRONOMIA.md) para asignar tratamientos a productos, adicionales y envío. Desde el detalle de un pedido confirmado y pagado seleccionar **Revisar factura**. Aparece en lugar del botón de cobro deshabilitado. La cuenta no fiscal continúa disponible por separado. En un pedido confirmado con seña parcial antes de cobrar se ofrece **Revisar seña** sin quitar **Cobrar**. No se ofrece en borradores ni cancelados.
3. Seleccionar explícitamente la condición del receptor. El ensayo pide CUIT, nombre y domicilio para receptores distintos de consumidor final. Para consumidor final aplica la [validación de documento por importe y finalidad](SIMULADOR_FISCAL.md). No deduce condición del nombre, del teléfono ni del medio de pago. No se conserva la selección ni el CUIT del receptor.
4. **Ver sugerencia** muestra clase orientativa e importe del pedido cuando la composición es verificable. Si el importe no se puede verificar, muestra los motivos sin proponer un total. Si faltan datos de IVA, conserva el importe verificado sin mostrar un desglose parcial. Al cerrar no queda una factura pendiente ni emitida.
5. Con permisos de simulación y cobro, si la revisión está completa, se ofrece [Simular envío](SIMULADOR_FISCAL.md). Es una acción independiente que guarda únicamente un ensayo local, no un comprobante. Sus resultados, copias y notas de crédito se consultan en [Pedidos → Comprobantes](COMPROBANTES_GASTRONOMIA.md).
6. En configuración, desmarcar la opción y guardar para ocultar la revisión. El perfil local se conserva.

## Qué se tomó del POS de kioscos

Fuente consultada en modo de lectura: proyecto hermano `POS Tienda`, árbol de trabajo sobre `87a0cdb2`. Se usó la implementación disponible, no la copia histórica de agosto. Este repositorio no necesita el otro proyecto para instalarse, compilar o ejecutarse.

| En POS Tienda                                                                                                                                                                    | Adaptación en Gastronomía                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/pos-web/src/pages/settings-page.tsx`: emisor, punto de venta y asistente de conexión.                                                                                      | Perfil opcional separado de los ajustes generales y de los pagos QR. No se trasladan valores de la otra tienda, certificados, claves ni autorizaciones.                                         |
| `packages/domain/src/automatic-fiscal.ts` y `fiscal-document-eligibility.ts`: condición del emisor y del receptor.                                                               | Se compararon directamente las funciones de ambos proyectos: 12 combinaciones locales, sin diferencias de clase. Es orientativo: no se infiere qué clases autoriza ARCA a un comercio concreto. |
| `apps/api/src/modules/sales/sales.service.ts`: separar la preparación de la emisión y evitar superponer facturación por pago y por venta.                                        | Una revisión por etapa (seña y venta), incluso con pagos mixtos. No hay emisión automática ni por pago individual.                                                                                   |
| `packages/desktop-runtime/src/services/desktop-platform.service.ts`: intentos, consulta ante resultado incierto, revisión de discrepancias y anulación mediante nota de crédito. | Adaptado a ensayos locales, con consulta y notas vinculadas. El piloto no solicita comprobantes ni hace correcciones fiscales reales.                                                                |
| `packages/arca-sdk`: autenticación, comprobación de conexión, consulta, comparación y solicitud.                                                                                 | Adaptador propio de solo consulta para homologación. No importar el SDK privado, ligado a `@pos/types`, ni enlazar el directorio hermano.                                                       |

Para las operaciones locales del [régimen general de ARCA](https://www.arca.gob.ar/facturacion/regimen-general/), se orienta B para responsable inscripto a consumidor final o exento, A para responsable inscripto a inscripto o monotributista y C para emisor monotributista o exento. No se cubren regímenes especiales, exportaciones, leyendas de autorización o requisitos concretos de identificación de cada venta.

## Controles gastronómicos

- Solo `settings.manage` administra el perfil. La configuración se guarda en SQLite bajo `fiscal_preview`; el resumen de auditoría excluye CUIT y razón social. El perfil forma parte de las copias locales. El arranque solo informa si la función está disponible para caja.
- `payments.collect` permite consultar, no autoriza emitir. El proceso principal vuelve a leer los datos de la base y comprueba el identificador y la versión del pedido. No acepta totales calculados por la pantalla.
- Se contrasta el total con las líneas, descuento, envío, seña, pagos y vuelto. Ni el efectivo recibido ni el neto liquidado por Mercado Pago sustituyen el importe de venta.
- La [seña](SENAS_IVA_DESCUENTOS.md) reduce el saldo, no la venta. Si hay envío de titularidad incierta o del repartidor, cuenta corriente, devoluciones o diferencias se omite el importe y se solicita revisión. No se presuponen tratamientos fiscales de estas operaciones.

## Verificación reproducible

- `packages/domain/src/fiscal-preview.test.ts`: matriz local, formato e independencia de credenciales.
- `packages/database/src/fiscal-preview.test.ts`: permisos, seña persistida, vuelto, medios mixtos, devolución, pedido obsoleto, aislamiento de datos y cero escrituras al revisar.
- `apps/desktop-shell/src/fiscal-preview.test.ts`: permisos del puente de escritorio y ausencia de excepciones con licencia vencida.
- Con la compilación local actualizada: `pnpm exec playwright test tests/e2e/fiscal-preview.spec.ts --workers=1 --trace=off`. Perfil temporal separado, datos ficticios y transporte SOAP simulado. Comprueba la CSR separando titular de WSASS y emisor, la clave cifrada local y el rechazo de certificados inválidos. Verifica desactivación inicial, validación de CUIT, activación, sugerencias B y A, desactivación final y que no cambien caja, cobros, revisión del pedido ni contador de impresiones.

## Siguiente corte, antes de emitir

1. **En pausa hasta contar con el titular.** Completar la [prueba autenticada de homologación](ARCA_HOMOLOGACION.md) con certificado y autorización propios. Verificar qué puntos devuelve el comercio y la consulta de numeración; esto no otorga permiso para emitir.
2. [IVA por concepto y prorrateo histórico](IVA_GASTRONOMIA.md) disponible en la vista previa. Se valida el receptor localmente. El [simulador de señas y precios mixtos](SENAS_IVA_DESCUENTOS.md) usa los datos guardados al vender. Los comprobantes externos y precios antiguos sin reparto siguen sin inferirse.
3. La identidad por venta, los ensayos de rechazo y corte, la consulta y el control de duplicados están disponibles en el [simulador desconectado](SIMULADOR_FISCAL.md). Antes de usar cualquier servicio real falta coordinar la numeración entre bases independientes y validar las respuestas oficiales.
4. Los [permisos por persona, notas y copias](COMPROBANTES_GASTRONOMIA.md) están disponibles para el simulador. Antes de emitir, separar permisos reales de los de ensayo y comprobar en homologación rechazo, corte tras autorizar, reinicio, discrepancias y nota vinculada. La producción y la emisión automática quedan fuera de esta etapa.
