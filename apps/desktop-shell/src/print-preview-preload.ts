import { ipcRenderer } from "electron";

const bind = () => {
  const print = document.getElementById("print-preview-print") as HTMLButtonElement | null;
  const cancel = document.getElementById("print-preview-cancel");
  const error = document.getElementById("print-preview-error");
  const printer = document.getElementById("print-preview-printer") as HTMLSelectElement | null;
  if (!print || !cancel || !error) return;
  const onDevice = () => {
    if (!printer?.hasAttribute("data-auto-paper")) return;
    printer.disabled = true;
    print.disabled = true;
    ipcRenderer.send("print-preview:device", printer.value);
  };
  printer?.addEventListener("change", onDevice);
  const onPrint = () => {
    error.textContent = "";
    print.disabled = true;
    if (printer) printer.disabled = true;
    ipcRenderer.send("print-preview:print", printer?.value);
  };
  const onCancel = () => ipcRenderer.send("print-preview:cancel");
  const onError = (_event: Electron.IpcRendererEvent, message: string) => {
    error.textContent = message || "Falló la impresión.";
    print.disabled = false;
    if (printer) printer.disabled = false;
  };
  print.addEventListener("click", onPrint);
  cancel.addEventListener("click", onCancel);
  ipcRenderer.on("print-preview:error", onError);
  window.addEventListener(
    "unload",
    () => {
      print.removeEventListener("click", onPrint);
      cancel.removeEventListener("click", onCancel);
      printer?.removeEventListener("change", onDevice);
      ipcRenderer.removeListener("print-preview:error", onError);
    },
    { once: true },
  );
};

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", bind, { once: true });
else bind();
