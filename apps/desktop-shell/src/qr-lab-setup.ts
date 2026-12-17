// Development-only entry point for scripts/qr-lab.mjs --alta.
// No POS profile, application services, ledger, order APIs or credential store.
import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { MercadoPagoQrClient } from "./mercado-pago-qr";
import { isQrLab, testLab, testPosId, testStoreId } from "./qr-test-pos";

if (
  !isQrLab(
    process.env.GASTRONOMY_QR_LAB,
    app.isPackaged,
    app.getPath("userData"),
    tmpdir(),
  )
)
  throw Error("Se requiere el perfil temporal de prueba.");

const page =
  "data:text/html;charset=utf-8," +
  encodeURIComponent(`<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Delta Nube · Alta de prueba</title>
<style>
body{font:16px/1.45 system-ui;color:#192b40;margin:26px;background:#f5f8fc}
h1{font-size:22px;margin:0} p{margin:10px 0 20px}
input,button{display:block;width:100%;font:inherit;box-sizing:border-box;padding:10px;border:1px solid #8597a8;border-radius:8px;margin-top:6px}
button{margin-top:14px;background:#18479f;color:white;font-weight:600;cursor:pointer}button:disabled{opacity:.6}
output{display:block;margin-top:16px;font-weight:600}
</style></head><body>
<h1>Mercado Pago · Solo pruebas</h1>
<p>Sucursal <b>${testStoreId}</b> · Caja <b>${testPosId}</b><br>
Sin cobros. No se guarda la credencial ni se vincula el POS desde esta ventana.</p>
<label>Access Token de prueba<input type="password" maxlength="530" autocomplete="off" spellcheck="false" autofocus></label>
<button type="button">Verificar sucursal y caja</button>
<output aria-live="polite"></output></body></html>`);

void app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 580,
    height: 485,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "qr-lab-preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      partition: "qr-lab-setup",
      spellcheck: false,
    },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_c, _p, callback) =>
    callback(false),
  );
  let busy = false;
  const lab = testLab(async (detail) => {
    if (win.isDestroyed()) return false;
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      title: "Alta QR · Solo pruebas",
      message: "¿Crear la caja de prueba en Mercado Pago?",
      detail,
      buttons: ["Cancelar", "Crear caja de prueba"],
      defaultId: 0,
      cancelId: 0,
    });
    return response === 1;
  });
  ipcMain.handle("qr-lab:prepare", async (event, token: unknown) => {
    if (
      busy ||
      win.isDestroyed() ||
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !== page ||
      typeof token !== "string"
    )
      return "Solicitud no válida.";
    busy = true;
    try {
      await new MercadoPagoQrClient().verifyBinding(
        token,
        true,
        testPosId,
        lab,
      );
      return "Verificación correcta: sucursal DNSUCQA01 y caja DNCAJAQA01 activa, modo atendido, vendedor argentino de prueba.";
    } catch (error) {
      if (
        error instanceof Error &&
        /^(No |La credencial |Alta de caja |Mercado Pago )/.test(error.message)
      )
        return error.message;
      return "No se confirmó el alta. Volvé a verificar.";
    } finally {
      busy = false;
    }
  });
  await win.loadURL(page);
});
app.on("window-all-closed", () => app.quit());
