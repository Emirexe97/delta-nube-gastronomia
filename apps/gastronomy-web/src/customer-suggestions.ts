import type { CustomerDto } from "@gastronomy/contracts";

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es-AR");

/** Shared ordering and display limit for the POS customer autocomplete fields. */
export function rankCustomerSuggestions(results: CustomerDto[], query: string) {
  const normalized = normalize(query);
  const digits = query.replace(/\D/g, "");
  const hasLetters = /[a-záéíóúñ]/i.test(query);
  return results
    .filter((customer) => {
      if (!hasLetters && digits)
        return customer.phone.replace(/\D/g, "").includes(digits);
      const text = normalize(
        `${customer.name} ${customer.phone} ${customer.addresses.map((address) =>
          `${address.address} ${address.notes ?? ""}`).join(" ")}`,
      );
      return text.includes(normalized);
    })
    .sort((left, right) =>
      left.name.localeCompare(right.name, "es-AR", { sensitivity: "base" }),
    )
    .slice(0, 8);
}
