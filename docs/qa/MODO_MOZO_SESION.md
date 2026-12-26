# Modo Mozo: continuidad del turno

## Doble toque en revisión · 26/12/2026

La protección se arma al levantar el dedo y cuenta 800 ms a partir del siguiente cuadro. Descarta sólo el siguiente toque cercano, no el mouse ni el teclado. Se conservan los casos rápidos de 320 y 390 px con y sin impresión y se agregaron dos casos de 335 ms que comprueban que el botón de confirmar realmente queda en la coordenada anterior. Con la página previa ambos enviaron sin confirmación intencional; ahora se exige cero envíos y uno solo tras confirmar.

Prueba de carga: `pnpm exec playwright test --config playwright.waiter.config.ts waiter-redesign.spec.ts --grep "doble toque en revisión no confirma" --fully-parallel --workers=8 --repeat-each=5`. **150/150**, 30 por navegador. Además pasaron **160/160** de revisión, mesas, cobro y PWA, y **115/115** de revisión, mitades por QR y PWA con el código aislado para publicación. Son corridas superpuestas, no casos únicos sumables. Se aisló el puerto local 10080 que Edge rechaza y se simuló el ícono público solicitado por Firefox. Sin pruebas en teléfonos físicos.

## Cuarta ronda: interrupciones combinadas · 26/12/2026 · laboratorio previo a la corrección del doble toque

Los cinco problemas se reproducen con perfiles aislados y datos de prueba. El criterio para recuperar el turno es volver a operar con la misma identificación de caja, sin repetir el PIN, la vinculación ni una tanda. Se sigue exigiendo que la caja confirme el acceso; un cierre o una baja no se revierten.

| Interrupción | Comprobación |
| --- | --- |
| El teléfono no pudo guardar el respaldo al recibir la aprobación | Liberar IndexedDB, volver con la cookie y comprobar el registro local. Después quitar la cookie y exigir una recuperación efectiva del mismo dispositivo. |
| El navegador eliminó sólo la base local | No declarar el respaldo configurado por el marcador viejo. Reponerlo con el acceso vigente y comprobarlo al reabrir sin cookie. Probar también con la pestaña abierta y la primera reparación interrumpida. |
| Se perdió la cookie que acababa de entregar la recuperación | Tras reiniciar el servicio, descartar la primera cookie recuperada. Repetir la prueba de acceso sin recargar ni mostrar el PIN, tanto en la dirección limpia como desde el historial con y sin marca. |
| El QR del historial se abrió sin cookies ni marcadores y el almacenamiento permaneció bloqueado 12 s | Vigilar incluso apariciones breves del PIN. Al liberarse el almacenamiento, recuperar en el mismo documento. Un QR realmente nuevo todavía debe permitir el primer ingreso. |
| La caja aceptó el PIN pero la respuesta no llegó al servicio antes de un reinicio | Interrumpir la entrega y reiniciar por separado la caja Electron o el servicio SQLite. Retomar la misma alta, no generar otra. Verificar también las tandas ya impresas o pendientes durante un reinicio. |

**Límites comprobables.** La reparación de un respaldo sólo corresponde a la vinculación vigente. Una respuesta antigua no debe reemplazar el respaldo de otra persona. Se conserva el vencimiento original de 120 s para entregar el alta; no es un límite de inactividad. Si reinicia el servicio, sólo pide a la caja una respuesta ya procesada. Si reinicia la caja, el servicio puede reenviar la misma solicitud. No se garantiza recuperar una aprobación todavía no entregada si ambos perdieron simultáneamente su estado en memoria. No se almacenan el PIN, el QR, el token de sesión ni la clave de entrega del navegador en la tabla de altas pendientes.

**Repetición.** Usar los comandos de la tercera ronda. La configuración incluye `waiter-backup-repair`, `waiter-live-repair`, `waiter-pos-restart` y `waiter-interrupted-network`. Este último agrega cruces entre pestañas y falsos avisos de conectividad: durante 35 s el portal WiFi devuelve HTML o JSON ajeno al servicio con HTTP 200. Las pruebas de cierre y de baja se mantienen.

**Resultados locales de la cuarta ronda:**

- Se cotejaron los nombres y proyectos de los 30 archivos: los **765 anteriores** más **135 nuevos**, sin omisiones, 180 por entorno (Chrome, Edge, Chromium, Firefox y WebKit). La primera ejecución se dividió en 890 casos (888 aprobados) y 10 de reparación con la pestaña abierta (10 aprobados). **898/900 al primer intento; las 135 combinaciones nuevas pasaron.** Las dos excepciones de doble toque aprobaron al repetirlas en serie; no se consideran resueltas bajo carga.
- **15/15 cortes largos**: secuencias de cinco cortes con uno de al menos 65 s y pérdida de la respuesta de ingreso durante 124 s con y sin cookie. **15/15 comprobaciones de navegación sin red** en repetición separada. **13/13 escenarios de reloj** simulados en caja.
- **Salón mixto**: diez perfiles en una sola caja, dos por navegador. Los diez conservaron el identificador después del corte conjunto y al reiniciar el servicio, cerrar todas las pestañas y eliminar cinco cookies. Una baja dejó a los nueve restantes activos. Se registraron sólo las diez altas originales y ningún envío ni impresión. La recuperación conjunta demoró 1,51 s y la reapertura tras reinicio 4,05 s en este laboratorio; no son tiempos garantizados en el salón.
- Servicio **129/129**, escritorio **30/30**, base de datos de mozos **17/17** con el runtime de Electron, tipos y compilación **11/11** cada uno. Se comprobó que una caja anterior puede completar un ingreso sin cambiar de protocolo. Para todas las correcciones se requiere actualizar tanto la caja como el servicio, incluida la web. Falta validación en Android y iPhone físicos.

**Hallazgo separado, pendiente antes de publicar:** en WebKit a 390 px con y sin impresión, el segundo toque sobre el lugar que ocupaba Revisar disparó un envío simulado, no un cierre de sesión. Entre las llamadas de toque de Playwright transcurrieron aproximadamente 297 y 313 ms, frente a los 250 ms de protección de la interfaz. La traza del controlador no mide exactamente el intervalo entre eventos en el teléfono. Al repetir `waiter-redesign.spec.ts --grep "doble toque en revisión no confirma"` en los cinco entornos, con un solo trabajador pasaron 20/20; con `--fully-parallel --workers=8 --repeat-each=3` fallaron 6/60 (2 Edge, 1 Firefox, 3 WebKit). No se cambió la confirmación de pedidos ni se flexibilizó la prueba.

## Tercera ronda: seis casos combinados · 26/12/2026 · laboratorio, sin publicar

Se usan perfiles descartables, datos sintéticos, servidor local y caja Electron. Las pruebas de navegación usan un conector local con sesión de laboratorio. Ninguna prueba cambia el reloj de Windows. Los resultados no identifican por sí solos la causa de un incidente real en el salón.

| Caso de regresión | Comportamiento exigido |
| --- | --- |
| 1. Se pierde el marcador, una cookie lo reconstruye y después también se pierde la cookie | Al reabrir el QR original, usar el comprobante del mismo dispositivo y confirmar la invitación, comercio, terminal y turno. No iniciar otro registro ni aceptar una invitación distinta. |
| 2. Sin cookie ni marcas locales, IndexedDB tarda en quedar disponible | Al reabrir el QR esperar el aviso de reintento antes de liberar el almacenamiento. Recuperar la misma sesión sin completar el PIN ni navegar de nuevo. Si el navegador bloquea siempre el almacenamiento, seguir permitiendo el primer ingreso con un QR válido. |
| 3. Reapertura sin Internet desde historial o favorito | Con la pantalla pública preparada, probar ruta limpia, barra final, fragmento, QR original y tres variantes con parámetros. Exigir documento completo, sin URL de invitación ni llamadas de API en caché. Al volver Internet, recuperar el mismo mozo sin otra alta. |
| 4. Se interrumpe el alta y al reabrir está bloqueado el respaldo | Volver a leer la entrega pendiente en reintentos automáticos y manuales. Probar tanto el QR como la dirección limpia. No repetir el PIN, generar otro registro, enviar pedidos ni imprimir. |
| 5. Vence el plazo de entrega después de perder el cuerpo de la respuesta | Con la cookie ya instalada, verificar por separado la invitación y recuperar el acceso; sin cookie ni comprobante definitivo, no autorizar. El plazo de 120 s no se prolonga. Casos con reloj virtual y variantes de 124 s reales sin simular el vencimiento del servidor. |
| 6. Cambia la hora de la caja justo después de un error de red o durante un sondeo | Medir los tres segundos de espera con un reloj monotónico independiente de la fecha local. Conservar vigencia de las respuestas pendientes, no repetir operaciones ni procesar solicitudes que ya vencieron en tránsito. |

**Repetición:** primero `pnpm build` y no recompilar mientras corren las pruebas. Usar Chrome y Edge instalados y los tres motores de Playwright. Los grupos de pruebas son:

- Matriz: `pnpm exec playwright test --config playwright.waiter.config.ts --fully-parallel --workers=8`. Comparar las combinaciones de proyecto y título con el listado de `--list`.
- Cortes largos: con `GASTRONOMY_WAITER_LONG_OUTAGE=1` sólo para el proceso de prueba, ejecutar `pnpm exec playwright test --config playwright.waiter.config.ts waiter-offline-pos.spec.ts waiter-return-recovery.spec.ts --grep "cinco cortes|respuesta truncada tras vencer" --fully-parallel --workers=3`.
- Salón mixto: con `GASTRONOMY_WAITER_MIXED_SALON=1`, ejecutar `pnpm exec playwright test --config playwright.config.ts waiter-mixed-salon.spec.ts --workers=1`. Este ensayo es independiente de la matriz: los diez teléfonos comparten una caja y se comprueban los identificadores originales, no sólo los nombres.
- Escritorio: `node --test apps/desktop-shell/src/waiter-relay.test.ts apps/desktop-shell/src/waiter-provisioning.test.ts apps/desktop-shell/src/waiter-rpc.test.ts`. Servicio: `pnpm --filter @gastronomy/orders-service test`. Tipos: `pnpm typecheck`.

**Resultados locales de la tercera ronda:** se compararon títulos y proyectos de los 26 archivos: los 690 anteriores más 75 nuevos. En la corrida inicial pasaron 764/765. En un caso de WebKit falló la lectura del contador de impresión desde Playwright (`electronApplication.evaluate: Resulting promise was garbage collected`, `waiter-mobile.spec.ts:210`); el mozo figuraba en línea. La misma prueba sin modificaciones pasó dos veces aislada. Cobertura final: **765 casos distintos aprobados, 153 por entorno** en Chrome, Edge, Chromium, Firefox y WebKit, sin omisiones. Se repitieron además las 15 pruebas de navegación con comprobación de recarga en la propia pestaña del QR: **15/15**.

- **Cortes prolongados: 15/15.** En cada navegador permaneció la misma vinculación tras cinco cortes, uno de al menos 65 s. En las dos variantes de 124 s de pérdida de respuesta, el ingreso se recuperó sólo con la cookie legítima. Sin esa cookie ni respaldo definitivo no se concedió acceso.
- **Salón mixto:** dos perfiles por navegador, una única caja. Volvieron los diez registros originales tras el corte común y tras reiniciar el servicio, cerrar todas las pestañas y quitar cinco cookies. Una baja individual dejó los otros nueve activos. Diez altas en total, ningún envío ni impresión. Los tiempos de recuperación del laboratorio no son garantías para el WiFi del salón.
- **Caja y servicio:** escritorio 28/28, servicio 119/119, compilación y tipos 11/11 cada uno. En los 13 escenarios simulados del reloj, la primera consulta tras el fallo volvió a ser posible a los 3000 ms incluso al atrasar la PC un día y no se ejecutaron consultas ya vencidas.

Pendiente validar con equipos Android y iPhone físicos. Para aplicar todas las correcciones se necesita entregar la web, su worker y el programa de caja; no se realizó ningún despliegue.

## Segunda ronda: cinco causas adicionales · 26/12/2026 · laboratorio, sin publicar

La matriz incorpora 15 recorridos por navegador a los 123 anteriores: un latido demorado, uno de desajuste horario, tres de almacenamiento, uno de navegación y nueve de alta interrumpida. Se usan perfiles descartables y servicios locales. Los recorridos de ingreso, latido y cortes prolongados usan una caja Electron; los de almacenamiento y reloj usan el conector de escritorio con una sesión de prueba y el servicio HTTP local. No se cambió la hora del equipo.

| Situación | Qué exige la prueba |
| --- | --- |
| Aviso de presencia que tarda 11,8 s | Al superar los 10 s, una consulta de sólo lectura comprueba mozo y turno. Si la caja responde, no debe aparecer «Sin conexión», ni siquiera brevemente. Luego se corta el transporte de verdad y se exige mostrar el corte y recuperar la misma sesión sin envíos. |
| PC de caja adelantada 20 o 130 s | El servicio informa su hora al entregar las solicitudes y el conector calcula el plazo restante. La recarga recupera mesas y latidos sin otra alta. Las pruebas del conector incluyen reloj atrasado, vencimiento real y tiempo en tránsito. Requiere actualizar **caja y servicio**. |
| Respaldo del navegador bloqueado temporalmente | Se reconstruye el marcador con la cookie y luego se quita la cookie, con y sin bloqueo de IndexedDB. Al reabrir el QR original con el respaldo inaccesible se espera el aviso de reintento, no un PIN. Al liberar el almacenamiento se recupera la misma persona sin tocar la pantalla. La marca de invitación no acredita acceso por sí sola. |
| Recarga con documento incompleto | Con el worker ya instalado y controlando la página, se interrumpe la descarga, se trunca o se deja colgada después de los encabezados. Ante esas fallas, 429 o 503, se exige la página pública completa con su política de contenido. No se sustituyen denegaciones 401/403 ni se guardan datos de la API en caché. |
| La caja acepta el PIN y el teléfono pierde la respuesta | Se pierden por separado la aceptación inicial y la respuesta final, se simulan 401/503 intermedios, reinicio del servicio tras aprobar, cierre de pestaña, historial, recuperación sin intervención y baja previa. Se exige una sola alta y cero envíos. Si la baja es real no se entra. |

**Límite del alta:** cuando hay almacenamiento disponible, se prepara antes del envío una clave temporal no exportable en IndexedDB. El servicio conserva en la misma sesión un comprobante cifrado hasta la primera lectura de estado confirmada, la baja o el vencimiento de la solicitud (120 s). El teléfono puede consultar esa entrega después de cerrar la pestaña sin guardar ni repetir el PIN. No se prolonga el turno ni se concede acceso por el nombre o el QR. La respuesta original sigue siendo de un solo retiro. Si el servidor no llegó a recibir el alta o el teléfono perdió todos los medios de recuperación, no se garantiza la reconexión.

**Repetición:** con el proyecto compilado (`pnpm build`), ejecutar `pnpm exec playwright test --config playwright.waiter.config.ts --fully-parallel --workers=8`. Comparar proyectos y títulos con `--list`. Repetir con `GASTRONOMY_WAITER_LONG_OUTAGE=1` y `waiter-offline-pos.spec.ts --grep "cinco cortes" --workers=2` en lugar de las opciones de paralelismo. La tercera interrupción dura al menos 65 s con la pestaña cerrada y la cookie eliminada. Se compara el identificador de la sesión antes y después de los cortes y se comprueba que el cierre de caja efectivamente impida recuperarla.

**Resultados locales:** **690/690** en 24 archivos, **138/138** por entorno (Chrome, Edge, Chromium, Firefox y WebKit). Se cotejaron los proyectos y títulos con el listado completo: sin diferencias ni omisiones. Además, **5/5** en la variante prolongada y **15/15** al repetir los tres casos de almacenamiento con una comprobación explícita del aviso de reintento antes de desbloquear IndexedDB. Servicio **119/119**, conector y pruebas de escritorio **23/23**, tipos **11/11** y compilación **11/11**. Falta validar en el salón con teléfonos reales: WebKit en Windows no es una prueba de Safari en iPhone.

## Primera ronda: cinco regresiones de continuidad · 26/12/2026 · laboratorio, sin publicar

Se probaron con datos de laboratorio, perfiles descartables y, en los recorridos de punta a punta, caja Electron y servicio locales. Se retiraron las marcas de fallo esperado y los pendientes de las reproducciones. No se modificó producción ni se usaron teléfonos físicos. Estos fallos reproducibles no prueban cuál causó cada corte en el salón.

| Situación reproducida | Criterio de aceptación |
| --- | --- |
| Dos pestañas y un único respaldo, con el QR original abierto desde el historial | La lenta acepta el marcador reconstruido por la otra sólo si coincide el comprobante y su generación. Ambas muestran el mismo mozo sin repetir el PIN ni crear otra sesión. Una invitación distinta no hereda la identidad. |
| Llega tarde un sondeo del turno anterior o de caja cerrada | La PC numera los sondeos al enviarlos. El servicio respeta el orden por comercio y terminal y guarda el límite al cambiar de estado. Se retuvo la petición antes de entrar al servicio y se soltó después de abrir el turno nuevo. Se verificaron también reinicio, otra terminal y cierre real. Requiere el conector de escritorio actualizado y el servicio: una PC anterior no aporta la secuencia. |
| Corte después del PIN y antes de recibir el resultado | Tras el 202 se conserva sólo en la pestaña una clave temporal de consulta y el contexto del alta, sin PIN ni QR original. Al recargar se consulta el mismo resultado, nunca se repite el POST. Si llegó la cookie pero no el cuerpo, se exige que el servicio confirme esa invitación, comercio y terminal. La respuesta sólo se retira una vez y vence a los 120 s; esto no vence una sesión activa. |
| Cambio de persona con IndexedDB bloqueado o sin espacio para el marcador | La segunda persona ingresa tras su propio PIN. Se hace una comprobación independiente de la generación y se retira el respaldo de la cookie anterior al confirmar la sustitución. Si se pierde la pestaña, cookie y marcador, se recupera a la segunda persona o no se da acceso; nunca se vuelve a la anterior. También se ensayó sin cookie inicial, borrando todo Web Storage al reabrir y con baja previa. |
| Pedido autorizado sin red, baja y nueva vinculación | El permiso de envío pertenece al vínculo y al turno originales. Con un vínculo nuevo, aun para la misma persona, se preservan las líneas como borrador; cero envíos y cero comandas automáticas. Los pedidos que pudieron salir se consultan por su identificador, no se reenvían. |

**Resultados locales:** Chrome, Edge, Chromium, Firefox y WebKit **123/123 cada uno**. Los 480 recorridos de continuidad y los 135 de mesas, revisión y controles táctiles se ejecutaron en dos tandas; se compararon sus títulos y proyectos con el listado completo de 20 archivos: **615/615**, sin omisiones. Adicionalmente **5/5** en la variante prolongada. Servicio **117/117**, conector de escritorio **21/21**, compilación y tipos **11/11** cada uno. Pendiente la prueba en el salón con Android y iPhone físicos; WebKit en Windows no equivale a Safari en un iPhone.

**Repetición:** después de `pnpm build`, ejecutar `pnpm exec playwright test --config playwright.waiter.config.ts --fully-parallel --workers=8`. Para el corte largo fijar `GASTRONOMY_WAITER_LONG_OUTAGE=1` sólo en el proceso de prueba y filtrar `waiter-offline-pos.spec.ts --grep "cinco cortes"`. La prueba prolongada pierde pestaña y cookie, interrumpe el servicio durante 65 segundos efectivos y compara el identificador de la única sesión en caja. Se comprueba también que al cerrar el turno ya no se pueda restablecer el acceso. No recompilar mientras corren los navegadores.

## Reinicio del navegador y pestañas · 26/12/2026 · laboratorio, sin publicar

Perfiles temporales en Windows: Chrome y Edge instalados, Chromium, Firefox y WebKit de Playwright. No se usaron perfiles personales ni datos operativos. WebKit no equivale a probar Safari en un iPhone. Se ensayaron tanto la página normal como la apertura sin red; no hace falta instalar la app para conservar el vínculo en el navegador.

- **Historial del QR:** antes del cambio, los cinco entornos volvían a mostrar el PIN al cerrar todo el navegador y reabrir la invitación original sin cookie ni marcador local, pese a conservar el respaldo en IndexedDB. Ahora se recupera la misma sesión y se comprueba la invitación con el servicio. Un QR diferente no hereda la identidad y una baja desde caja con el navegador cerrado impide recuperar el acceso.
- **Pestañas:** se reprodujeron una expulsión por recargas simultáneas y una pantalla de mesas que quedaba visible tras la desvinculación en otra pestaña. Se comprueba el mismo mozo, caja y turno antes de aceptar una marca reconstruida. La baja confirmada se comunica a las pestañas de esa vinculación. También se simula una suspendida que no recibe los eventos hasta volver al frente.
- **Red intermitente:** se interrumpió la primera descarga de `sw.js` y se simularon respuestas 503, 401 de infraestructura y datos incompletos al abrir desde el historial. Se reintenta la preparación o la lectura, nunca el PIN. La prueba del circuito de caja corta el transporte cinco veces, alternando recarga y cierre; se exige una única vinculación y el rechazo al cerrar caja.
- **Firefox:** la primera página tras el enlace puede no estar controlada aun con la instalación lista. La prueba exige control efectivo en la reapertura con el servicio caído, la conservación del borrador y una sola comanda al volver la red.

Para repetir desde la raíz: compilar con `pnpm build`, tener Chrome, Edge y los módulos nativos de Electron disponibles, instalar los motores faltantes con `pnpm exec playwright install chromium firefox webkit` y ejecutar `pnpm exec playwright test --config playwright.waiter.config.ts --workers=8`. En equipos con menos recursos, reducir los trabajadores. Para aislar un caso, agregar por ejemplo `waiter-browser-profile.spec.ts --project=firefox`.

Variante prolongada: ejecutar la misma configuración con `waiter-offline-pos.spec.ts --grep "cinco cortes" --workers=5` y la variable de entorno `GASTRONOMY_WAITER_LONG_OUTAGE=1`. En el tercer corte se mantienen bloqueadas las conexiones durante al menos 65 segundos reales tras perder la pestaña y la cookie. Se compara el identificador del acceso de caja durante el corte y después de cada reconexión; no basta con que coincida el nombre. El umbral de 50 segundos sólo se usa para indicar la antigüedad del contacto.

Resultados de continuidad: **5/5** en la variante de cortes breves y **5/5** en la prolongada. En cada una hubo un único registro y no se pudo recuperar el acceso después del cierre. El servicio pasó **110/110**, compilación y tipos **11/11** cada uno. Las pruebas de primer ingreso, PIN y controles táctiles pasaron **6/6** en Chromium, Firefox y WebKit. Los servidores de estas dos pruebas ahora responden al descubrimiento con la denegación explícita de teléfono no registrado, no con 404 o un documento HTML.

Matriz final: **62 casos × 5 entornos**. Pasaron 308/310 juntos. Dos recorridos de WebKit agotaron el tiempo buscando las pestañas de Salón y Configuración en la caja Electron, coincidiendo con recompilaciones de sus pantallas de carga diferida. La serie de WebKit repitió el resultado 60/62 mientras se reemplazaban esos archivos. Ambos casos pasaron por separado sin modificar sus aserciones: `waiter-offline-pos` completo (2/2) y `waiter-mobile` (1/1, con `GASTRONOMY_RENDERER_URL` apuntando a una copia temporal fija de la interfaz compilada). No recompilar la aplicación durante estos recorridos.

Prueba de campo pendiente: vincular una vez en el navegador habitual de cada Android y iPhone con el respaldo configurado. Alternar Wi-Fi y datos, bloquear, cerrar y reabrir el navegador desde el favorito y comprobar en caja que sigue el mismo acceso. Dar de baja únicamente el dispositivo de prueba y verificar que no vuelva al recuperar señal. Si falla, registrar hora, navegador y mensaje sin credenciales. No borrar los datos de un teléfono en servicio.

## Navegador y cortes repetidos · 26/12/2026 · cambio local, no publicado

Se reprodujeron fallos con caja abierta: el navegador conservaba el comprobante en IndexedDB pero perdía el marcador local; al recargar desde una pestaña autenticada se podía crear otra generación y dejar el respaldo inutilizable. Sin pestaña, cookie ni marcador directamente no se intentaba la recuperación. Además, una consulta automática de mesas podía dejar el envío bloqueado tras una credencial omitida, y la caducidad de la carta sin red desactivaba la reconexión.

- `waiter-offline-pos.spec.ts`: un navegador sin simular instalación, una caja Electron descartable, un QR y cinco cortes del servicio de laboratorio. Alternar recarga y cierre de pestaña, perder la cookie en un ciclo y comprobar el mismo nombre y una sola sesión al volver la señal, sin acciones manuales. Cerrar la caja y comprobar que el respaldo solo no devuelve el acceso.
- `waiter-shift-continuity.spec.ts`: perder el marcador con la pestaña activa, luego la pestaña y la cookie, interrumpir una recuperación y perder también ambos almacenamientos web conservando IndexedDB. Comprobar el enlace original, otra invitación y revocación selectiva.
- `waiter-session-lifecycle.spec.ts`: adelantar 18 horas el reloj de prueba; la carta deja de verse pero no se borra el vínculo. Un fallo de autenticación temporal al leer mesas exige volver a validar la sesión completa. Al vincular otra persona sin respaldo no debe recuperarse el comprobante viejo.

Validación final: 110/110 pruebas de servicio, 54/54 recorridos en Chromium y 54/54 en WebKit, typecheck y build 11/11. Además de los tres archivos anteriores se incluyeron `waiter-reconnect-session`, `waiter-stability`, `waiter-pwa`, `waiter-mobile` y `table-collection-mozo`. Un intento anterior de WebKit agotó el tiempo de navegación inicial a `127.0.0.1:10080`; se repitió la serie completa con servidores locales nuevos.

Límite de la prueba: los cortes de laboratorio no identifican qué datos perdió un celular concreto. Falta comprobar un turno con los teléfonos del salón. Si se repite, registrar hora, navegador, texto o referencia y si el dispositivo seguía en **Accesos activos**, sin capturar credenciales.

## PWA y continuidad · validación local, sin publicar

Pruebas sobre perfiles descartables. No se usaron datos de caja real, impresora física ni el sitio público. No se agregó transporte directo por Wi-Fi.

Resultados acumulados, sin sumar repeticiones: typecheck y build correctos en 11 paquetes, 110 pruebas del servicio, 40 de base de datos y escritorio, 1 circuito de integración con pérdida de confirmación y 98 recorridos por motor (Chromium y WebKit). Los motores de escritorio no reemplazan la prueba en celulares físicos.

- `waiter-pwa.spec.ts`: servicio local, instalación del worker, caché de seis recursos públicos y reapertura de `/waiter` y `/waiter/` al cortar las conexiones del servidor. La API, las invitaciones y Cajero quedan fuera de la caché.
- `waiter-stability.spec.ts`: corte durante consultas, 503, dos mesas, respuesta perdida, cancelación, turno cambiado, sesión revocada y recuperación. Antes de cerrar, esperar **Guardado en este teléfono**: aceptar el diálogo todavía no confirma el guardado.
- `waiter-offline-pos.spec.ts`: con indicador de app instalada simulado, QR emitido por la caja de laboratorio, PIN, cierre del móvil, reapertura sin servicio, otra mesa y recuperación. Comprobar una comanda de la mesa 41, el borrador de la 42 y la incidencia en Accesos activos. La impresora es simulada.
- Los recorridos antiguos `waiter-mobile` y `waiter-shift-continuity` bloquean el worker sólo para interceptar respuestas perdidas con Playwright. Los recorridos PWA lo dejan activo y cortan el transporte en el servidor.

Para repetir: `pnpm typecheck`, `pnpm build`, `pnpm --filter @gastronomy/orders-service test` y `pnpm exec playwright test waiter-stability.spec.ts waiter-pwa.spec.ts waiter-offline-pos.spec.ts --browser=chromium`. Repetir con `--browser=webkit`. El circuito con caja requiere los módulos nativos de Electron.

**Pendiente antes del despliegue:** instalar desde un origen HTTPS de prueba en Android y iPhone físicos. Comprobar la vinculación desde el ícono, suspensión y reapertura, cambio de red, corte superior a un minuto, revisión desde Salón y una sola impresión física. No asumir que el sistema entrega pedidos con la app cerrada.

## Carta directa · 24/12/2026, 20:47:16 ART

Se publicó `mozo-directo-131c841a9e45-20261224-r1` únicamente para GET/HEAD de `/waiter` y `/waiter/`. Se validó que el único cambio en las rutas del proxy fuera la carpeta de HTML y su CSP. El servicio de personal y el proxy mantuvieron sus tiempos de inicio, Cajero siguió en `93fb8343cf68` y los 35 controles HTTPS durante el cambio devolvieron 200. La sesión sin credenciales sigue respondiendo 401 sin emitir cookies.

- Cuatro toques para un producto visible y la impresión predeterminada: mesa, nombre del producto, Ver pedido, Confirmar e imprimir. Se mantienen las opciones de alcance, el envío sin impresora y la reimpresión sin agregar líneas.
- Typecheck y build correctos. 100 pruebas del servicio, 142 recorridos Chromium/WebKit y 2 integraciones WebKit con POS de laboratorio (incluyen pérdida de respuesta, impresión, revisión en caja, nueva vinculación y cierre). Los tamaños táctiles incluyeron 280×568, 320×568, 360×640, 390×844, 430×932 y 667×320.
- La compilación aislada reprodujo exactamente el HTML aprobado, sin incorporar trabajo concurrente sobre cobros. Pasaron 26 pruebas de esa fuente y 50 con la CSP candidata. En la copia obtenida por HTTPS, un primer intento agotó el tiempo al abrir el servidor local de pruebas en WebKit; al repetir la suite completa con dos trabajadores, pasaron 50/50. No se generaron pedidos reales ni se usó una impresora de producción.
- Evidencia local: `tmp/mozo-directo-2412/`. En el servidor, el directorio de operaciones de esta publicación conserva el comprobante, la versión anterior y el procedimiento de reversión con control de cambios concurrentes. Queda la evaluación de uso por el equipo en teléfonos físicos.

## Interfaz para teléfonos · 24/12/2026, 19:10:21 ART

Se publicó `mozo-responsive-87a56c484c02-20261224-r1` en GET/HEAD de `/waiter` y `/waiter/`. El archivo anterior coincidía con la base de la mejora. Se ensayó la ruta de forma aislada y se verificó que el único cambio de enrutamiento fuera la página de Mozo. Había 0 sesiones en la comprobación previa. No se reinició el proxy ni se cambió la instancia de personal del 22/12. Los 35 sondeos HTTPS durante la publicación devolvieron 200.

Los GET/HEAD externos coincidieron con el compilado y la CSP en ambas variantes de Mozo y Cajero. La consulta de sesión sin credenciales siguió respondiendo 401 sin emitir cookies en ambos modos. Los recorridos de pedido, impresión y reconexión se hacen con caja simulada, sin ingresar pedidos de prueba en producción. Falta prueba de uso en teléfonos físicos.

## Publicación · 22/12/2026, 14:27:36 ART

Se publicó `mozo-respaldo-772fece86148-20261222-r1` con 0 sesiones de personal al conmutar y sin cambios en los datos operativos. Se verificaron la copia, el cambio de esquema y la lectura con la imagen anterior en aislamiento. Pasaron 16 pruebas en la nueva imagen sin red externa. El proxy se recargó sin reiniciar: 35/35 sondeos HTTPS dieron 200. A las 14:29:47 ART se detuvo el servicio anterior tras comprobar que estaba sin tráfico.

Los GET y HEAD públicos de Mozo y Cajero con y sin barra final coincidieron con el compilado y la CSP; sin credenciales no se obtuvo acceso ni cookie. La página pública con su CSP pasó 60 pruebas de sesión y dos recorridos integrados (Chromium y WebKit) contra servicios de laboratorio. No se ingresaron usuarios ni pedidos de prueba en producción. Falta comprobar teléfonos físicos.

## Pérdida de pestaña y cookie · 22/12/2026 · laboratorio

Antes del cambio se reprodujo **«Este navegador no conserva la vinculación. Escaneá un QR nuevo en caja para continuar.»** con caja abierta. Tres pruebas fallaron: cuatro omisiones consecutivas de la cookie al recargar (con y sin marcador) y pérdida de pestaña más cookie con una caja Electron aislada. Esto reproduce el síntoma; no identifica la causa particular en los teléfonos del local.

Después del cambio:

- `pnpm --filter @gastronomy/orders-service test`: 100/100. El comprobante no funciona solo, la firma no se reutiliza, el desafío vence, y no se reemplaza una cookie de otra persona. Se comprobó reinicio del relay con SQLite, cierre de caja, denegación del POS y separación de Cajero. Conector de escritorio: 18/18. Typecheck y build: 11/11 cada uno.
- Chromium y WebKit: 65 casos web en cada motor, incluyendo las cuatro omisiones, una cabecera de pestaña ausente, falta total de credenciales y bloqueo de IndexedDB. El marcador sin prueba de identidad no permite ver mesas.
- `pnpm exec playwright test 'waiter-(mobile|shift-continuity)\.spec\.ts$' --workers 1 --browser chromium` y repetir con `webkit`: 2/2 en cada motor. Una sola vinculación de Mozo aunque se pierdan la pestaña, la cookie y la primera respuesta de recuperación. Se conservó el borrador sin enviarlo, se verificaron comandas simuladas, y la revocación de un mozo no cortó al otro.
- Ensayo adicional con cierre total del proceso del navegador y reapertura del mismo perfil persistente sin cookie: pasó en ambos motores. En Windows, WebKit no pudo crear el respaldo en una ruta profunda de resultados. Usar un perfil temporal corto para ese ensayo. Si el navegador no guarda el respaldo, la pestaña y la cookie siguen siendo los medios disponibles.

Prueba de campo pendiente: en cada tipo de teléfono, al iniciar turno, comprobar **Recuperación del turno configurada** en el menú del mozo. Bloquear, volver a abrir Comandas desde el mismo navegador y cambiar entre Wi-Fi y datos. Registrar la hora y el texto si fallara, nunca QR, PIN, recibos ni cookies. No borrar cookies ni datos de teléfonos operativos.

Referencias de implementación: [MDN: tipos compatibles con clonación estructurada](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm#supported_types), [MDN: firma en Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/sign) y [OWASP: límites de persistencia en el navegador](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#indexeddb). La clave no exportable no sustituye la protección del perfil ni la prevención de scripts maliciosos.

## Comprobación adicional · 20/12/2026, 12:34 ART

Se reprodujeron otras salidas con el mismo mozo y turno aún válidos. Los fallos de red y de almacenamiento fueron inducidos de forma controlada, no observados en teléfonos de clientes.

| Caso | Verificación posterior |
| --- | --- |
| Faltaba la cookie en una consulta pero seguía en el navegador | Se recupera sin PIN ante omisiones transitorias en sesión, estado y enlace original. La pérdida efectiva de ambas credenciales sigue exigiendo identificación. |
| Se perdió el marcador local y otra pestaña reabrió Comandas | La pestaña original conserva al mismo mozo. Cambiar de persona sí bloquea el acceso anterior. |
| El navegador rechaza el acceso al almacenamiento de pestaña o de sitio | La página carga con una cookie válida; se advierte si no se puede guardar. No se omite la persistencia obligatoria antes de enviar. |
| El teléfono sigue indicando «sin red» pese a recuperar la conexión | Se rehabilita la confirmación tras respuesta válida de caja; no se envía nada automáticamente. |

Se validaron 61 casos web y 2 integrados con Electron en cada motor (Chromium y WebKit), 98 pruebas del servicio y 18 del conector de escritorio, además de typecheck y compilación. Las pruebas de dos pestañas y credencial omitida se repitieron con caja, QR y servicio reales del laboratorio: una sola vinculación en todo el recorrido. Se publicó por recarga del proxy, sin reiniciar los procesos de personal ni del proxy. 30/30 sondeos de disponibilidad correctos.

Tras publicar, 52 pruebas de sesión con el HTML y la CSP públicos contra un servicio de pruebas pasaron en los dos motores. Se verificó también que el servidor deniega sesiones sin credenciales y que se mantuvieron los procesos de personal y del proxy. La validación en un turno con teléfonos físicos queda pendiente.

## Corrección de cierres selectivos · 20/12/2026

Se reprodujeron tres fallos con el HTML anterior: abrir Cajero sin PIN borraba el vínculo de Mozo del mismo navegador, dos rechazos HTTP genéricos daban por terminado un turno vigente y el QR original pedía PIN si faltaban los datos JS aunque quedase la cookie. No se atribuyó a un incidente concreto del local.

| Prueba | Resultado |
| --- | --- |
| `waiter-shift-continuity.spec.ts`: Electron, SQLite, dos navegadores móviles con usuarios distintos y caja abierta | Reconexión, recuperación del mismo QR con cookie, otro QR solicita PIN, dos 401 transitorios se recuperan solos. Abrir y vincular Cajero conserva al mozo. Revocar B bloquea sólo a B. |
| Ciclo de sesión y descubrimiento | Dos rechazos genéricos no borran el acceso. Sin ambas credenciales no hay ingreso. Cambiar de turno o revocar sigue bloqueando. |
| `waiter-mobile.spec.ts` y flujo de mesa | Tras perder la respuesta se consulta la misma tanda, sin duplicar pedido ni impresión. Se verificaron entrega sin impresora, revisión y revocación. |
| Servicio y base | Separación de cookies y métodos, modo y huella tras reinicio, cierre por terminal, acceso tras 13 horas simuladas, desvinculación fallida y credencial de pestaña obsoleta. |

Resultados locales: 98 pruebas del servicio, 54 web y 4 integradas con Electron por motor (Chromium y WebKit), dos pruebas adicionales de foco en Salón, typecheck y compilación. Los perfiles fueron temporales, sin pedidos reales ni impresión física. Para repetir el recorrido integrado: `pnpm exec playwright test waiter-shift-continuity.spec.ts waiter-mobile.spec.ts waiter-enrollment.spec.ts --workers=1 --browser chromium` y repetir con `webkit`.

Publicación en paralelo con cero sesiones persistidas en el corte, sin cambio de datos operativos. 35/35 sondeos HTTPS respondieron 200. Los GET y HEAD de Mozo y Cajero, con y sin barra final, coincidieron con el compilado y la política CSP. Acceso anónimo rechazado en ambos modos. Pasaron 40 comprobaciones de sesión con el HTML y la CSP publicados, en Chromium y WebKit contra un servicio simulado local. Tras 136 segundos sin tráfico en la instancia anterior, se la detuvo y se volvió a verificar la versión pública. Falta la comprobación en teléfonos físicos durante un turno real.

## Cambios de red durante el servicio · 18/12/2026

Prueba **local**. El HTML de partida coincidió con la página pública (SHA-256 `7204c747…`). Los fallos se simularon sin enviar PIN ni pedidos al local. No se registró lo que pasó en los teléfonos físicos.

| Interrupción | Resultado comprobado |
| --- | --- |
| Una denegación HTTP 401 genérica durante la recuperación por pestaña, cookie o consulta inicial | El 18/12 se cubrió un único rechazo. La corrección del 20/12 conserva el vínculo también ante rechazos genéricos repetidos. |
| La red se corta durante la recarga y el navegador pierde el aviso de reconexión | La pantalla ofrece reintentar y recupera las mesas automáticamente con la página visible. |
| Cambio de red o actualización manual con una consulta trabada | Se reemplaza la lectura anterior sin esperar su vencimiento. La respuesta vieja no desvincula. |
| Denegación temporal al confirmar y al consultar el recibo | Se comprueba el turno sin postergar la consulta por cada error. Se recupera la misma tanda con un solo envío. |
| Caja Electron de prueba, con la cookie como única credencial | Al desconectar y reconectar el navegador, el borrador sigue en revisión sin enviarse. Tras confirmar, perder la respuesta no duplica el pedido. Revocar desde caja impide volver a entrar. |

Con los comandos del apartado siguiente pasaron 53 casos por navegador (Chromium y WebKit), uno integrado con Electron, las 96 pruebas del servicio, el chequeo de tipos y la compilación del workspace.

## Navegación y pedidos · 18/12/2026

Prueba local, sin ventas reales. Se probaron los controles visibles y Atrás del navegador en Chromium y WebKit, con pantallas móviles simuladas desde 320 × 568. No se usó un teléfono físico.

| Escenario | Resultado comprobado |
| --- | --- |
| Volver de revisión a carta, detalle y mesas; abrir otra mesa y recargar | Los dos borradores conservan por separado las cantidades, notas y mitades. Confirmar el primero no borra el segundo. |
| Atrás en notas, impresión y sesión; doble toque sobre Revisar | Se cierra el diálogo o se muestra la revisión, sin confirmar ni imprimir. Si otra pestaña ya confirmó, la revisión anterior deja de ser utilizable. |
| Mesa no disponible, pedido cambiado o caja ocupada | Se puede salir sin reasignar líneas. Actualizar la mesa y volver son acciones distintas. No se confirma contra un pedido distinto. |
| Respuesta tardía, consulta fallida, rechazo o aceptación parcial | Mesas permite reabrir el seguimiento. No se repite el envío por volver o recargar. Sólo permanecen las líneas no aceptadas. El reintento manual requiere verificar que la misma solicitud no llegó en este turno. |
| QR y caja Electron aislada | Se retomó el borrador antes de confirmar. Al perder el recibo se consultó el mismo pedido y se registró una unidad. Se salió y volvió al seguimiento antes de aprobar en caja. Se verificaron los tickets, el fallo de impresión, la recuperación y la revocación. |

**Resultados:** 46 casos por navegador, un flujo completo con Electron y 96 pruebas del servicio. Pasaron el typecheck y el build del workspace.

**Para repetir en PowerShell** con Electron y los navegadores de Playwright preparados:

```powershell
pnpm typecheck
pnpm build
pnpm --filter @gastronomy/orders-service test
foreach ($browser in "chromium", "webkit") {
  pnpm exec playwright test 'waiter-(half-and-half-qr|redesign|table-workflow|simple-product-note|mobile-half-and-half|table-number-and-pizza-search|session-lifecycle|reconnect-session|pin-submit|quick-entry|mobile-search|paged-menu|rendering-performance)\.spec\.ts$' --browser $browser --workers=3
}
$env:PWTEST_CACHE_DIR = Join-Path $env:TEMP "gastronomy-qr-electron-$PID"
pnpm exec playwright test 'waiter-mobile\.spec\.ts$'
```

## Recuperación de sesión · 27/11/2026

Validación local del 27/11/2026. El criterio es conservar **el mismo mozo y turno** tras una interrupción. Recordar el teléfono no autoriza a operar: el POS debe seguir aceptando la sesión. No se emitieron pedidos de producción.

| Escenario | Resultado comprobado |
| --- | --- |
| Se bloquea el teléfono con una consulta de sesión sin respuesta | Al volver a primer plano o restaurar la página desde la caché de navegación, llega una lectura nueva antes de liberar la anterior. No se vuelve a enviar el PIN ni una operación de pedido. |
| Se recarga sin datos de JavaScript, pero con la cookie del turno | El navegador consulta al servicio y la caja valida el acceso. Un 404 temporal sin respuesta de autenticación ofrece reintentar; no exige otro QR. |
| Caja devuelve un estado sin la identidad completa del mozo | No se instala ese estado ni se borra el vínculo. Al reconectar se recupera el mismo mozo. |
| Caja cambia de turno o revoca el dispositivo | No se recupera el acceso anterior. Se pide un QR nuevo. La prueba con Electron comprueba que recargar después de revocar tampoco permite entrar. |

**Evidencia:** los cuatro casos de `waiter-session-lifecycle.spec.ts` fallaban ante una copia del HTML publicado antes de la corrección y pasan con el candidato. La suite de 35 casos de Modo Mozo en Chromium incluye QR de una caja de prueba, notas, mitades y confirmación con y sin impresión. Los 13 casos de PIN, reingreso y ciclo de vida pasan también en WebKit con cookies emitidas por HTTP. Las 79 pruebas del servicio, el typecheck y el build del workspace pasaron.

**Repetir:** con los prerrequisitos habituales de Playwright y Electron, ejecutar `pnpm build`, `pnpm exec playwright test "waiter-.*\.spec\.ts$"` y `pnpm exec playwright test --browser webkit "waiter-(session-lifecycle|reconnect-session|pin-submit)"`.

**Control manual en un celular:** usar el mismo navegador y una caja de prueba. Ingresar una vez por QR, agregar una línea sin enviarla, bloquear el celular y volver primero sin señal y luego con conexión. Recargar y comprobar que siguen el mismo mozo, la mesa y la línea. Revocar desde caja y recargar: ahora sí debe pedir un QR. Los eventos de suspensión se simularon en los navegadores de escritorio; no se probó un teléfono físico.
