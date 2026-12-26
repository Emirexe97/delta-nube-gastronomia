# Comodín de tiendas y alta de Café Delta · 16/12/2026

**Resultado:** [Café Delta](https://cafe-delta.deltanubeweb.com/) se creó desde un POS de ensayo con una licencia firmada de 20 días. La tienda quedó visible con la recepción de pedidos **pausada**. No se actualizó el POS instalado ni se cambió ninguna cuenta de Licencias de producción. Las horas de este informe son de Argentina (UTC−3).

## Qué quedó publicado

- Se aceptó el [acuerdo de suscriptor de Let's Encrypt](https://letsencrypt.org/repository/) con autorización del titular. Se usó [DNS-01](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge) con un único TXT temporal en `_acme-challenge`. Se verificó su propagación, se emitió el certificado y se retiró ese TXT. No se guardó una clave general de Hostinger en el servidor.
- Se comprobó el certificado contra el servidor antes de agregar `A * → 145.223.121.144` (TTL 300). Quedaron los 23 registros anteriores más el comodín, con los mismos servidores DNS. Los dos autoritativos y dos resolutores públicos devolvieron la IP esperada para un nombre nuevo.
- El comodín cubre tiendas de un nivel, por ejemplo `cafe-delta.deltanubeweb.com`. El alta asocia el nombre a un comercio en Pedidos; **no crea un registro DNS ni emite un certificado por cliente**. Sin alta, el nombre tiene HTTPS válido pero devuelve 404. La prueba de regresión protege los nombres reservados, las colisiones y la separación entre dos cartas.
- Caddy conserva los servicios con nombre propio. La carta expone solo las rutas públicas previstas y no reenvía credenciales del POS. La API de alta y sincronización está en `pedidos.deltanubeweb.com`. El servicio de tiendas usa su propia base, red privada y secreto. No se reemplazó el servicio de Mozo.
- Licencias de producción no emite todavía la prueba de este circuito. La autoridad aislada firmó la licencia y autorizó el alta en el dominio real. Las altas de esa instancia se cerraron y, después de validar, se cerró el túnel local y se detuvo **solo** la autoridad temporal. Para volver a validar la licencia desde el POS de ensayo se necesita esa misma instancia, identidad, perfil y conexión privada.

## Prueba de extremo a extremo

| Paso | Resultado observado |
| --- | --- |
| Registro y alta | Registro real en la instancia aislada, con enlace de un solo uso entregado internamente. Vigencia idéntica en Licencias y Pedidos: 16/12/2026 09:02:38 a 05/01/2027 09:02:38. La tienda pasó de 404 a 200 sin dar de alta un registro individual. |
| Dos franjas semanales | En el corte, la carta se podía leer y el servidor rechazó la compra con 409. A las 09:04 abrió con la misma revisión 3. La página ya abierta habilitó la compra unos 17 segundos después, sin recargar. |
| Excepciones | Cierre por fecha (revisión 4): rechazo 409. Horario especial con dos franjas (5): aceptó pedidos después de sincronizar, en unos 16 segundos. Al retirar la excepción (6) volvió a regir la semana. |
| Caja desconectada | Con el POS de prueba apagado se pidió un café de $1.500 desde el formulario web en Chromium con tamaño móvil. Alta 201 y reintento 200 con el mismo identificador. Al volver la caja hubo una sola solicitud con acuse de recepción. |
| Confirmación | Se corrigió en el guion de prueba la referencia al identificador y se retomó la misma solicitud desde la bandeja del POS. El seguimiento público mostró la confirmación. La repetición no duplicó el pedido: una recepción y una decisión por 150.000 centavos. |
| Cierre | Se anuló la comanda local de ensayo y se cerró la caja en cero. La decisión web quedó confirmada. La tienda quedó sincronizada en revisión 7, publicada, con pedidos pausados. No hubo cobro, impresión física ni envío de correo externo. |

Evidencia local: `output/dominio-tiendas-20261216/resultado.jsonl` (horas UTC) y capturas `corte.png`, `apertura.png`, `feriado.png`, `bandeja.png` y `confirmado.png`. No adjuntar perfiles de caja, bases privadas ni credenciales.

## Comprobaciones y alcance del Modo Cajero

- Pasaron 95 pruebas del servicio de Pedidos y 3 pruebas locales de los circuitos de Cajero. También pasaron el chequeo de tipos y la compilación del espacio de trabajo. Persiste el aviso de Vite por tamaño de algunos paquetes.
- Tras detener la instancia temporal, la tienda y la carta respondieron 200 con HTTPS válido, un nombre no registrado y las rutas privadas de la tienda devolvieron 404. Mozo respondió 200, salud de Licencias 200 y POS conservó su redirección 302.
- **Cajero móvil no está publicado.** El POS instalado en Windows es 0.1.50, anterior a la función. Tanto `/cashier` como `/cashier/` devolvieron 404. En local se probaron borradores simultáneos, vinculación con QR y PIN, confirmación sin cobro y reintentos. No es una prueba desde un teléfono físico.
- Para habilitarlo, primero publicar un servicio de personal compatible y las dos rutas en el host de Pedidos, no en las tiendas. Luego validar [Modo Cajero móvil](../MODO_CAJERO.md) con un POS compatible, caja abierta y un teléfono real. El cobro sigue en la caja.

## Mantenimiento y reversión

1. **Certificado:** Let's Encrypt YE1, `*.deltanubeweb.com`, vence el **16/03/2027 a las 07:53:01**. Huella SHA-256 inicial: `AD8E11AB6F8F5E9AA74C5BE92204832E71BEBC38E040FBB432762149A1E46925`. La renovación no está automatizada. Iniciar la renovación antes del 14/02/2027. Usar un desafío nuevo, con autorización para el TXT temporal, o preparar una integración DNS de alcance limitado. No reutilizar la señal de validación inicial ni asumir que una renovación desatendida funcionará.
2. **Rotación:** verificar dominio, vigencia, cadena y correspondencia de clave antes del cambio. Conservar el par anterior. Preparar el nuevo par en un directorio privado de versión dentro de `/data/gastronomy-wildcard/` y cambiar de forma atómica el enlace relativo `current`. Validar la configuración completa de Caddy y forzar la recarga. Verificar la huella servida desde fuera y los hosts con nombre propio. Ante fallo, volver al enlace anterior y recargar.
3. **Recreación del proxy:** la conexión del Caddy actual a `gastronomy_shops_private` se hizo en ejecución. Antes de recrearlo, declarar esa red externa en su despliegue propietario y conservar su volumen `/data` y configuración. Verificar resolución del alias `gastronomy-shops-api` y acceso a la carta. La configuración de ejemplo no reemplaza el archivo completo del servidor.
4. **Contención:** para detener nuevas altas, suspender la emisión de autorizaciones en Licencias. Para bloquear compras, pausar la tienda y comprobar `accepting: false`. Son controles distintos. Conservar las bases y el volumen de tiendas.
5. **Reversión total, solo con autorización:** conservar copia de la configuración activa. Retirar únicamente el A comodín agregado y contemplar las cachés DNS. Comparar el respaldo `operations/wildcard-20261216-01/Caddyfile.original` con la configuración vigente; revertir solo las rutas de este cambio sin pisar modificaciones posteriores. Validar, recargar y comprobar los servicios originales antes de desconectar la red de tiendas. No eliminar datos de pedidos, certificados ni registros previos.

Ver también [alta y configuración](../WEB_SITES_REGISTRATION.md), [configuración del proxy](../../docker/web-sites/Caddyfile.example) y [servicio separado de tiendas](../../docker/web-sites/shops-edge.override.yml).
