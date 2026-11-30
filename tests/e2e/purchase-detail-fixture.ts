import { expect, type Locator, type Page } from "@playwright/test";

type PurchaseRef = {
  supplierName: string;
  invoiceNumber?: string | null;
};

async function centerHits(locator: Locator) {
  return locator.evaluate((el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return hit === el || el.contains(hit);
  });
}

export async function selectPurchaseDetail(page: Page, purchase: PurchaseRef) {
  const row = page.getByRole("button", {
    name: `Ver ingreso de ${purchase.supplierName} · ${purchase.invoiceNumber ?? "Sin comprobante"}`,
    exact: true,
  });
  if ((await row.getAttribute("aria-pressed")) !== "true") {
    await row.scrollIntoViewIfNeeded();
    expect(await centerHits(row)).toBe(true);
    await row.click();
  }
  return page.getByRole("region", {
    name: "Detalle del ingreso",
    exact: true,
  });
}

export async function openPurchaseAction(
  page: Page,
  purchase: PurchaseRef,
  actionName: string,
  keyboardAtZoom = false,
) {
  const detail = await selectPurchaseDetail(page, purchase);
  const action = detail.getByRole("button", { name: actionName, exact: true });
  await action.scrollIntoViewIfNeeded();
  expect(await centerHits(action)).toBe(true);
  if (keyboardAtZoom) {
    await action.focus();
    await action.press("Enter");
  } else {
    await action.click();
  }
  return detail;
}
