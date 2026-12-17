# Cómo operar la carta de pedidos

**Estado al 15/12/2026:** se actualizó el servidor de pedidos. Eso no habilita el acceso público a las cartas ni distribuye el POS actualizado. Antes de usar esta guía, verificar el [alta y los requisitos del dominio](WEB_SITES_REGISTRATION.md).

## Puesta en marcha del comercio

1. Ingresar con una cuenta habilitada y permiso de configuración. En **Configuración → Página web**, elegir el subdominio y WhatsApp con código de país, y pulsar **Solicitar página web**. Si la página ya está activa, usar la existente. El alta corresponde al comercio, no a cada empleado.
2. En **Catálogo → Productos**, habilitar los artículos en la web. Necesitan producto y categoría activos, y precios para retiro y delivery. Las variantes publicadas son artículos individuales. Las opciones de los combos también deben publicarse; si un grupo se queda sin opciones, desaparece el combo. Los combos anteriores a la migración 64 deben volverse a habilitar expresamente. Los productos compatibles permiten pedir una pizza entera o combinar dos mitades del mismo grupo, con la regla de precio del POS.
3. Volver a **Configuración → Página web → Operación de tienda** para definir horarios, sugerencias y envío. Pulsar **Guardar operación**. Es independiente de **Publicar cambios**, que actualiza el diseño. Antes de difundir el enlace o QR, comprobar que sincronizó y abrir la carta desde otro dispositivo.
4. El cliente elige retiro o delivery, arma el pedido y puede sumar sugerencias por categoría. En el segundo paso completa sus datos y revisa el importe. La solicitud **no cobra ni reserva mercadería**. No reenviarla por WhatsApp como otro pedido.
5. Revisar la bandeja **Pedidos → Pedidos web**. Verificar disponibilidad, datos, dirección, opciones y diferencia de total. Confirmar una sola vez para generar el pedido en caja, o rechazar. El cobro sigue siendo una operación aparte.

## Cuando se agota un producto

Con el control de stock activo, la primera **confirmación válida en el POS** descuenta la unidad. Ni enviar la solicitud web, ni empezar a cargar un pedido telefónico, ni abrir una mesa la reservan. No hay prioridad fija por canal. Cobrar es una operación aparte.

Si la última unidad se vendió por otro canal, no cargues de nuevo el pedido. Revisá **Pedidos web → Revisión de productos**. Para un producto simple, si hay stock verificable, se muestran hasta dos alternativas de la misma categoría con precio vigente para ese canal. No se sugieren opciones ocultas o pausadas en la web.

1. Consultá al cliente por el cambio, el precio y las notas de preparación. La sugerencia la ve el operador, no se manda ningún mensaje automático al cliente.
2. Si acepta, **Cambiar por** edita el borrador. Compará **Original web** y **Total con precios POS**, revisá la nota y confirmá una vez. Guardar el borrador no crea una venta. El POS vuelve a verificar el stock al confirmar.
3. Si no acepta, acordá otra opción o rechazá la solicitud con motivo. Una solicitud anterior a la última sincronización todavía puede mencionar el producto agotado; no es una reserva. Una vez publicada la nueva disponibilidad, la carta deja de ofrecer la unidad agotada.

En el editor de una mesa o una llamada, **Buscar** solo ubica el producto en el catálogo. Agregalo y quitá el faltante si el cliente acepta. Las sugerencias no trasladan automáticamente extras ni reemplazan mitades o combos. Ver [prueba de la última unidad](qa/ULTIMA_UNIDAD.md).

## Cómo leer el contador de Pedidos web

Desde **Pedidos del local → Pendientes** también podés abrir una solicitud específica. Ver [centro de pendientes por rol](CENTRO_PENDIENTES.md).

En **Pedidos**, la pestaña **Pedidos web** indica cuándo se terminó de consultar el servidor por última vez (hora argentina). Se ve incluso mientras atendés un retiro o envío del local. La hora no corresponde a la última venta ni a la publicación del catálogo.

| Indicador | Qué significa |
| --- | --- |
| **Al día · 12:35:10** | Se completó una consulta reciente. El número cuenta las solicitudes pendientes, no las confirmadas o rechazadas. Un **0** es válido a esa hora. |
| **Sin actualizar desde 12:35:10** | Falló la recepción, faltan páginas, la caja no pudo leer su bandeja o pasaron 45 segundos sin una consulta completa. Puede haber solicitudes nuevas sin recibir. Se conservan los pendientes conocidos, pero se oculta un cero que ya no es seguro. |
| **Sin consultar** o **Sin actualizar** sin hora | Todavía no hubo una consulta completa en esta sesión. No equivale a una bandeja vacía. |
| **Sin configurar** | No hay una tienda vinculada a esta caja. Revisá **Configuración → Página web**. |

Si aparece el aviso, abrí **Pedidos web** y usá **Reintentar**. La caja también reintenta automáticamente. Si estabas editando una solicitud, la actualización conserva tus cambios. Antes de volver a cargar un pedido por teléfono, verificá que no haya entrado por la web. La actualización por sí sola no confirma ni cobra.

Este indicador no activa ni modifica la pausa automática de la carta. Para consultar la bandeja hace falta permiso de edición de pedidos.

## Disponibilidad y horarios

- Cuando el control de stock está habilitado en el comercio y la categoría y el producto lleva existencias, se publican unidades enteras vendibles, con tope de 100. Los que no tienen una unidad completa se retiran de la carta. La disponibilidad no se calcula a partir del inventario de ingredientes de recetas.
- **Agotado por hoy** oculta únicamente en la web hasta las próximas 06:00 del reloj de la caja; se puede reactivar antes. Para quitarlo en forma permanente, deshabilitar la publicación.
- La pausa manual y los horarios mantienen la carta visible sin admitir pedidos fuera de turno. Se pueden cargar hasta 6 franjas por día en hora argentina, por ejemplo 12:00–15:00 y 19:00–02:00. Sin franjas semanales, el horario habitual es de 24 horas.
- Se pueden definir hasta 100 [excepciones por fecha](qa/HORARIOS_WEB.md) con cierre total u horario especial. Reemplazan el día desde las 00:00, incluso si seguía abierto el turno de la noche anterior.
- Se puede activar la pausa automática después de más de 90 segundos sin comunicación del POS. No supone que la caja esté abierta: el criterio es la conexión.
- La caja sincroniza periódicamente (15 s en condiciones normales); el navegador vuelve a consultar al recuperar el foco o cada 45 s estando visible. La operación no es instantánea. Cambios relevantes exigen volver a revisar el pedido; la validación definitiva de stock se realiza al confirmar en caja.

## Envío

Activar **Configurar tarifa por radio**. El origen se publica con la carta: usar el local, no la ubicación privada de un operador. Configurar radio máximo, tarifa base, km incluidos, adicional por km iniciado, compra mínima y, opcionalmente, envío gratis desde un importe de productos. Usar pesos, sin separador de miles. El retiro no lleva tarifa.

Ejemplo: base $1.500 por el primer kilómetro y $500 por cada kilómetro adicional iniciado. A 1,3 km son $2.000 de envío; a 2,1 km, $2.500. La compra mínima y el envío gratis se aplican sobre productos; el envío gratis **no** amplía el radio. Sin tarifa configurada, la carta indica que el costo deberá confirmarse en el local.

El cliente escribe la dirección y marca el punto en un mapa, usa la ubicación con permiso del navegador o ingresa coordenadas. La distancia es en línea recta, no por calles; la dirección escrita no se geocodifica ni se contrasta automáticamente. El servidor recalcula el importe y rechaza ubicaciones fuera del radio o cotizaciones que no coinciden. El mapa se carga bajo demanda con atribución a OpenStreetMap; prever proveedor y capacidad antes de ampliar el uso, revisando la [política del servicio de mapas](https://operations.osmfoundation.org/policies/tiles/).

## Medición local antes de alojar una carta

Después de compilar el servicio, ejecutar desde la raíz:

```sh
pnpm --filter @gastronomy/orders-service... build
node apps/orders-service/scripts/measure-storefront.mjs
```

La prueba no admite un destino remoto. Arranca el servidor en un proceso aparte sobre la interfaz local, con una base temporal, un alta ficticia y 100 productos sin fotos. Simula aperturas de 1, 10 y 50 visitantes, 50 revalidaciones y 10 pedidos con seguimiento. Comprueba que llegaron exactamente diez pedidos al buzón de la tienda. Informa tiempo por solicitud (percentil 95), memoria residente máxima del servidor, CPU acumulada por tanda y bytes de cuerpos HTTP. No mide HTTPS, red móvil, fotos, mapas, número de procesos de hosting ni tráfico sostenido.

- Con diez pestañas visibles, el intervalo de 45 s da unas 800 consultas de catálogo por hora, más aperturas y reactivaciones. En el caso de prueba de 100 artículos, eran 15.630 bytes por catálogo, unos 12,5 MB/h sin compresión si siempre se enviara completo.
- Ahora la pestaña revalida con el identificador de la última respuesta. Si no cambió, el servidor responde **304 sin cuerpo**. No se eliminan las solicitudes ni el costo de verificarlas. Al cambiar stock, precios, fotos, pausa, horario o estado de conexión se entrega el catálogo vigente. El seguimiento de un pedido pendiente consulta por separado cada 15 s.
- Para una primera prueba pública, usar solo un comercio ficticio sin datos reales, con enlace temporal y una vía de desactivación. No usar el proceso de Mozo ni la base de licencias. Comparar memoria, procesos y errores contra la línea de base; interrumpir ante errores de otros sitios o agotamiento de recursos. Un ensayo de apertura local no demuestra capacidad del proveedor.

## Prueba y salida a público

- El seguimiento integrado corresponde a los subdominios de alta automática. En la página abierta el cliente ve envío, recepción, confirmación con total o rechazo, no etapas de cocina o reparto. Se consulta durante unos 30 minutos; el identificador no devuelve datos del cliente y la consulta vence a las 24 h. No hay notificaciones en segundo plano al cerrar la pestaña.
- Antes de distribuir el POS actualizado, respaldar las bases y actualizar el servicio de pedidos para aceptar los campos nuevos de catálogo y los estados de caja. Revisar la integración con licencias y la vigencia del alta. No copiar credenciales a la carta ni modificar sitios de clientes para probar.
- Validar DNS y HTTPS para un subdominio de prueba recién creado, preservando las rutas existentes. Comprobar en un teléfono que el mapa y el permiso de ubicación funcionan. Probar dos comercios: un cliente del primero no debe ver productos, estados ni pedidos del segundo.
- Pruebas locales: `tenant-pilot-burst.test.mjs` (alta aislada, solicitudes concurrentes, reintentos y decisiones), `web-commerce-rush.test.ts` (última unidad compartida entre canales), `self-service-journey.spec.ts` (alta desde la interfaz), `web-commerce.spec.ts` (carta a comanda) y `storefront-*.spec.ts` (carrito, cambios de catálogo, mapa y composiciones). Las pruebas con mapa no utilizan el GPS ni los servidores de mapas reales.
