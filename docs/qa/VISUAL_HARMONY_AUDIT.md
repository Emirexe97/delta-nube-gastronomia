# Auditoría de armonía visual

Fecha: 2026-09-08
Alcance: aplicación gastronómica completa (Operación, Gestión, Control, Sistema y UI compartida).

## Resumen ejecutivo

Se auditó la interfaz con cuatro subagentes en áreas independientes y se corrigieron los defectos visuales reproducibles de alineación, densidad y adaptación responsive. La causa principal del ejemplo reportado era sistémica: `Field` podía estirar sus filas internas cuando compartía una grilla con otro campo que sí tenía texto de ayuda.

## Hallazgos corregidos

| Área                                        | Defecto                                                                    | Corrección                                                                                   |
| ------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| UI compartida                               | Inputs vecinos desalineados cuando sólo uno tenía `hint`                   | `Field` ahora compacta su contenido al inicio y admite clases de composición responsive      |
| Salón                                       | Carga rápida apilada y demasiado alta                                      | Grillas compactas de 12 columnas para mesa/mozo y productos; acciones redundantes eliminadas |
| Clientes                                    | Teléfono y nombre desalineados; etiqueta principal desplazaba la dirección | Alineación común de controles y badge principal debajo del input                             |
| Catálogo, clientes, repartidores y usuarios | Tablas comprimidas o recortadas en anchos reducidos                        | Ancho mínimo legible y contenedores con desplazamiento horizontal                            |
| Pedidos                                     | Buscador y filtros envolvían de forma irregular                            | Toolbar responsive y control de overflow                                                     |
| Editor de pedidos y plano                   | Cambio abrupto de columnas y panel lateral rígido                          | Breakpoints intermedios, gaps y alturas adaptativas                                          |
| Caja, informes y auditoría                  | Cabeceras/filtros con alturas o columnas desbalanceadas                    | Alturas comunes, columnas flexibles y acciones agrupadas                                     |
| Configuración                               | Hints dinámicos y fila del cortador provocaban saltos                      | Espacio estable de ayuda y alineación vertical común                                         |

## Cobertura de regresión

- `tests/e2e/visual-harmony.spec.ts` comprueba geométricamente que los controles de Cliente y Producto comparten coordenada vertical y altura aunque sólo uno tenga ayuda.
- La suite E2E focalizada de carga rápida conserva navegación por mouse, Enter, Shift+Enter, selección de productos y autorización de precios.
- Las tablas conservan contenido completo mediante scroll horizontal en lugar de comprimir columnas.

## Validación

- `corepack pnpm typecheck`: 7/7 paquetes.
- `corepack pnpm build`: 7/7 paquetes.
- Suite focalizada visual/funcional: 20/20 pruebas.
- `corepack pnpm exec playwright test`: 39/44 pruebas pasaron, incluida la nueva regresión visual. Cinco casos de `desktop-flow.spec.ts` fallaron por estado/diálogos del flujo integral; los specs focalizados visuales y funcionales afectados pasaron.

## Estado

- Correcciones visuales solicitadas: completas.
- Commit, push, cambio de versión e instalador: no realizados.

## Regresión al abrir modales (2026-12-05)

En Electron, abrir un pedido de Salón, iniciar un retiro en Pedidos o elegir «Repetir» en la ficha de un cliente cambiaba la cabecera de oscura a blanca y ensanchaba la barra lateral de 165 a 214 px en una ventana de 1350 px. El fondo base conservaba su color; el salto venía del cambio de dimensiones y estilos de la pantalla detrás del modal. Abrir mesa, Administrar mesas, Abrir caja y Nuevo usuario no mostraron ese salto en la reproducción.

La cabecera y la barra lateral ahora dependen de la sección y, en Pedidos, de si se está en el tablero del POS o en Pedidos web. No dependen de qué modal está abierto. Se conserva la capa de oscurecimiento, la pila de diálogos y el manejo de foco.

`tests/e2e/modal-workspace-chrome.spec.ts` compara color, posición y dimensiones del escritorio antes, durante y después de abrir los diálogos; en Salón también cubre el cobro anidado y la restauración del foco al cerrar el pedido.

- `pnpm exec playwright test tests/e2e/modal-workspace-chrome.spec.ts tests/e2e/salon-redesign.spec.ts tests/e2e/open-table-dialog.spec.ts tests/e2e/dispatch-redesign.spec.ts tests/e2e/app-header-brand.spec.ts`: 12/12.
- `pnpm --filter @gastronomy/web test`: 558/558.
- `pnpm typecheck` y `pnpm build`: 11/11 paquetes en ambos.
