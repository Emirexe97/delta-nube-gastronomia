# Modo Mozo: teléfonos, caja y comandero

## PWA y continuidad del turno

La aplicación instalable usa el servicio de Comandas. No hay conexión directa con la PC por Wi-Fi.

1. **Preparar el teléfono con Internet.** Abrí Comandas en el navegador habitual, en la dirección limpia `/waiter` y sin el QR. Elegí **Instalar Comandas**. En iPhone usá Compartir → Agregar a pantalla de inicio. Instalá antes del turno, nunca en medio de un envío: el navegador y el ícono pueden tener almacenamientos distintos.
2. **Entrar desde el ícono.** Si no hay sesión, pedí un QR nuevo, copiá el enlace desde la cámara sin abrirlo, desplegá **Vincular desde la app instalada**, pegalo e ingresá el PIN. No compartas ese enlace. Si usás el navegador en lugar de la app, sigue funcionando el escaneo habitual.
3. **Comprobar antes del servicio.** Abrí el menú del mozo. Verificá por separado el respaldo del turno, **Carta disponible sin conexión** y **Comandas está lista para abrir sin Internet**. Son funciones distintas: si el navegador bloquea el almacenamiento, no se garantiza la reapertura. Usá el mismo dispositivo, perfil e ícono.
4. **Durante el corte.** La copia local permite preparar borradores, cantidades, notas y mitades por mesa. No muestra cobros ni habilita reimpresiones sin caja. El estado real de las mesas puede haber cambiado. Al reabrir se admite la última copia de esa vinculación durante un máximo de 18 horas desde que se guardó. No reemplaza la autenticación.
5. **Elegir qué hacer con cada pedido.** Un borrador común nunca se manda solo. Para autorizar la entrega al recuperar señal, tocá **Enviar cuando vuelva la conexión** y aceptá la confirmación. Esperá a que aparezca **Guardado en este teléfono** antes de cerrar o recargar. Antes del primer intento se puede usar **Volver a borrador**. Si lo resolviste manualmente, cancelá el envío automático antes de reconectar. Si ya se intentó enviar, consultá **Ver estado** en lugar de repetirlo.
6. **Volver a conectar.** Abrí Comandas y mantenela visible. Se comprueban el vínculo, el turno y cada mesa antes de enviar. Si cambió la cuenta o la versión de la carta, revisá el borrador. Un envío demorado más de 60 segundos o sin referencia fiable de hora —por ejemplo, al arrancar sin red— necesita aprobación desde **Salón → Mozos**. Esperá el recibo de caja; el teléfono no puede garantizar entrega mientras la app está cerrada.

### Si se interrumpe el ingreso

- Si ya ingresaste el PIN y aparece **Consultar estado**, no vuelvas a enviarlo. Cuando tengas señal, dejá Comandas abierta: reintenta la consulta automáticamente. También podés tocar **Consultar estado**. Si cerraste la pestaña, volvé a abrir Comandas en el mismo navegador y perfil.
- Si la caja aprobó el ingreso y el teléfono guardó el comprobante provisorio, se puede recuperar la respuesta durante los dos minutos siguientes a la solicitud. **Ese plazo no limita la duración del turno.** Si el navegador ya recibió la cookie del ingreso, Comandas la comprueba con la caja aunque haya vencido ese plazo.
- Con el servicio y la caja actualizados, si la aprobación quedó a mitad de camino por un reinicio de la caja **o** del servicio, se intenta completar esa misma alta dentro del plazo original. No se crea otro mozo. Si los dos se reinician antes de entregar la aprobación y el teléfono aún no recibió el acceso, puede hacer falta un QR nuevo.
- **Si desapareció el respaldo del turno**, mantené abierta Comandas con conexión en el mismo navegador. Mientras el teléfono conserve una credencial válida y el almacenamiento vuelva a funcionar, la aplicación intenta repararlo sola. Abrí el menú del mozo para comprobarlo: **Recuperación del turno configurada** indica que pudo leer el respaldo local, no sólo que recuerda el nombre.
- Si ya estabas trabajando, un corte, una recarga o una respuesta lenta de la caja no son una baja. Si aparece **Reconectando**, esperá con Comandas visible o tocá **Reintentar conexión**. No borres los datos del navegador ni pases al ícono instalado en medio del turno. Si se borraron todas las credenciales y el respaldo, hace falta un QR nuevo: el nombre solo no acredita el acceso.
- Guardá como favorito la dirección de Comandas terminada en `/waiter`, sin el enlace personal del QR. Si ya estaba lista para abrir sin Internet, también puede cargar la pantalla desde el historial del QR. Abrir la pantalla sin red no permite confirmar un ingreso nuevo ni enviar pedidos sin caja.
- Si la caja da de baja el acceso o se cierra el turno, el teléfono no puede recuperar ese acceso al volver la señal.
- Si se comparte el teléfono, **dá de baja el acceso anterior en caja** y verificá el nombre antes de tomar pedidos. Tras una baja y una nueva vinculación, incluso de la misma persona, un pedido todavía no enviado vuelve a borrador y necesita otra confirmación. Si ya pudo haber llegado a caja, consultá **Ver estado** antes de hacer otro envío.

### Seguimiento en la caja

En **Configuración → Modo Mozo → Accesos activos** se ve el último contacto por teléfono, el número de envíos por entregar o verificar y la última incidencia informada. No se cuentan borradores. La app visible informa aproximadamente cada 20 segundos; tras 50 segundos sin contacto puede estar minimizada, no necesariamente desvinculada. Si el conector de caja no responde, el monitor no atribuye el corte al teléfono. Los informes son orientativos y se reconstruyen tras un reinicio. No contienen notas, PIN ni enlaces.

**Para publicar:** entregar juntos la página con su CSP, el servicio de personal, las rutas explícitas del proxy para manifest, worker e íconos, y el escritorio. Para que una PC con la hora adelantada no descarte consultas válidas, se necesitan tanto el servicio como el conector actualizado en la caja. La página estática anterior puede ocultar el HTML del servicio. El worker precarga sólo recursos públicos; nunca guarda en caché la API. No forzar recarga de teléfonos activos. Verificar ambos caminos de Comandas, Cajero, revocación y recuperación con equipos físicos antes de extender el cambio.

## Usar Comandas durante el turno

**Revisar no es confirmar.** Si tocás dos veces el mismo lugar al pasar a revisión, Comandas descarta el segundo toque cercano durante 800 ms para que el botón que aparece debajo del dedo no envíe el pedido. Revisá la mesa, el detalle y la impresión antes de confirmar.

### Elegir una mesa

1. Tocá el número de mesa. La carta se abre directamente después de consultar a caja. Si hay muchas mesas, escribí el número en **Buscar por número** y elegí la mesa. Si hay dos con el mismo número, distinguí el nombre del sector.
2. **Todas** muestra las mesas habilitadas. **Mis mesas** reúne pedidos propios abiertos y borradores. **Sin enviar** muestra lo que dejaste a medias en este navegador. «Sin pedido» no garantiza que la mesa esté libre.
3. Revisá la mesa que figura arriba. Si ya tiene consumos, abrí **Ya confirmado** para verlos; no los cargues de nuevo.

### Agregar productos de la carta

1. Elegí la categoría, usá **Más** si hay otras o buscá el producto por nombre en toda la carta.
2. Tocá el **nombre del producto** o **+** una vez por unidad. Si te pasaste, tocá **−**. Si hay distintas notas o mitades, corregí la línea exacta en **Ver pedido**.
3. Después de sumar el producto, **Agregar nota** se aplica a una unidad: si hay dos milanesas y anotás «sin sal», queda una común y otra sin sal.
4. Para combinar dos variedades, tocá **Mitad y mitad** en un producto compatible, elegí la otra mitad y tocá **Agregar al pedido**.
5. Tocá **Ver pedido**. «Agregaste» significa que el producto entró al borrador, no que llegó a caja.

### Volver y retomar un pedido

- Usá el botón de arriba a la izquierda o **Atrás** del navegador. El recorrido es **Revisá el pedido → Carta → Mesas**. Si hay un diálogo abierto, primero se cierra sin confirmar. Guardá las notas que quieras conservar antes de salir del diálogo.
- Desde la carta, tocá **Mesas**. Desde la revisión, tocá **Volver a mesas sin enviar**. Para continuar, elegí **Sin enviar** y tocá la mesa correspondiente. Los productos, cantidades, notas y mitades se guardan por mesa, mozo y turno en ese navegador.
- Si no se puede abrir la mesa, **Actualizar mesa** vuelve a consultar y **Mesas** te permite salir sin descartar el borrador. Si cambió el pedido en caja, verificá el cambio antes de continuar: las líneas no se transfieren a otro pedido.
- Si ya confirmaste y falta la respuesta de caja, podés volver a **Mesas → Ver seguimiento**. En la nueva versión se bloquea sólo la mesa afectada; las anteriores bloquean las demás hasta resolver el envío. Usá **Ver estado**; no vuelvas a cargar los productos. Si caja rechazó el pedido, revisá el borrador antes de intentar otra vez.

### Revisar, confirmar e imprimir

En **Revisá el pedido**, verificá la mesa y corregí cantidades o notas. Si falta algo, tocá **Agregar más productos**. Si hay consumos anteriores, podés desplegar **Ya confirmado** para verlos. No se vuelven a cargar.

1. Con impresora, **Confirmar e imprimir** registra el pedido y solicita la impresión de **Solo lo nuevo** (`ADDED`) por defecto. Ejemplo de cuatro toques: **mesa → producto → Ver pedido → Confirmar e imprimir**.
2. Si necesitás otra opción, usá **Cambiar** antes de confirmar. **Comanda completa** (`FULL`) incluye los consumos anteriores en el papel. **Sin imprimir** (`NONE`) no solicita papel. Cambiar la opción nunca envía el pedido.
3. Si no hay impresora o seleccionaste **Sin imprimir**, tocá **Confirmar sin imprimir**. Conectar una impresora más tarde no imprime esa tanda automáticamente.
4. Esperá la confirmación de caja. Después elegí **Volver a mesas** o seguir en la misma mesa. Para pedir una copia abrí **Ya confirmado** en la carta y usá la acción de impresión disponible. Si hay duda de si salió papel, consultá cocina antes de pedir otra copia.

### Sesión y problemas de conexión

Si bloqueás el celular o cambiás de Wi-Fi a datos móviles, **no te desvincules ni escanees otro QR**. Volvé a la misma pestaña o abrí [Comandas](https://pedidos.deltanubeweb.com/waiter) en el mismo navegador y perfil. La página vuelve a comprobar el turno automáticamente. Si aparece **Recuperando tu sesión**, no tenés que ingresar el PIN. Si no vuelven tus mesas, tocá **Reintentar conexión** o, desde el menú de tu nombre, **Actualizar conexión**.

Sin señal podés conservar el borrador, pero para confirmar necesitás conexión con caja. Al recuperar la sesión no se repiten entregas ni impresiones. Sólo se inicia un primer envío si lo autorizaste expresamente en la nueva versión. Un cierre de caja, una revocación o la pérdida de **todas** las credenciales del navegador sí requieren una nueva vinculación.

**Al vincularte**, usá el navegador habitual del teléfono, fuera de una ventana privada o del visor temporal de otra aplicación. Guardá [Comandas](https://pedidos.deltanubeweb.com/waiter) en favoritos, sin el QR. En el menú de tu nombre, **Recuperación del turno configurada** indica que ese navegador guardó un respaldo del acceso. Si aparece **Verificando acceso**, dejá que reintente o tocá **Reintentar conexión**. No hace falta reenviar el PIN.

**Si cerraste el navegador**, abrí ese favorito en el mismo navegador y perfil. Por ejemplo, si ingresaste con Chrome, no cambies a otro navegador ni al ícono de la app a mitad de turno: pueden tener datos separados. Si caja da de baja el acceso mientras no hay señal, el teléfono lo sabrá cuando vuelva a comunicarse. La carta guardada no permite confirmar pedidos sin autorización de caja.

**Si vuelve a pedir QR durante el mismo turno**, antes de generar otro, revisá en caja **Configuración → Modo Mozo → Accesos activos**. «Sin señal reciente o app en segundo plano» no significa que el acceso esté revocado. No lo revoques para reparar un corte. Abrí el favorito en el mismo perfil con señal. Si no recupera el acceso, anotá la hora, el mensaje exacto y la referencia si aparece. No compartas el PIN ni una foto del QR.

Si la confirmación queda **Por confirmar**, usá **Ver estado** para consultar la misma tanda. No vuelvas a cargar los productos ni crees otra tanda: si caja aún no recibió la solicitud, **Volver a intentar** reutiliza el mismo envío. Si está **Esperando aprobación de caja**, caja debe resolverlo desde **Salón → Mozos**. Ante error de impresión luego de confirmar, la tanda puede estar ya registrada: verificá el papel y recuperá sólo la impresión.

En escritorios anteriores que no ofrecen el flujo nuevo de mesas y revisión, Comandas conserva el modo de mesa única y los controles disponibles en esa versión. Las secciones y estados pueden variar según la versión de caja; la confirmación final siempre depende de caja.

## Preparar una caja

1. **Cuenta de negocio:** con los servicios actualizados y conectados, al activar la caja o volver a validar una licencia V2 vigente el equipo recibe acceso automáticamente. No hace falta registrar una tienda, cargar WhatsApp ni copiar claves. Los pasos técnicos siguientes son para soporte o instalaciones manuales.
2. El servicio de pedidos necesita su origen HTTPS público. Para el despliegue multi-comercio se usa el host de pedidos, no el subdominio de la carta de un cliente. Para una configuración manual del servicio se usa `WAITER_PUBLIC_BASE_URL`. El token de recepción debe estar asignado a esta instalación (`receiveInstallationId`).
   Las instalaciones anteriores pueden conservar su conector de pedidos web: aprovisionamiento del comercio o `GASTRONOMY_WEB_ORDERS_URL`, `GASTRONOMY_WEB_ORDERS_STORE_ID` y `GASTRONOMY_WEB_ORDERS_TOKEN` en el proceso de caja. No poner estas credenciales en la página, el QR ni el teléfono. No hace falta publicar la carta para enviar una comanda. El POS no recibe conexiones entrantes ni requiere abrir puertos en el router.
   Si el conector privado y el acceso móvil tienen orígenes distintos (por ejemplo, el piloto local), configurar además `GASTRONOMY_WAITER_PUBLIC_URL` con el origen HTTPS accesible desde el teléfono. Sólo modifica el destino del QR; las credenciales de caja continúan enviándose al conector. No se acepta un destino enviado por una respuesta remota. Una URL `127.0.0.1` en el QR nunca llega a la PC desde un teléfono.
3. **Opcional, sólo para imprimir:** instalar el comandero en el sistema operativo de la caja. En **Configuración → Impresión → Comanda de cocina**, seleccionar **Impresión directa**, elegir el dispositivo por nombre, hacer una **prueba física** y guardar. Revisar ancho, copias y qué impresora entrega el papel. La cuenta del cliente se configura aparte.
4. Activar Salón, crear un usuario activo **Mozo** con PIN propio, abrir un turno y, desde **Configuración → Modo Mozo**, elegir a la persona y generar su QR. Para revocar, usar **Accesos activos → Revocar**.

## Servicio durante el turno

- El mozo escanea el QR en la caja e ingresa su PIN en el navegador del teléfono. Puede cambiar de Wi-Fi a datos móviles. **El QR de vinculación es de un uso y vence a los dos minutos; una vez vinculado, el acceso dura hasta cerrar esa caja**, sin cortes a los quince minutos ni a las ocho horas. Caja puede revocarlo antes. En el mismo navegador (no privado y sin borrar los datos del sitio), el mozo puede cerrar la pestaña y volver a abrir la página de Comandas sin otro QR ni PIN. Un corte temporal no desvincula el teléfono: al volver la conexión se reintenta y también se puede tocar **Reintentar conexión**. El registro del pedido requiere turno vigente y conexión tanto del teléfono como de la caja al servicio. Abrir una caja nueva no reactiva accesos ni QR del turno anterior.
- Al tocar **Vincular** aparece **Verificando tu PIN con caja…**; no hace falta volver a tocar. Cuando caja acepta el PIN, la pantalla avisa que está cargando las mesas. Si la conexión se corta durante la vinculación, usá la opción de consultar/reintentar que muestre esa pantalla; no vuelvas a enviar el PIN si indica que está verificando. Si el PIN fue rechazado o el QR venció, pedí otro QR en caja.
- Al desbloquear el teléfono, volver desde otra aplicación o abrir de nuevo el enlace original en el mismo navegador, Comandas comprueba el acceso con caja sin volver a pedir el PIN. Un QR nuevo es una invitación distinta y sí pide el PIN de la persona elegida en caja.
- Si saliste por accidente, abrí [Comandas](https://pedidos.deltanubeweb.com/waiter) en el mismo navegador y perfil. Guardá **ese enlace sin QR** en favoritos. No borres los datos del sitio ni uses una ventana privada. Si el navegador perdió todas las credenciales, se necesita otra vinculación. No compartas el QR ni el PIN.
- **Mozo y Cajero son accesos independientes**, incluso si se abren en el mismo navegador. Si aparece «Estamos verificando tu acceso», esperá la reconexión; el teléfono no confirma ni reimprime mientras verifica. Si habías enviado una tanda, consultá el estado sin repetir el pedido. Si se pide una vinculación nueva, informá a soporte la hora, el texto y la referencia que aparezca, sin enviar el PIN ni el QR.
- La búsqueda por número es exacta: 2 no selecciona 20; si no existe, se avisa sin cambiar la mesa actual. **Mis mesas** muestra pedidos abiertos asignados a ese mozo; la lista restante sólo incluye mesas habilitadas.
- **Continuar con impresión** permite elegir el alcance antes de confirmar. **Cancelar** vuelve al borrador sin enviar nada. Si tu versión de caja todavía muestra el flujo anterior, pueden aparecer los controles antiguos.
- Desde el detalle, **Imprimir comanda** o **Reimprimir comanda** permite imprimir sin agregar productos de nuevo. Para una copia se puede elegir entre el pedido completo y la última tanda móvil disponible. Ante una impresión fallida, verificar el trabajo en caja antes de intentar otra copia.
- El buscador está por encima de las categorías y la lista de productos. Al sumar un producto, su tarjeta muestra cuántas unidades hay en el pedido pendiente y un aviso de tres segundos confirma qué se agregó. Ese aviso no indica que la tanda ya se haya enviado a cocina.
- **Mitad y mitad:** activá **Habilitar mitad y mitad** en **Configuración → General** y asigná al menos dos variedades distintas de una misma categoría a un grupo de mitades en **Catálogo**. Deben estar disponibles en la carta de Salón. El grupo puede ser de pizzas, arepas u otros productos que el comercio ofrezca en mitades. Si la función está desactivada o no hay otra variedad compatible, no aparece el botón.
- Para armar una combinación, tocá **Mitad y mitad** en la primera variedad. Buscá o elegí la segunda; la búsqueda no distingue tildes ni mayúsculas y no ofrece volver a elegir la primera. Si hay una sola coincidencia, se marca automáticamente. En todos los casos, tocá **Agregar al pedido** para sumar la combinación a **Por confirmar**. **Cancelar** no agrega nada. Podés añadir una observación con **Nota** en la carta o al revisar el pedido; cada combinación u observación distinta queda en una línea separada.
- Los combos que requieren selección y los modificadores estructurados se cargan desde el escritorio. El mozo no puede cobrar ni cambiar precios desde el teléfono. La caja valida el pedido con sus datos locales. Un pedido existente sólo admite agregados del mozo asignado y mientras corresponda a la misma mesa/pedido.
- **Sin comandero:** la tanda aceptada se registra en su mesa, sin crear trabajos de impresión. No hace falta reenviarla. Configurar una impresora después no imprime automáticamente las tandas anteriores.
- **Con comandero:** platos y bebidas del alcance elegido salen juntos por el comandero de cocina. La cuenta del cliente no se imprime con la comanda. Una caja que todavía no anuncia el nuevo flujo conserva la pantalla anterior y su comportamiento de envío.
- Tras perder conexión no volver a cargar el pedido. Conservar el borrador y consultar el estado de la misma tanda. Si la caja no la recibió, reintentar esa tanda, no una nueva. Si fue aceptada pero falló el comandero, comprobar el papel y recuperar **la impresión** desde el pedido en la caja.
- Si la PC se corta justo después de entregar el trabajo al sistema operativo, no se puede saber con certeza si salió papel. No se reimprime automáticamente al reiniciar. Consultar en cocina antes del reintento manual. Una respuesta exitosa del controlador tampoco confirma papel disponible.

## Cortes de Internet y tandas demoradas

El circuito de teléfonos requiere Internet en la caja y en el móvil. **La caja sigue pudiendo operar localmente** (cargar pedidos, cobrar y usar la impresora local), sin esperar al servicio de mozos, siempre que su licencia local permita operar. Una impresora de red necesita que su red local funcione; eso es independiente de la salida a Internet.

- El móvil guarda la hora del **primer** toque en Enviar junto con el identificador y las líneas. Estima esa hora desde el reloj de caja recibido al consultar el estado y el tiempo transcurrido local; no usa directamente la fecha absoluta del teléfono, que puede estar adelantada. Sin referencia válida se exige revisión. Los reintentos no renuevan esa hora ni inventan otra tanda.
- Si la tanda llega **más de 60 segundos** después, se guarda en SQLite como `PENDING_REVIEW`. Una hora ausente, inválida o futura también exige revisión. **No se crea ni modifica el pedido, no se descuenta stock y no se genera una comanda** en esa recepción.
- En **Salón → Mozos**, un cajero, encargado o administrador con permiso de crear pedidos revisa mesa, mozo, horarios y artículos. Debe consultar si ya se resolvió manualmente antes de **Aprobar pedido** o **Descartar pedido**. Los pedidos aceptados aparecen en su mesa; esta pestaña reúne los que requieren aprobación. Ya no se revisan desde Pedidos.
- El teléfono muestra **Esperando aprobación de caja** cuando hace falta esa revisión. **Ver estado** consulta el pedido sin reenviarlo. Si caja confirma que no llegó, se ofrece **Volver a intentar**; conserva internamente el mismo envío, sin pedir al mozo copiar códigos ni volver a agregar productos.
- La confirmación es local: no depende de recuperar Internet. Revalida turno original abierto, mesa, mozo activo, productos y stock. Sólo encola impresión si en ese momento hay un comandero configurado en modo directo. Si la mesa o el turno cambiaron, la operación se rechaza y la tanda permanece para revisión; no se aplica a un pedido diferente.
- Confirmar dos veces, consultar estado o reenviar una tanda ya recibida no genera otro pedido ni otra comanda. Un recibo de aceptación anterior prevalece sobre la antigüedad: perder la respuesta no transforma una venta ya aceptada en otra pendiente.
- Los pendientes sobreviven al reinicio de la PC. Los accesos nuevos también se conservan si sigue abierta la misma caja; las sesiones temporales antiguas se revocan al iniciar. El servicio intermediario actualizado también conserva las vinculaciones al reiniciar si mantiene su base de datos. Al pasar por primera vez desde una versión que sólo guardaba sesiones en memoria puede hacer falta vincular una vez más. Restaurar un backup en caja requiere un QR nuevo. Tras vincularse, el mismo mozo puede consultar el estado guardado. No se reenvían tandas de otro turno. El teléfono conserva los pendientes por comercio, caja y mozo.
- Si una tanda de un turno anterior nunca llegó a caja, el móvil permite cerrar únicamente su seguimiento local tras consultar estado con éxito (`NOT_FOUND`) y confirmar que se verificó con caja. No cancela pedidos recibidos ni borra el borrador del turno actual; un error de red nunca habilita esa acción.
- Cuando se corta Internet antes de que la caja reciba la solicitud, no se promete entrega automática: se conserva el envío incierto en el teléfono y se consulta su estado al recuperar conexión. Si el servicio temporal perdió la solicitud, se reintenta manualmente el mismo identificador y hora original. Vencido el acceso, primero hay que renovar el QR.

### Validación de cortes

Probar con una tanda ficticia y una sola impresora: recepción inmediata; pérdida de respuesta después de aceptar; tanda con más de 60 s; confirmación repetida; rechazo y reintento; cambio de turno; carga local mientras falla el transporte. En el caso demorado debe haber **cero cambios de pedido/comanda antes de confirmar**, y, después, un solo trabajo si hay comandero configurado o ninguno si no lo hay. Las pruebas automáticas simulan el controlador; la salida física de papel se valida aparte.

## Alcance y límites

**El QR prueba acceso al QR en ese momento, no ubicación continua.** Una sesión vinculada podría usarse desde fuera mientras esa caja siga abierta: revocar el dispositivo cuando el mozo se retire y cerrar la caja al terminar. No enviar fotos del QR por mensajería. El cierre revoca las sesiones y los QR pendientes en la misma transacción; cada operación vuelve a validar la caja local. Si no hay Internet, el intermediario puede tardar en mostrar la revocación, pero no puede aplicar pedidos a la caja cerrada.

Actualizar juntos escritorio y servicio para esta política: el escritorio informa la caja abierta con `X-POS-Cash-Session` y mantiene el conector activo durante el turno. Un escritorio anterior no informa el cierre al intermediario; la validación local sigue siendo obligatoria. El intermediario conserva en SQLite el hash del token, la caja y la vigencia, no el token de acceso en texto claro. La caja sigue validando las operaciones.

**No hay entrega a cocina sin Internet.** Se pueden preparar pedidos sin conexión; si la caja o el servicio están desconectados no se confirma el pedido. No borrar datos del navegador mientras haya tandas inciertas. La cola de solicitudes del servicio intermediario sigue siendo efímera; no es el registro de ventas: la recepción e impresión se registran en SQLite en la caja. Usar una sola instancia del intermediario para este circuito (sin balanceo entre memorias independientes).

## Prueba de aceptación en el local

Con dos teléfonos, uno en datos y otro en Wi-Fi: vincular; comprobar PIN incorrecto y QR reutilizado; enviar dos tandas a la misma mesa; cortar conexión después de tocar Enviar, recuperar y verificar un solo pedido y una comanda por tanda. Desconectar la impresora, revisar el aviso y recuperar desde caja. Probar revocación, cierre de caja y renovación antes de habilitarlo en servicio.

## Alta automática — operación y despliegue

La autoridad entrega un ticket de cinco minutos al equipo aprobado que demuestra posesión de su clave al activar o validar su licencia V2 vigente. El escritorio lo canjea en segundo plano por un acceso privado **sólo para mozos**. Los equipos que ya usan un conector válido lo conservan. Los códigos legacy V1 sin identidad de dispositivo no reciben credenciales nuevas: requieren vincular la caja por el flujo V2 existente.

- **Un servicio, no un despliegue por negocio.** Pedidos guarda el vínculo licencia–instalación y el hash del token. Repetir el alta no duplica el comercio, no crea carta ni habilita pedidos web. Si el negocio agrega una carta después, conserva su identidad. Otra instalación en conflicto no desplaza automáticamente a la caja anterior.
- **Internet y vigencia.** La caja conserva la credencial cifrada con el almacenamiento seguro del sistema; revalida como máximo una vez cada 12 horas tras una validación correcta. Ante un error transitorio, vuelve a intentarlo en las siguientes validaciones, sin bloquear la caja. Sin renovación el acceso automático caduca a las 48 horas. La caja deja de usarlo cuando su licencia deja de estar activa.
- **Configuración única del operador.** Actualizar primero Pedidos (base persistente con backup) y configurar su origen público HTTPS en `WAITER_PUBLIC_BASE_URL`. Licencias y Pedidos deben compartir un secreto exclusivo de servidor de al menos 32 bytes en `WAITER_PROVISION_SECRET_FILE`; nunca distribuirlo a las cajas. Como compatibilidad, ambos pueden usar su secreto de aprovisionamiento web existente. El secreto separado no habilita tiendas web.
- **Proxy y escritorio.** En el host de pedidos permitir la ruta exacta `POST /v1/waiter-connections` además del relay; no abrir rutas de administración. Luego actualizar Licencias y el escritorio. Para un entorno distinto, fijar `GASTRONOMY_WAITER_PROVISION_URL` al origen de Pedidos en la distribución (por defecto `https://pedidos.deltanubeweb.com`). No hace falta configurar cada cuenta.
- **Comprobación.** En una caja de prueba sin carta ni impresora, activar una cuenta, abrir caja y emitir un QR. Repetir con una cuenta ya activa mediante validación de licencia sin volver a ingresar credenciales. Confirmar que la tienda sigue sin publicar. Ante falta de acceso, comprobar versión, secreto compartido, proxy y HTTPS antes de tocar la cuenta.

## Modo Mozo para teléfonos · publicado el 24 de diciembre de 2026

- Desde las 20:47:16 ART, [Comandas](https://pedidos.deltanubeweb.com/waiter) sirve `mozo-directo-131c841a9e45-20261224-r1`. Quien ya tiene la página abierta puede recargarla en el mismo navegador, con conexión y **entre pedidos**, una vez resuelto cualquier envío pendiente. No hace falta desvincular el teléfono ni actualizar el instalador. El simulador de práctica es local.
- **Próxima publicación:** Caddy prioriza una página estática para GET y HEAD de `/waiter` y `/waiter/`. Cambiar la imagen de personal por sí sola no la reemplaza. Actualizar juntos HTML y CSP o retirar el bloque cuando la nueva imagen incorpore esta interfaz y la recuperación del turno. Comprobar las dos rutas y que Cajero y la API sigan sin cambios.
- **Reversión de esta interfaz:** la carpeta privada `operations/mozo-directo-131c841a9e45-20261224-r1` conserva el comprobante, las configuraciones y el procedimiento con guardas para volver a `mozo-responsive-87a56c484c02-20261224-r1`. No restaurar datos ni reiniciar el servicio de personal. Si hubo cambios de terceros no sobrescribir la configuración actual.

## Recuperación del navegador · publicada el 22 de diciembre de 2026

- Desde las 14:27:36 ART el servidor de personal usa `mozo-respaldo-772fece86148-20261222-r1`. Se retiró la página estática del 20/12. **No requiere actualizar el instalador.** La recarga de una pestaña vieja no crea el respaldo: se ofrece al completar la próxima vinculación normal. No desvincular a nadie para activarlo.
- **Operación vigente**: proyecto `gastronomy_staff_recovery`, servicio `orders`, destino privado `gastronomy-waiter-recovery-api:8098`. Se mantiene el volumen original. El trabajador anterior quedó detenido tras verificar que no recibía solicitudes. El directorio privado de operaciones de la publicación guarda el comprobante, el respaldo y las configuraciones del proxy.
- El servicio sigue exigiendo la sesión original. La respuesta de vinculación de Mozo ofrece un comprobante cifrado y una clave de firma que el navegador importa como no exportable en IndexedDB. En SQLite sólo se agrega una clave de apertura por sesión, no el comprobante ni el token. El marcador del navegador, por sí solo, no autoriza nada. No registrar cuerpos de vinculación ni de recuperación.
- Si faltan pestaña y cookie, se solicita un desafío de un uso válido 30 segundos. El servicio comprueba la firma y la sesión vigente, y repone la misma cookie HttpOnly. Antes de mostrar las mesas, caja vuelve a validar al mozo y al turno. No se repite una escritura. Cerrar caja o revocar anula también el respaldo. El acceso de Cajero queda separado.
- Si no se puede usar IndexedDB, siguen disponibles la pestaña y la cookie. Cambiar de navegador, borrar todos los datos o cerrar una ventana privada puede dejar al teléfono sin ninguna prueba de identidad. En ese caso, volver al perfil original o vincularse en caja. No compartir el PIN ni el QR.
- Para revertir, restaurar la versión anterior del servicio y la página sin restaurar la base. La columna adicional es nullable y compatible con el lector anterior. Aplican las mismas precauciones de conmutación del apartado siguiente.

## Histórico: continuidad por turno · 20 de diciembre de 2026

Desde las 12:18 ART, el servidor de personal y Cajero usan `mozo-turno-ee14224397d8-20261220-r1`. A las 12:34 ART se actualizó sólo la página de Mozo a `mozo-continuidad-f87df023b984-20261220-r1`. Si quedó una pestaña anterior, guardá los cambios y recargala **entre pedidos**, en el mismo navegador y con conexión. No es necesario reinstalar la caja.

- Una consulta sin credencial no basta para considerar que terminó el turno. Comandas vuelve a comprobar el acceso y no reenvía pedidos. Si el teléfono sigue indicando que está sin red pero la caja ya respondió correctamente, se restablecen los controles de confirmación. Una segunda pestaña puede reconstruir los datos de la misma sesión sin cerrar la anterior. Otro mozo o turno no hereda el acceso.
- Si aparece el aviso de **almacenamiento bloqueado**, la cookie puede permitir ver las mesas pero no se debe cerrar la pestaña con un borrador sin guardar. Habilitá el almacenamiento para el sitio y comprobá en caja los pedidos pendientes. No se confirma una tanda que no puede quedar registrada localmente.
- **Próxima publicación**: Caddy da prioridad al bloque `mozo-continuidad-f87df023b984-20261220-r1` para GET/HEAD de `/waiter` y `/waiter/` desde su volumen. Cambiar la imagen de personal por sí solo no cambia esa página. Actualizar juntos HTML y CSP o retirar el bloque cuando la imagen incluya todos los cambios. Validar el proxy, conservar el archivo montado y comparar ambas URL públicas contra el compilado. La configuración previa y el comprobante están en la carpeta privada de operaciones de la publicación de las 12:34.

- La sesión del mozo usa `waiter_session` y la del cajero `cashier_session`, ambas HttpOnly. El modo elige la credencial; el POS sigue verificando permisos, persona y turno. El servidor guarda el modo y la huella de la invitación, no el PIN ni el QR. La huella permite reconocer el enlace original si falta el almacenamiento de JavaScript, pero nunca reemplaza la credencial.
- Los errores HTTP ambiguos, incluso repetidos, no equivalen a una revocación. Se reintentan lecturas, no el PIN, la confirmación ni la impresión. La caja puede cerrar el turno, revocar o denegar el acceso. Una desvinculación fallida ya no elimina el vínculo en el intermediario. El registro de fin de sesión incluye hora, motivo, modo y referencia aleatoria, sin identificar a la persona; la referencia puede mostrarse durante 15 minutos.
- **Operación anterior**: proyecto `gastronomy_staff_shift`, servicio `orders`, destino privado `gastronomy-waiter-shift-api:8098`. El volumen persistente original se conserva como externo. La tienda va por otro servicio. Las dos instancias no pueden alternarse: la cola y los recibos son de proceso. Revisar la configuración activa, esperar que no haya sesiones ni solicitudes en curso, validar la imagen y la configuración del proxy y conmutar sólo el tráfico de personal. Conservar la base actual, nunca restaurar una instantánea para deshacer un cambio de aplicación. La carpeta privada de operaciones de la publicación contiene el comprobante, ambas configuraciones y la verificación de la copia.

## Histórico: publicación de la reconexión móvil · 19 de diciembre de 2026

Desde las 02:11 ART, [Modo Mozo](https://pedidos.deltanubeweb.com/waiter) sirve la corrección de reconexión sobre la navegación de `f35d7e2`. No se forzó la recarga de los teléfonos. Para actualizar un teléfono ya vinculado, entre pedidos, guardá las observaciones abiertas y recargá la misma pestaña con conexión. Si ya confirmaste un pedido, consultá **Ver estado** en lugar de cargarlo de nuevo.

**Excepción retirada el 20/12:** para no reiniciar la cola de personal durante el turno, Caddy sirvió los GET y HEAD de `/waiter` y `/waiter/` desde su volumen persistente. El bloque `mozo-reconexion-1b33cce07589-20261219-r1` tenía prioridad sobre la imagen `cajero-fcbec97-20261217-r1`.

**Verificación y reversión:** ambas URL públicas coincidieron con el compilado (SHA-256 `1b33cce0758922443e5343b9d808af7899c61e4deb22906aefea5375bbe40656`). Pasaron 36 pruebas de sesión en Chromium y WebKit con el HTML y la política de seguridad publicados y un servicio simulado. Los 18 sondeos HTTPS durante el cambio respondieron 200 y no hubo reinicios. Había cero sesiones persistidas antes y después; no se comprobó un teléfono en uso. En la carpeta privada de operaciones de esa publicación quedaron el comprobante, la configuración y la página anteriores. Para revertir, verificar primero que sigue activa esa misma configuración y que no se pisan cambios posteriores. No restaurar la base de datos.

## Publicación del servicio de personal · 4 de noviembre de 2026

Se instaló en el VPS el runtime de pedidos con una sola instancia, sin publicar puertos del contenedor ni habilitar altas/carta/administración a través del nuevo host. Caddy conserva el Host original. El dominio previsto es **pedidos.deltanubeweb.com**: sólo se enrutan `/waiter`, `/waiter/` y `/v1/waiter/*`. El servicio de licencias no se actualizó ni se configuró un comercio piloto. El alta automática de tiendas es una operación distinta.

- **Versión del servicio:** `waiter-20261104T220000Z-r2`. Directorio actual: `/home/deploy/gastronomy-web-sites/current`. Runtime: Compose base + `docker/web-sites/waiter-edge.override.yml`; red interna dedicada y volumen de datos persistente.
- **Verificado:** contenedor saludable; página de PIN 200 desde el proxy; cola sin credenciales 401; redirección HTTP 308 con el Host correcto. El POS, staging y health de licencias conservaron 302/302/200, respectivamente.
- **Pendiente al publicar:** el DNS público todavía respondía NXDOMAIN para `pedidos`. Crear sólo el registro A `pedidos → 145.223.121.144`. Luego comprobar HTTPS **sin** omitir la validación del certificado: `curl -fsS -o /dev/null -w '%{http_code}' https://pedidos.deltanubeweb.com/waiter` (esperado 200). No confundir el 308 o la prueba de red interna con TLS público validado.
- **Caja:** no se vinculó instalación alguna para esta prueba. Se probará primero con la computadora de desarrollo, sólo cuando el usuario diga «listo»; la instalación del local queda para después. Verificar conector asignado antes de emitir el QR. No copiar token/PIN en chats ni registros.

- **Respaldo y reversión:** recibo y configuraciones de referencia en `/home/deploy/gastronomy-web-sites/operations/edge-20261104T220246Z/`. Para retirar la publicación, quitar sólo el bloque de este host del Caddyfile vigente, validar y recargar; retirar sólo la conexión/declaración de la red dedicada si ya no se usa. No sobrescribir cambios posteriores de terceros con una copia antigua, ni eliminar el volumen de pedidos.

### Prueba posterior en Hostinger Business · 4 de noviembre de 2026

Se eligió probar el hosting administrado **sin modificar el VPS ni ejecutar el cambio de DNS sugerido arriba**. El sitio nuevo es `https://mediumaquamarine-walrus-783168.hostingersite.com`. Es una demo aislada: `/waiter` usa la pantalla y el relay reales pero no autoriza terminales, no emite invitaciones y no se vincula a una caja. No ingresar datos reales.

| Comprobación remota | Evidencia |
| --- | --- |
| Inicio HTTPS, Node v22.23.4, SQLite | hPanel: Express, app.js; primer ZIP completado 19:50:48 hora argentina. |
| Reinicio manual desde hPanel | En `/probe`, mismo marcador aleatorio y fecha; el identificador de proceso cambió de `321ce653…` a `eb4ae500…`. |
| Nuevo ZIP, sin incluir la base | Despliegue completado 19:52:31; `/probe` devolvió `release: r2` y proceso `1abe861f…`, conservando el mismo marcador `hosting-probe-b6ca9d8b-7e24-4da3-94ea-331b93ef59cf` y alta `2026-11-04T22:50:58.140Z`. SQLite quedó en una carpeta específica del ensayo en el home, fuera del directorio que se reemplaza al desplegar. |

Esto prueba persistencia frente a esos dos eventos; **no prueba un restore, recuperación del proveedor ni continuidad de licencias**. No se probaron PIN/pedidos reales o impresión. Siguientes pasos independientes: (1) habilitar una sola caja de laboratorio y probar dos tandas con pérdida de conexión; (2) si se decide migrar licencias, validar en una app separada con claves ficticias, verificar backups/restauración y compatibilidad de los clientes instalados antes de cualquier cambio de autoridad.
