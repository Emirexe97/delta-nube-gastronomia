import { expect } from "@playwright/test";
import { test, recognized } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });

for (const action of ["bloquear operador", "cambiar PIN", "desactivar Salón", "desactivar empleado"] as const) {
  test("reabrir sin cookie tras " + action, async ({ turn, page, context }) => {
    await turn.enter(page, 0);
    await recognized(page, 0);
    await expect(page.locator("#recoveryStatus")).toContainText("configurada");
    const before = await turn.devices();
    expect(before).toHaveLength(1);
    await page.close();
    const applied = await turn.pos.evaluate(async action => {
      const api = window.gastronomy;
      const { settings, users } = await api.bootstrap();
      if (action === "bloquear operador") {
        await api.lockOperator();
        return true;
      }
      if (action === "desactivar Salón") {
        await api.saveSettings({ ...settings, modules: { ...settings.modules, diningRoom: false } });
        return (await api.bootstrap()).settings.modules.diningRoom === false;
      }
      const employee = users.find(u => u.fullName === "Mozo QA 1")!;
      const active = action !== "desactivar empleado";
      await api.updateUser({
        userId: employee.id, staffNumber: employee.staffNumber, roleCode: "WAITER", active,
        ...(action === "cambiar PIN" ? { newPin: "829615" } : {}),
        authorizerPin: "748259", reason: "Cambio de personal de laboratorio",
      });
      return (await api.bootstrap()).users.find(u => u.id === employee.id)?.active === active;
    }, action);
    expect(applied).toBe(true);
    await context.clearCookies();
    const phone = await context.newPage();
    await phone.goto(turn.origin + "/waiter");
    if (action === "desactivar empleado") {
      await expect(phone.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 20_000 });
      await expect(phone.locator("#app")).toBeHidden();
      expect(await turn.devices()).toEqual([]);
    } else {
      // The locked operator cannot open the management panel. Check the
      // same phone identity on screen, not the ability to send new orders.
      await recognized(phone, 0);
      if (action !== "bloquear operador") expect(await turn.devices()).toEqual(before);
    }
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    await phone.close();
  });
}
