import type { CustomerDto } from "@gastronomy/contracts";

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es-AR");

/** Shared ordering and display limit for the POS customer autocomplete fields. */
export function rankCustomerSuggestions(results: CustomerDto[], query: string) {
  const normalized = normalize(query);
  const digits = query.replace(/\D/g, "");
  const hasLetters = /\p{L}/u.test(query);
  const terms = normalized.split(/\s+/).filter(Boolean);
  return results
    .filter((customer) => {
      const phone = customer.phone.replace(/\D/g, "");
      const text = normalize(`${customer.name} ${customer.phone} ${customer.addresses.map((address) =>
        `${address.label} ${address.address} ${address.notes ?? ""}`).join(" ")}`);
      if (!hasLetters && digits && phone.includes(digits)) return true;
      return terms.every((term) => text.includes(term) ||
        (/^\d+$/.test(term) && phone.includes(term)));
    })
    .sort((left, right) =>
      left.name.localeCompare(right.name, "es-AR", { sensitivity: "base" }),
    )
    .slice(0, 8);
}
