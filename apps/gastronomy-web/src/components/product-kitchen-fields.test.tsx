import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductKitchenFields } from "./product-kitchen-fields";

describe("campos de cocina de la ficha", () => {
  const handlers = { onPrintChange: () => {}, onNameChange: () => {} };

  it("expone los controles etiquetados y la explicación del nombre alternativo", () => {
    const html = renderToStaticMarkup(
      <ProductKitchenFields {...handlers} printInKitchen kitchenName="" />,
    );
    expect(html).toContain("Imprimir en cocina");
    expect(html).toMatch(/type="checkbox"[^>]*checked/);
    expect(html).toContain("Nombre para cocina");
    expect(html).toContain('maxLength="120"');
    expect(html).toContain("aria-describedby=");
    expect(html).toContain("la cuenta no cambia");
  });

  it("respeta la configuración desactivada y el nombre guardado", () => {
    const html = renderToStaticMarkup(
      <ProductKitchenFields {...handlers} printInKitchen={false} kitchenName="Muzza" disabled />,
    );
    expect(html).not.toMatch(/type="checkbox"[^>]*checked/);
    expect(html).toContain('value="Muzza"');
    expect(html).toContain("disabled");
  });
});
