import { expect, type Page } from "@playwright/test";

/** Resolve the redesigned dirty-form dialog by the user's intended action. */
export async function resolveDiscardConfirmation(
  page: Page,
  action: "keep-editing" | "discard",
) {
  const buttonName = action === "keep-editing" ? "Seguir editando" : "Descartar cambios";
  const confirmation = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: buttonName, exact: true }) });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: buttonName, exact: true }).click();
}
