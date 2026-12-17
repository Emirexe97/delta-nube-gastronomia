# Actualización desde 0.1.50 y recuperación · Windows

**17/12/2026 · Delta Nube Gastronomía · Ensayo de laboratorio, no autorización para instalar.**

**Resultado:** el candidato migró el comercio de prueba del esquema **64 al 70**, conservó los cobros y volvió a operar. Se corrigió un defecto que impedía restaurar copias de puestos compartidos. La 0.1.50 distribuida sigue teniendo ese defecto. Para un puesto compartido **no alcanza con guardar el instalador viejo y confiar en su botón de restaurar**.

## Qué se usó

- Origen: aplicación e interfaz del `app.asar` archivado de Windows 0.1.50 (fuente `6fce234`, esquema 64 comprobado en el perfil recién creado). El esquema 65 corresponde al código posterior del repositorio, no al paquete de origen.
- Destino: compilación de trabajo, todavía rotulada 0.1.50. Se verificaron las huellas distintas de los dos `dist/main.js`, la versión y la secuencia completa de migraciones. El salto aplicó 65, 66, 67, 68, 69 y 70, una vez cada una.
- Solo se intercambiaron copias de las carpetas de programa de prueba, con el proceso detenido. Se comprobó que esto no alteró el archivo de datos. Se utilizó el Electron del proyecto con sus módulos nativos, no el ejecutable instalado ni un instalador. Perfiles temporales nuevos, datos inventados y licencias firmadas por un servicio local de prueba. Sin cuenta comercial real, cobros externos, impresión física ni emisión fiscal.
- Como control adicional se repitió la migración desde la **0.1.47** (esquema 61). No se usó la base de ningún local.

## Qué se conservó

| Caso | Comprobación |
|---|---|
| Venta en mesa | Dos unidades por $9.000 en total: $6.000 efectivo y $3.000 débito. |
| Retiro | Precio $4.500, descuento $500 y seña previa $1.000. Saldo cobrado por débito $3.000. La seña no se volvió a cobrar. |
| Anulación | Otro pedido confirmado se canceló, sin pagos y sin consumir stock neto. |
| Primer cierre | $12.000 cobrados: $6.000 por medio. Fondo $5.000; efectivo esperado y contado $11.000. Diferencia $0. De 20 unidades quedaron 17. |
| Reinicio y nueva venta | Nuevo turno, venta $4.500 en efectivo. Segunda diferencia $0. En total cuatro pagos por $16.500 y 16 unidades disponibles. |
| Historial | Mismos pedidos, importes, estados, pagos por ID y medio, movimientos de caja, cierres, cliente, mesa, producto, precios, stock y configuración. Sin asignar IVA actual a ítems anteriores. Integridad SQLite correcta, sin errores de claves foráneas. |
| Acceso | Al actualizar se conservó la sesión del comercio con el servicio de prueba desconectado. El puesto compartido volvió bloqueado; se verificaron los PIN de administrador y cajero. El cajero no obtuvo permisos fiscales ni pudo restaurar. QR y simulación fiscal permanecieron apagados. Restaurar datos en otro perfil no trasladó la licencia. |

## Qué pasó cuando algo falló

1. **Migración interrumpida.** En una copia descartable se forzó un error al registrar la migración 70. Tras el fallo se compararon las definiciones del esquema, migraciones, pedidos, pagos, movimientos y caja. No quedaron cambios parciales. Quedó en 64; al quitar el fallo y reintentar llegó a 70. No fue un corte físico de corriente.
2. **Corte durante un cobro.** En otro ensayo, se interrumpió el proceso de prueba antes de confirmar la transacción y justo después de confirmarla pero antes de responder. Con reintentos y sin red quedó un solo pago de la mesa. También se rechazó una copia truncada sin perder el destino.
3. **Espacio y copias.** Se simuló espacio insuficiente antes y durante la copia, escritura parcial y validación fallida. Se conservó el respaldo anterior. En Windows se probó también el archivo de destino ocupado. No se llenó el disco real. La prueba del actualizador preparó y recuperó su copia local sin lanzar un instalador.
4. **Traslado.** En la misma PC, con dos perfiles, unidad externa simulada y autorización en un servidor local, se comprobó la recuperación al primer inicio, dos cierres previos y una nueva venta de $4.000, un solo pago y diferencia $0. Es una prueba funcional, no una medición del tiempo de recuperación de un local.

## Defecto encontrado y vuelta atrás

En el primer intento, la copia automática estaba íntegra pero el candidato no pudo restaurarla. Al abrir una base compartida, el puesto se bloquea y no hay operador identificado. El paso que desvinculaba los celulares pedía un operador, por lo que se deshacía la restauración. Ahora, tras la autorización y confirmación de restauración, el programa invalida los accesos de mozo y cajero al abrir la copia. No desbloquea el puesto ni relaja el permiso para restaurar. Un reinicio normal no desvincula celulares del turno abierto.

| Copia | Programa que la abre | Resultado |
|---|---|---|
| Previa, puesto individual, esquema 64 | 0.1.50 original | Restauración desde el programa, reinicio, venta y cierre sin diferencia. |
| Previa, puesto compartido, esquema 64 | 0.1.50 original | **Su asistente falla**. Se verificó el rechazo y la conservación de los datos de destino. Esta limitación conocida se comprueba expresamente en la prueba. |
| La misma copia compartida, esquema 64 | Candidato corregido | Restauración, migración a 70, reinicio bloqueado y acceso con PIN. |
| La misma copia compartida, esquema 64 | 0.1.50 original, arranque en frío | Se verificó en un perfil nuevo y vacío, con la copia cerrada, sin celulares vinculados y con autorización de prueba independiente. Permitió vender y cerrar. Es una vía de laboratorio para soporte, **no** una restauración automática ni un procedimiento para sobrescribir el puesto. |
| Automática del segundo cierre, esquema 70 | Candidato corregido, perfil independiente | Recuperó los dos turnos y los cuatro pagos. Se verificó también la copia de rescate generada antes de reemplazar los datos del destino. |

**Límite importante:** volver a la copia previa deja afuera los cobros posteriores. El ensayo mantuvo ambos estados separados y comprobó que la venta de la rama de vuelta atrás no cambió la base actualizada. **Nunca abrir la base 70 con la versión anterior.** Si ya se trabajó con el candidato, detener la operatoria, preservar ambos estados y conciliar los movimientos posteriores antes de decidir. No repetir cobros ni reemplazar archivos en uso.

## Evidencia y controles pendientes

- [Resumen de regresión: migraciones, cortes y traslado](evidence/windows-actualizacion-20261217/regression-summary.json). Los importes del ensayo de actualización están en centavos; el stock interno usa milésimas.
- SHA-256 del ASAR 0.1.50: `f358ea4704cb33aabf0ac2d6644f326c8227b5144e4143bcc64db67336bc826e`. El hash del instalador archivado coincide con el registro de compilación; **no se ejecutó**. No equivale a validar su firma ni el paquete futuro.
- **34 recorridos de escritorio aprobados**: 2 de migración, 1 de cortes, 1 de copia previa a actualización, 1 de traslado, 8 de creación de copias y 21 de restauración. **38 pruebas de base de datos** aprobadas (autorización, móviles, operadores y migraciones de precios). **42 pruebas de soporte de escritorio** aprobadas y **1 omitida** porque Windows no permitió crear un enlace simbólico. Sin sumar reintentos: **114 aprobadas, 1 omitida**. No es la batería completa.
- Tipos y compilación: 11/11 tareas en cada una. Verificación estricta adicional del [ensayo Windows](../../tests/e2e/windows-profile-upgrade.spec.ts). Aviso de tamaño de paquetes web. La prueba se omite si falta el archivo de origen: una omisión no valida esa versión.
- Para repetir, con el módulo SQLite de Electron ya preparado, usar `pnpm build` y luego `pnpm exec playwright test tests/e2e/windows-profile-upgrade.spec.ts --grep "0.1.50" --workers=1 --trace=off` con una carpeta de salida de QA nueva mediante `--output`. No reconstruir el módulo nativo con otros laboratorios abiertos.

**Siguiente paso:** aislar el conjunto exacto de archivos y completar la regresión general. Antes de actualizar un puesto, con autorización, validar los instaladores definitivos y el procedimiento de rescate del puesto compartido en una máquina aislada. Falta el simulacro con otra PC y medio externo reales. No se activó el actualizador, no se cambió la versión ni se publicó nada.
