# Windows 11 · Instalación y actualización reales del piloto de QA · 12/12/2026

**Resultado: aprobado para los instaladores privados 0.1.38 → 0.1.39.** El comercio ficticio Café Jacarandá QA siguió operando después del reemplazo. La activación, el operador, las ventas y los cierres sobrevivieron al reinicio de Windows y a una reinstalación en el mismo perfil. **No certifica la versión de trabajo 0.1.49 ni habilita el canal público.**

Evidencias locales (no se versionan): [captura del historial tras reinstalar](evidence/windows-vm-20261212/caja-reinstalada.png) · [resultados, hashes y detalle de pagos en centavos](evidence/windows-vm-20261212/resultado.json).

## Qué se ejecutó

- Clon completo y descartable de Windows 11 Pro en VirtualBox. Sin adaptadores de red, carpetas compartidas, portapapeles compartido ni arrastre. Sólo se usó el servicio de actualizaciones de prueba en la propia VM, por HTTPS en 127.0.0.1. No se usó una cuenta real ni se abrió el POS instalado en el equipo anfitrión.
- La imagen ya tenía software de prueba. Se desinstaló el piloto anterior **en el clon** y se apartó su carpeta. Se verificó que no hubiera registro de instalación de ese piloto ni perfil de datos en la ubicación de destino. No es una imagen de Windows virgen.
- Se reprodujo el escenario firmado del 20/11/2026 porque el certificado y la licencia de prueba ya habían vencido. Esa es la fecha visible en la captura. Sólo se ajustó el reloj virtual del clon. El manifiesto Ed25519 y la descarga se verificaron sin desactivar las comprobaciones. Los instaladores privados no llevan firma Authenticode.
- Se usaron los dos instaladores NSIS ya archivados. La instalación inicial fue silenciosa por usuario. El programa instalado, la detección en segundo plano, la descarga de 99.096.328 bytes, el reemplazo y el relanzamiento fueron reales. Se automatizaron las respuestas del diálogo nativo y las operaciones mediante la API del POS empaquetado. No fue una revisión visual del asistente de instalación.

## Resultados

| Paso | Comprobación |
| --- | --- |
| Instalar 0.1.38 | Registro por usuario, aplicación empaquetada, ruta y hash del programa correctos. Se configuraron comercio, impresión, PIN, cliente, producto y mesa 12. |
| Actualizar | Con caja abierta se rechazó la instalación. Con caja cerrada, cancelar mantuvo la descarga lista. Sólo tras confirmar se instaló 0.1.39 y volvió a abrir con `--updated`, la misma ruta y el mismo perfil. |
| Abrir sin servicio de actualizaciones | Misma instalación y licencia sintética activa. Se compararon configuración, operador, cliente, producto, mesa, pedido, estado, importes e identificadores de pago. El PIN anterior permitió crear un cajero. |
| Volver a operar | Se cobró un segundo pedido y se cerró el turno. No hubo cobros duplicados. |
| Reiniciar Windows | Cambió el instante de arranque. La base tuvo el mismo hash antes del reinicio y antes de volver a abrir. Se verificaron de nuevo el cajero, el historial, la activación y los datos. |
| Desinstalar y reinstalar 0.1.39 | Se verificó la ausencia del ejecutable, el paquete y la clave de instalación, y la permanencia de base y licencia. El instalador terminó con código 0. La base y el archivo de activación no cambiaron durante la reinstalación. El POS volvió a mostrar ambos cierres. |

| Turno | Apertura | Venta | Efectivo | Débito | Efectivo esperado / contado | Diferencia |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 · Mesa 12, antes de actualizar | $5.000 | $9.000 | $6.000 | $3.000 | $11.000 / $11.000 | $0 |
| 2 · Retiro, después de actualizar | $5.000 | $4.500 | $4.500 | $0 | $9.500 / $9.500 | $0 |

Consulta final de SQLite en modo lectura: **2 pedidos pagados, 3 pagos, $13.500 de ventas, 2 cajas cerradas**. Integridad correcta y ninguna infracción de claves foráneas.

## Incidencias y límites

- La primera captura agotó la espera porque la ventana del piloto estaba oculta. Se mostró la ventana y se repitió la verificación sin volver a cobrar. El comando de desinstalación también excedió la espera del controlador de la VM: no se pudo registrar su código de salida. Se verificó el estado desinstalado por separado antes de reinstalar.
- El piloto utiliza una activación sintética precargada y un perfil de QA separado del ejecutable. Conservar **la activación y el operador** no demuestra que la sesión comercial por correo sobreviva al instalador actual, ni que el bloqueo del puesto compartido o la copia única previa funcionen en este recorrido.
- No se generó una versión, no se modificó el instalador ni se publicó nada. El canal automático del producto sigue deshabilitado. Al terminar se apagó y eliminó sólo el clon desechable, incluido su disco de 24,8 GB. La VM base siguió apagada, su configuración conservó el mismo hash y el paquete del POS preexistente dentro del clon no cambió.

## Próxima prueba para la versión actual

Con autorización para generar instaladores exclusivos de QA, repetir con una versión anterior compatible y la de trabajo, un emisor local de cuentas y un canal firmado de prueba vigentes. Incluir el asistente visible, permisos y accesos directos, primer ingreso por correo, persistencia sin red, cierre de sesión voluntario, puesto compartido y recuperación desde la única copia automática. No sustituir esa prueba por la [simulación anterior 0.1.47 → 0.1.49](WINDOWS_PROFILE_UPGRADE_QA.md) ni por este piloto.
