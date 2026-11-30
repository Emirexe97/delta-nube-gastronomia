import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("avisos de cambios y conflictos protegen fichas de clientes", async () => {
  test.setTimeout(210_000);
  const userData = await mkdtemp(
    join(tmpdir(), "gastronomy-customer-notices-"),
  );
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });

  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(
      resolve(
        await app.evaluate(({ app: electronApp }) =>
          electronApp.getPath("userData"),
        ),
      ),
    ).toBe(resolve(userData));

    const suffix = Date.now();
    const name = `Avisos QA ${suffix}`;
    const phone = `11 5555-${String(suffix).slice(-4)}`;
    const address = `Calle QA ${suffix}`;
    const originalNotes = "Avisar antes de llegar.";
    const draftNotes = "Tocar timbre dos veces.";
    const remoteNotes1 = "Dejar en recepción.";
    const remoteNotes2 = "Entregar por acceso lateral.";
    const remoteNotes3 = "Llamar al llegar.";

    const customer = await page.evaluate(
      async ({ name, phone, address, originalNotes }) =>
        window.gastronomy.createCustomer({
          name,
          phone,
          notes: originalNotes,
          addresses: [
            {
              label: "Casa",
              address,
              notes: "Portón gris",
              deliveryFeeMinor: 0,
            },
          ],
        }),
      { name, phone, address, originalNotes },
    );
    const readSnapshot = async () =>
      page.evaluate(async (customerId) => {
        const api = window.gastronomy;
        const [profile, bootstrap] = await Promise.all([
          api.getCustomerProfile({ customerId, page: 1, pageSize: 5 }),
          api.bootstrap(),
        ]);
        return {
          customer: profile.customer,
          orders: bootstrap.orders,
          cashSession: bootstrap.cashSession,
        };
      }, customer.id);
    const updateRemotely = async (notes: string, updatedName: string) =>
      page.evaluate(
        async ({ customerId, notes, updatedName }) => {
          const api = window.gastronomy;
          const { customer: current } = await api.getCustomerProfile({
            customerId,
            page: 1,
            pageSize: 1,
          });
          return api.updateCustomer({
            customerId,
            expectedUpdatedAt: current.updatedAt,
            name: updatedName,
            phone: current.phone,
            notes,
            preferences: current.preferences,
            tags: current.tags,
            preferredPaymentMethodCode: current.preferredPaymentMethodCode,
            addresses: current.addresses.map((item) => ({
              id: item.id,
              label: item.label,
              address: item.address,
              notes: item.notes,
              deliveryFeeMinor: item.deliveryFeeMinor,
            })),
          });
        },
        { customerId: customer.id, notes, updatedName },
      );

    const initial = await readSnapshot();
    await page.getByRole("link", { name: "Clientes", exact: true }).click();
    await page
      .getByRole("button", { name: `Editar ${name}`, exact: true })
      .click();
    const edit = page.getByRole("dialog", {
      name: `Editar · ${name}`,
      exact: true,
    });
    await edit
      .getByRole("textbox", { name: "Nombre" })
      .fill(`${name} borrador`);
    await edit
      .getByRole("textbox", { name: "Notas del cliente" })
      .fill(draftNotes);
    await edit
      .getByRole("textbox", { name: "Referencia", exact: true })
      .fill("Puerta blanca");
    await edit.getByRole("button", { name: "Cancelar", exact: true }).click();

    const unsaved = page.getByRole("dialog", {
      name: "Cambios sin guardar",
      exact: true,
    });
    await expect(unsaved).toBeVisible();
    await expect(unsaved).toContainText(
      "Si descartás, se pierde esta edición.",
    );
    await expect(unsaved).toContainText(`${name} borrador`);
    await expect(unsaved).toContainText("Nombre sin guardar");
    await expect(unsaved).toContainText("Nota sin guardar");
    await expect(unsaved).toContainText(draftNotes);
    await unsaved
      .getByRole("button", { name: "Seguir editando", exact: true })
      .click();
    await expect(edit.getByRole("textbox", { name: "Nombre" })).toHaveValue(
      `${name} borrador`,
    );
    await expect(
      edit.getByRole("textbox", { name: "Notas del cliente" }),
    ).toHaveValue(draftNotes);
    await edit.getByRole("button", { name: "Cancelar", exact: true }).click();
    const escapeNotice = page.getByRole("dialog", {
      name: "Cambios sin guardar",
      exact: true,
    });
    await expect(escapeNotice).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(escapeNotice).toBeHidden();
    await expect(
      edit.getByRole("textbox", { name: "Notas del cliente" }),
    ).toHaveValue(draftNotes);
    await edit.getByRole("button", { name: "Cancelar", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Cambios sin guardar", exact: true })
      .getByRole("button", { name: "Descartar cambios", exact: true })
      .click();
    await expect(edit).toBeHidden();
    expect(await readSnapshot()).toEqual(initial);

    // A new-customer form uses the same guard and does not create a record on discard.
    const countBeforeCreate = await page.evaluate(async () => {
      const result = await window.gastronomy.searchCustomersPage({
        query: "",
        page: 1,
        pageSize: 1000,
        status: "ACTIVE",
      });
      return result.total;
    });
    await page
      .getByRole("button", { name: "Nuevo cliente", exact: true })
      .first()
      .click();
    const create = page.getByRole("dialog", {
      name: "Nuevo cliente",
      exact: true,
    });
    const createName = `Alta aviso QA ${suffix}`;
    await create.getByRole("textbox", { name: "Nombre" }).fill(createName);
    await create
      .getByRole("textbox", { name: "Teléfono" })
      .fill(`11 6666-${String(suffix).slice(-4)}`);
    await create
      .getByRole("textbox", { name: "Notas del cliente" })
      .fill("Alta aún sin guardar");
    await create
      .getByRole("textbox", { name: "Dirección" })
      .fill(`Av. QA ${suffix}`);
    await create.getByRole("button", { name: "Cancelar", exact: true }).click();
    const createNotice = page.getByRole("dialog", {
      name: "Cambios sin guardar",
      exact: true,
    });
    await expect(createNotice).toBeVisible();
    await expect(createNotice).toContainText(createName);
    await expect(createNotice).toContainText("Nota sin guardar");
    await expect(createNotice).toContainText("Alta aún sin guardar");
    await expect(createNotice).toContainText(
      "El cliente todavía no se guardó.",
    );
    await createNotice
      .getByRole("button", { name: "Descartar cambios", exact: true })
      .click();
    await expect(create).toBeHidden();
    const countAfterCreate = await page.evaluate(async () => {
      const result = await window.gastronomy.searchCustomersPage({
        query: "",
        page: 1,
        pageSize: 1000,
        status: "ACTIVE",
      });
      return result.total;
    });
    expect(countAfterCreate).toBe(countBeforeCreate);

    // First concurrent save: show both versions, return to the editor, and retry.
    await page
      .getByRole("button", { name: `Editar ${name}`, exact: true })
      .click();
    const conflictEdit = page.getByRole("dialog", {
      name: `Editar · ${name}`,
      exact: true,
    });
    await conflictEdit
      .getByRole("textbox", { name: "Nombre" })
      .fill(`${name} mío`);
    await conflictEdit
      .getByRole("textbox", { name: "Notas del cliente" })
      .fill(draftNotes);
    await updateRemotely(remoteNotes1, `${name} remoto 1`);
    await conflictEdit
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    const conflict = page.getByRole("dialog", {
      name: "La ficha cambió en otra ventana",
      exact: true,
    });
    await expect(conflict).toBeVisible();
    await expect(conflict).toContainText("Tu borrador");
    await expect(conflict).toContainText("Versión guardada");
    await expect(conflict).toContainText("Tu borrador · Nombre");
    await expect(conflict).toContainText("Versión guardada · Nombre");
    await expect(conflict).toContainText("Tu borrador · Notas");
    await expect(conflict).toContainText("Versión guardada · Notas");
    await expect(conflict).toContainText(`${name} mío`);
    await expect(conflict).toContainText(draftNotes);
    await expect(conflict).toContainText(`${name} remoto 1`);
    await expect(conflict).toContainText(remoteNotes1);
    await conflict
      .getByRole("button", { name: "Volver al editor", exact: true })
      .click();
    await expect(
      conflictEdit.getByRole("textbox", { name: "Notas del cliente" }),
    ).toHaveValue(draftNotes);
    expect((await readSnapshot()).customer.notes).toBe(remoteNotes1);
    await conflictEdit
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    await expect(conflict).toBeVisible();
    await conflict
      .getByRole("button", { name: "Recargar versión guardada", exact: true })
      .click();
    await expect(
      conflictEdit.getByRole("textbox", { name: "Nombre" }),
    ).toHaveValue(`${name} remoto 1`);
    await expect(
      conflictEdit.getByRole("textbox", { name: "Notas del cliente" }),
    ).toHaveValue(remoteNotes1);
    expect((await readSnapshot()).customer.notes).toBe(remoteNotes1);

    // Keep a changed draft; it stays local until a deliberate save. A newer remote
    // write then forces a fresh conflict instead of silently overwriting it.
    await conflictEdit
      .getByRole("textbox", { name: "Nombre" })
      .fill(`${name} borrador final`);
    await conflictEdit
      .getByRole("textbox", { name: "Notas del cliente" })
      .fill(draftNotes);
    await updateRemotely(remoteNotes2, `${name} remoto 2`);
    await conflictEdit
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    await expect(conflict).toBeVisible();
    await expect(conflict).toContainText(draftNotes);
    await expect(conflict).toContainText(remoteNotes2);
    await conflict
      .getByRole("button", { name: "Conservar mi borrador", exact: true })
      .click();
    await expect(conflict).toBeHidden();
    await expect(
      conflictEdit.getByRole("textbox", { name: "Nombre" }),
    ).toHaveValue(`${name} borrador final`);
    expect((await readSnapshot()).customer.notes).toBe(remoteNotes2);

    // Cancel now compares the retained draft against the newly acknowledged
    // remote baseline, and continuing keeps the same local edits.
    await conflictEdit
      .getByRole("button", { name: "Cancelar", exact: true })
      .click();
    const retainedNotice = page.getByRole("dialog", {
      name: "Cambios sin guardar",
      exact: true,
    });
    await expect(retainedNotice).toBeVisible();
    await expect(retainedNotice).toContainText("Nombre sin guardar");
    await expect(retainedNotice).toContainText("Nota sin guardar");
    await expect(retainedNotice).toContainText(`${name} borrador final`);
    await expect(retainedNotice).toContainText(draftNotes);
    await expect(retainedNotice).toContainText("La ficha guardada no cambia.");
    await retainedNotice
      .getByRole("button", { name: "Seguir editando", exact: true })
      .click();
    await expect(
      conflictEdit.getByRole("textbox", { name: "Notas del cliente" }),
    ).toHaveValue(draftNotes);

    await updateRemotely(remoteNotes3, `${name} remoto 3`);
    await conflictEdit
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    await expect(conflict).toBeVisible();
    await expect(conflict).toContainText(`${name} borrador final`);
    await expect(conflict).toContainText(remoteNotes3);
    await conflict
      .getByRole("button", { name: "Conservar mi borrador", exact: true })
      .click();
    await expect(conflict).toBeHidden();
    expect((await readSnapshot()).customer.notes).toBe(remoteNotes3);
    await conflictEdit
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    await expect(conflictEdit).toBeHidden();

    const final = await readSnapshot();
    expect(final.customer.name).toBe(`${name} borrador final`);
    expect(final.customer.notes).toBe(draftNotes);
    // Reload intentionally restored the saved reference after the earlier local edit.
    expect(final.customer.addresses[0]?.notes).toBe("Portón gris");
    expect(final.orders).toEqual(initial.orders);
    expect(final.cashSession).toEqual(initial.cashSession);
  } finally {
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy();
    });
    await app.close();
    const absolute = resolve(userData);
    const underTemp = relative(resolve(tmpdir()), absolute);
    if (
      !underTemp ||
      underTemp === ".." ||
      underTemp.startsWith(`..${sep}`) ||
      isAbsolute(underTemp) ||
      dirname(absolute) !== resolve(tmpdir()) ||
      !basename(absolute).startsWith("gastronomy-customer-notices-")
    ) {
      throw new Error("Unsafe disposable customer notice profile cleanup");
    }
    await rm(absolute, { recursive: true, force: true });
  }
});
