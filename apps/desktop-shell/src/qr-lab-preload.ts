import { ipcRenderer } from "electron";

// This window exposes no IPC API to page scripts.
window.addEventListener("DOMContentLoaded", () => {
  const field = document.querySelector("input")!;
  const button = document.querySelector("button")!;
  const notice = document.querySelector("output")!;
  button.addEventListener("click", async () => {
    if (!field.value.trim() || button.disabled) return;
    button.disabled = field.disabled = true;
    notice.textContent = "Verificando la cuenta de prueba…";
    try {
      const result = ipcRenderer.invoke("qr-lab:prepare", field.value.trim());
      field.value = "";
      notice.textContent = await result;
    } catch {
      notice.textContent =
        "Sin confirmación. Volvé a verificar antes de reintentar.";
    } finally {
      field.value = "";
      button.disabled = field.disabled = false;
    }
  });
});
