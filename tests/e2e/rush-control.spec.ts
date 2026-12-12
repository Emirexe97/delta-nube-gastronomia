import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { localLab, prepare } from "./rush-lab";
import { pair } from "./rush-phones";

test("Control: cinco mozos siguen consultando después de las primeras 64 solicitudes", async ({
  browser,
}, info) => {
  test.skip(
    process.env.GASTRONOMY_QA_RUSH !== "reads",
    "Diagnóstico manual de capacidad, sin ventas",
  );
  test.setTimeout(225_000);
  const lab = await localLab();
  try {
    const setup = await prepare(lab.pos);
    const phones = await Promise.all(
      setup.staff.map((s, i) => pair(browser, lab, s, i)),
    );
    const start = lab.accepted[0]!;
    const initial = lab.accepted.length;
    const reads = [];
    const open = async (i: number) => {
      const p = phones[i]!.page;
      await p.locator("#tableNumber").fill(String(41 + i));
      const [res] = await Promise.all([
        p.waitForResponse(
          (r) =>
            r.url() === lab.origin + "/v1/waiter/rpc" &&
            r.request().postDataJSON().method === "waiter.getTable",
        ),
        p.locator("#openTableNumber").click(),
      ]);
      const status = res.status();
      const error = res.ok() ? null : (await res.json()).error;
      expect(status, error ?? "consultar mesa").toBe(202);
      await expect(p.locator("#openMenu")).toBeEnabled({ timeout: 16000 });
      await p.locator("#stageBack").click();
      return { phone: i + 1, ms: Date.now() - start, status, error };
    };
    // Esperamos la respuesta y salimos de cada mesa antes de iniciar la siguiente ronda.
    while (lab.accepted.length < 64) {
      const n = Math.min(5, 64 - lab.accepted.length);
      const group = await Promise.all(
        phones.slice(0, n).map((_, i) => open(i)),
      );
      reads.push(...group);
      expect(group.every((r) => r.status === 202)).toBe(true);
    }
    const after = await Promise.all(phones.map((_, i) => open(i)));
    const atLimit = {
      initial,
      reads,
      after,
      orders: (await lab.pos.evaluate(() => window.gastronomy.bootstrap()))
        .orders.length,
    };
    expect(atLimit.orders).toBe(0);
    expect(lab.accepted).toHaveLength(69);
    expect(lab.rejected).toHaveLength(0);
    await writeFile(
      info.outputPath("consultas.json"),
      JSON.stringify(atLimit, null, 2) + "\n",
    );
    await Promise.all(phones.map((p) => p.page.context().close()));
  } finally {
    await lab.close();
  }
});
