# Delta Nube Gastronomía

Aplicación gastronómica desktop, local-first e independiente, diseñada para
integrarse más adelante como módulo de Delta Nube POS.

**Modo Mozo:** carga desde teléfonos con QR presencial y PIN, Wi-Fi o datos y un comandero. Ver [configuración y prueba en el local](docs/MODO_MOZO.md).

**Pedidos simultáneos y Modo Cajero:** borradores de retiro y envío en pestañas, traspaso entre puestos y carga por QR sin cobros. Ver [guía de uso y habilitación](docs/MODO_CAJERO.md).

## Estado actual

Candidato funcional local:

- Electron + React/Vite con apariencia compatible con Delta Nube POS;
- SQLite local en WAL y migración inicial versionada;
- apertura, movimientos y cierre protegido de caja;
- día comercial fijado por apertura;
- salón con vista clásica y plano editable por sectores, figuras decorativas,
  mesas libres/ocupadas,
  formas, tamaños y posiciones persistentes;
- pedidos de salón, para retirar y envío, con borrador separado del estado operativo;
- vistas operativas de Pedidos y Salón limitadas al turno de caja actual, con el histórico preservado en Informes;
- productos, categorías y tres listas de precios;
- snapshots históricos de producto/precio;
- pizza mitad y mitad (`HALF_PLUS_HALF` / `MOST_EXPENSIVE`);
- modificadores completos o por media pizza, con snapshot de precio;
- descuentos porcentuales o fijos autorizados por PIN;
- stock opcional en milésimas, con descuento y restitución transaccional;
- clientes y direcciones principales, con alta directa desde un pedido para retirar o envío;
- horario prometido con demoras rápidas o fecha/hora programada, alertas y
  autocompletado de clientes con espera de 0,1 segundos, primera coincidencia y navegación por flechas, `Tab`, `Enter` o clic;
- cobros simples y mixtos con efectivo recibido, cálculo de vuelto y acciones atómicas de cobro/cierre o cobro/entrega;
- devolución total por línea de pago con PIN, movimiento inverso de caja, auditoría e idempotencia;
- impresión térmica desacoplada con perfiles Comanda/Cuenta, papel 58/80 mm, impresora, copias, plantilla, cola/historial y reintento idempotente;
- cancelación con PIN, auditoría y eventos de dominio;
- configuración modular;
- dashboard e informes básicos;
- **Preguntale al POS**, en la barra superior: buscador de diez preguntas de caja, ventas y operación. Muestra las consultas permitidas para el usuario y responde con datos del equipo, sin internet, sin servicios de IA y sin modificar pedidos ni caja;
- **Consultar con IA** (opcional): interpreta otras formulaciones con Gemini, bajo cupos del servidor. [Configuración, límites y manejo de la clave](docs/POS_IA.md);
- exportación de ventas a CSV UTF-8 con BOM;
- repartidores como identidades operativas sin pantalla ni PIN propio, asignación en envíos y panel de caja con entregas, ganancias y horarios de rendición;
- usuarios por rol/capacidad, cambios protegidos y auditoría consultable limitada a eliminaciones y acciones sensibles;
- informes por rango, producto, categoría, hora, mozo, caja y envíos;
- backup SQLite consistente y restauración con rollback de emergencia;
- licencias manuales con permiso firmado, prioridad del período abonado offline,
  tres días de gracia y modo consulta/recuperación al vencer; activación y
  verificación desde Configuración → Licencia (operación: `docs/LICENSING.md`);
- navegación, atajos y búsqueda clasificada por código/prefijo/palabras;
- carga rápida con búsqueda por nombre, código o ID, espera de 0,1 segundos y lista navegable con flechas, Tab o clic;
- operaciones masivas transaccionales para categoría, estado y variación de precios por canal;
- benchmark reproducible de 2.500 pedidos;
- instalador NSIS x64 generado y smoke testeado.

La base arquitectónica queda lista para pruebas con impresoras físicas y la
integración posterior dentro de Delta Nube POS.

## Requisitos

- Node.js 22 o superior.
- pnpm 10.33 (`corepack enable`).
- Windows para el instalador desktop.

## Instalación

```powershell
pnpm install
```

## Desarrollo

Para revisar rápidamente el frontend con datos de prueba, sin Electron ni reinstalaciones:

```powershell
pnpm dev:demo
```

Luego abrir [http://localhost:5173](http://localhost:5173). Los cambios se actualizan en caliente y los datos quedan aislados en el navegador.

En dos terminales:

```powershell
pnpm dev:web
pnpm dev:desktop
```

`dev:desktop` recompila el módulo nativo SQLite para la ABI de Electron. En
desarrollo se carga un catálogo inicial genérico. Producción comienza sin
productos y conserva sólo categorías, mesas, listas y medios configurables.

## Verificación

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm benchmark
pnpm test:e2e
```

`test:e2e` compila la aplicación, reconstruye SQLite para la ABI de Electron y
ejecuta flujos reales de escritorio en un perfil temporal aislado.
`benchmark` crea y elimina una base temporal de alto volumen.

## Instalador Windows

**Para que las próximas versiones puedan actualizarse desde el POS**, seguir la
[guía de Windows x64 con firma Ed25519](docs/qa/WINDOWS_STABLE_UPDATES.md).
Usar `dist:stable:win` con la clave **pública** estable y su huella. Ni un push ni
`dist:win` habilitan ese canal. Desde 0.1.50 hace falta una primera instalación
manual. Mac continúa con distribución manual.

Para crear un instalador Windows **sin actualización automática**:

```powershell
pnpm --filter @gastronomy/desktop-shell dist:win
```

El artefacto se genera en
`apps/desktop-shell/release/Delta Nube Gastronomía Setup <versión>.exe`. El comando
recompila primero SQLite para la ABI exacta de Electron.

## Cargas pendientes entre secciones

La navegación lateral queda accesible durante la carga de mesas y pedidos.
Al cambiar de sección desde **Salón** o **Pedidos**, la carga queda pendiente:
al volver se recuperan el mismo editor, los campos ingresados y los diálogos
hijos abiertos, con su foco y posición de desplazamiento. Cada sección conserva
su propia carga durante la sesión de la aplicación.

Navegar no confirma, imprime, cobra ni descarta la carga. Cerrar o cancelar sigue
siendo una acción explícita; las operaciones de guardado en curso conservan su
protección y recargar o cerrar la ventana sigue avisando si hay cambios sin guardar.

## Pedidos con fecha y hora

En un pedido para retirar o envío, elegir **Fecha y hora** conserva el horario seleccionado aunque se refresquen los datos mientras se completa el formulario. La comanda y la cuenta muestran **PEDIDO PROGRAMADO**, fecha completa y hora destacadas en un recuadro de alto contraste, apto para papel térmico de 58/80 mm. La impresión utiliza la hora guardada del pedido, en Buenos Aires; **Demora rápida** mantiene el formato habitual de entrega.

## Envíos, repartidores y cierre de caja

- En **Configuración → Opciones operativas**, activar **El cobro del envío corresponde al repartidor** habilita las liquidaciones. Elegir **Acumular en Repartidores** para pagar los envíos desde esa sección, o **Pagar al cobrar pedido** para abonarlos al cobrar.
- Para pagar desde **Repartidores**, seleccionar los movimientos pendientes, revisar el importe que sale de caja, ingresar el PIN y confirmar. El pago se registra como egreso de efectivo y reduce el efectivo esperado del turno donde se paga, aunque el cliente haya abonado por transferencia.
- Si la opción está desactivada, el negocio conserva el cobro del envío: no genera una deuda por ese importe. Si el repartidor cobra al cliente, debe rendir al negocio el total, incluido el envío.
- La opción queda guardada con el primer pago del pedido. Cambiarla después no altera ese pedido ni rendiciones históricas pendientes.
- El informe, la vista previa y el ticket de cierre desglosan los egresos en efectivo, incluidos los pagos a repartidores. Las ventas por medio de pago siguen mostrando ventas: no deben confundirse con el efectivo disponible. El arqueo es del turno completo, aun cuando se filtren las ventas del informe.

## Autorizaciones locales

El modo standalone no presenta login por turno. **Antes de operar por primera
vez**, el administrador debe reemplazar su PIN inicial por uno propio. El PIN
inicial es `1234` salvo que se haya configurado otro al crear la base. El cambio
se hace también en instalaciones existentes que aún tienen el PIN pendiente;
no se vuelve a pedir en cada arranque. Cada persona debe usar su propio PIN.

Los retiros, ajustes negativos y egresos manuales de caja, y las operaciones
de gastos de Finanzas, exigen el PIN de una persona con el permiso
correspondiente. En **Auditoría → Operador / autorizante** se puede consultar
quién autorizó el movimiento. Los registros anteriores no se reatribuyen.
Para restaurar una copia de seguridad la caja debe estar cerrada y el PIN debe
pertenecer a un administrador activo **de la base en uso**, no de la copia.

Nunca se persiste el PIN en claro; SQLite guarda un hash bcrypt con costo 12.
Cuando el módulo se integre con Delta Nube POS, deberá reutilizar su login,
sesión, roles y permisos en lugar de crear una autenticación paralela.

## Documentación

- [Referencia del POS](docs/REFERENCE_POS_ANALYSIS.md)
- [Arquitectura](docs/ARCHITECTURE.md)
- [API común de pedidos web: preparación e integración](docs/WEB_ORDERS_API.md)
- [Carta sincronizada y bandeja de pedidos: emparejar un POS con una web](docs/WEB_COMMERCE_POS.md)
- [Alta automática por comercio: subdominios, diseño y preparación del servidor](docs/WEB_SITES_REGISTRATION.md)
- [Portada, carta de ejemplo, ayuda y QR de la carta del comercio](docs/GASTRONOMIA_PORTADA.md)
- [Base de datos](docs/DATABASE.md)
- [Impresión](docs/PRINTING.md)
- [Atajos](docs/KEYBOARD_SHORTCUTS.md)
- [Integración futura](docs/INTEGRATION_WITH_DELTA_NUBE_POS.md)
- [Pruebas de aceptación](docs/ACCEPTANCE_TESTS.md)
- [Backup y recuperación](docs/BACKUP_RECOVERY.md)
- [Matriz de cobertura](docs/COVERAGE_MATRIX.md)
- [Benchmark](docs/PERFORMANCE.md)
- [Modo demostración en navegador](docs/MODO-DEMO.md)
- [Auditoría integral de flujos](docs/FUNCTIONAL_FLOW_AUDIT.md)
