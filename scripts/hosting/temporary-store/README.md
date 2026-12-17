# Piloto descartable de pedidos

Solo para pruebas autorizadas con un comercio ficticio. La carta y el almacén de pedidos son los del proyecto; el acceso y las rutas del POS se limitan al piloto. No prueba el alta por licencia, el DNS definitivo ni la persistencia. La base vive en memoria: iniciar una instancia por ensayo. El paquete deja de atender a las dos horas de generarlo; **eso no elimina el sitio**.

1. Con Node 24, el binario SQLite de Electron preparado y `pnpm build` exitoso, ejecutar `node scripts/hosting/temporary-store/prepare.mjs` desde la raíz. Devuelve una carpeta temporal. **Solo** `bundle/` es publicable. Nunca subir la carpeta superior ni `local.json`.
2. Para ensayar localmente, iniciar `node app.js` desde `bundle/` con `DNG_PILOT_LOCAL=1` y `PORT` igual al puerto de `origin` en `local.json`. En otra terminal, desde la raíz, asignar a `DNG_STORE_PILOT_FILE` la ruta absoluta de ese JSON y ejecutar `pnpm exec playwright test tests/e2e/temporary-store-pilot.spec.ts`. Detener el proceso propio tras la prueba.
3. Solo con autorización, comprimir el **contenido** de `bundle/` con `package.json` en la raíz del ZIP. Usar un sitio Node.js **nuevo**, dominio temporal de Hostinger, Node 24, entrada `app.js`, sin conectar dominios ni configurar credenciales existentes. Registrar el dominio exacto. Hacer una copia local privada del JSON sustituyendo únicamente `origin` por el origen HTTPS de ese sitio sin barra final. Apuntar la variable de prueba a esa copia y repetir el test. Se verifica el identificador del paquete antes de enviar los datos de acceso.
4. Eliminar únicamente el sitio creado para el ensayo aunque el test falle, salvo indicación de conservarlo por una prueba pendiente concreta. Comprobar la baja en hPanel y que `/health` ya no sirva la marca del piloto. Descartar el directorio temporal generado, sus credenciales y las variables de prueba.

El navegador usa dimensiones móviles y GPS simulado. La caja y el pedido pertenecen a un perfil Electron temporal; no se imprime físicamente ni se cobra.

## Ensayo de sincronización de horarios

Es independiente del ZIP anterior. Usa el servidor compilado de pedidos y una caja Electron sin instalar, cada uno con su propia base temporal. El alta se firma con una clave de prueba generada para esa ejecución. **No prueba la emisión de tickets desde Licencias ni el DNS y el proxy definitivos.**

Desde la raíz, con `pnpm build` exitoso, Chromium y el módulo SQLite para Electron preparados:

```powershell
$env:DNG_HOURS_PILOT = 'local'
try {
  pnpm exec playwright test tests/e2e/web-hours-pilot.spec.ts --workers=1 --output=tmp/qa-hours
} finally {
  Remove-Item Env:DNG_HOURS_PILOT -ErrorAction SilentlyContinue
}
```

Solo con autorización para publicar una tienda de prueba, usar `https` en lugar de `local`. Este modo necesita OpenSSH y crea una dirección temporal en [localhost.run](https://localhost.run/docs) para un único puerto de prueba. No usa las identidades SSH del operador. Si cambia la clave pública del proveedor, detenerse y [verificar la huella](https://localhost.run/docs/security); no deshabilitar la verificación. No usar datos reales ni compartir la URL con clientes.

La carta y el catálogo son de lectura pública durante el ensayo. Solo la caja temporal puede sincronizar y solo el ensayo puede enviar el pedido ficticio. No se publica el puerto del servidor interno. Se comprueba la marca del proceso por HTTPS antes de conectar el POS. Al terminar se cierran el acceso, el servidor y el perfil de prueba. El acceso temporal también caduca a los 10 minutos.

En modo HTTPS, la prueba espera una apertura por reloj real de Argentina y la actualización automática de la carta. Ejecutar lejos de la medianoche. Ambos modos comprueban cierre, horario especial, retiro de la excepción, recepción y reintento sin duplicar. El pedido debe quedar pendiente, sin venta, impresión ni cobro. El resultado queda en `horarios.json` y las capturas en el directorio de salida. Sin la variable de activación la prueba se omite.
