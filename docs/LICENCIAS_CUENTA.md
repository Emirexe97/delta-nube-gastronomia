# Licencia con cuenta del programa

**Cambio local — 10/12/2026:** al abrir el POS se ingresa con la cuenta del portal. Las altas nuevas ofrecen 20 días desde el primer ingreso exitoso, sin tarjeta; se respeta el plazo de 30 días de altas anteriores. No está publicado. Ver [Registro y prueba gratuita](REGISTRO_Y_PRUEBA_GRATUITA.md) para configuración, límites y verificaciones. La descripción de alta exclusivamente administrativa de abajo corresponde a la entrega anterior; sigue disponible y no se migra automáticamente.

Para administrar comercios con o sin correo, registrar pagos manuales u otorgar cortesías, ver [Panel por comercio y cobros de prueba](../apps/licensing-service/docs/COMERCIOS_Y_COBROS_DE_PRUEBA.md). El ensayo de Mercado Pago nunca renueva el permiso firmado.

La cuenta es propia de Delta Nube Gastronomía, independiente del catálogo web y de los usuarios/PIN de caja y mozos. Cuando se usa alta asistida, un administrador crea el correo y la contraseña sobre una licencia existente desde el panel privado, **Crear cuenta**. **Restablecer contraseña** exige verificar al titular y registrar un motivo; no permite consultar la contraseña anterior. Cuando el registro público está habilitado, también se puede crear la cuenta y recuperar la contraseña desde los enlaces del inicio.

## Activación

En una instalación nueva, **Iniciar sesión** aparece antes del PIN del administrador. Ingresar correo y contraseña del negocio. El servidor valida credenciales y una prueba firmada por el equipo. La primera activación vincula atómicamente una licencia, una cuenta y una PC. Repetirla desde el mismo equipo no consume otra licencia. Una segunda instalación, otra clave que intente reutilizar el identificador o un dispositivo rechazado explícitamente no sustituyen el vínculo existente. El cambio de PC requiere intervención de administración; no hay transferencia automática.

El equipo guarda el permiso firmado y la clave privada protegida por el almacenamiento seguro del sistema; **no guarda la contraseña de la cuenta**. La sesión y el permiso local se conservan al reiniciar el programa o la PC. **Cerrar sesión** vuelve al ingreso y bloquea la operación local; no borra ventas, no cierra la caja ni reinicia la prueba. Mientras hay sesión, la caja funciona sin Internet durante la vigencia del permiso: la prueba no tiene gracia y el plan abonado conserva su gracia contractual. La verificación demorada por sí sola no bloquea un período abonado. Vencimiento, suspensión recibida o problemas de integridad/reloj mantienen las restricciones existentes. Una suspensión remota no puede conocerse instantáneamente si la PC está desconectada.

## Mi cuenta, avisos y cambios del superadmin (local, 11/12/2026)

- Con sesión del negocio, **Sistema → Mi cuenta** reemplaza la pestaña técnica de licencia: muestra negocio, correo, plan, estado, vencimiento, última verificación y acceso a recuperación. Las instalaciones anteriores sin vincular conservan su vía de habilitación.
- El POS muestra un aviso no bloqueante a **7, 3 y 1 día** del fin de la prueba o de la vigencia abonada. En la gracia de pago informa el límite para seguir vendiendo. Los [correos automáticos del servidor](../apps/licensing-service/docs/COMERCIOS_Y_COBROS_DE_PRUEBA.md#correos-de-suscripción) se habilitan por separado. Con tarifa publicada, el aviso enlaza a **Mi cuenta**. Sin tarifa, **Contratar suscripción** y **Renovar suscripción** abren el contacto oficial.
- En **Mi cuenta**, el precio es mensual y en ARS. **Ver datos para transferir** vuelve a verificar el destino antes de mostrar titular, banco o billetera, alias y/o CBU/CVU. Se puede copiar cada dato. La vista se oculta tras cinco minutos. Si falla la verificación, se oculta el destino y se mantiene el canal de contacto. No hay débito ni acreditación automática.
- Para publicar, editar o retirar los datos globales, usá **Comercios → Precio mensual y transferencia** en el [panel privado](../apps/licensing-service/docs/COMERCIOS_Y_COBROS_DE_PRUEBA.md).
- El superadmin registra un pago ya recibido en **Comercios → Ver detalle → Registrar pago ARS**, con importe, vigencia y motivo. **Cargar cortesía** extiende la vigencia sin registrar dinero. Los planes sin vencimiento no muestran cuenta regresiva ni ofrecen renovar. La activación/suspensión se gestiona por separado. Un pago no levanta una suspensión y reactivar por sí solo no modifica fechas.
- **Actualizar estado** pide una nueva verificación al servidor sin salir de la cuenta. El POS también verifica en segundo plano. Si no hay conexión, muestra el último estado guardado, no confirma una renovación y conserva el permiso firmado hasta su propio límite.
- Si vence con caja abierta, se habilita exclusivamente el [final de turno](LICENSING.md) para lo que ya estaba en curso. Una suspensión recibida no da esa excepción.

Las licencias y clientes anteriores conservan sus endpoints de código y solicitud manual; no se migra ni invalida su información automáticamente. Cambiar la contraseña impide futuros ingresos con la anterior, pero no borra un permiso offline ni cambia el equipo vinculado. Para suspender una licencia se usa la acción separada **Suspender**.

## Cambio de PC

En la nueva PC, un intento de ingreso con la cuenta correcta y una prueba firmada del equipo genera una solicitud si ya hay otra PC vinculada. No se entrega acceso mientras está pendiente. La solicitud dura 24 horas; cambiar la contraseña invalida las pendientes. Un nuevo intento con el mismo equipo dentro del plazo reutiliza la solicitud.

En el panel de superadmin, abrí **Solicitudes recientes → Revisar cambio** o el detalle del comercio. Antes de aprobar:

1. Comprobá con el titular la identidad de las dos PC y que se haya dejado de operar en la anterior. Pedí que cierren caja y conserven [una copia fuera del equipo](BACKUP_RECOVERY.md#mudanza-a-otra-pc) si aún tienen acceso.
2. Si los datos coinciden, marcá la confirmación, escribí el motivo y elegí **Aprobar cambio de PC**. Si no, usá **Rechazar** y registrá el motivo; el equipo anterior seguirá vinculado.
3. Pedí que inicien sesión otra vez en destino. La operación no registra un pago, no altera el vencimiento ni la suspensión y no comienza otra prueba. El panel registra quién decidió y por qué.

La PC retirada recibe una denegación firmada al volver a verificar la licencia. No se borran datos en forma remota. **Sin conexión puede seguir operando hasta que verifique o venza su permiso local.** Evitá operar en paralelo: no se sincronizan los movimientos que queden fuera de la copia.

Prueba local: `tests/e2e/pc-migration.spec.ts` usa dos perfiles descartables, correo simulado, una autoridad de prueba y el panel en loopback.

## Seguridad y operación

- Contraseñas de cuenta de Caja de 8–128 caracteres y hasta 512 bytes UTF-8 al crear o restablecer. El mínimo de 8 se publicó en la autoridad de producción el 21/11/2026, sin habilitar el registro ni la recuperación públicos. No cambia el límite de la contraseña administradora ni el PIN del personal. Hash scrypt separado del formato histórico del panel, comparación constante, respuestas genéricas, cuotas por IP/correo y concurrencia de hash acotada. Parámetros de hash basados en [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt).
- API administrativa: `POST /admin/accounts` con token privado; panel: `POST /manage/api/accounts` con sesión, origen y CSRF. No copiar token ni contraseñas en argumentos de consola, QR o logs.
- Activación: `POST /v2/accounts/activate`, con desafío de propósito `lease`. Renovación posterior: prueba del dispositivo en `/v2/devices/lease`, sin reenviar contraseña.
- Una única instancia de autoridad/SQLite; respaldar base y clave firmante de forma segura. Las cuotas en memoria requieren controles adicionales del proxy si se cambia la topología.
- Cuenta de licencia y servicio Mozo no sustituyen HTTPS en producción. El teléfono nunca recibe credenciales de licencia.

## Estado de esta entrega

Implementación y pruebas locales; **no desplegada en hosting/VPS ni incluida en un instalador nuevo**. La configuración de licencia empaquetada no se cambió. Para el piloto aislado de esta PC, consultar [PRUEBA_LOCAL_CUENTA_MOZO.md](PRUEBA_LOCAL_CUENTA_MOZO.md). La autoridad y cuenta ficticias del piloto no habilitan negocios reales.

## Verificación y reversión

Las pruebas cubren activación con UI real de Electron, reinicio con autoridad apagada y pedido/cobro local; también firma, clave/instalación incorrectas, rechazo previo, carrera de dos PCs, contraseña incorrecta, timeout/body excesivo, sesiones/CSRF, persistencia y compatibilidad legacy. El circuito Mozo existente prueba respuesta perdida, agregados, impresión fallida, revisión >60 s y confirmación repetida con impresora simulada. Papel y conectividad del teléfono físico se validan aparte.

Reversión de esta unidad: retirar los métodos de cuenta, UI de cuenta y rutas/tablas nuevas (con respaldo previo); conservar rutas legacy y permisos firmados. El piloto es independiente y se detiene cerrando su ventana; no sobrescribe datos ni configuración de la aplicación habitual.
