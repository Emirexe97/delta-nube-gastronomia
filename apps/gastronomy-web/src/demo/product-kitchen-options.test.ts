import { expect, it } from "vitest";
import { createDemoApi, DEMO_STORAGE_KEY, type DemoStorage } from "./demo-api";

class Storage implements DemoStorage {
  value: string | null = null;
  getItem() { return this.value; }
  setItem(_key: string, value: string) { this.value = value; }
  removeItem() { this.value = null; }
}

it("conserva opciones de cocina en demo, incluidos lote, combo y reapertura", async () => {
  const storage = new Storage();
  const api = createDemoApi(storage);
  const category = await api.createCategory({ name: "Cocina" });
  const base = { categoryId: category.id, name: "Producto", prices: [
    { priceListCode: "SALON" as const, amountMinor: 10000 },
    { priceListCode: "DELIVERY" as const, amountMinor: 10000 },
  ] };
  const auth = { reason: "Prueba", authorizerPin: "1234" };
  const product = await api.createProduct({ ...base, printInKitchen: false, kitchenName: "  Plancha  " });
  expect(product).toMatchObject({ printInKitchen: false, kitchenName: "Plancha" });
  const update = { ...base, ...auth, productId: product.id, active: true };
  expect(await api.updateProduct(update)).toMatchObject({ printInKitchen: false, kitchenName: "Plancha" });
  await expect(api.updateProduct({ ...update, kitchenName: "x".repeat(121) })).rejects.toThrow();
  expect(await api.updateProduct({ ...update, kitchenName: "  " })).toMatchObject({ printInKitchen: false, kitchenName: null });
  await api.updateProduct({ ...update, kitchenName: "Parrilla" });
  const batch = await api.bulkUpdateProducts({ ...auth, productIds: [product.id], active: false });
  expect(batch[0]).toMatchObject({ printInKitchen: false, kitchenName: "Parrilla" });
  const component = await api.createProduct({ ...base, name: "Componente" });
  expect(component).toMatchObject({ printInKitchen: true, kitchenName: null });
  const combo = await api.createCombo({ ...base, ...auth, name: "Combo", printInKitchen: false, kitchenName: " Combo ",
    idempotencyKey: "kitchen-combo-demo", definition: { slots: [{ id: "main", name: "Principal", quantity: 1, productIds: [component.id] }] } });
  expect(combo).toMatchObject({ printInKitchen: false, kitchenName: "Combo" });
  const reopened = createDemoApi(storage);
  expect((await reopened.bootstrap()).products.find(p => p.id === product.id)).toMatchObject({ printInKitchen: false, kitchenName: "Parrilla" });
});

it("completa opciones faltantes de perfiles demo anteriores", async () => {
  const storage = new Storage();
  const api = createDemoApi(storage);
  await api.createCategory({ name: "Persistir" });
  const saved = JSON.parse(storage.value!);
  for (const product of saved.data.products) {
    delete product.printInKitchen;
    delete product.kitchenName;
  }
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
  const products = (await createDemoApi(storage).bootstrap()).products;
  expect(products.length).toBeGreaterThan(0);
  expect(products.every(p => p.printInKitchen === true && p.kitchenName === null)).toBe(true);
});
