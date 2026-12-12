# Panel por comercio y cobros de prueba

## 1. Administrar licencias

En el panel privado, **Comercios** incluye las licencias anteriores, aunque no tengan correo o equipo asociado. Buscá por negocio, correo, equipo o ID. En **Ver detalle** se distinguen la vigencia efectiva, el último pago real registrado y el historial.

- **Alta de comercio** crea la licencia, sin inventar un pago. Elegí una fecha (o explícitamente “Sin vencimiento”). **Crear cuenta** permite asociar el correo y contraseña de acceso a esa licencia.
- **Registrar pago ARS** es para un pago **ya recibido**, por ejemplo una transferencia verificada. Ingresá importe, fecha hasta la que habilita y motivo. **Cargar cortesía** permite extender la fecha sin registrar dinero.
- **Suspender / Reactivar acceso** es una decisión aparte: una renovación nunca levanta una suspensión. La PC conocerá el cambio al volver a verificar. Se conserva el período vigente y la regla de tres días de gracia por vencimiento.
- El historial conserva motivo, momento y operador de las nuevas acciones del panel. Las licencias históricas sin comprobantes no figuran como pagos recibidos. Las escrituras manuales verifican revisión y clave de operación para no duplicar reintentos.

### Precio mensual y transferencia desde Mi cuenta

**Configuración global del superadmin.** En **Comercios → Precio mensual y transferencia → Configurar datos**, indicá el precio mensual en pesos, el titular y el banco o billetera. Cargá el alias (6–20 letras, números, puntos o guiones), el CBU/CVU de 22 dígitos o ambos. Si cargás los dos, verificá que identifiquen la misma cuenta. El sistema valida formato, no titularidad. No ingreses contraseñas ni credenciales bancarias. Revisá la información, completá el motivo de auditoría y confirmá la publicación. Se aplica a **todos** los clientes con cuenta y plan con vencimiento, no sólo al comercio seleccionado. Inicialmente no hay tarifa ni datos publicados.

1. En el POS, el cliente entra en **Mi cuenta → Ver datos para transferir**. La aplicación verifica la información con el servidor antes de mostrarla. Puede copiar alias o CBU/CVU y usar el contacto oficial para enviar el comprobante y el correo de su cuenta. No hay débito, carga de comprobante en el POS ni acreditación automática.
2. Una vez comprobado el ingreso, buscá el comercio por su correo y elegí **Ver detalle → Registrar pago ARS**. El precio publicado es una sugerencia editable: ingresá lo realmente recibido, el último día de vigencia cubierto y el motivo. No se suma un mes automáticamente. Confirmá **Registrar pago manual** y verificá el historial. La operación es independiente de cualquier suspensión.
3. El cliente pulsa **Actualizar estado**. Con una vigencia paga posterior a la prueba se actualiza el permiso, sin crear una licencia nueva ni cerrar la sesión.
4. Para corregir o retirar el destino, usá **Configurar datos** o **Despublicar**. Las nuevas consultas reciben el cambio al verificar. Una vista que ya esté abierta se oculta tras cinco minutos o al actualizar; retirar los datos no revoca los ya copiados.

La autoridad guarda la configuración en `subscription_transfer_settings` de su SQLite. `GET/POST /manage/api/transfer-settings` requiere la sesión del panel y, para cambios, origen y CSRF, motivo y revisión coincidente. La configuración usa su propia revisión y auditoría. No modifica el historial de pagos ni la revisión individual de los comercios. Sólo la información de cobro publicada se incorpora como campo opcional `transferSettings` en el permiso firmado de equipos verificados v2. Los equipos anteriores siguen funcionando sin ese campo. No se envía al sandbox. Prueba aislada: `tests/e2e/subscription-transfer.spec.ts`.

### Correos de suscripción

**Desactivados por defecto.** La autoridad de licencias, no la PC del cliente, hace los envíos. Requieren `SUBSCRIPTION_EMAILS_ENABLED=true` y las variables `REGISTRATION_SMTP_*` y `REGISTRATION_MAIL_FROM` de la [configuración de correo](../../../docs/REGISTRO_Y_PRUEBA_GRATUITA.md#configuración-del-servicio-de-licencias). No dependen de que el alta pública esté habilitada. Al cambiar esa opción hay que reiniciar la autoridad. No habilitar en pruebas contra copias de bases reales: se evalúan todas las cuentas elegibles.

- **Avisos:** entre las 09:00 y las 20:00 (hora de Buenos Aires, fin excluido). Se revisan al arrancar y cada 15 minutos en esa franja. Un aviso por licencia, vigencia y etapa: 7, 3 y 1 día restante, más el fin de vigencia durante las primeras 24 horas posteriores. Como en Mi cuenta, los días son ventanas de 24 h, no días calendario. No se acumulan etapas perdidas. Se omiten suspensiones, pruebas pendientes, licencias sin vencimiento y comercios sin correo válido asociado.
- **Prueba y suscripción:** la prueba no tiene gracia. Al vencer una vigencia paga se indica el límite de los tres días de gracia. El correo no contiene datos bancarios ni enlaces para pagar. Con tarifa publicada dirige a **Mi cuenta → Ver datos para transferir** y recuerda enviar el comprobante por el canal oficial. De lo contrario ofrece contacto.
- **Pago confirmado:** al registrar un pago manual nuevo se encola un correo, también fuera del horario de avisos. Incluye importe efectivamente registrado en ARS, fecha y vigencia de esa operación, no el motivo interno ni la tarifa actual. Si el comercio sigue suspendido se aclara que debe solicitar reactivación. No se envían confirmaciones por cortesías, cambios de estado, Mercado Pago de prueba, reintentos del mismo registro ni pagos históricos previos a habilitar la opción.
- **Entrega:** el registro y la tarea se guardan en una sola transacción. Una falla de SMTP no revierte el pago. La cola SQLite `subscription_email_outbox` se consulta cada minuto y al registrar un pago; reintentos tras 1, 5, 30 y 120 minutos. Se descartan avisos que ya no aplican, destinatarios que cambiaron y confirmaciones demoradas 72 h o más. Al desactivar, la cola se conserva y queda pausada. No regenerar un pago para reenviar un correo.
- **Historial:** en **Comercios → Ver detalle → Correos de suscripción** se ven los 50 avisos y confirmaciones más recientes, con fecha de registro, última actividad, estado e intentos. **Actualizar correos** vuelve a consultar la ficha. **Aceptado por el servidor de correo** no garantiza entrega en bandeja. El historial se conserva si se desactiva el envío.
- **Reintento manual:** tras revisar el transporte, usá **Reintentar envío** en un correo fallido que aún corresponda e indicá el motivo. Se permite un reintento manual por correo; queda registrado con operador y motivo en el historial. No repite el pago ni modifica la vigencia. Si cambió la dirección, ya se renovó la vigencia del aviso o venció su ventana, no se permite. El envío vuelve a verificar estas condiciones y mantiene el horario de avisos. Sin cambios al transporte, un nuevo intento puede fallar.
- **Operación:** `SELECT kind, status, count(*) FROM subscription_email_outbox GROUP BY kind, status;` permite revisar totales sin divulgar destinatarios. `SKIPPED` indica que el correo ya no corresponde. Tras una interrupción en `SENDING` el envío automático puede retomarse a los 5 minutos con el mismo Message-ID; no se puede descartar un duplicado si SMTP ya había aceptado el mensaje. Un intento manual interrumpido queda fallido al vencer esa reserva, sin repetición automática.

**Prueba local sin SMTP:** desde la raíz, tras compilar el proyecto, ejecutar `node --test apps/licensing-service/test/subscription-email*.test.mjs` y `corepack pnpm exec playwright test tests/e2e/subscription-emails.spec.ts tests/e2e/subscription-transfer.spec.ts tests/e2e/subscription-email-history.spec.ts`. Usan relojes y cuentas de prueba, SQLite aislada y correo en memoria. La vista previa reemplaza el CID por el mismo símbolo local del portal y no solicita recursos remotos.

### Vista previa en esta PC

Desde la raíz del proyecto, con las dependencias ya instaladas:

```powershell
pnpm --filter @gastronomy/licensing-service... build
node apps/licensing-service/scripts/preview-merchants.mjs
```

Abrí la dirección local que imprime el segundo comando. El usuario y contraseña de esa sesión aparecen en la misma terminal. Sólo escucha en 127.0.0.1, usa SQLite en memoria y tres comercios ficticios. **Ctrl+C** descarta todo. No lee credenciales de Mercado Pago ni toca el software instalado. Esta vista previa tiene los cobros automáticos apagados.

**Para probar las dos etapas sin configurar nada**, iniciá el mismo comando con `--simular-cobros`. En la ficha de un comercio, creá la adhesión con `comprador_prueba@testuser.com`. En esa misma terminal escribí `rechazar`, luego `aprobar` y finalmente `reintegrar`; actualizá el panel después de cada comando. Los comandos actúan sobre la última adhesión creada, enviando una notificación firmada **sólo al servidor local**. No se abre ningún checkout. Escribí `salir` para descartar el ensayo.

## 2. Ensayar una suscripción de Mercado Pago

**Nunca cambia la licencia real ni el historial de pagos manuales.** La adhesión, el último resultado y la fecha de cobertura **simulada** se guardan por separado. No se recopilan números de tarjeta ni códigos de seguridad. El comercio no se adhiere automáticamente al crear la cuenta.

1. En una instancia **de pruebas aislada**, abrí la ficha de un comercio ficticio y creá su adhesión de prueba con el correo del comprador de prueba configurado y el importe mensual en ARS.
2. Abrí el enlace oficial de adhesión sólo con la cuenta y tarjeta de prueba. Que se autorice la suscripción, o que el navegador vuelva al sitio, **no acredita el mes**.
3. El servidor verifica la firma de la notificación y consulta la cuota, la suscripción y, si existe, el pago a Mercado Pago. Sólo un pago canónico aprobado de prueba (`live_mode: false`) por el importe, moneda y período correctos otorga vigencia **simulada**. Los eventos repetidos no suman días. Un rechazo no corta un mes anterior; un reintegro revierte el crédito afectado.
4. **Verificar ensayo** permite consultar la suscripción y, opcionalmente, una cuota si faltó una notificación. Usá el ID de la cuota recurrente (`authorized_payment`), no el número de tarjeta ni el ID del pago. Una creación sin respuesta concluyente queda en revisión: verificá por ID antes de reintentar.
5. **Cancelar prueba** detiene la suscripción de prueba en el proveedor, sin borrar los períodos ya confirmados. Suspender la licencia y cancelar el débito son acciones distintas.

### Configuración sólo en staging

Usá una autoridad con **base de datos, clave de firma, credenciales y origen del panel distintos** de producción. Para probar desde una PC, usá también un perfil de escritorio aislado. Nada de este procedimiento requiere alterar la autoridad productiva o el sitio de mozos.

| Variable                                      | Uso                                                                                                                                                                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MP_SANDBOX_ENABLED=true`                     | Opt-in del servidor. Si se omite, no hay conexión al proveedor ni webhook habilitado.                                                                                                                            |
| `MP_SANDBOX_ACCESS_TOKEN_FILE`                | Archivo privado con el token del entorno **Prueba** de Mercado Pago. También admite `MP_SANDBOX_ACCESS_TOKEN`; preferí el archivo.                                                                               |
| `MP_SANDBOX_BUYER_EMAIL`                      | Correo de la cuenta compradora de prueba con dominio `@testuser.com`.                                                                                                                                            |
| `MP_SANDBOX_SELLER_ID`, `MP_SANDBOX_BUYER_ID` | IDs distintos de las cuentas de prueba argentinas. Obligatorios para el prefijo ambiguo `APP_USR-`. También conviene configurar el ID de comprador con `TEST-`, porque algunas respuestas traen sólo `payer_id`. |
| `MP_SANDBOX_WEBHOOK_SECRET_FILE`              | Archivo privado con la clave de firma del webhook de pruebas (mínimo 32 caracteres). También admite `MP_SANDBOX_WEBHOOK_SECRET`.                                                                                 |
| `MP_SANDBOX_BACK_URL`                         | URL HTTPS de retorno del sitio de prueba. No acredita ni recibe pagos.                                                                                                                                           |
| `MP_SANDBOX_NOTIFICATION_URL`                 | URL HTTPS de staging terminada en `/billing/test/mercadopago/webhook`. Configurar también las notificaciones y firma de prueba en la aplicación del proveedor.                                                   |

El prefijo `APP_USR-` **no identifica por sí solo el entorno**. Antes de operar con esa credencial, el adaptador exige que el proveedor identifique al titular del token y al comprador como las cuentas de prueba esperadas de Argentina (`MLA`, etiqueta `test_user`). Si no puede comprobarlo, se detiene. No usar tokens de producción para intentar sortear un rechazo.

El staging necesita HTTPS entrante para ese único webhook y salida a `api.mercadopago.com` (y `api.mercadolibre.com` para verificar las identidades). No exponer `/admin`, ni abrir la red interna de producción. Configurá eventos de actualización de suscripción, cuota recurrente y pago. Guardá secretos fuera de Git; nunca pegarlos en el chat, en argumentos de comandos o capturas.

### Validación sin credenciales

```powershell
pnpm --filter @gastronomy/licensing-service... build
pnpm --filter @gastronomy/licensing-service test
```

La suite levanta la API local y prueba notificaciones firmadas, aprobación, rechazo, duplicados, cancelación y reintegro contra respuestas de proveedor **simuladas**. Compara la licencia real antes/después. No demuestra conectividad con una aplicación de Mercado Pago real: para esa última validación hacen falta la configuración de staging, las cuentas y las credenciales de prueba. No existe un interruptor de cobro en vivo en esta implementación.

Referencias del proveedor: [Suscripción con pago pendiente](https://www.mercadopago.com.ar/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/pending-payments), [compra de prueba](https://www.mercadopago.com.ar/developers/es/docs/subscriptions/integration-test/payment-approval), [credenciales](https://www.mercadopago.com.ar/developers/es/docs/your-integrations/credentials), [identidad de usuarios de prueba](https://developers.mercadolibre.com.ar/consulta-usuarios), [notificaciones](https://www.mercadopago.com.ar/developers/es/docs/links-and-debts/additional-content/your-integrations/notifications/webhooks).
