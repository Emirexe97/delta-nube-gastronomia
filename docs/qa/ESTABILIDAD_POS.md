# Estabilidad del POS · Windows · 12/12/2026

**Objetivo:** comprobar si el local puede seguir atendiendo y cerrar sin diferencias después de un incidente. Comercio principal: **Café Horizonte QA**. Cada escenario usa su propio perfil temporal; los importes están en pesos argentinos y no se suman entre pruebas.

Se ejecutó el POS de desarrollo en Electron con SQLite real, una autoridad de licencias local y colas de impresión simuladas. No se usaron la instalación habitual, credenciales de producción, impresoras reales ni un procesador de pagos. No se reinició Windows ni se cortó la alimentación o la red del equipo.

## Seis escenarios

| Escenario | Prueba y resultado |
| --- | --- |
| 1. Corte durante un cobro | Se detuvo únicamente el proceso de QA tras insertar el pago de la mesa 32, antes de confirmar la transacción. Al abrir, la mesa 31 seguía cobrada una sola vez y la 32 seguía por cobrar. Repetir el primer cobro con la misma clave no generó otro pago. Se comprobó también el caso de confirmación sin respuesta al cliente. |
| 2. Reinicio y continuidad del turno | Se inició otro proceso sobre el mismo perfil. En 2,575 s estaban disponibles la mesa 32 (dos unidades) y el borrador de la 33 (tres). Se completaron las ventas y se cerraron dos turnos de $90.000 y $15.000, ambos con diferencia $0. Sin errores de integridad ni referencias huérfanas. |
| 3. Cocina sin papel o desconectada | Se agotó el papel y luego se desconectó la cola de cocina. La comanda siguió pendiente al reiniciar, sin salir por caja ni reenviarse sola. Al reintentar salió un solo trabajo con las dos copias configuradas. Se comprobó por separado la confirmación «Ya salió» y el reintento de un informe de cierre sin volver a cobrar. |
| 4. Operación sin conexión | Con una licencia ya activada y vigente se detuvo el servicio local y se puso el navegador del POS en modo sin conexión. Dos reinicios, un pedido previo por $2.500 y otro nuevo por $5.000. Cierre por $7.500, diferencia $0. Tras reconectar, la licencia se validó y siguieron siendo dos ventas. |
| 5. Copias y recuperación | Se generaron copias al cerrar ambos turnos. Se restauró la primera (tres pagos) y se recuperó el estado anterior a la restauración (cuatro pagos y ambos informes). En una prueba independiente, Café Jacarandá QA, se rechazó una copia dañada y se verificó la recuperación en otro perfil sin trasladar la licencia. |
| 6. Seis meses de actividad | Se generaron directamente en SQLite 183 turnos de 30 ventas cada uno ($6.862.500). Se reabrió el POS con las 5.490 ventas y se registró otra por $15.000 mediante la aplicación. Total: 5.491 ventas, $6.877.500, diferencia del nuevo cierre $0. |

## Agilidad bajo carga

- Histórico: 541 ms desde el lanzamiento hasta ver el enlace a Caja. El informe de seis meses tardó 79 ms; crear, confirmar y cobrar el nuevo pedido tardó 14 ms, incluidos 4 ms del cobro.
- Hora pico independiente: 10 celulares simulados, hasta 50 mesas activas, 70 comandas, 2 cancelaciones, 2 cambios de mesa y 53 ventas por $843.900. Con $50.000 de apertura y $259.400 de ventas en efectivo se contaron los $309.400 esperados. Diferencia: $0.
- En 48 cobros de salón la mediana fue de 7 ms y el percentil 95 de 10 ms. El percentil 95 de llegada a cocina fue de 1,414 s en 65 envíos ordinarios. Se midieron llamadas locales del POS y recepción simulada, no el tiempo del operador, de una terminal bancaria ni del papel. Son mediciones de esta máquina, no garantías de rendimiento.

## Cambios verificados

- La conexión de SQLite vuelve a aplicar `synchronous = FULL` al abrir, incluso después de restaurar. En modo WAL esto solicita sincronización en cada confirmación y no sólo en los puntos de control. [Referencia de SQLite](https://www.sqlite.org/pragma.html#pragma_synchronous).
- La copia, la restauración y la recuperación ante un fallo de apertura preparan y sincronizan el archivo antes de reemplazar el destino en el mismo volumen. La restauración no descarta un registro de escritura pendiente. Se conserva la copia previa validada.
- Con la caja abierta se puede crear una copia, pero no iniciar una restauración. Configuración explica el motivo sin pedir un PIN inútil. Se mantiene la validación de administrador cuando corresponde. Si coincide la copia diaria con la apertura, el mensaje indica cerrar caja en vez de pedir que se reintente.

## Evidencia local

Las capturas y los resultados están en [la carpeta de esta corrida](evidence/estabilidad-pos-20261212/) (excluida de Git). Los campos terminados en `Minor` son centavos.

- [Continuidad y cierres](evidence/estabilidad-pos-20261212/continuidad.json) · [Salón recuperado](evidence/estabilidad-pos-20261212/salon-recuperado.png) · [Pedidos](evidence/estabilidad-pos-20261212/pedidos-recuperados.png)
- [Comanda pendiente](evidence/estabilidad-pos-20261212/comanda-pendiente-al-reiniciar.png) · [Salida incierta](evidence/estabilidad-pos-20261212/confirmar-salida.png) · [Ticket de cierre](evidence/estabilidad-pos-20261212/reintento-cierre.png)
- [Sin conexión](evidence/estabilidad-pos-20261212/offline-result.json) · [Copia con caja abierta](evidence/estabilidad-pos-20261212/copia-con-caja-abierta.png) · [Caja recuperada](evidence/estabilidad-pos-20261212/caja-restaurada.png) · [Segundo perfil](evidence/estabilidad-pos-20261212/resiliencia.json)
- [Histórico](evidence/estabilidad-pos-20261212/stability-history.json) · [Hora pico](evidence/estabilidad-pos-20261212/hora-pico.json) · [Salón con 50 mesas](evidence/estabilidad-pos-20261212/salon-50.png)

## Controles de regresión

- 35 casos de extremo a extremo verificados por grupos: 4 de continuidad, desconexión, recuperación e histórico, 8 de copias, 18 de restauración, 4 de impresión y 1 de hora pico. Sin contar las repeticiones.
- La prueba del ticket de cierre agotó una vez el tiempo de espera al buscar Historial. Después de esperar que la interfaz muestre la caja cerrada y la página correcta, pasó tres veces consecutivas.
- 34 pruebas unitarias aprobadas: 6 de SQLite, pendientes y reportes; 28 de creación, restauración y gestión automática de copias. Una prueba adicional de enlace simbólico se omitió porque Windows no permitió crearlo. No se elevaron permisos.
- Compilación y control de tipos: 22 de 22 tareas. Comprobación estricta adicional de los cinco archivos de pruebas de extremo a extremo modificados.

## Reproducción

Usar una consola PowerShell de desarrollo descartable, desde la raíz con las dependencias de Electron ya preparadas. Las variables sólo se modifican en el proceso de prueba. Usar un directorio de resultados nuevo en cada ejecución.

```powershell
Get-ChildItem Env: | Where-Object { $_.Name -like 'GASTRONOMY_*' } | ForEach-Object {
  [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process')
}
$env:GASTRONOMY_WEB_PROVISION_URL = 'http://127.0.0.1:1'
$env:GASTRONOMY_WAITER_PROVISION_URL = 'http://127.0.0.1:1'
$out = Join-Path $PWD ('test-results/estabilidad-' + [guid]::NewGuid())
$env:BACKUP_E2E_OUTPUT = Join-Path $out 'copias'
$env:RESTORE_E2E_OUTPUT = Join-Path $out 'restauracion'
New-Item -ItemType Directory -Force -Path $env:BACKUP_E2E_OUTPUT, $env:RESTORE_E2E_OUTPUT | Out-Null
corepack pnpm exec turbo run build typecheck --output-logs=errors-only
if ($LASTEXITCODE) { throw 'Revisar build y tipos' }
$cases = 'stability-continuity','stability-offline','stability-history','pos-resilience','printer-recovery','backup-safety','restore-safety' |
  ForEach-Object { "tests/e2e/$_.spec.ts" }
corepack pnpm exec playwright test @cases --workers=1 --trace=off --reporter=list --output="$out/base"
if ($LASTEXITCODE) { throw 'Revisar los casos de estabilidad' }
$env:GASTRONOMY_QA_RUSH = 'large'
corepack pnpm exec playwright test tests/e2e/rush-night.spec.ts --workers=1 --trace=off --reporter=list --output="$out/pico"
```

## Alcance pendiente

Antes de distribuir, repetir en una PC de prueba con reinicio real de Windows y una comandera térmica. Comprobar el papel cuando el controlador informa una salida incierta antes de decidir entre «Ya salió» y «Reintentar». Para un corte de alimentación usar un equipo de laboratorio descartable; terminar el proceso no reproduce el comportamiento de la caché del disco ante esa falla. No se probó operación indefinida sin renovar la licencia.
