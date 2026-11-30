import { describe, expect, it } from "vitest";
import {
  answerPosConfirmation, confirmPosAction, getPosConfirmation, registerPosConfirmationHost,
} from "@gastronomy/ui";

const question = { title: "¿Descartar?", description: "Hay cambios sin guardar.", confirmLabel: "Descartar" };

describe("confirmaciones del POS", () => {
  it("un doble intento no comparte aprobación; una respuesta vieja no aprueba el siguiente", async () => {
    const unmount = registerPosConfirmationHost();
    try {
      const first = confirmPosAction(question);
      const id = getPosConfirmation()!.id;
      await expect(confirmPosAction(question)).resolves.toBe(false);
      answerPosConfirmation(id, true);
      await expect(first).resolves.toBe(true);
      const second = confirmPosAction(question);
      const nextId = getPosConfirmation()!.id;
      answerPosConfirmation(id, true);
      expect(getPosConfirmation()?.id).toBe(nextId);
      answerPosConfirmation(nextId, false);
      await expect(second).resolves.toBe(false);
    } finally { unmount(); }
  });
  it("desmontar el host o perder el contexto nunca autoriza una operación", async () => {
    await expect(confirmPosAction(question)).resolves.toBe(false);
    const unmount = registerPosConfirmationHost();
    const abort = new AbortController();
    const pending = confirmPosAction({ ...question, signal: abort.signal });
    abort.abort();
    await expect(pending).resolves.toBe(false);
    expect(getPosConfirmation()).toBeNull();
    await expect(confirmPosAction({ ...question, signal: abort.signal })).resolves.toBe(false);
    const last = confirmPosAction(question);
    unmount();
    await expect(last).resolves.toBe(false);
    expect(getPosConfirmation()).toBeNull();
  });
});
