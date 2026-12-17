# Backup y recuperación

## Si se interrumpió el servicio

1. **Si la PC todavía funciona, no restaures de entrada.** Volvé a abrir el POS y revisá el turno, los pedidos y el historial de cobros. Una copia anterior puede dejar afuera ventas posteriores. Si el cobro quedó en duda, cotejá el comprobante o el medio de pago antes de repetirlo.
2. Si la PC no se recupera, conservá el disco y los archivos originales. Usá una copia del POS guardada **fuera de ese equipo** y seguí [Mudanza a otra PC](#mudanza-a-otra-pc). No copies a mano la base en uso ni borres sus archivos auxiliares.
3. Al volver a entrar, revisá el efectivo, los últimos cobros y cierres, los pedidos abiertos y los [pendientes por rol](CENTRO_PENDIENTES.md). Una impresión dudosa se contrasta con el papel que recibió cocina. No reimprimas ni vuelvas a cobrar por las dudas.
4. Verificá impresoras, volvé a vincular los celulares que corresponda y probá la carpeta de copias del destino. No registres ventas de simulación en una caja real.

## Creación

La opción **Configuración → Copias de seguridad → Crear copia local** utiliza `Database#backup()`.
Esto produce una imagen SQLite consistente aunque la base principal esté en
modo WAL. Después de escribirla se ejecuta `PRAGMA integrity_check` y se valida
la presencia de las tablas estructurales.

## Copias programadas

En **Configuración → Copias de seguridad** hay dos opciones independientes, inicialmente activas:

- **Una vez al día**: con sesión iniciada, al arrancar, al abrir caja o en la revisión periódica (cada 15 minutos). Se usa la fecha argentina. No hace falta dejar el programa abierto toda la noche.
- **Al cerrar la caja**: se inicia una copia después de confirmar el cierre. Antes de retirar una unidad, comprobá que la última copia correcta corresponda al turno recién cerrado.

Se conservan las últimas **10** copias del programa por equipo y carpeta (entre **2 y 60**). **Crear copia ahora** usa esa carpeta y cuenta para el límite. **Crear copia local** permite guardar un archivo independiente. La rotación no elimina esas copias independientes ni el respaldo anterior a una restauración.

La carpeta inicial es `automatic-backups` dentro del perfil del POS. **Elegir carpeta** cambia el destino en esta PC; no mueve las copias anteriores. Usá otra unidad que esté bajo control del negocio. Si se desconecta, reconectala o elegí otra carpeta y usá **Crear copia ahora**. Revisá la fecha, el origen y el archivo. **No vuelvas a cerrar la caja.**

Al cambiar la carpeta se deja de mostrar el éxito de la anterior y se permite la próxima copia diaria aun si ya se hizo una ese día en otro destino. La fecha y antigüedad del panel corresponden a la última creación correcta registrada para esa carpeta, no garantizan que el archivo siga allí. Una carpeta distinta no necesariamente está en otro disco.

## Verificar sin restaurar

En **Configuración → Copias de seguridad** o durante el primer inicio, elegí **Verificar sin restaurar** y seleccioná un archivo propio del negocio. La verificación requiere permiso de configuración; no exige cerrar caja ni autoriza un reemplazo. Está separada de **Restaurar copia**.

- El POS lee una copia temporal privada. Comprueba integridad de SQLite, tablas básicas, versión de esquema, relaciones y lectura de datos de caja. Rechaza, entre otros casos, una versión de datos posterior a la admitida y archivos acompañados de un WAL pendiente.
- Compará **último cobro**, **último cierre** y **estado de la caja** con los comprobantes. Un turno abierto en el respaldo no es una falla. La modificación del archivo puede cambiar al trasladarlo; no demuestra hasta cuándo hay ventas. Un cobro antiguo tampoco demuestra que la copia sea antigua.
- No se importan registros, no se migra la copia original y no se inicia una venta. La verificación es un control previo: no sustituye una restauración de prueba. Al restaurar se vuelve a elegir y verificar el archivo; se confirma el resumen del contenido que efectivamente se va a aplicar.

## Mudanza a otra PC

1. En la PC anterior, terminá los pedidos, cerrá caja, verificá la copia y guardala en otra unidad. Anotá el código de soporte de **Mi cuenta** y no registres más operaciones allí.
2. En la nueva PC iniciá sesión con la misma cuenta del negocio. Si se solicita autorización, verificá con soporte el código del destino. No crees otra cuenta.
3. Una vez [aprobado el cambio](LICENCIAS_CUENTA.md#cambio-de-pc), volvé a iniciar sesión en destino y configurá el PIN local. En **¿Cómo querés empezar?**, ingresá ese PIN en **Recuperar mi negocio desde una copia**, elegí el archivo y confirmá. Se reemplazan los datos, no se combinan cajas.
4. Después usá los PIN que tenía el negocio en la copia. Revisá el historial del último cierre, el catálogo, la vigencia en **Mi cuenta**, los periféricos y el destino de las nuevas copias. Las preferencias de copia y la identidad del equipo no viajan dentro de SQLite.
5. Si la PC anterior sigue disponible, conectala y usá **Mi cuenta → Actualizar estado** para verificar la desvinculación.

Si el equipo original se perdió, sólo se pueden recuperar los datos de la última copia disponible. La autorización de la cuenta **no recupera las ventas por Internet**. Si ya elegiste negocio nuevo, podés restaurar desde Configuración con caja cerrada.

## Restauración

1. Cerrá la caja. En Configuración, elegí restaurar e ingresá el PIN propio
   de un administrador activo de **esta instalación**. Con caja abierta, PIN
   pendiente o credenciales inválidas, no se abre el selector ni se cambia la base.
2. Elegí el archivo. El POS verifica su contenido y pide confirmación antes de reemplazar datos. Si el turno de la copia figura abierto, verificá que sea el esperado. La caja que debe estar cerrada antes de restaurar es la del **destino**.
3. Si confirmás, guarda y valida un respaldo en
   `recovery/before-restore-…/current.sqlite`. Luego cierra la conexión,
   elimina los archivos WAL/SHM obsoletos y abre la base restaurada.
4. Si falla el reemplazo, intenta recuperar la base anterior. Conservá la
   ruta del respaldo que informa el POS. Si la base activa no permite verificar
   el PIN o el estado de caja, no intentes reemplazarla con la caja en uso:
   preservá los archivos y contactá a soporte para la recuperación.

Los handlers IPC consultan los servicios actuales en cada invocación, de modo
que después de restaurar no conservan referencias a la conexión cerrada.

## Ensayo reproducible sin caja real

Con el POS y los servicios locales compilados y SQLite preparado para Electron, ejecutá desde la raíz:

```powershell
pnpm exec playwright test tests/e2e/pc-migration.spec.ts tests/e2e/pos-resilience.spec.ts --workers=1 --trace=off --output=tmp/qa-vuelta-a-operar
```

El primer caso usa dos perfiles descartables, una carpeta temporal independiente como unidad extraíble simulada y una autoridad de licencias local. Prueba desconexión durante el cierre, reintento, autorización de traslado, restauración en primer inicio, reinicio y venta en efectivo ficticia. Genera `vuelta-a-operar.json`:

- `backupAgeAtRestoreMs`: desde la creación correcta registrada por el coordinador hasta iniciar la restauración autorizada.
- `destinationStartToFirstSaleMs`: desde iniciar el POS de destino para pedir el traslado hasta la respuesta del primer cobro, incluida la aprobación de prueba.
- `restoreToFirstSaleMs`: desde enviar el PIN válido para restaurar hasta la respuesta del primer cobro, incluido otro reinicio.

El segundo caso comprueba cortes antes y después de guardar un pago, trabajo sin red, rechazo de una copia dañada y recuperación de otro perfil. Genera `resiliencia.json`. Son tiempos de automatización en una sola PC, sin instalación física, esperas de soporte real ni pagos bancarios. Para un ensayo real, medí también la demora hasta disponer del equipo, la última copia y la autorización.

## Recomendaciones operativas

- crear una copia diaria y antes de actualizar la aplicación;
- guardar copias fuera del equipo de caja;
- probar una restauración periódicamente en otro perfil;
- no copiar manualmente sólo `gastronomy.sqlite` mientras la aplicación está
  abierta, porque puede haber datos pendientes en WAL.
