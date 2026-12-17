# Ensayos fiscales locales · Gastronomía

**17/12/2026 · Simulador desconectado.** No es una factura ni una homologación oficial. Este módulo no accede a ARCA, no usa certificados, no reserva numeración fiscal, no obtiene CAE ni imprime al simular. Sólo se pueden preparar [copias de prueba](COMPROBANTES_GASTRONOMIA.md) por separado. Los datos de prueba y los resultados viven en el perfil local. Las pruebas con participación del titular quedan en pausa.

## Recorrido en el POS de desarrollo

1. Usar un perfil de QA con datos ficticios y configurar la [revisión de facturas](FACTURACION_GASTRONOMIA.md) y, si corresponde, el [IVA por producto](IVA_GASTRONOMIA.md) antes de cargar la venta.
2. En un pedido confirmado, pagado y sin diferencias, abrir **Revisar factura**. Con seña parcial antes de cobrar, usar [Revisar seña](SENAS_IVA_DESCUENTOS.md). Elegir la condición del receptor, completar los campos y seleccionar **Ver sugerencia**. La revisión no genera intentos, no altera caja, cobros, pedidos, impresión ni catálogo. Sólo la acción **Simular envío** inicia el ensayo.
3. Para un usuario con permisos de cobro y simulación, si la revisión está completa, elegir el escenario. Si falta información de IVA para A/B, hay señas sin resolver, devoluciones, pagos en cuenta corriente, envío no atribuible al comercio u otras diferencias, no se habilita el simulador. Los cajeros con permiso de cobro sin permiso de simulación pueden revisar pero no simular.
4. En **Pedidos → Comprobantes** se muestran las solicitudes, las discrepancias y las notas de crédito, en páginas de 20, aun si se desactiva la preparación fiscal. Con permiso para simular, un intento pendiente se consulta desde allí o desde la revisión del pedido. Cerrar, entrar al historial o reiniciar nunca supone reenviar. Sólo se consulta al pulsar **Consultar resultado**.

| Escenario                              | Registro local inicial   | Resultado al consultar o siguiente paso                                                                                   |
| -------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Aprobar                                | Autorizado en simulación | No permite una segunda aprobación del pedido.                                                                             |
| Rechazar                               | Rechazado en simulación  | No consume número. Permite corregir, volver a revisar y reintentar deliberadamente.                                       |
| Corte antes de llegar al simulador     | Pendiente de consulta    | Una búsqueda satisfactoria sin registro confirma la ausencia en este simulador local. Recién entonces puede reintentarse. |
| Corte tras aprobar                     | Pendiente de consulta    | Recupera el mismo intento autorizado sin otro envío ni otro cobro.                                                        |
| Respuesta diferente o venta modificada | Resultado inconsistente  | Queda bloqueada la venta y su serie de prueba. No se fuerza una resolución ni se corrigen documentos fiscales.            |

Una consulta fallida no es una respuesta de ausencia. Los escenarios son independientes de la red del equipo. La interpretación de ausencia de este simulador **no** es una política de reenvío para un servicio externo.

## Datos del receptor

- Para responsable inscripto, monotributo o exento: CUIT con control de formato y dígito, nombre o razón social y domicilio. No se infieren desde los datos del pedido ni se consulta un padrón.
- Para consumidor final: desde $10.000.000 inclusive se pide documento. El formulario admite DNI, CUIL, CDI y las opciones de documento extranjero o pasaporte. Permite CUIT para deducción de Ganancias sin mínimo. Referencia: [RG 5866/2026, artículo 1, inciso f](https://biblioteca.arca.gob.ar/search/query/norma.aspx?p=t%3ARAG%7Cn%3A5866%7Co%3A9%7Ca%3A2026%7Cf%3A26%2F06%2F2026). Esta regla versionada en el código, en centavos de ARS, se debe revisar antes de una eventual puesta en marcha.
- Es una validación local de formato y coherencia, no una comprobación de identidad, inscripción, deducibilidad o titularidad. No se deben ingresar datos reales durante estas pruebas. Cambiar un campo invalida la sugerencia anterior. El formulario y la solicitud en memoria contienen los datos del receptor; ni el pedido, ni las tablas de ensayo, ni la auditoría fiscal guardan el nombre, domicilio o documento del formulario.

## Recuperación y garantías en una base local

- Migración 68: `fiscal_sim_attempts` identifica ambiente de simulación, venta y versión, emisor mediante huella, punto, clase, correlativo ficticio, monto, operador, escenario y estado. `fiscal_sim_responses` registra por separado lo que respondió el simulador. No hay operación de emisión fiscal en el puente de escritorio.
- La revisión se liga a la sesión mediante HMAC con clave aleatoria del proceso. El repositorio repite la validación dentro de una transacción inmediata: no acepta total, número ni estado propuestos por la pantalla. Una revisión vieja no puede iniciar un nuevo pedido; la comparación de las huellas ya persistidas permite consultar tras el reinicio.
- Se confirma primero el intento pendiente; después el simulador registra su respuesta en otra transacción. La confirmación de recepción por el POS ocurre por separado. Un doble clic no vuelve a invocar al proveedor. Los índices únicos impiden dos aprobaciones por etapa del pedido o correlativo y dos reintentos del mismo antecedente.
- Una serie pertenece al emisor, punto y clase simulados. Un pendiente o discrepancia bloquea la serie, no la caja. Para conciliar se contrasta la respuesta contra el intento, el importe, la identidad de la venta y la versión pagada. En una seña se coteja la composición original para que un pago posterior no invalide por sí solo la consulta. Se detectan discrepancias sin adjudicar automáticamente una aprobación.
- El alcance es **una misma base SQLite**, incluso con dos conexiones. No coordina numeración de bases independientes, copias restauradas ni emisores externos. Antes de un adaptador real faltan la coordinación central de numeración, el tratamiento de discrepancias y notas de crédito, la homologación y las verificaciones del titular. Ver [documentación oficial de WSFEv1](https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp).

## Evidencia automatizada

- `packages/domain/src/fiscal-receiver.test.ts`: condiciones, formatos, casos límite de identificación y rechazo de datos residuales.
- `packages/database/src/fiscal-simulation.test.ts`: duplicados, segunda conexión, reinicio en disco, fallos de registro, corte antes y después, reintento trazable, discrepancias, privacidad, versión e instalación sobre v67.
- `packages/database/src/fiscal-preview.test.ts` y `apps/desktop-shell/src/fiscal-preview.test.ts`: permisos y bloqueo con licencia vencida.
- `tests/e2e/fiscal-preview.spec.ts`: Electron en perfil descartable, sin credenciales de comercio, con transporte simulado. Cubre formulario, rechazo, corte, historial, consulta y reapertura. Ejecutar con el build actualizado: `pnpm exec playwright test tests/e2e/fiscal-preview.spec.ts --workers=1 --trace=off`.
