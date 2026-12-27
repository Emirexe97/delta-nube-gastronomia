# 2026-12-27 — Caja compartida y formato de comandas

## Objetivo

Permitir que otro puesto cargue mesas a nombre de un mozo y cobre sobre el turno del POS principal. En una unidad independiente se incorporó el tamaño de los productos y el espacio superior de la comanda de cocina.

## Archivos y cambios

- Cocina (`f8f3f98`): plantilla, validación, configuración, impresión normal, cambios, prueba y raster térmico. La cuenta del cliente no toma esos ajustes.
- Cajero: `cashier-desk-panel.tsx`, contratos de vinculación, puente de escritorio y servicio de Pedidos. El operador autorizado puede registrar mesas, cobros manuales simples o mixtos, QR por el saldo completo y devoluciones locales con PIN. [Pasos de uso y límites](../MODO_CAJERO.md).
- Base: migración 74 para autorizar cobros por dispositivo y 75 para excluir el vuelto del importe reembolsable. Las vinculaciones antiguas no obtienen permiso de cobro automáticamente. El conector QR conserva al operador original y la base evita registrar otro pago mientras haya una reserva pendiente.

## Verificaciones

- `pnpm typecheck` y `pnpm build`: 11/11 tareas correctas en cada comando.
- Cajero: 51 pruebas de base de datos y flujos relacionados, 57 casos focalizados de repositorio, 46 del servicio y escritorio. Playwright: 2/2 en `cashier-circuit.spec.ts` y `qr-payments.spec.ts`. POS y navegador aislados, con Mercado Pago simulado. Se verificaron recuperación tras pérdida de respuesta y bloqueo de cobros concurrentes para el mismo pedido.
- Cocina: 6/6 pruebas en `settings.test.ts` y `kitchen-changes-ticket.test.ts`, 4/4 recorridos focalizados de Playwright en `kitchen-additions.spec.ts` y `print-preview.spec.ts` con impresión simulada.

## Riesgos y pendientes

El push no distribuye instaladores ni actualiza el servicio. Se necesitan el cliente de Pedidos y el POS compatibles. Probar en dos PC físicas, con cuentas de prueba de Mercado Pago y con las impresoras del local antes del uso operativo. No confundir una devolución registrada en caja con un reintegro electrónico.

## Continuidad y rollback

Base `810da0c`, destino `origin/main`. Cocina y Cajero se pueden revertir por separado en Git. Antes de actualizar el escritorio, cerrar la caja y verificar una copia de la base. Si ya migró, no abrirla con un POS anterior ni reemplazar datos que contengan cobros posteriores. Para revertir la web, conservar el volumen de datos y la imagen anterior del servicio de personal.
