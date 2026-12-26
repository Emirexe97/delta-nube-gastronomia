# Delta Nube Gastronomía · Continuidad del plan y actualización del POS

**Corte: 17 de diciembre de 2026 · Argentina.** Documento para retomar en otro chat. El estado de los servicios públicos corresponde a la última prueba documentada, no a una consulta en vivo de hoy.

> **Decisión:** migración y recuperación aprobadas en laboratorio con una salvedad: el asistente de la 0.1.50 original no restaura copias de puestos compartidos. El candidato local lo corrige y se ensayó una vuelta atrás en frío en otro perfil. **No instalar todavía en la caja de trabajo.** Faltan regresión general y validación del paquete definitivo y su rescate. [Informe y evidencia](../qa/ACTUALIZACION_0_1_50_RECUPERACION.md).

## 1. Para abrir el próximo chat

Copiar este bloque junto con el archivo:

> Continuamos Delta Nube Gastronomía. Leé este informe y el AGENTS.md vigente. Primero verificá qué cambió desde el corte. El ensayo de actualización y recuperación desde 0.1.50 ya se hizo. Leé el informe, aislá los archivos del candidato, verificá que se pueda compilar en limpio y completá la regresión. No confíes únicamente en el asistente viejo para restaurar un puesto compartido. No uses la instalación, la base ni las cuentas reales. Dejá pendientes las pruebas que requieran mi intervención. No hagas commit, push, cambios de versión, instaladores, despliegues ni activaciones sin mi pedido explícito. Si algo requiere permiso, documentalo y seguí con lo independiente. Mantené las pantallas simples y fluidas. Si retomamos funciones, el punto abierto es el 12 y el siguiente del plan es el 13, Horno y pase.

- **Proyecto:** Delta Nube Gastronomía. Rama observada: `main`, último commit al iniciar el ensayo `91b81a9`. [Instrucciones](../../AGENTS.md) · Plan original de 30 propuestas en el archivo local `output/Delta-Nube-Prioridades-2026-12.md`.
- **Importante si cambiás de PC:** este archivo transmite contexto, no el código. El trabajo local contiene cambios sin confirmar y archivos nuevos sin seguimiento, incluidos módulos fiscales, pruebas y `.github/workflows/validate.yml`. Clonar solo el último commit no reproduce lo probado. No borrar el trabajo previo ni agregar en bloque perfiles, salidas de pruebas, bases o secretos.
- **Dos caminos separados:** se puede preparar una actualización operativa con QR desactivado y sin emisión fiscal real. Homologar ARCA, habilitar cobros reales y publicar servicios son decisiones independientes. No hace falta completar las 30 propuestas para actualizar.

## 2. Qué falta antes de actualizar

El ensayo inicial se hizo antes de asignar [la versión 0.1.51](2026-12-17-release-0-1-51.md). El paquete archivado de Windows de la 0.1.50 (6fce234) tiene esquema **64**, comprobado al ejecutarlo en un perfil ficticio. El commit 91b81a9 llega a **65** (cajero móvil); el de trabajo llega a **70**: 66 QR, 67 IVA histórico, 68 simulador, 69 comprobantes y permisos, 70 señas y reparto de precios mixtos. Son versiones de la base, no números del programa.

### Sin intervención del titular

- [ ] **Aislar el candidato.** Inventariar cambios funcionales, pruebas y archivos no registrados; separar artefactos y datos privados. Comprobar que el conjunto seleccionado se puede construir en limpio, sin depender de archivos de esta PC.
- [ ] **Validación completa.** Repetir tipos, compilación, todas las pruebas de base de datos y los recorridos críticos de escritorio. Incluir caja y cierre, salón, stock, comandas, web, operador y permisos, copias, QR apagado y fiscal desactivado. Verificar que una regresión bloquee la validación. El flujo de GitHub está preparado localmente; no darlo por ejecutado en remoto.
- [x] **Migrar una instalación ficticia representativa.** ASAR de Windows 0.1.50 → código de trabajo. Verificados pedidos, cobros mixtos, seña, descuento, anulación, turnos, stock, permisos, PIN, configuración, acceso sin red y ausencia de IVA inventado. Venta posterior y cierres con diferencia $0. También se repitió el control desde 0.1.47.
- [x] **Probar recuperación en laboratorio.** Fallo forzado en la 70, reintento, cortes al cobrar, espacio insuficiente simulado, copia automática, traslado y restauraciones. El candidato corrigió el bloqueo al restaurar puestos compartidos. La 0.1.50 original acepta la copia individual; para la compartida funcionó el arranque en frío en un perfil vacío, no su asistente. No usar nunca la base migrada con el programa anterior. Conservar y conciliar ventas posteriores.
- [x] **Registrar el ensayo local.** [Informe 0.1.50 y recuperación](../qa/ACTUALIZACION_0_1_50_RECUPERACION.md). No equivale a la aprobación de salida. La [prueba anterior con instaladores](../qa/WINDOWS_VM_NSIS_QA_20261212.md) fue 0.1.38 → 0.1.39.

### Solo tras autorización de versión y distribución

- [ ] Generar una versión nueva y los instaladores correspondientes de Windows y Mac. Probar el **paquete exacto** en una PC o máquina virtual aislada: instalación limpia, actualización sobre 0.1.50, reinicio, licencia, impresoras, recuperación y desinstalación/reinstalación sin perder el perfil. Registrar las huellas de los paquetes probados. Ensayar con soporte la vuelta atrás de un puesto compartido sin depender de la restauración integrada de la 0.1.50 original.
- [ ] **Windows:** desde 0.1.50 el primer salto requiere instalación manual. El [canal estable](../qa/WINDOWS_STABLE_UPDATES.md) no se considera activo hasta configurar y verificar firma, servidor HTTPS y una actualización real N → N+1. Descarga en segundo plano, instalación confirmada con caja cerrada. **Mac:** DMG manual; mantener deshabilitada la actualización automática.
- [ ] **Primer local:** acordar una ventana sin ventas, cerrar caja, resolver pedidos e impresiones pendientes, hacer una copia externa verificada y conservar la versión anterior. Con autorización, ensayar primero sobre una copia protegida y aislada del negocio. Recién entonces actualizar un puesto y comparar los totales antes de reabrir.

**Frenar la salida** ante un solo cobro o pedido duplicado, una comanda extra, una diferencia de caja o stock sin explicar, pérdida de datos, permisos ampliados por error, problemas de licencia o una copia que no se pueda restaurar. No reinstalar a ciegas ni repetir cobros dudosos.

## 3. Pruebas que necesitan tu intervención o la del local

No iniciarlas automáticamente. Distinguir las que requieren al titular de las que puede hacer una persona del equipo con el equipamiento adecuado.

| Pendiente | Qué se necesita | Qué tiene que quedar comprobado |
|---|---|---|
| **Mercado Pago · archivo del vendedor** | El titular descarga el CSV original de **Liquidaciones** con movimientos ya liberados, sin editarlo. Usarlo localmente, fuera del repositorio. | En una base aislada, **Gestionar QR → Revisar CSV**. Validar columnas, moneda, bruto, neto, débitos, exclusiones y repetidos. Primero descartar. Si no hay pagos de este POS, solo valida el formato, no una conciliación real. |
| **ARCA · homologación identificada** | Perfil de desarrollo persistente y separado. El titular gestiona en WSASS de prueba la solicitud generada por ese perfil, el certificado público y la autorización a `wsfe` para el emisor. | En **Homologación ARCA → Elegir certificado y verificar**, autenticar y consultar punto activo, clases y última numeración. Es de solo lectura, no emite. No copiar claves del POS de kioscos ni compartir claves fiscales, certificados, PIN o códigos en el chat. |
| **Criterio de facturación** | Titular y responsable contable validan alícuotas, señas, facturas previas externas, descuentos, combos y correcciones. | Acordar ejemplos y resultados esperados. El criterio del simulador no implica aprobación fiscal. Si ya existe una factura externa de seña, no marcarla como sin facturar. |
| **Comandera y cocina** | Impresora, papel, operador y cocina reales, usando pedidos de prueba. | Legibilidad, corte, copias, altas, bajas, notas, cambios y recuperación sin duplicados. Probar copia de comprobante sin valor fiscal. Marcar por separado **Llegó el papel** y **Cocina dio el OK**. El controlador no demuestra recepción. |
| **Cajero móvil** | Primero hay que publicar el servicio compatible con autorización. Después, un teléfono real, caja de prueba abierta y vínculo del empleado. | Abrir dos borradores, traspasar uno, confirmar, cortar y reconectar, verificar una sola comanda y revocar el dispositivo. **Toma pedidos; no cobra desde el teléfono.** |
| **Recuperación física** | Unidad externa y otra PC de prueba. Coordinar el traslado de licencia si corresponde, sin desactivar el puesto real. | Verificar copia, restaurar, reiniciar, cotejar datos y medir el tiempo hasta la primera venta ficticia. El ensayo anterior usó dos perfiles en una sola PC. |
| **Piloto en turno** | Equipo del local y dos turnos comparables. | Medir errores y consultas por 100 pedidos, antigüedad de pendientes, tiempos de cocina y cortes aparte. Probar hora pico y última unidad sin exponer clientes ni comprometer ventas. |

**No confundir con pruebas ya hechas:** el comprador oficial de prueba aprobó el QR de **$1.800** sin alterar saldo ni caja. Se canceló con el proveedor otro QR de **$4.500**, sin pago. No hay que volver a escanearlos. Los cortes y las liquidaciones se ensayaron con datos controlados. El ejemplo público de Mercado Pago no es el CSV de un vendedor. La respuesta de conectividad de ARCA tampoco equivale a autenticación del emisor.

**Solo si se decide pasar a producción, con autorización aparte:** completar la vinculación del vendedor antes de ofrecer QR a terceros. Acordar monto y devolución de una operación controlada y comprobar su liquidación efectiva. Para facturación real, terminar primero la integración y las pruebas oficiales. Este documento no autoriza mover dinero, emitir comprobantes ni tocar servicios públicos.

## 4. Estado de las 30 propuestas

Los números y prioridades corresponden al plan original. **P0** = calidad para publicar; **P1** = candidato a piloto; **P2** = condicionado a necesidad o dependencia; **P3** = exploración. Las propuestas no son compromisos de implementación. “Local” significa disponible en desarrollo, no necesariamente en el programa instalado.

### 01–12 · Trabajo iniciado y pendientes de cierre

| ID | Punto | Estado y próximo paso |
|---|---|---|
| 01 · P0 | Migraciones reproducibles | Corregida la reconstrucción de bases antiguas que repetía la columna de modo de cajero. Pasó 64 → 70 desde el ASAR 0.1.50 con fallo y reintento. Falta repetir con instaladores y documentar el rescate asistido. |
| 02 · P0 | Pruebas por cambio | Flujo de validación local preparado. Falta comprobarlo en un entorno limpio y demostrar bloqueo ante regresión. |
| 03 · P1 | Comanda de cambios | Implementada por diferencias y revisión. Falta prueba física de **Enviar cambios** y de reintentos. |
| 04 · P1 | Horarios web | Franjas, excepciones, corte y sincronización probados en piloto HTTPS. Falta la ruta productiva de alta y mantenimiento que se detalla abajo. |
| 05 · P1 | Bandeja con hora | Distingue cero de falta de actualización. Revalidar corte y reconexión en el candidato de entrega sin perder una edición. |
| 06 · P1 | Pendientes por rol | Web, impresiones dudosas y borradores, según permisos. Medir en turno si baja la demora de resolución. |
| 07 · P1 | Vuelta a operar | Se corrigió y probó restaurar con bloqueo y sin reactivar celulares. Faltan el simulacro físico y el rescate con el paquete definitivo. |
| 08 · P1 | Hora pico | Probada la competencia por la última unidad desde web, salón y teléfono, con alternativas. Repetir en la red del piloto. |
| 09 · P1 | Diagnóstico de turno | Panel local disponible. Contrastar impresora, móvil, tienda, copia y última consulta con fallos reales controlados. |
| 10 · P1 | Medición de comandas | Tiempos por etapa y cortes separados. Falta serie real de papel y acuse; con menos de 20 casos, el percentil 95 es el máximo. |
| 11 · P1 | QR conciliado | Opcional y apagado de origen. Alta, aprobación y cancelación de prueba verificadas. Pendientes: CSV original, autorización de vendedor y validación real si se aprueba. |
| 12 · P1 | Factura integrada | **En curso, no emite.** Revisión, simulador, recuperación, historial, permisos, copias, notas por monto, señas, IVA mixto y descuentos. Falta la integración fiscal efectiva. |

### Punto 12 · Próximo trabajo posible sin el titular

- [ ] Diseñar y probar notas de crédito **por producto y cantidad**, con IVA y descuentos originales, sin superar lo facturado. Diferenciar corregir un comprobante, devolver dinero y reingresar stock.
- [ ] Resolver correcciones de una seña ya acreditada y su relación con la factura de saldo. Definir cómo verificar un comprobante previo externo; no inferirlo de un pago.
- [ ] Definir el adaptador de emisión, coordinación de numeración entre terminales y copias restauradas, y tratamiento de respuestas inciertas. Revisar permisos reales por separado de los de simulación.
- [ ] Cuando exista el adaptador y esté autorizada la homologación: validar aprobación, rechazo, respuesta perdida, consulta, reinicio y nota vinculada. Conciliar venta, comprobante y corrección sin duplicados. No habilitar producción automáticamente.

**Ejemplo de referencia:** pedido de $33.000 con 10 % de descuento → venta de $29.700. Si la seña de $5.000 ya se facturó en el simulador, el saldo es $24.700. Si no se facturó, la factura única sería de $29.700. Los precios mixtos antiguos sin reparto verificable quedan para revisión.

### 13–30 · Siguientes propuestas, no aprobadas en bloque

| ID | Prioridad | Propuesta y primer resultado a validar |
|---|---|---|
| 13 | P1 | **Horno y pase:** pantalla de cocina por parte del pedido, recuperación tras cortes y respaldo en papel. Medir demoras y platos olvidados. |
| 14 | P1 | **Cupos por franja:** ofrecer retiros según capacidad, contando también los pedidos de caja. Comparar con la hora prometida. |
| 15 | P1 | **Seguimiento ampliado:** listo para retirar, preparado o en camino, sin exponer datos del repartidor. |
| 16 | P2 | **Repetir desde la web:** recuperar el último pedido del cliente identificado y revalidar precios y disponibilidad. |
| 17 | P2 | **División por consumo:** platos por persona, compartidos, descuentos, señas y devoluciones que cuadren con la mesa. |
| 18 | P2 | **Mapa de reparto:** exclusiones y direcciones dudosas antes de confirmar. |
| 19 | P2 | **Un agregador primero:** elegir el de más recarga manual; validar acuerdo, catálogo, soporte y margen. |
| 20 | P2 | **Reservas y espera:** capacidad por sector, duración, llegadas y ausencias. |
| 21 | P1 | **Simulador de precios:** impacto de aumentos de costo y volumen de equilibrio antes de cambiar listas. |
| 22 | P1 | **Tres insumos críticos:** consumo teórico y conteo de queso, bollos y salsa al cierre, en kilos y pesos. |
| 23 | P2 | **Producción con rendimiento:** lotes, sobrantes, desperdicio y porciones sin descontar dos veces. |
| 24 | P2 | **Costo de adicionales:** gramajes de extras, mitades, componentes y envases por canal. |
| 25 | P2 | **Combo en ensayo:** comparar una oferta limitada con venta normal por aporte al ticket. |
| 26 | P2 | **Reactivación medida:** clientes con permiso, cupón único, grupo de comparación y baja. |
| 27 | P2 | **Dueño remoto:** resumen de solo lectura con última sincronización y alertas útiles. |
| 28 | P2 | **Importación asistida:** mapear otra carta en CSV y detectar duplicados antes de guardar. |
| 29 | P3 | **Factura a borrador de compra:** extraer datos, cotejar unidad, proveedor y precio; aceptación manual. |
| 30 | P3 | **Rentabilidad por horno:** comparar aporte por hora de estación sin perder nivel de servicio. |

Para márgenes, separar **modalidad** (salón, retiro, envío), **origen** (web, teléfono, mostrador, plataforma) y **puesto** que carga. No duplicar comisiones ni inventar el origen histórico.

## 5. Servicios y vencimientos que no hay que perder de vista

- **Tienda piloto:** `cafe-delta.deltanubeweb.com` quedó publicada con pedidos pausados. Se verificaron horarios, excepciones, reconexión y una única confirmación. No reactivarla ni retirarla sin autorización. La licencia firmada de 20 días fue de una autoridad aislada, ya detenida. Su vencimiento documentado es **05/01/2027 a las 09:02:38**, hora argentina. Revisar el destino del piloto antes de esa fecha.
- **Licencias:** el servicio productivo observado no tenía ese circuito de prueba de 20 días. Preparar y probar por separado alta, vencimiento, renovación y compatibilidad con cuentas existentes antes de publicar.
- **Dominio:** el comodín DNS y HTTPS ya se configuró. No hace falta emitir un certificado por tienda. La renovación no quedó automatizada: **iniciarla antes del 14/02/2027**; vencimiento documentado **16/03/2027 07:53:01**, hora argentina. Revalidar vigencia antes de actuar. Antes de recrear Caddy, persistir la red privada de tiendas y preservar configuración y volumen. Un cambio DNS requiere autorización nueva.
- **Cajero móvil:** probado localmente, no publicado según la última comprobación. Preparar servicio compatible y rutas `/cashier` y `/cashier/` en el host de Pedidos, no en cada tienda. Verificar que Mozo y las tiendas sigan operativos.

## 6. Evidencia para no repetir ni sobredimensionar las pruebas

**Ensayo de actualización del 17/12:** 114 pruebas aprobadas y una omitida por permisos de Windows, sin contar reintentos. [Detalle del alcance y límite de la 0.1.50](../qa/ACTUALIZACION_0_1_50_RECUPERACION.md). No sumar a los cortes anteriores.

**Revisión previa del 17/12:** se ejecutaron **853 pruebas aprobadas**: 102 de dominio, 692 de interfaz web y 59 de SQLite seleccionadas. Estas últimas corresponden a `owner-dining` (11), `waiter-mobile` (16), `qr-payments` (9), `fiscal-simulation` (11), `fiscal-deposits` (7), `backup-restore-authorization` (2) y `shift-pending-recovery` (3). Verificación de tipos y compilación: 11/11 tareas cada una, con caché de Turbo y aviso de tamaño de paquetes web. `git diff --check` sin errores en cambios rastreados.

En el corte fiscal anterior pasaron 153 pruebas, incluidas dos de escritorio con perfiles temporales. **No sumar esas cifras:** hay casos superpuestos. No se ejecutó aquí toda la batería SQLite, ni una actualización con instalador, ni una restauración del perfil real. No se modificó el POS instalado, no se cambió la versión ni se publicó nada.

Para repetir en Windows, usar el entorno del proyecto y SQLite con Electron como Node. No reconstruir módulos nativos mientras haya laboratorios activos. No utilizar perfiles del comercio, dinero real o impresoras físicas en pruebas automáticas.

### Referencias en el repositorio

- [Validación automática](../../.github/workflows/validate.yml) · [Migraciones](../../packages/database/src/migrations.ts) · [Versión 0.1.50](2026-12-12-release-0-1-50.md) · [Copias y recuperación](../BACKUP_RECOVERY.md).
- [Comandas de cambios](../qa/COMANDAS_MODIFICACION.md) · [Tiempos de cocina](../qa/CIRCUITO_COMANDAS.md) · [Última unidad](../qa/ULTIMA_UNIDAD.md) · [Pendientes](../CENTRO_PENDIENTES.md).
- [Cajero móvil](../MODO_CAJERO.md) · [Tienda pública, licencia y renovación](2026-12-16-comodin-tiendas.md) · [Horarios](../qa/HORARIOS_WEB.md).
- [Mercado Pago](../qa/COBRO_QR_MERCADO_PAGO.md) · [ARCA de prueba](../qa/ARCA_HOMOLOGACION.md) · [Facturación](../qa/FACTURACION_GASTRONOMIA.md) · [Comprobantes](../qa/COMPROBANTES_GASTRONOMIA.md) · [Señas, IVA y descuentos](../qa/SENAS_IVA_DESCUENTOS.md).
