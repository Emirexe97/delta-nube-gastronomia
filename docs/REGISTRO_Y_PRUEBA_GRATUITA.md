# Registro sin tarjeta y prueba de 20 días

**Implementación local, deshabilitada por defecto en el servidor. No publicada.** El registro público, la recuperación por correo y la prueba usan la autoridad existente, sin reemplazar cuentas/licencias anteriores ni activar cobros reales.

## Recorrido del cliente

1. En `/registro/`, deja su correo. Recibe un enlace de un solo uso, válido por 30 minutos.
2. Desde ese enlace elige nombre de negocio y contraseña. **Todavía no empieza la prueba.** No se solicita tarjeta.
3. `/descargas/` muestra sólo instaladores HTTPS que el operador haya configurado; sin enlaces configurados informa que no están disponibles. No genera ni publica archivos.
4. Instala y abre el cliente actualizado. Iniciá sesión con el correo y la contraseña del negocio; después, configurá el PIN del administrador. Las altas nuevas reciben exactamente **20 × 24 horas** desde ese primer ingreso exitoso. Las cuentas/altas pendientes, enlaces de registro emitidos antes de esta política y permisos ya emitidos conservan la promesa previa de 30 días. Necesita Internet para iniciar sesión.
5. Desde **Configuración → Página web** solicita un subdominio disponible y carga su WhatsApp. Se incluye en la prueba, con la misma fecha de vencimiento. No se compra un dominio propio.
6. Puede operar offline con su permiso firmado durante la prueba. Reingresar, recuperar contraseña o reinstalar conservando la identidad no reinicia los días. Cambiar de PC requiere asistencia, como las cuentas anteriores.
7. **Mi cuenta** muestra el plazo, la tarifa mensual en ARS si está publicada y la opción de verificar y copiar los datos de transferencia. La renovación requiere confirmar el pago manualmente desde el panel; el cliente puede usar **Actualizar estado** sin salir de su cuenta. Hay avisos dentro del POS a 7, 3 y 1 día del vencimiento. Opcionalmente, la autoridad envía [correos de aviso y confirmación](../apps/licensing-service/docs/COMERCIOS_Y_COBROS_DE_PRUEBA.md#correos-de-suscripción) al correo de la cuenta.
8. Al vencer se bloquean las ventas nuevas. Con una caja ya abierta se pueden resolver los pedidos previos y cerrar el turno con los controles habituales. No se borra la base local. La carta muestra «Sitio pausado» y no acepta nuevos pedidos. Una renovación manual real conserva la licencia, los datos y la dirección; al verificar desde el POS se actualiza la vigencia del sitio.

**No hay tres días adicionales para el trial.** La gracia de licencias pagas/anteriores se mantiene. No se ha implementado checkout de producción, débito automático ni una política automática de eliminación/reutilización de subdominios. La contratación continúa mediante administración hasta completar ese trabajo; Mercado Pago sandbox no acredita licencias reales.

La migración SQLite agrega `duration_days` con valor predeterminado 30 para trials existentes, cuentas pendientes y enlaces de registro emitidos pero aún no completados; las nuevas solicitudes de registro reciben 20. El validador de permisos acepta ambos plazos durante la convivencia de permisos previamente emitidos con los nuevos. Al completar el alta, el portal muestra el plazo conservado por el enlace verificado.

Si se carga una vigencia paga antes del primer ingreso al POS, se conserva y se entrega como permiso pago: no se la reemplaza por el trial ni se reinicia ese trial después. El panel muestra el estado pago/gracia/vencido correspondiente y el permiso pago no requiere el cliente compatible con trials de 20 días.

## Habilitación: requisitos antes de producción

### Del instalador al primer cobro

En el primer inicio, iniciá sesión con la cuenta del negocio y configurá el PIN del administrador. El **Tutorial** se ofrece después de la activación. Usá los ejemplos para practicar sin crear ventas ni imprimir; podés omitirlo o retomarlo desde **Configuración → Tutorial**. Su progreso es independiente de la preparación del comercio.

#### Resumen → Preparar mi local

La guía se ofrece con licencia activa y permiso de configuración mientras la base no tenga cobros de venta. No es obligatorio recorrerla para operar. Muestra los pasos según los datos reales del POS:

1. **Local.** Revisá el nombre visible y las modalidades en Configuración → General. Si se muestra el nombre de la cuenta como sugerencia, usá el botón para copiarlo y **Guardar configuración** para aplicarlo. Con al menos una modalidad activa, **Usar valores actuales** permite conservar el nombre de fábrica sin escribir preferencias comerciales.
2. **Carta.** En Productos, creá un producto o usá la importación CSV si tenés permiso. Hace falta una categoría activa, un producto activo y un precio positivo en una modalidad habilitada.
3. **Caja.** Abrí el turno e ingresá el efectivo inicial, no las ventas previstas.
4. **Pedido.** Elegí una mesa o un pedido de retiro o envío según las modalidades y los precios disponibles. Si hay un borrador, la guía permite retomarlo; no hace falta crear otro.
5. **Cobro.** Con caja abierta, el pedido confirmado con saldo tiene prioridad y se abre en su editor. Los medios de cobro activos se muestran a modo informativo. Al registrar el primer pago la guía se retira, incluso tras un cambio de turno o reinicio.

**Seguir más tarde** contrae la guía; **Continuar configuración** vuelve a desplegarla. Solo se recuerdan localmente estas preferencias de presentación y la elección de mantener los valores actuales para ese usuario y equipo. La guía no guarda una segunda copia de los productos, la caja o los pedidos. Los enlaces abren las pantallas del POS; **Volver a la guía** respeta el aviso de cambios sin guardar.

**Otros ajustes del local** reúne accesos opcionales a impresión, mesas y sectores, usuarios, Modo Mozo y página web según permisos y modalidades. Siguen disponibles desde sus secciones habituales después de la primera venta. La guía no imprime, publica ni crea usuarios por sí misma.

La página de descargas explica cómo elegir Windows x64, Mac Apple Silicon o Mac Intel y cómo pedir instalación asistida si falta el archivo. En la regresión `tests/e2e/self-service-journey.spec.ts` el navegador descarga un archivo inofensivo de prueba; el POS usa Electron y SQLite en un perfil vacío, con activación local, cobro por interfaz y comprobación tras reiniciar offline. Esto no instala un binario comercial, no envía correo externo y no publica servicios.

### Lista para autorizar la publicación

No activar el registro sólo porque compilaron los servicios. Primero validar en staging separado:

- [ ] Cliente nuevo compatible (`trialProtocol: 1` y `supportsTrial20: true` para permisos de 20 días) y servicios de licencias/Pedidos de esta entrega. Los clientes que no interpretan el plazo prometido reciben «actualizar aplicación» antes de vincular el equipo o consumir el trial. El cliente anterior compatible con 30 días sigue sirviendo para esa oferta histórica. Un servicio Pedidos anterior podría ignorar la vigencia del ticket: no mezclar versiones.
- [ ] Instalar y probar los artefactos finales Windows y Mac, firma/notarización y descarga anónima HTTPS. No usar links privados de CI ni URLs temporales. Mantener updater Mac apagado; no afirmar Windows updater operativo por estos cambios.
- [ ] SMTP real, remitente autorizado, SPF/DKIM/DMARC y entrega tanto de registro como recuperación en buzones externos. No se eligió ni contrató proveedor. Validar filtros y entrega: aceptación SMTP no garantiza llegada al inbox.
- [ ] Permitir salida TLS SMTP desde la autoridad (la red Docker interna previa puede impedirla); cambiar topología sólo con autorización y sin exponer la base o administración.
- [ ] Capacidad real: memoria para hashes concurrentes, almacenamiento, tráfico y costo de cartas. No hay medición de carga ni promesa de costo cero.
- [ ] Reglas antibot del edge y observabilidad de envíos/fallos. Los límites de aplicación son conservadores para un piloto; detrás de un proxy los usuarios comparten cupo por IP del socket. No confiar ciegamente en `X-Forwarded-For` para ampliarlo.
- [ ] Textos aprobados de privacidad/condiciones, política de retención, soporte de falso positivo y condiciones/precio de contratación. No se inventaron condiciones comerciales ni consentimiento de cobro.
- [ ] Backup consistente de ambas autoridades y ensayo de retorno; smoke público sin tocar negocios existentes.

## Configuración del servicio de licencias

| Variable                           | Requisito                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_REGISTRATION_ENABLED=true` | Opt-in explícito. Ausente: formularios informan indisponibilidad; API de escritura responde 503. No afecta las activaciones de cuentas existentes. |
| `PUBLIC_REGISTRATION_ORIGIN`       | Origen HTTPS exacto donde se sirven formularios y API, sin path ni slash final. HTTP sólo loopback para ensayos. No se permiten POST cross-origin. |
| `SUBSCRIPTION_EMAILS_ENABLED=true` | Opcional, apagado por defecto. Recordatorios, vencimiento y confirmación de pagos manuales. Reutiliza el SMTP de abajo, sin requerir registro público. |
| `REGISTRATION_SMTP_HOST`           | Host SMTP del operador.                                                                                                                            |
| `REGISTRATION_SMTP_PORT`           | 465 (TLS directo, predeterminado) o 587 (STARTTLS obligatorio). Certificado verificado; nunca TLS inseguro.                                        |
| `REGISTRATION_SMTP_USER`           | Usuario SMTP.                                                                                                                                      |
| `REGISTRATION_SMTP_PASSWORD_FILE`  | Archivo de secreto fuera del repositorio/imagen. No contraseña en argumentos de consola.                                                           |
| `REGISTRATION_MAIL_FROM`           | Dirección simple del remitente autorizado.                                                                                                         |
| `PUBLIC_DOWNLOAD_WINDOWS`          | URL pública HTTPS del instalador Windows compatible.                                                                                               |
| `PUBLIC_DOWNLOAD_MAC_ARM64`        | URL pública HTTPS del DMG Apple Silicon compatible.                                                                                                |
| `PUBLIC_DOWNLOAD_MAC_X64`          | URL pública HTTPS del DMG Intel compatible.                                                                                                        |

La dependencia SMTP está fijada a Nodemailer 10.5.0; no agrega SDK de un proveedor. Se deshabilitan lectura de archivos/URLs de mensajes y logging SMTP. No se imprimen enlaces de recuperación, claves ni contraseñas. El ensayo automatizado captura correos sólo en memoria, **sin enviar correos reales**.

La autoridad sirve `/registro/`, `/recuperar/`, `/descargas/`, `/public-assets/account.{js,css}` y `/public/api/*`. El fragmento estático del portal no captura esas rutas, por lo que siguen al proxy de licencias existente. Conservar `/admin*` bloqueado, `/manage/` privado y las rutas de otros servicios. La web comercial del repositorio `Deltanubeweb` no fue modificada: conectar allí el CTA cuando se autorice publicar.

## Seguridad y límites explícitos

- Flujo email-first: nunca se toma una contraseña elegida por un tercero antes de verificar el correo. Tokens aleatorios, hash en SQLite, TTL, consumo transaccional y borrado de hermanos. El enlace va en fragmento y la página lo quita de la barra; nunca localStorage.
- 20 solicitudes públicas/minuto por IP del socket, 100 solicitudes de envío/24 h globales por instancia de autoridad, cooldown persistente de correo de 60 s, hasta 10.000 tokens vivos. Hashes públicos y envíos tienen concurrencia acotada. Respuestas de solicitud son genéricas, incluso ante fallo SMTP, para no revelar cuentas.
- La contraseña de cuenta se guarda con el scrypt existente, no en texto plano. El inicio del trial y la vinculación del dispositivo son una sola transacción: una carrera entre PCs no concede dos pruebas.
- La identidad criptográfica existente evita volver a probar con otra cuenta **en la misma identidad/instalación**. No es una huella de hardware y no impide que alguien borre su perfil y cambie de correo. No se implementó verificación telefónica ni identificación fiscal ni detección de hardware; no prometer «una prueba por persona/comercio» infalible.
- Para licencias nacidas del trial, `accessUntil` viaja firmado en el ticket de sitio y se persiste en Pedidos. Actualizaciones de vigencia sólo pueden extenderlo; un ticket viejo o legacy no lo acorta ni elimina. Sitios anteriores sin fecha conservan su comportamiento.
- Una suspensión administrativa no implica despublicación inmediata del sitio antes de `accessUntil`; el cambio implementado cierra **vencimiento**, no revocación instantánea. Pago/renovación del sitio requiere que el POS obtenga y transmita ticket fresco. Si falla, reintenta con backoff; no reinicia el trial.

## Unidades de revisión y reversión

| Unidad                       | Archivos / frontera de reversión                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registro verificado y correo | `public-registration.ts`, `public-account-http.ts`, `registration-mail.ts`, rutas públicas/SMTP en `server.ts`, assets públicos y dependencia. Desactivar altas con `PUBLIC_REGISTRATION_ENABLED` sin borrar tablas ni cuentas.             |
| Trial y activación           | `license_trials`, activación y firma en `server.ts`, protocolo `packages/licensing`, DTO/cliente/panel. **No volver al cliente previo para trials activos**: rechaza su permiso sin gracia. Preservar registros de elegibilidad/vigencia.   |
| Subdominio con vencimiento   | Claim `accessUntil`, columna aditiva `tenant_sites.access_until`, guards y refresh. Revertir a Pedidos antiguo retiraría el bloqueo de trial: pausar altas y preservar protección antes de cualquier rollback. No borrar catálogos/pedidos. |

No hacer rollback general de bases ni instalar sobre perfiles reales para comprobarlo. Las pruebas usan puertos loopback, perfiles temporales y claves ficticias.

## Verificación local

```powershell
pnpm typecheck
pnpm build
pnpm --filter @gastronomy/licensing-service test
pnpm --filter @gastronomy/orders-service test
pnpm --filter @gastronomy/web-orders test
node --test apps/desktop-shell/src/licensing.test.ts apps/desktop-shell/src/web-site-provisioning.test.ts
pnpm exec playwright test tests/e2e/public-registration.spec.ts tests/e2e/self-service-journey.spec.ts
```

El journey real une formulario web → correo capturado → cuenta SQLite → UI Electron → licencia trial → subdominio en servicio Pedidos → reinicio offline. No demuestra entrega SMTP externa, descarga/instalación comercial, funcionamiento físico Mac ni cobro real.

### Resultado de esta entrega local (2026-11-14)

- Typecheck y build generales: 11/11 paquetes correctos en ambos.
- Pruebas: licencias/registro 64, Pedidos 52, protocolo web-orders 11, protocolo licensing 9, escritorio 26 y panel web 6, todas aprobadas.
- E2E: 7 aprobadas (4 de registro público, 2 de cuentas existentes y 1 del recorrido real web → Electron → subdominio → reinicio offline).
- Evidencia local en `docs/qa/evidence/self-service-real/` y `docs/qa/evidence/self-service-regression/` (directorios ignorados por Git).
- Sin despliegue, commit, push, cambio de versión ni generación de instaladores. El alta pública continúa sujeta al opt-in y a los requisitos anteriores.
