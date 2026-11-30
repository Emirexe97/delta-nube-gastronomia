import type { CustomerDto, CustomerProfileDto } from "@gastronomy/contracts";
import { formatMoney, normalizeSearch } from "../lib";

type Props = {
  customer: CustomerDto;
  profile: CustomerProfileDto | null;
  preferredPaymentName: string | undefined;
  addressLabel: (label: string, index: number) => string;
};

export function CustomerProfileDetails({
  customer,
  profile,
  preferredPaymentName,
  addressLabel,
}: Props) {
  const usageFor = (id: string, address: string) =>
    profile?.topAddresses.find((item) => item.addressId === id) ??
    profile?.topAddresses.find(
      (item) => normalizeSearch(item.address) === normalizeSearch(address),
    );
  const preferences = [
    {
      label: "Pago habitual",
      value: profile
        ? (profile.metrics.usualPaymentMethodName ?? "Sin datos")
        : "—",
    },
    {
      label: "Pago preferido",
      value: preferredPaymentName ?? "Sin preferencia",
    },
    {
      label: "Preferencias operativas",
      value: customer.preferences?.trim() || "Sin preferencias registradas",
      wide: true,
    },
  ];
  const products = profile?.topProducts.slice(0, 5) ?? [];
  // The profile returns at most eight addresses, not the full usage ledger.
  const missingUsageLabel = !profile
    ? "—"
    : profile.topAddresses.length >= 8
      ? "Fuera de las más usadas"
      : "Sin uso";

  return (
    <div className="cpf-cols">
      <section className="cpf-box" aria-labelledby="cpf-addresses-title">
        <header className="cpf-band">
          <h3 id="cpf-addresses-title">Direcciones de entrega</h3>
          <span className="cpf-count">
            {customer.addresses.length}{" "}
            {customer.addresses.length === 1 ? "guardada" : "guardadas"}
          </span>
        </header>
        {customer.addresses.length ? (
          customer.addresses.map((address, index) => {
            const usage = usageFor(address.id, address.address);
            return (
              <article className="cpf-address" key={address.id}>
                <div>
                  <b>{addressLabel(address.label, index)}</b>
                  <p>{address.address}</p>
                  {address.notes?.trim() ? (
                    <p className="cpf-muted cpf-address-note">
                      {address.notes}
                    </p>
                  ) : null}
                </div>
                <div className="cpf-amount">
                  <span className="cpf-tiny">Envío</span>
                  <strong>{formatMoney(address.deliveryFeeMinor)}</strong>
                </div>
                <span className="cpf-muted">
                  {usage
                    ? `${usage.orderCount} uso${usage.orderCount === 1 ? "" : "s"}`
                    : missingUsageLabel}
                </span>
              </article>
            );
          })
        ) : (
          <p className="cpf-muted cpf-note">No tiene direcciones guardadas.</p>
        )}
        {profile?.topAddresses.some((address) => !address.addressId) ? (
          <div className="cpf-note">
            <strong className="cpf-tiny">
              Direcciones históricas no guardadas
            </strong>
            {profile.topAddresses
              .filter((address) => !address.addressId)
              .map((address) => (
                <p className="cpf-muted" key={address.address}>
                  {address.address} · {address.orderCount}{" "}
                  {address.orderCount === 1 ? "pedido" : "pedidos"}
                </p>
              ))}
          </div>
        ) : null}
        {customer.notes?.trim() ? (
          <div className="cpf-note">
            <span className="cpf-tiny">Nota del cliente</span>
            <p>{customer.notes}</p>
          </div>
        ) : null}
      </section>

      <section className="cpf-box" aria-labelledby="cpf-prefs-title">
        <header className="cpf-band">
          <h3 id="cpf-prefs-title">Hábitos y preferencias</h3>
        </header>
        <dl className="cpf-prefs">
          {preferences.map((item) => (
            <div
              className={item.wide ? "cpf-pref" : undefined}
              key={item.label}
            >
              <dt className="cpf-tiny">{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
        <div className="cpf-prod">
          <h4 className="cpf-tiny">Productos habituales</h4>
          {products.length ? (
            products.map((product) => (
              <div
                className="cpf-pitem"
                key={`${product.productId ?? "sin-id"}-${product.name}`}
              >
                <p>{product.name}</p>
                <span className="cpf-muted">
                  {product.quantity} u. · {formatMoney(product.totalMinor)}
                </span>
              </div>
            ))
          ) : (
            <p className="cpf-muted">
              {profile ? "Todavía no hay productos habituales." : "—"}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
