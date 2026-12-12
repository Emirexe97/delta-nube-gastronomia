# Claridad de la interfaz de Gastronomía

**Revisión del 12 de diciembre de 2026 · Punto de venta y demo**

La persona que atiende necesita saber qué está pasando, qué puede hacer y qué falta para continuar. Las explicaciones se pueden consultar. Las condiciones que afectan un cobro, un cierre o la recuperación de datos se tienen que ver antes de actuar.

## Botones que no hay que buscar

- **Salón y Pedidos:** el total y «Abrir pedido» se ubican antes del detalle. La lista de productos no desplaza el botón.
- **Borrador:** «Confirmar pedido» y «Confirmar e imprimir» están juntos. Si falta algo, se ve el motivo. «Cliente y envío» tiene un único acceso. Cobrar y entregar aparecen después de confirmar.
- **Pedido en curso:** el saldo y las acciones de cocina, cuenta, cobro y avance del pedido van antes del historial de pagos. La cantidad de comensales se edita sin desplazar el cobro.
- **Cobro:** «Pago mixto» está junto a los medios de pago. El importe y la confirmación permanecen juntos al pie.
- **Repartidores:** marcá una fila o usá «Seleccionar pendientes». Al lado está «Liquidar», que abre la revisión. El negocio puede recibir dinero de un repartidor y pagarle a otro: los dos importes se muestran por separado.
- **Caja:** en el turno actual se ven «Auditar turno», «Registrar movimiento» y «Conciliar y cerrar caja». Abrir el cierre no lo confirma.

## Qué se ve y qué queda a demanda

| Pantalla | A primera vista | Al pedir más información |
| --- | --- | --- |
| Resumen y Control | Importes, cantidades, período, atrasos y movimientos a revisar. | Qué incluye cada indicador y cómo se cuentan las operaciones. Una explicación común reemplaza las notas repetidas de Control. |
| Salón y Pedidos | Mesa, pedido, estado, horarios y nombres o códigos comerciales de los productos. | Cómo se ordena la cola y qué pasa si un pedido no tiene hora. Los identificadores internos ya no aparecen como sugerencias. |
| Productos e ingredientes | Precio, existencias y cantidades. En Categorías, «3 de 4» muestra activos y total en una sola columna, sin recortar las acciones. | Cómo se calcula el costo de un ingrediente. |
| Caja, Finanzas e Informes | Saldos, diferencias, fechas y motivos que impiden cerrar. | Cómo se calcula el margen y qué fechas se toman para ventas, cobros y devoluciones. |
| Repartidores | Movimientos antes del resumen del equipo. Al seleccionar, se ven la cantidad, el repartidor o número de repartidores y los importes. | El detalle por pedido, el medio de pago y su efecto en caja se revisan antes de confirmar. |
| Compras, Clientes y Usuarios | Búsqueda, estado y acciones del listado. Se quitaron títulos repetidos en Compras y Usuarios. | Se conservaron los detalles de cada ficha, sin ocultar acciones habituales. |
| Configuración e Impresión | Opciones editables, módulos desactivados y efectos sobre el dinero de caja. | Límites de uso, efecto de ocultar módulos y distribución de comandas. |
| Copias de seguridad | Estado de las copias, condiciones para restaurar y advertencia de reemplazo de datos. | Referencias de archivos. La demo explica qué funciones no están disponibles, sin mostrar controles automáticos inutilizables. |
| Auditoría, Licencia y Mi cuenta | Acción, responsable, motivo o estado de la licencia, según la pantalla. | Los datos que soporte puede pedir se despliegan para poder leerlos y copiarlos. La demo ya no se presenta como un entorno de desarrollo. |
| Página web y Actualizaciones | Disponibilidad del servicio y advertencias importantes, como la publicación de la ubicación. | Ayudas junto a los campos que requieren explicación. |

**Ayudas breves.** Pasá el mouse sobre el ícono de información, llegá con el teclado o tocalo. Podés cerrar la ayuda con Escape. Si el texto se necesita copiar, se usa un desplegable en lugar de una ayuda flotante.

**Errores.** En los flujos revisados, los problemas frecuentes de conexión, impresión, permisos o espacio en disco se explican con una acción posible. Se conserva el motivo de negocio, por ejemplo, cuáles son las mesas que impiden cerrar la caja.

## Alcance de la revisión

- Se recorrieron 32 vistas de la demo: 7 de Resumen, 6 de Productos, 9 de Configuración y las 10 secciones restantes del menú. A 1024 × 600, ninguna de las 32 vistas requirió desplazamiento horizontal de la página con los datos de muestra.
- En Salón, Pedidos, cobro y Caja se comprobó además que los botones principales de los casos de muestra se ven completos sin desplazarse en una pantalla de 1024 × 600.
- En Repartidores se probaron 22 movimientos pendientes de tres repartidores, con selección parcial y completa. En 1024 × 600 y 1366 × 768 los botones conservaron su posición y los importes se vieron junto a la selección.
- Se probaron ayudas con mouse, teclado y toque simulado, además de situaciones de caja, cobro, restauración y consulta de informes con datos de prueba.
- Se revisaron por código las pantallas externas de mozo, carta, portal y cuenta. No se cambiaron ni se probaron en dispositivos físicos. No se usaron datos de un comercio real.

**Criterio para futuras pantallas:** si ocultar el dato puede hacer que alguien cobre mal, pierda información o no sepa por qué no puede continuar, tiene que quedar visible.
