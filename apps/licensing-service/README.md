# Servicio de licencias por comercio

API independiente para emitir permisos Ed25519 de Delta Nube Gastronomía. El panel privado permite administrar comercios, vigencias, cortesías y pagos manuales. El módulo opcional Mercado Pago es **exclusivamente de prueba**: no cobra ni otorga permisos reales. No utiliza los datos del POS. Requiere Node.js >=22.13 (usa `node:sqlite`). Ver [cómo probar el panel y las suscripciones](docs/COMERCIOS_Y_COBROS_DE_PRUEBA.md).

El registro público otorga 20 días a las altas nuevas desde la primera activación autenticada, salvo que ya exista una vigencia paga previa al primer ingreso: esa vigencia se conserva sin iniciar/reiniciar trial. La migración SQLite conserva 30 días para trials y enlaces de alta existentes, incluso pendientes, y el validador de leases acepta ambos plazos para compatibilidad.

## Configuración y ejecución

**Gemini (opcional):** el servidor puede interpretar preguntas del POS con cupos por comercio y operador, sin recibir reportes ni PIN. Ver [activación de Consultar con IA](../../docs/POS_IA.md) para la ubicación del secreto, el override de Docker y una prueba controlada.

Construir desde la raíz del monorepo con `pnpm install`, `pnpm --filter @gastronomy/licensing build` y `pnpm --filter @gastronomy/licensing-service build`; ejecutar `pnpm --filter @gastronomy/licensing-service start`.

Definir `DB_PATH` como ruta absoluta; `ADMIN_TOKEN_FILE` como ruta a un archivo con secreto de al menos 32 bytes; `LEASE_PRIVATE_KEY_FILE` como ruta a una clave privada Ed25519 PEM; opcionalmente `HOST` y `PORT` (predeterminados `0.0.0.0` y `8097`). Los secretos se leen desde archivos solo en el entrypoint, no se imprimen ni se devuelven. Proteger esos archivos y limitar la red al administrador.

Para aprovisionar sitios públicos y/o la aplicación de mozos, montar secretos aleatorios distintos de `ADMIN_TOKEN` (mínimo 32 bytes) mediante `WEB_SITE_PROVISION_SECRET_FILE` y `WAITER_PROVISION_SECRET_FILE`. El secreto waiter puede omitirse para reutilizar `WEB_SITE_PROVISION_SECRET`; también puede configurarse independientemente sin habilitar aprovisionamiento de sitios. El servicio sólo emite `waiterTicket` junto a credenciales de una licencia activa y vigente después de probar la posesión de la clave de una instalación aprobada; tickets de sitio y de mozos usan audiencias firmadas separadas.

### Correos de suscripción (opcional)

El servicio central puede enviar [avisos de vencimiento y confirmaciones de pagos manuales](docs/COMERCIOS_Y_COBROS_DE_PRUEBA.md#correos-de-suscripción) sin abrir el POS. Requiere `SUBSCRIPTION_EMAILS_ENABLED=true` y el [SMTP del servicio](../../docs/REGISTRO_Y_PRUEBA_GRATUITA.md#configuración-del-servicio-de-licencias). Está apagado por defecto y es independiente de `PUBLIC_REGISTRATION_ENABLED`. Al activarlo, el servicio revisa las vigencias de **todas las cuentas elegibles de su base**. No apuntar una prueba a datos ni destinatarios reales.

## Operación manual

Usar `Authorization: Bearer <secreto>` para endpoints `/admin/*`. Para operaciones manuales, usar el CLI: lee el secreto desde el archivo indicado y nunca lo acepta como argumento ni lo imprime. `LICENSE_API_URL` permite configurar otra URL.

```text
node apps/licensing-service/dist/admin-cli.js create /run/secrets/admin-token "Comercio Ejemplo" 2027-01-01T00:00:00.000Z
node apps/licensing-service/dist/admin-cli.js list /run/secrets/admin-token
```

La respuesta entrega `activationCode` una sola vez; distribuirlo por canal seguro. El hash SHA-256 queda en SQLite. `POST /v1/activate` recibe `{ "code", "installationId" }`; el primer uso liga ese código a una instalación y repetirlo para la misma instalación es seguro. Otra instalación recibe conflicto. `POST /v1/verify` recibe `{ "token", "installationId" }` y devuelve un permiso actualizado si hubo renovación.

Renovar con fecha absoluta exclusiva (no se acumula sobre la fecha previa ni puede acortar una vigencia existente), motivo y clave de idempotencia única:

```text
node apps/licensing-service/dist/admin-cli.js renew /run/secrets/admin-token LICENCIA_ID 2027-02-01T00:00:00.000Z "Pago manual recibido" pago-2027-01-001
```

Repetir igual idempotencyKey + licencia + fecha no extiende otra vez. Una reutilización con distinta licencia/fecha se rechaza. `GET /admin/licenses` lista hasta 1000 licencias, comercio, instalación, fecha, revisión y estado; `GET /health` comprueba disponibilidad. El límite fijo de payload es 16 KiB y hay rate-limit por IP que incluye autenticaciones inválidas.

No se exponen endpoints de suspensión ni eliminación en este MVP. Mantener backups de SQLite y claves fuera del contenedor; rotar y respaldar la clave con un procedimiento coordinado con clientes antes de sustituirla.

Las imágenes Docker fijan Node 22 mediante digest (runtime validado: 22.23.3). No incorporan dependencias de build al runtime: sólo el `dist` del servicio y la librería en la ruta ESM de resolución. Corren como `node`, con `/data` persistente y secretos montados de sólo lectura. El healthcheck usa `fetch` del propio Node. El despliegue VPS usa `docker/licensing/Dockerfile.runtime` con artefactos ya compilados y validados; no recompila el POS en el servidor.

Consultar `docs/LICENSING.md` para estado del despliegue, operación por SSH, DNS/HTTPS, backups y criterios pendientes de distribución.
