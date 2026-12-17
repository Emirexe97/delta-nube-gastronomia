# ARCA · Comprobación del entorno de homologación

**Alcance:** prueba manual en el POS de desarrollo, sin emitir, reservar números, solicitar CAE ni activar producción. La [revisión del pedido](FACTURACION_GASTRONOMIA.md) no llama a este servicio. Ninguna acción toma importes, pagos, datos del comprador ni artículos del pedido.

## Preparar la prueba

1. En el escritorio, con permiso de administración de configuración, abrir **Configuración → General → Homologación ARCA → Probar servicio**. No pide CUIT, ni clave fiscal ni certificado. Un resultado verde significa que los tres componentes de `FEDummy` contestaron OK, no que el comercio esté autorizado.
2. Para la prueba identificada, usar un perfil de desarrollo **persistente y separado de la instalación del comercio**, en el equipo y usuario que se van a usar para completar la prueba. En **Configurar facturación** habilitar la revisión de pedidos y guardar razón social, CUIT del emisor, condición y punto de venta de **homologación**. No copiar certificados ni configuraciones del POS de kioscos.
3. Abrir **Homologación ARCA**, comprobar el emisor y escribir en el POS la **CUIT personal de quien ingresa a WSASS**. Puede coincidir con la del emisor o ser distinta. Seleccionar **Guardar CSR** y guardar el archivo con un nombre nuevo. Una segunda exportación con la misma pareja de CUIT recupera la misma solicitud. El archivo contiene datos identificatorios y la clave pública, nunca la privada. No enviarlo al chat.
4. La persona responsable ingresa por su cuenta a ARCA. Si falta el servicio, consultar [cómo adherirse a WSASS](https://www.arca.gob.ar/ws/documentacion/certificados.asp). En **WSASS** de homologación, usar [Nuevo Certificado](https://www.arca.gob.ar/ws/WSASS/html/crearcertificado.html), elegir un alias propio de Gastronomía y cargar el contenido de la CSR completa, incluidos encabezado y cierre. La CUIT del titular que muestra WSASS debe coincidir con la personal indicada en el paso 3. Guardar solo el certificado X.509 público devuelto en formato PEM (`.crt`, `.cer` o `.pem`).
5. En [Crear Autorización a Servicio](https://www.arca.gob.ar/ws/WSASS/html/crearautorizacion.html), elegir ese alias, la **CUIT representada del emisor** del paso 2 y el servicio de facturación electrónica `wsfe`. Hacerlo solo si corresponde para ese contribuyente y exclusivamente en homologación. No usar el administrador de certificados de producción. Nunca ingresar claves fiscales, PIN o códigos de acceso en Gastronomía.
6. En el mismo perfil de escritorio, seleccionar **Elegir certificado y verificar**. No hace falta repetir la CUIT personal. Elegir el archivo de certificado, no la CSR ni la clave. El control es de solo lectura. No carga ni modifica puntos de venta en ARCA.

## Interpretación del resultado

- **Punto activo**: `FEParamGetPtosVenta` devolvió ese número como CAE, no bloqueado y sin baja. Se excluyen CAEA y puntos inactivos. Si no aparece, comparar la lista con el punto de prueba configurado y revisar el perfil. No se reemplaza automáticamente por otro.
- **Clases con numeración consultada**: se contrasta el catálogo `FEParamGetTiposCbte` con la condición del emisor y, si corresponde, se consulta `FECompUltimoAutorizado` (A y B o C). Un último número cero es válido. Esto **no demuestra** que ARCA aprobará una factura, ni adelanta o reserva el siguiente número. No se guarda como autorización.
- **Certificado rechazado antes de conectarse**: verificar que esté vigente, sea un solo certificado PEM de homologación, corresponda a la solicitud y al mismo perfil local. El POS comprueba la firma de la autoridad de prueba y la correspondencia con la clave. No acepta certificados de producción.
- **WSAA o WSFE rechazan la consulta**: verificar reloj del equipo, ambiente, CUIT representada y autorización para `wsfe`. Si ARCA informa un ticket aún vigente tras reiniciar, esperar a que venza. No se realizan reintentos automáticos ni se muestran fragmentos de las respuestas.

## Resguardo y límites

El proceso principal genera RSA de 2048 bits y una [CSR de WSASS](https://www.arca.gob.ar/ws/WSASS/html/generarcsr.html). La clave queda cifrada mediante `safeStorage` bajo `userData/arca-homologacion`, separada por emisor y solicitante, nunca en SQLite ni en la interfaz. No se permite almacenamiento en claro. No se sobrescribe una clave previa si no se puede descifrar. La copia de la base del POS no contiene estas claves: no borrar el perfil de prueba mientras se use su certificado. No hay migración o rotación automática de claves. La autoridad pública de homologación fijada en el escritorio es **Computadores Test**, que debe revisarse antes del 7 de julio de 2030 o si ARCA cambia la cadena.

El certificado se vuelve a seleccionar en cada comprobación. El ticket de [WSAA](https://www.arca.gob.ar/ws/documentacion/wsaa.asp) se conserva solo en memoria por CUIT y huella del certificado mientras sea válido. Las llamadas SOAP usan únicamente los destinos de homologación `wsaahomo.afip.gov.ar` y `wswhomo.afip.gov.ar`, sin seguir redirecciones. Referencia: [documentación de WSFEv1](https://www.arca.gob.ar/ws/documentacion/ws-factura-electronica.asp).

## Evidencia de QA · 17/12/2026

- **Servicio oficial, consulta pública:** `FEDummy` devolvió OK para aplicación, base de datos y autenticación desde el adaptador local sin identificar al emisor.
- **Fuera de línea:** `node --test apps/desktop-shell/src/arca-homologation.test.ts`. Autoridad y certificado efímeros, solicitud y firma CMS, comprobación de credenciales, simulador de WSAA y WSFE, puntos bloqueados o de baja, consultas por clase, errores y respuestas ambiguas.
- **Escritorio aislado:** con el build local, `pnpm exec playwright test tests/e2e/fiscal-preview.spec.ts --workers=1 --trace=off`. Datos ficticios, selectores de archivos y transporte simulados, cifrado local de Electron. No usar ese perfil descartable para gestionar un certificado real de prueba.
- **Pendiente con el titular:** comprobar autenticación WSAA y lectura de puntos y clases en el entorno oficial usando una autorización propia de homologación. No hay emisión de comprobantes habilitada.
