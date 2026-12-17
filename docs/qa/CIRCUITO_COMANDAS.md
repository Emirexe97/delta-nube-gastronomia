# Tiempos de cocina

**Resumen → Turno → Tiempos de cocina**. Elegí una de las últimas 30 cajas. La abierta se actualiza cada 5 segundos mientras se ve el panel; las cerradas se consultan sin modificar. Se necesita permiso de informes para consultar y también de reimpresión para registrar. La medición no imprime, no cambia el pedido, no lo cobra y no condiciona el cierre.

## Cómo medir en el local

1. Acordá con cocina quién observa la impresora y cómo avisa que leyó cada comanda. Identificá el número de pedido y, si hubo cambios, el envío. Usá el buscador o el filtro **Sin OK**.
2. Cuando veas el papel en cocina o te informen que llegó, pulsá **1. Llegó el papel**. No lo hagas solo porque el controlador aceptó el envío.
3. Cuando el equipo de cocina confirme que lo leyó, pulsá **2. Cocina dio el OK**. No significa que el plato esté listo. Si no viste alguno de los dos hechos, no inventes el horario.
4. Si hubo una interrupción no detectada por el POS, seleccioná **Registrar corte → Confirmar corte** en la comanda. La marca la retira de los percentiles del turno, pero conserva sus tiempos en **Cortes y recuperaciones**. No se puede deshacer desde el panel.
5. Para una impresión dudosa, primero verificá el papel y resolvé el envío en Pedidos. **Confirmar sin reenviar** no registra un OK de cocina.

Los dos últimos hitos son observaciones manuales: incluyen el tiempo que tardan en comunicar y registrar cada hecho en el POS. No hay sensor de papel. Para evaluar el circuito real, registrá una serie consecutiva durante el turno, incluidos los casos lentos. Anotá si el operador debía alternar con otras tareas. No compares una simulación con el servicio real.

## Qué significan los tiempos

| Etapa | Interpretación |
| --- | --- |
| Confirmación → cocina | Desde la confirmación guardada en la caja hasta la marca de llegada del papel. Incluye la espera antes de imprimir. |
| Llegada → OK de cocina | Tiempo entre las dos marcas humanas. |
| Confirmación → OK | Tiempo total observado para cada primera comanda con ambos hitos. No es la suma de percentiles. |
| Confirmación → cola | Tiempo hasta que se creó el trabajo de impresión. |
| Cola → controlador | Incluye preparación, eventual espera en la vista previa y respuesta del sistema de impresión. |
| Controlador → llegada | Tiempo hasta que se registró la llegada. No mide solo la mecánica de la impresora. |

- El inicio es la confirmación local del pedido, no el toque en un celular ni el envío del cliente web. Las comandas se agrupan por la caja de origen del pedido. Se usan los trabajos de cocina, no las cuentas de clientes ni los pedidos sin impresión.
- Solo el primer envío original aporta tiempos desde la confirmación. Las tandas, agregados y modificaciones posteriores aportan las etapas que empiezan en la cola o después. Las reimpresiones se cuentan aparte. Varias copias del mismo trabajo cuentan una vez.
- Cada etapa usa solo los trabajos resueltos con marcas válidas para sus extremos. **—** significa sin muestras, no cero. Los casos sin acuse no aportan tiempos de acuse. Revisá **Casos** y **Sin OK** antes de sacar conclusiones.
- P50 y P95 usan el rango superior más cercano: ordenar los valores de cada etapa y tomar las posiciones `ceil(0,50 × n)` y `ceil(0,95 × n)`, empezando en 1. Con menos de 20 casos el P95 es el máximo; no lo tomes como un valor estable.
- Fallos, reintentos (incluso tras reiniciar), envíos resueltos a mano, cortes informados y horarios incoherentes no participan de los percentiles habituales. Los errores y recuperaciones son señales operativas, no un diagnóstico de corte de Internet.
- La llegada, el OK y los cortes se guardan con la hora de la caja, el operador y el identificador del trabajo en eventos locales. Repetir una marca no reemplaza su hora. No se reconstruyen acuses anteriores a esta función.

## Verificación aislada

Con los paquetes compilados, ejecutar `pnpm exec playwright test tests/e2e/kitchen-circuit.spec.ts --workers=1 --trace=off`. Usa un perfil temporal, impresión simulada y marcas sintéticas. Genera dos capturas y `muestra-qa.json` con 20 trabajos completos, una interrupción declarada, una recuperación y una reimpresión. Verifica que los cortes se excluyan sin perder el historial y que los botones no reimpriman. No usar estos valores como referencia de rendimiento físico o humano.
