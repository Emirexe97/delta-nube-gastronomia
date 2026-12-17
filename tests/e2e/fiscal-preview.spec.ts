import { test, expect, type ElectronApplication } from "@playwright/test";
import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { launchConfiguredPos } from "./pos-fixture";

test("Facturación: preparación opcional, sin emisión ni segundo cobro", async ({}, info) => {
  test.setTimeout(300000);
  const base = await realpath(tmpdir());
  const profile = await mkdtemp(join(base, "gastronomy-fiscal-preview-"));
  let electron: ElectronApplication | undefined;
  try {
    const launch = () =>
      launchConfiguredPos({
        args: [
          "apps/desktop-shell",
          "--disable-background-networking",
          "--user-data-dir=" + profile,
        ],
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              (p): p is [string, string] =>
                typeof p[1] === "string" &&
                !/^(GASTRONOMY_|ARCA|AFIP|ELECTRON_RUN_AS_NODE|MP_|MERCADO_?PAGO)/i.test(
                  p[0],
                ),
            ),
          ),
          GASTRONOMY_E2E_BACKGROUND: "1",
          GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
          GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
        },
      });
    electron = await launch();
    await electron.evaluate(({ app }, profile) => {
      if (app.isPackaged || app.getPath("userData") !== profile)
        throw Error("Perfil de prueba incorrecto");
      app.on("web-contents-created", (_event, contents) => {
        contents.print = () => {
          throw Error("Impresión física bloqueada en QA");
        };
        contents.getPrintersAsync = async () => [];
      });
      globalThis.fetch = async () => {
        throw Error("Sin red en el ensayo fiscal");
      };
    }, profile);
    const page = await electron.firstWindow();
    await page
      .getByRole("link", { name: "Configuración", exact: true })
      .click();
    const vatSettings = page.getByRole("dialog", { name: "IVA por producto" });
    const openVat = page.getByRole("button", { name: "IVA por producto" });
    await openVat.click();
    const rate = vatSettings.getByLabel("IVA de Muzzarella grande", {
      exact: true,
    });
    await expect(rate).toHaveValue("");
    await vatSettings.getByLabel("Buscar producto o grupo").fill("Muzzarella");
    await rate.selectOption("IVA_21");
    await vatSettings.screenshot({ path: info.outputPath("iva-producto.png") });
    await vatSettings
      .getByRole("button", { name: "Guardar cambios (1)" })
      .click();
    await expect(vatSettings).toBeHidden();
    const id = await page.evaluate(async () => {
      const api = window.gastronomy;
      if ((await api.bootstrap()).fiscalPreviewEnabled)
        throw Error("Función activa de origen");
      await api.openCashSession({ openingAmountMinor: 0 });
      const { id } = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Prueba fiscal local",
        customerPhone: "0000000000",
      });
      await api.addOrderItem({
        orderId: id,
        productId: "starter-muzza-grande",
      });
      const order = await api.confirmOrder({ orderId: id });
      await api.payOrder({
        orderId: id,
        payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
      });
      return id;
    });
    const totals = () =>
      page.evaluate(async (id) => {
        const order = await window.gastronomy.getOrder({ orderId: id });
        return {
          version: order.version,
          paid: order.paidMinor,
          count: order.payments.length,
          prints: order.printCount,
          cash: (await window.gastronomy.bootstrap()).cashSession
            ?.expectedAmountMinor,
        };
      }, id);
    const before = await totals();
    expect(before.count).toBe(1);
    // The paid line was recorded at 21%. A later change must not reclassify it.
    await openVat.click();
    await expect(rate).toHaveValue("IVA_21");
    await rate.selectOption("EXEMPT");
    await vatSettings
      .getByRole("button", { name: "Guardar cambios (1)" })
      .click();
    await expect(vatSettings).toBeHidden();
    const settings = page.getByRole("dialog", {
      name: "Facturación · Preparación local",
    });
    const openSettings = async () => {
      await page
        .getByRole("link", { name: "Configuración", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Configurar facturación" })
        .click();
      await expect(
        settings.getByLabel("Razón social del emisor"),
      ).toBeVisible();
    };
    const toggle = settings.getByRole("checkbox", {
      name: /Habilitar revisión/,
    });
    const save = settings.getByRole("button", { name: "Guardar emisor" });
    await openSettings();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await settings
      .getByLabel("Razón social del emisor")
      .fill("Pizzería de prueba");
    await settings.getByLabel("CUIT del emisor").fill("30-12345678-0");
    await settings.getByLabel("Punto de venta").fill("00007");
    await settings
      .getByLabel("Condición fiscal del emisor")
      .selectOption("RESPONSABLE_INSCRIPTO");
    await save.click();
    await expect(settings.getByRole("alert")).toContainText("CUIT");
    await settings.getByLabel("CUIT del emisor").fill("30-12345678-1");
    await save.click();
    await expect(settings).toBeHidden();
    const first = join(profile, "test.csr");
    const second = join(profile, "test-again.csr");
    const invalid = join(profile, "invalid.pem");
    await writeFile(
      invalid,
      "-----BEGIN CERTIFICATE-----\nRkFLRQ==\n-----END CERTIFICATE-----",
    );
    await electron.evaluate(
      ({ app, dialog }, paths) => {
        if (app.isPackaged || app.getPath("userData") !== paths.profile)
          throw Error("Perfil de prueba incorrecto");
        const destinations = [paths.first, paths.second, paths.first];
        dialog.showSaveDialog = (async () => ({
          canceled: false,
          filePath: destinations.shift()!,
        })) as typeof dialog.showSaveDialog;
        let cancel = true;
        dialog.showOpenDialog = (async () => {
          const canceled = cancel;
          cancel = false;
          return { canceled, filePaths: canceled ? [] : [paths.invalid] };
        }) as typeof dialog.showOpenDialog;
        const calls: string[] = [];
        Object.assign(globalThis, { qaFiscalCalls: calls });
        globalThis.fetch = async (url, opts) => {
          const action = new Headers(opts?.headers).get("soapaction");
          if (String(url).includes("afip.gov.ar"))
            calls.push(action ?? "unknown");
          if (
            String(url) !== "https://wswhomo.afip.gov.ar/wsfev1/service.asmx" ||
            action !== "http://ar.gov.afip.dif.FEV1/FEDummy" ||
            /Cuit|Token|Sign|30123456781/.test(String(opts?.body))
          )
            throw Error("Sin red en el ensayo fiscal");
          return new Response(
            '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><FEDummyResponse xmlns="http://ar.gov.afip.dif.FEV1/"><FEDummyResult><AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer></FEDummyResult></FEDummyResponse></s:Body></s:Envelope>',
          );
        };
      },
      { profile, first, second, invalid },
    );
    const calls = () =>
      electron!.evaluate(
        () =>
          (globalThis as typeof globalThis & { qaFiscalCalls: string[] })
            .qaFiscalCalls,
      );
    const homolog = page.getByRole("dialog", { name: "ARCA · Homologación" });
    const verify = homolog.getByRole("button", {
      name: "Elegir certificado y verificar",
    });
    await page.getByRole("button", { name: "Homologación ARCA" }).click();
    await expect(
      homolog.getByText(/Pizzería de prueba · Punto de venta 00007/),
    ).toBeVisible();
    await expect(verify).toBeDisabled();
    expect(await calls()).toEqual([]);
    await homolog.getByRole("button", { name: "Probar servicio" }).click();
    await expect(homolog.getByRole("status")).toContainText(
      "Servicio disponible",
    );
    const applicant = homolog.getByLabel("CUIT personal de WSASS");
    const exportCsr = homolog.getByRole("button", { name: "Guardar CSR" });
    await expect(exportCsr).toBeDisabled();
    await applicant.fill("30-12345678-1");
    await exportCsr.click();
    await expect(homolog.getByRole("alert")).toContainText("CUIT personal");
    const saveRequest = async () => {
      await applicant.fill("20-12345678-6");
      await exportCsr.click();
    };
    await saveRequest();
    await expect(homolog.getByRole("status")).toContainText(
      "Solicitud guardada",
    );
    await expect(verify).toBeEnabled();
    await expect(applicant).toHaveValue("");
    const csr = await readFile(first, "utf8");
    expect(csr).toMatch(/^-----BEGIN CERTIFICATE REQUEST-----/);
    expect(csr).not.toContain("PRIVATE KEY");
    const der = Buffer.from(
      csr.replace(/-----[^-]+-----/g, ""),
      "base64",
    ).toString("binary");
    expect(der).toContain("CUIT 20123456786");
    expect(der).not.toContain("30123456781");
    const keyDir = join(profile, "arca-homologacion");
    const files = await readdir(keyDir);
    expect(files).toHaveLength(1);
    const stored = await readFile(join(keyDir, files[0]!));
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.toString("binary")).not.toMatch(
      /PRIVATE KEY|CERTIFICATE REQUEST|30123456781|20123456786/,
    );
    await saveRequest();
    await expect(homolog.getByRole("status")).toContainText(
      "Solicitud guardada",
    );
    expect(await readFile(second, "utf8")).toEqual(csr);
    await homolog.screenshot({ path: info.outputPath("homologacion.png") });
    await saveRequest();
    await expect(homolog.getByRole("alert")).toContainText(
      "Elegí un nombre nuevo",
    );
    expect(await readFile(first, "utf8")).toEqual(csr);
    await verify.click();
    await expect(homolog.getByRole("alert")).toHaveCount(0);
    await verify.click();
    await expect(homolog.getByRole("alert")).toContainText(
      "certificado público PEM de WSASS",
    );
    await expect(homolog).not.toContainText(profile);
    await expect(homolog).not.toContainText("30123456781");
    expect(await calls()).toEqual(["http://ar.gov.afip.dif.FEV1/FEDummy"]);
    await homolog.getByRole("button", { name: "Cerrar homologación" }).click();
    await expect(homolog).toBeHidden();
    expect(await totals()).toEqual(before);
    const show = async () => {
      await page.reload();
      await page.getByRole("link", { name: "Pedidos", exact: true }).click();
      await page
        .getByRole("row")
        .filter({ hasText: "Prueba fiscal local" })
        .click();
      await expect(
        page.getByRole("dialog", { name: /Pedido #\d+ · Para retirar/ }),
      ).toBeVisible();
    };
    await show();
    const action = page.getByRole("button", {
      name: "Revisar factura",
      exact: true,
    });
    await action.click();
    const review = page.getByRole("dialog", {
      name: /Revisar factura · Pedido/,
    });
    await expect(
      review.getByText("Vista previa sin valor fiscal."),
    ).toBeVisible();
    const receiver = review.getByLabel("Condición fiscal del receptor");
    const suggest = review.getByRole("button", { name: "Ver sugerencia" });
    await expect(suggest).toBeDisabled();
    await receiver.selectOption("CONSUMIDOR_FINAL");
    const docType = review.getByLabel(/Documento del consumidor final/);
    await docType.selectOption("DNI");
    await review.getByLabel(/Número de documento/).fill("123");
    await suggest.click();
    await expect(review.getByRole("alert")).toContainText("documento");
    await docType.selectOption("NONE");
    await suggest.click();
    await expect(review.getByText("Clase sugerida: Factura B")).toBeVisible();
    await expect(review.getByText(/Punto de venta 00007/)).toBeVisible();
    const vat = review.getByRole("region", { name: "Desglose de IVA" });
    await expect(vat.getByText("IVA total")).toBeVisible();
    await vat.getByText("Detalle por concepto").click();
    await expect(vat.getByRole("rowheader", { name: "21%" })).toBeVisible();
    await expect(vat.getByText("Muzzarella grande · IVA 21%")).toBeVisible();
    await review.screenshot({ path: info.outputPath("revision-local.png") });
    await receiver.selectOption("MONOTRIBUTO");
    await expect(vat).toHaveCount(0);
    await expect(review.getByText("Clase sugerida: Factura B")).toHaveCount(0);
    await review.getByLabel(/CUIT del receptor/).fill("20-12345678-6");
    await expect(suggest).toBeDisabled();
    await review
      .getByLabel("Nombre o razón social del receptor")
      .fill("Empresa ficticia");
    await review.getByLabel("Domicilio del receptor").fill("Calle QA 120");
    await suggest.click();
    await expect(review.getByText("Clase sugerida: Factura A")).toBeVisible();
    const scenario = review.getByLabel("Escenario de prueba");
    await scenario.selectOption("REJECT");
    await review
      .getByRole("button", { name: "Simular envío", exact: true })
      .click();
    await expect(review.getByText("Rechazado en simulación")).toBeVisible();
    await scenario.selectOption("TIMEOUT");
    await review
      .getByRole("button", { name: "Simular envío · Reintentar" })
      .click();
    await expect(review.getByText("Pendiente de consulta")).toBeVisible();
    await expect(
      review.getByRole("button", { name: /Simular envío/ }),
    ).toHaveCount(0);
    await review.getByRole("button", { name: "Cerrar revisión" }).click();
    await expect(review).toBeHidden();
    expect(await totals()).toEqual(before);
    await page.keyboard.press("Escape");
    await page.reload();
    await page.getByRole("link", { name: "Pedidos", exact: true }).click();
    const history = page.getByRole("dialog", { name: "Comprobantes" });
    await page
      .getByRole("button", { name: "Comprobantes", exact: true })
      .click();
    await history
      .getByRole("button", { name: /Solicitud de factura A.*Pendiente/ })
      .click();
    await history.getByRole("button", { name: "Consultar resultado" }).click();
    await expect(history.getByText("Aprobada", { exact: true })).toBeVisible();
    await expect(
      history.getByRole("button", { name: "Consultar resultado" }),
    ).toHaveCount(0);
    await expect(history.getByText("Rechazada")).toBeVisible();
    await expect(history).not.toContainText("Empresa ficticia");
    await expect(history).not.toContainText("20-12345678-6");
    const previewOpened = electron.waitForEvent("window");
    await history.getByRole("button", { name: "Reimprimir" }).click();
    const preview = await previewOpened;
    const ticket = preview.locator("#print-preview-ticket");
    await expect(ticket).toContainText("COPIA · SIN VALOR FISCAL");
    await expect(ticket).toContainText("Muzzarella grande");
    await expect(ticket).not.toContainText("Empresa ficticia");
    await ticket.screenshot({ path: info.outputPath("copia.png") });
    await preview.locator("#print-preview-cancel").click();
    const startCredit = history.getByRole("button", {
      name: "Nota de crédito",
      exact: true,
    });
    await startCredit.click();
    await history.getByLabel("Importe a acreditar").selectOption("part");
    await history.getByLabel("Monto parcial").fill("999999999");
    const checkNote = history.getByRole("button", { name: "Revisar nota" });
    await expect(checkNote).toBeDisabled();
    await history.getByLabel("Monto parcial").fill("50,25");
    await history.getByLabel("Motivo").selectOption("PRICE");
    await history.screenshot({ path: info.outputPath("nota-parcial.png") });
    await checkNote.click();
    const saveNote = history.getByRole("button", { name: "Confirmar nota" });
    await saveNote.click();
    await expect(
      history.getByText("Crédito parcial", { exact: true }),
    ).toBeVisible();
    await startCredit.click();
    await checkNote.click();
    await saveNote.click();
    await expect(
      history.getByText("Acreditada", { exact: true }),
    ).toBeVisible();
    await expect(startCredit).toHaveCount(0);
    await history.screenshot({ path: info.outputPath("comprobantes.png") });
    await history.getByLabel("Filtrar comprobantes").selectOption("CREDIT");
    const notes = history.getByRole("button", { name: /Nota de crédito A/ });
    await expect(notes).toHaveCount(2);
    await history.getByLabel("Buscar comprobante").fill("00007-00000001");
    await expect(notes).toHaveCount(1);
    await notes.click();
    await expect(
      history.getByText(/Ajuste de precio · Factura A/),
    ).toBeVisible();
    await expect(
      history.getByRole("button", { name: "Reimprimir" }),
    ).toBeVisible();
    await history
      .getByRole("button", { name: "Cerrar", exact: true })
      .last()
      .click();
    await expect(history).toBeHidden();
    expect(await totals()).toEqual(before);
    await show();
    await action.click();
    await receiver.selectOption("CONSUMIDOR_FINAL");
    await suggest.click();
    await expect(review.getByText("Autorizado en simulación")).toBeVisible();
    await expect(
      review.getByRole("button", { name: /Simular envío/ }),
    ).toHaveCount(0);
    await review.getByRole("button", { name: "Cerrar revisión" }).click();
    await expect(review).toBeHidden();
    await page.keyboard.press("Escape");
    expect(await calls()).toEqual(["http://ar.gov.afip.dif.FEV1/FEDummy"]);
    expect(await totals()).toEqual(before);
    await page.getByRole("link", { name: "Usuarios", exact: true }).click();
    await page.getByRole("button", { name: "Nuevo usuario" }).click();
    const create = page.getByRole("dialog", { name: "Nuevo usuario" });
    await create.getByLabel("Nombre completo").fill("Persona QA");
    await create.getByText("Facturación", { exact: true }).click();
    await expect(create.getByLabel("Hacer notas de crédito")).toHaveCount(0);
    await create.getByLabel("Rol").selectOption("CASHIER");
    await create.getByLabel("Reimprimir").check();
    await expect(create.getByLabel("Ver historial")).toBeChecked();
    await expect(create.getByLabel("Simular facturas")).not.toBeChecked();
    await create.screenshot({ path: info.outputPath("permisos.png") });
    await create.getByLabel("PIN del usuario").fill("3917");
    await create.getByLabel("PIN de autorización").fill("748259");
    await create.getByRole("button", { name: "Crear usuario" }).click();
    await page.getByRole("button", { name: "Editar Persona QA" }).click();
    const edit = page.getByRole("dialog", { name: "Editar Persona QA" });
    await edit.getByText("Facturación", { exact: true }).click();
    await expect(edit.getByLabel("Reimprimir")).toBeChecked();
    await edit.getByLabel("Ver historial").uncheck();
    await expect(edit.getByLabel("Reimprimir")).not.toBeChecked();
    await edit
      .getByRole("textbox", { name: "Motivo", exact: true })
      .fill("Quitar acceso de prueba");
    await edit.getByLabel("PIN de autorización").fill("748259");
    await edit.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(edit).toBeHidden();
    expect(
      await page.evaluate(async () =>
        (await window.gastronomy.bootstrap()).users
          .find((u) => u.fullName === "Persona QA")!
          .permissions.filter((p) => p.startsWith("fiscal.")),
      ),
    ).toEqual([]);
    // Leave a second simulated answer in flight across a full desktop restart.
    const waiting = await page.evaluate(async () => {
      const api = window.gastronomy;
      const { id: orderId } = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Reinicio fiscal QA",
        customerPhone: "0000000000",
      });
      await api.addOrderItem({ orderId, productId: "starter-muzza-grande" });
      const confirmed = await api.confirmOrder({ orderId });
      const paid = await api.payOrder({
        orderId,
        payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }],
      });
      const input = {
        orderId,
        version: paid.version!,
        receiver: "CONSUMIDOR_FINAL" as const,
      };
      const preview = await api.reviewFiscalOrder!(input);
      const [attempt] = await api.fiscalSimulation!({
        action: "SUBMIT",
        input,
        previewKey: preview.previewKey!,
        scenario: "TIMEOUT",
      });
      return {
        id: attempt?.id,
        state: attempt?.state,
        orderId,
        total: paid.totalMinor,
      };
    });
    expect(waiting.state).toBe("PENDING");
    const afterSecond = await totals();
    expect(afterSecond.cash).toBe(before.cash! + waiting.total);
    await openSettings();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await save.click();
    await expect(settings).toBeHidden();
    await show();
    await expect(action).toHaveCount(0);
    expect(await totals()).toEqual(afterSecond);
    await electron.close();
    electron = await launch();
    await electron.evaluate(({ app }, expected) => {
      if (app.isPackaged || app.getPath("userData") !== expected)
        throw Error("Perfil de reinicio incorrecto");
      globalThis.fetch = async () => {
        throw Error("Sin red tras reinicio");
      };
    }, profile);
    const restored = await electron.firstWindow();
    const recovery = await restored.evaluate(async ({ id, orderId }) => {
      const api = window.gastronomy;
      const [before] = await api.fiscalSimulation!({ action: "LIST", orderId });
      const [after] = await api.fiscalSimulation!({
        action: "CONSULT",
        id: id!,
      });
      const order = await api.getOrder({ orderId });
      return {
        before: before?.state,
        after: after?.state,
        id: after?.id,
        count: order.payments.length,
        paid: order.paidMinor,
      };
    }, waiting);
    expect(recovery).toEqual({
      before: "PENDING",
      after: "AUTHORIZED",
      id: waiting.id,
      count: 1,
      paid: waiting.total,
    });
  } finally {
    try {
      await electron?.close();
    } finally {
      if (
        dirname(profile) !== base ||
        !/^gastronomy-fiscal-preview-[a-zA-Z0-9]{6}$/.test(basename(profile)) ||
        (await realpath(profile)) !== profile
      )
        throw Error("Perfil no válido");
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 250,
      });
    }
  }
});
