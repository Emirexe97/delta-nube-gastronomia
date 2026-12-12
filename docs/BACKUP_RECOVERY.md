# Backup y recuperación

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
2. Elegí el archivo. El POS prepara una copia temporal, valida su integridad
   y las tablas requeridas, y pide confirmación antes de reemplazar datos.
3. Si confirmás, guarda y valida un respaldo en
   `recovery/before-restore-…/current.sqlite`. Luego cierra la conexión,
   elimina los archivos WAL/SHM obsoletos y abre la base restaurada.
4. Si falla el reemplazo, intenta recuperar la base anterior. Conservá la
   ruta del respaldo que informa el POS. Si la base activa no permite verificar
   el PIN o el estado de caja, no intentes reemplazarla con la caja en uso:
   preservá los archivos y contactá a soporte para la recuperación.

Los handlers IPC consultan los servicios actuales en cada invocación, de modo
que después de restaurar no conservan referencias a la conexión cerrada.

## Recomendaciones operativas

- crear una copia diaria y antes de actualizar la aplicación;
- guardar copias fuera del equipo de caja;
- probar una restauración periódicamente en otro perfil;
- no copiar manualmente sólo `gastronomy.sqlite` mientras la aplicación está
  abierta, porque puede haber datos pendientes en WAL.
