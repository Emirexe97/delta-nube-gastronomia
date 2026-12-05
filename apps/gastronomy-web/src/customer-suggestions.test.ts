import type { CustomerDto } from "@gastronomy/contracts";
import { expect, it } from "vitest";
import { rankCustomerSuggestions } from "./customer-suggestions";

function customer(id: string, name: string, phone = ""): CustomerDto {
  return {
    id, name, phone, active: true, addresses: [], updatedAt: "",
    mergedIntoCustomerId: null, preferredPaymentMethodCode: null,
    notes: null, preferences: null, tags: [],
  };
}

it("busca nombres ignorando acentos y teléfonos sin su formato", () => {
  const customers = [
    customer("j", "José Núñez", "(011) 5555-0246"),
    customer("m", "María Solís", "1144440246"),
  ];
  expect(rankCustomerSuggestions(customers, "  JOSE NUNEZ ")).toEqual([customers[0]]);
  expect(rankCustomerSuggestions(customers, "5555 0246")).toEqual([customers[0]]);
});

it("ordena y limita a ocho las sugerencias del cliente", () => {
  const candidates = Array.from({ length: 10 }, (_, i) =>
    customer(String(i), `Cliente ${i}`)).reverse();
  const ranked = rankCustomerSuggestions(candidates, "cliente");
  expect(ranked.map(({ id }) => id)).toEqual(["0", "1", "2", "3", "4", "5", "6", "7"]);
  expect(candidates[0]?.id).toBe("9");
});
