import type { CustomerAddressInput } from "@gastronomy/contracts";
import { moneyInputValue, parsePriceInput } from "../lib";

export type EditableAddress = Omit<CustomerAddressInput, "deliveryFeeMinor"> & {
  key: string;
  deliveryFee: string;
};

export type AddressRowIssue = { key: string; message: string };
export type AddressField = "label" | "address" | "notes" | "deliveryFee";

export function formatCustomerDeliveryFee(minor: number) {
  const [pesos, cents] = moneyInputValue(minor).split(",");
  const grouped = pesos!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return cents ? `${grouped},${cents}` : grouped;
}

// Delivery is optional; a blank fee still means free delivery.
export function parseCustomerDeliveryFee(value: string) {
  return value.trim() ? parsePriceInput(value) : 0;
}

export function readAddressFields(rows: EditableAddress[], form: FormData) {
  // IDs and order come from the very rows that rendered these named inputs.
  return rows.map((row, index) => ({
    ...row,
    label: String(form.get(`addressLabel-${index}`) ?? row.label),
    address: String(form.get(`addressValue-${index}`) ?? row.address),
    notes: String(form.get(`addressNotes-${index}`) ?? row.notes ?? ""),
    deliveryFee: String(form.get(`addressFee-${index}`) ?? row.deliveryFee),
  }));
}
