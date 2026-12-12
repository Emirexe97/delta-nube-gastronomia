const api = "/public/api/";
const ACCOUNT_PASSWORD_MIN_LENGTH = 8;
const ACCOUNT_PASSWORD_MAX_LENGTH = 128;
const status = document.querySelector("#status");
if (status) status.tabIndex = -1;
const form = document.querySelector("#form");
const stepLabel = document.querySelector("#step-label");
const completionNext = document.querySelector("#completion-next");
const route = location.pathname;
function message(text, error = false) {
  if (!status) return;
  status.textContent = text;
  status.classList.toggle("error", error);
}
async function send(path, body) {
  let response;
  try {
    response = await fetch(api + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "No pudimos conectar. Revisá tu conexión e intentá de nuevo.",
    );
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(
      response.status === 429
        ? "Hiciste varios intentos. Esperá un momento y probá de nuevo."
        : response.status === 503
          ? "El servicio no está disponible por el momento. Probá más tarde."
          : "No pudimos completar la solicitud. Revisá los datos e intentá de nuevo.",
    );
    error.status = response.status;
    error.code = payload.error || payload.code;
    throw error;
  }
  return response.json().catch(() => ({}));
}

if (form) {
  form.hidden = false;
  const isReset = route.includes("recuperar");
  let token = new URLSearchParams(location.hash.slice(1)).get("token");
  if (token)
    history.replaceState(null, "", location.pathname + location.search);
  const title = document.querySelector("#title");
  const intro = document.querySelector("#intro");
  const initialTitle = title.textContent;
  const initialIntro = intro.textContent;
  const email = form.elements.email;
  let requestBusy = false;
  let waitingForLink = false;
  let resendTimer;
  let resendButton;
  let changeButton;
  let registrationEnabled = true;
  let viewRevision = 0;
  function setStep(value) {
    if (stepLabel) stepLabel.textContent = value;
  }
  function showNext(kind) {
    if (!completionNext) return;
    const anchor = completionNext.querySelector("a");
    if (!anchor) return;
    anchor.href = kind === "registration" ? "/descargas/" : "/";
    anchor.textContent =
      kind === "registration" ? "Descargar el programa" : "Volver al portal";
    completionNext.hidden = false;
  }
  if (completionNext) completionNext.hidden = true;
  setStep(token ? "Paso 2 de 2" : "Paso 1 de 2");
  if (email) email.maxLength = 254;
  function renderCompletionForm() {
    if (completionNext) completionNext.hidden = true;
    form.hidden = false;
    title.textContent = isReset
      ? "Elegí una nueva contraseña"
      : "Terminá de crear tu cuenta";
    const passwordLength = `de ${ACCOUNT_PASSWORD_MIN_LENGTH} a ${ACCOUNT_PASSWORD_MAX_LENGTH} caracteres`;
    intro.textContent = isReset
      ? `Usá una contraseña segura ${passwordLength}.`
      : `Contanos cómo se llama tu negocio y elegí una contraseña ${passwordLength}.`;
    form.replaceChildren();
    if (!isReset) {
      const businessLabel = document.createElement("label");
      businessLabel.htmlFor = "business";
      businessLabel.textContent = "Nombre del negocio";
      const business = document.createElement("input");
      business.id = "business";
      business.name = "businessName";
      business.autocomplete = "organization";
      business.maxLength = 160;
      business.required = true;
      form.append(businessLabel, business);
    }
    const label = document.createElement("label");
    label.htmlFor = "password";
    label.textContent = "Contraseña";
    const password = document.createElement("input");
    password.id = "password";
    password.name = "password";
    password.type = "password";
    password.autocomplete = "new-password";
    password.minLength = ACCOUNT_PASSWORD_MIN_LENGTH;
    password.maxLength = ACCOUNT_PASSWORD_MAX_LENGTH;
    password.required = true;
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = "Mostrar contraseña";
    toggle.setAttribute("aria-pressed", "false");
    toggle.addEventListener("click", () => {
      const showing = password.type === "text";
      password.type = showing ? "password" : "text";
      toggle.textContent = showing
        ? "Mostrar contraseña"
        : "Ocultar contraseña";
      toggle.setAttribute("aria-pressed", String(!showing));
    });
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = isReset ? "Guardar contraseña" : "Crear cuenta";
    form.append(label, password, toggle, submit);
  }
  if (token) renderCompletionForm();
  window.addEventListener("hashchange", () => {
    const newToken = new URLSearchParams(location.hash.slice(1)).get("token");
    if (!newToken) return;
    viewRevision += 1;
    token = registrationEnabled ? newToken : null;
    clearInterval(resendTimer);
    resendButton?.remove();
    changeButton?.remove();
    resendButton = undefined;
    changeButton = undefined;
    waitingForLink = false;
    requestBusy = false;
    message("");
    history.replaceState(null, "", location.pathname + location.search);
    if (registrationEnabled) {
      renderCompletionForm();
      setStep("Paso 2 de 2");
      form.querySelector("input")?.focus();
    } else {
      form.hidden = true;
      title.textContent = isReset
        ? "La recuperación no está disponible"
        : "El registro todavía no está disponible";
      intro.textContent = isReset
        ? "No podemos enviar enlaces para cambiar la contraseña en este momento. Volvé a la aplicación e intentá más tarde."
        : "Volvé a consultar más adelante o descargá el programa.";
      setStep("No disponible");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!registrationEnabled || requestBusy || waitingForLink) return;
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    const requestView = viewRevision;
    requestBusy = true;
    button.disabled = true;
    message("");
    try {
      if (token) {
        const password = form.elements.password;
        const result = await send(
          isReset ? "password-reset/complete" : "registration/complete",
          {
            token,
            ...(isReset
              ? {}
              : { businessName: form.elements.businessName.value }),
            password: password.value,
          },
        );
        if (requestView !== viewRevision) return;
        password.value = "";
        token = null;
        title.textContent = isReset
          ? "Contraseña actualizada"
          : "¡Tu cuenta está lista!";
        intro.textContent = isReset
          ? "La próxima vez que inicies sesión en el programa, usá tu contraseña nueva. El PIN del personal no cambia."
          : `Abrí el programa e iniciá sesión con el correo y la contraseña del negocio. Después, configurá el PIN del administrador. Los ${result.trialDays === 30 ? 30 : 20} días corridos comienzan con ese primer ingreso exitoso.`;
        form.hidden = true;
        setStep("Listo");
        showNext(isReset ? "recovery" : "registration");
        message("Listo.");
        status.focus();
      } else {
        const emailInput = form.elements.email;
        const submittedEmail = emailInput.value;
        await send(isReset ? "password-reset/start" : "registration/start", {
          email: submittedEmail,
        });
        if (requestView !== viewRevision) return;
        message(
          "Si el correo puede continuar el proceso, vas a recibir un mensaje. Revisá también correo no deseado.",
        );
        waitingForLink = true;
        title.textContent = "Revisá tu correo";
        intro.textContent = isReset
          ? "Abrí el enlace del mensaje para elegir una contraseña nueva."
          : "Abrí el enlace del mensaje para completar los datos de tu negocio.";
        emailInput.readOnly = true;
        button.hidden = true;
        let countdown = 60;
        resendButton = document.createElement("button");
        resendButton.type = "button";
        changeButton = document.createElement("button");
        changeButton.type = "button";
        changeButton.textContent = "Cambiar correo";
        changeButton.addEventListener("click", () => {
          if (requestBusy) return;
          clearInterval(resendTimer);
          waitingForLink = false;
          emailInput.readOnly = false;
          button.hidden = false;
          resendButton.remove();
          changeButton.remove();
          emailInput.focus();
          title.textContent = initialTitle;
          intro.textContent = initialIntro;
          button.textContent = "Enviar enlace";
          setStep("Paso 1 de 2");
          message("");
        });
        const tick = () => {
          resendButton.disabled = countdown > 0;
          resendButton.textContent =
            countdown > 0
              ? `Reenviar enlace (${countdown})`
              : "Reenviar enlace";
          if (countdown > 0) countdown -= 1;
          else clearInterval(resendTimer);
        };
        tick();
        resendTimer = setInterval(tick, 1000);
        resendButton.addEventListener("click", async () => {
          if (requestBusy) return;
          const resendView = viewRevision;
          requestBusy = true;
          resendButton.disabled = true;
          changeButton.disabled = true;
          try {
            await send(
              isReset ? "password-reset/start" : "registration/start",
              { email: submittedEmail },
            );
            if (resendView !== viewRevision) return;
            countdown = 60;
            message(
              "Si el correo puede continuar el proceso, vas a recibir un mensaje. Revisá también correo no deseado.",
            );
            tick();
            clearInterval(resendTimer);
            resendTimer = setInterval(tick, 1000);
          } catch (error) {
            if (resendView !== viewRevision) return;
            message(error.message, true);
            resendButton.disabled = false;
          } finally {
            if (resendView === viewRevision) {
              requestBusy = false;
              changeButton.disabled = false;
            }
          }
        });
        form.after(resendButton, changeButton);
        resendButton.classList.add("secondary-action");
        changeButton.classList.add("secondary-action");
        setStep("Paso 2 de 2");
      }
    } catch (error) {
      if (requestView !== viewRevision) return;
      if (
        token &&
        (error.status === 410 ||
          ["invalid_or_expired_token", "invalid_token"].includes(error.code))
      ) {
        token = null;
        title.textContent = "El enlace ya no es válido";
        intro.textContent = isReset
          ? "Solicitá un nuevo enlace para cambiar tu contraseña."
          : "Podés solicitar un enlace nuevo para continuar.";
        setStep("Paso 1 de 2");
        form.replaceChildren();
        const label = document.createElement("label");
        label.htmlFor = "email";
        label.textContent = "Correo electrónico";
        const input = document.createElement("input");
        input.id = "email";
        input.name = "email";
        input.type = "email";
        input.autocomplete = "email";
        input.maxLength = 254;
        input.required = true;
        const submit = document.createElement("button");
        submit.type = "submit";
        submit.textContent = "Solicitar otro enlace";
        form.append(label, input, submit);
        input.focus();
      }
      message(error.message, true);
      status.focus();
    } finally {
      if (requestView === viewRevision) {
        requestBusy = false;
        if (button?.isConnected) button.disabled = false;
      }
    }
  });

  (async () => {
    try {
      const response = await fetch("/public/api/config", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return;
      const config = await response.json();
      if (config.registrationEnabled === false) {
        registrationEnabled = false;
        viewRevision += 1;
        token = null;
        clearInterval(resendTimer);
        resendButton?.remove();
        changeButton?.remove();
        message("");
        form.hidden = true;
        title.textContent = isReset
          ? "La recuperación no está disponible"
          : "El registro todavía no está disponible";
        intro.textContent = isReset
          ? "No podemos enviar enlaces para cambiar la contraseña en este momento. Volvé a la aplicación e intentá más tarde."
          : "Volvé a consultar más adelante o descargá el programa.";
        setStep("No disponible");
      }
    } catch {
      // Do not block form use if only the optional public configuration is unavailable.
    }
  })();
}

const list = document.querySelector("#downloads");
if (list) {
  const note = document.querySelector("#downloads-status");
  (async () => {
    try {
      const response = await fetch("/public/api/config", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error();
      const config = await response.json();
      const entries = [
        ["windows", "Windows"],
        ["macArm64", "macOS (Apple Silicon)"],
        ["macX64", "macOS (Intel)"],
      ];
      let any = false;
      const unavailable = new Set();
      list.replaceChildren();
      for (const [key, platform] of entries) {
        const item = config.downloads?.[key];
        if (
          !item ||
          typeof item.url !== "string" ||
          typeof item.label !== "string" ||
          !item.url.trim() ||
          !item.label.trim()
        ) {
          unavailable.add(platform);
          continue;
        }
        let url;
        try {
          url = new URL(item.url, location.origin);
          if (url.origin !== location.origin && url.protocol !== "https:") {
            unavailable.add(platform);
            continue;
          }
        } catch {
          unavailable.add(platform);
          continue;
        }
        const li = document.createElement("li");
        li.className = "download-entry";
        const anchor = document.createElement("a");
        anchor.href = url.href;
        anchor.textContent = item.label;
        anchor.rel = "noopener";
        anchor.className = "download-link";
        li.append(anchor);
        list.append(li);
        any = true;
      }
      if (unavailable.size) {
        const li = document.createElement("li");
        li.className = "download-unavailable";
        li.textContent = `Aún no hay descarga disponible para: ${Array.from(unavailable).join(", ")}.`;
        list.append(li);
      }
      note.textContent = any
        ? unavailable.size
          ? "Elegí tu versión para descargar. Si falta la de tu equipo, solicitá asistencia oficial más abajo."
          : "Elegí la versión que corresponde a tu equipo."
        : "En este momento no hay enlaces de descarga publicados. Solicitá asistencia oficial más abajo para continuar.";
    } catch {
      note.textContent =
        "No pudimos consultar las descargas en este momento. Solicitá asistencia oficial más abajo para continuar.";
      note.classList.add("error");
    }
  })();
}
