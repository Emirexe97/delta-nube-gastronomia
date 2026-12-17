# Alta automática de la web de pedidos

**16/12/2026 — alcance del piloto.** Ya hay DNS y certificado públicos para `*.deltanubeweb.com`. El POS solicita el alta a Pedidos con una autorización de Licencias; no crea un registro DNS por comercio. Un nombre todavía no asignado devuelve 404. La prueba usa una autoridad separada, no habilita las cuentas de producción.

Ver [operación de la carta: horarios, disponibilidad, combos, sugerencias y envío](PEDIDOS_WEB_OPERACION.md) para la configuración posterior al alta y las pruebas previas a la publicación.

**Actualización local — 14/11/2026:** las licencias nacidas de la prueba pública transmiten una vigencia firmada para el subdominio; al vencer, la carta se pausa y no acepta nuevos pedidos. Una renovación verificada por el POS extiende esa vigencia. Los sitios anteriores sin fecha no cambian; suspensión administrativa y vencimiento no son lo mismo. Ver [Registro y prueba gratuita](REGISTRO_Y_PRUEBA_GRATUITA.md). Sin despliegue realizado.

Cada **comercio** tiene una carta y un POS receptor. En el alta de licencia se eligen el subdominio y el WhatsApp. Cuando el equipo recibe la aprobación del negocio, registra la tienda sin crear un proyecto aparte, copiar tokens ni dar de alta DNS por cliente. Abrir sesión o crear otro empleado **no** crea otra tienda.

## Lo que ve el comercio

La [portada pública, la carta de ejemplo y la ayuda](GASTRONOMIA_PORTADA.md) no son un formulario de registro. El alta del comercio se hace en el POS.

1. Con cuenta del portal, iniciar sesión al abrir el programa y entrar en **Configuración → Página web**. Solo para instalaciones anteriores con habilitación manual: en **Configuración → Licencia**, escribir el nombre del negocio. «Crear mi página de pedidos» viene marcado: el POS propone un subdominio (por ejemplo, `bonis`), el responsable puede cambiarlo y completa el WhatsApp con código de país. Si todavía no quiere web, desmarca la opción. Con una instalación ya aprobada mediante el registro seguro, puede iniciar el alta más adelante en **Configuración → Página web**.
2. Una vez aprobada la instalación, con conexión se asigna la dirección. Si el nombre está ocupado, elegir otro. Reintentar el mismo alta no crea una segunda tienda. Un POS con licencia antigua por código necesita vincular su identidad segura a la licencia existente: no se transfiere una web sólo porque coincidan los nombres.
3. **Productos → Mostrar en la web** publica los artículos elegidos y sus precios de retiro y delivery. Sin productos publicados la carta queda vacía. El cliente envía una solicitud; el local puede editarla en **Pedidos → Pedidos web** antes de confirmar. La web no cobra ni confirma en nombre del local.
4. Con la web activa, desde **Página web** se puede **Abrir carta** en el navegador, **Copiar enlace** o **Descargar QR** como PNG para imprimir o compartir.

### Probar el logo y las fotos antes de publicarlos

En **Configuración → Página web**, con la tienda activa y el diseño estándar:

1. Elegí una **imagen de portada** JPG, PNG o WebP de hasta 8 MB. Una foto horizontal con el motivo principal en el centro funciona mejor: la carta usa un recorte panorámico **5:2** (por ejemplo, 1440 × 576). No hace falta subir la imagen a un sitio externo.
2. Elegí el **logo del comercio**. Se conserva entero sobre fondo blanco, incluso si es horizontal o tiene transparencia. Para un plato, buscá el producto por su nombre o código y elegí una foto, o usá la que ya tiene en el POS. La foto de carta se recorta al centro en **4:3**. Es independiente de la foto de uso interno.
3. Revisá la composición en la **vista previa móvil del POS**. Para probarla en un teléfono real, tocá **Ver en mi celular** y escaneá el QR. Esto envía una copia del borrador al servicio por **10 minutos**, accesible para quien tenga el enlace. Muestra la presentación, el producto que estás editando y hasta tres platos ya publicados para verlos juntos; **no recibe pedidos**. Es distinto del QR público del comercio. Un QR nuevo invalida el anterior.
4. **Publicar cambios** actualiza la identidad y la foto del producto seleccionado en una sola operación. Podés preparar una foto para un producto todavía oculto: **eso no publica el producto**. Para que se vea en la carta debe estar habilitado y disponible en el catálogo web. Para trabajar en otro plato, publicá o descartá primero el cambio de foto pendiente.
5. Para retirar una imagen, quitála en el editor y tocá **Publicar cambios**. **Descartar cambios** mantiene la carta en vivo como estaba. Sin logo se conserva el nombre del negocio; los productos sin foto siguen mostrando nombre y precio.

Si hay un error, no hace falta volver a elegir el archivo para reintentar mientras mantengas el editor abierto. Ante una interrupción de red después de enviar, verificá el estado de la carta: el servidor puede haber recibido la publicación aunque el POS no haya recibido la confirmación.

| Quién | Qué puede cambiar |
|---|---|
| Responsable con permiso de configuración | Nombre visible, descripción breve, color, banner, logo y una foto por producto del diseño estándar. No se admite HTML/CSS/JS del comercio. |
| Dueño/desarrollador de Delta Nube | Asignar un diseño propio versionado al comercio sin interrumpir catálogo ni pedidos. En este modo el comercio no puede sobrescribir el diseño. |

## Preparación de infraestructura (una vez por plataforma)

Para separar la carta de la conexión de Mozo, combinar el Compose de pedidos con [shops-edge.override.yml](../docker/web-sites/shops-edge.override.yml) bajo el proyecto independiente `gastronomy_shops` y conectar el proxy a `gastronomy_shops_private`. No reemplazar el proyecto de Mozo ni reutilizar su volumen o secreto. El [ejemplo de Caddy](../docker/web-sites/Caddyfile.example) se integra con los hosts existentes, no sustituye el archivo completo. No duplicar el bloque de Pedidos.

Esta guía no activa servicios. **Probar primero en una zona de pruebas y con una licencia piloto.**

- **Dominio y TLS:** inventariar subdominios existentes, en particular `gastronomia` (licencias), y conservar sus registros y rutas exactos. Configurar el comodín `*.deltanubeweb.com` hacia el proxy de tiendas, con certificado que cubra el comodín y renovación probada. Si se usa Let's Encrypt, [DNS-01 admite certificados comodín](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge); la clave del proveedor DNS no debe ir en el POS.
- **Pedidos:** compilar `pnpm --filter @gastronomy/orders-service... build`. El [Compose de pedidos](../docker/web-sites/compose.yml) usa los artefactos compilados, volumen SQLite persistente y puerto privado. Configurar `WEB_SITE_BASE_DOMAIN=deltanubeweb.com`, `WEB_SITE_SECRET_PATH` (archivo externo legible por el servicio) y `WEB_SITE_RESERVED_SLUGS` (otros nombres existentes o que no se deban vender, separados por comas). No hace falta inventar un comercio en un JSON; si ya existen comercios manuales, conservar su base y su `WEB_ORDERS_CONFIG_FILE`. No arrancar una base nueva encima de un piloto existente.
- **Licencias:** compilar `pnpm --filter @gastronomy/licensing-service... build`. Incorporar el [override optativo](../docker/licensing/web-sites.override.yml) **además de** la configuración y el panel existentes. Montar el mismo secreto aleatorio de al menos 32 bytes en ambos servicios (`WEB_SITE_PROVISION_SECRET_FILE`). No usar la contraseña del dueño, el token administrativo ni la clave de firma de licencias. No copiar secretos a Git, al navegador, al instalador ni a esta guía.
- **Proxy:** el [ejemplo Caddy](../docker/web-sites/Caddyfile.example) separa `pedidos.deltanubeweb.com` (API privada por credenciales) de las páginas de clientes. Preservar el Host original; no confiar en `X-Forwarded-Host`. Mantener privadas la base y la herramienta de diseño. Excluir del comodín todos los servicios existentes con rutas explícitas. El ejemplo usa los alias de los servicios en sus redes privadas; al recrear el proxy, conservar ambas conexiones y el volumen del certificado. Validar la configuración completa antes de recargar el proxy.
- **POS:** referencia global de API `https://pedidos.deltanubeweb.com`; para un piloto se puede reemplazar con `GASTRONOMY_WEB_PROVISION_URL`. El cliente de pedidos público nunca recibe el token del POS. No mezclar un alta automática con las variables manuales `GASTRONOMY_WEB_ORDERS_*`: [procedimiento del piloto manual](WEB_COMMERCE_POS.md).

## Diseño exclusivo (operador)

Con acceso privado al servicio, identificar el comercio en `tenant_sites` por su **slug** y comprobar su `store_id` (no adivinarlo). En el contenedor, con su volumen montado:

```sh
node /app/apps/orders-service/dist/tenant-registry.js /data/orders.sqlite <store_id> CUSTOM midnight-market-v1
node /app/apps/orders-service/dist/tenant-registry.js /data/orders.sqlite <store_id> STANDARD
```

El primer comando activa una plantilla incluida; el segundo devuelve la edición básica al comercio. Para **crear un diseño nuevo**, agregar una plantilla del desarrollador, probar el checkout y distribuir el servicio web; no se edita el POS de cada cliente. Ver [plantillas](TENANT_STOREFRONT_TEMPLATES.md).

## Comprobación antes de habilitar altas reales

1. Respaldar ambas bases de manera consistente (incluido el WAL si corresponde) y verificar que se pueden restaurar. Probar que los hosts preexistentes siguen funcionando independientemente del comodín.
2. Elegir un nombre libre en un equipo de prueba. Antes de la aprobación la URL no sirve ninguna carta; después muestra **sólo esa** carta. Verificar el certificado desde un navegador externo, incluso para un subdominio recién elegido.
3. Publicar un producto desde el POS, cambiar el precio y probar un pedido. Verificar edición y confirmación única en la bandeja. Repetir con un segundo comercio: no debe poder acceder al catálogo privado, modificar el diseño ni recibir los pedidos del primero.
4. Reiniciar POS y servicios, probar reconexión, nombre ocupado, cambio STANDARD/CUSTOM y recuperación de las credenciales del equipo. Una reinstalación o cambio de equipo **no** reasigna automáticamente una tienda existente.
5. Para pausar nuevas altas, dejar de emitir tickets en licencias; los ya emitidos caducan en cinco minutos. No borrar el volumen de pedidos ni la tabla de comercios. El ticket autoriza el **alta**, no es una suscripción de hosting: la suspensión posterior de una licencia no despublica automáticamente la página. Planificar cualquier baja del servicio de pedidos por separado.
