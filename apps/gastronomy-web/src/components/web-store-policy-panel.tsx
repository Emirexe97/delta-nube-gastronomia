import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Field, HelpTip, Input } from "@gastronomy/ui";
import type { ProductDto, WebStorePolicy } from "@gastronomy/contracts";
import { humanError } from "../lib";
import {
  MAX_POLICY_RULES,
  MAX_UPSELL_PRODUCTS,
  WEEKDAYS,
  validateWebStorePolicy,
} from "./web-store-policy";

const key = ["web-store-policy"] as const;
const blank: WebStorePolicy = {
  paused: false,
  pauseOffline: false,
  weeklyHours: [],
  upsells: [],
  delivery: null,
};
type DeliveryFields = Record<
  | "latitude"
  | "longitude"
  | "radiusKm"
  | "baseFee"
  | "includedKm"
  | "perKm"
  | "minimum"
  | "freeFrom",
  string
>;
const emptyDelivery: DeliveryFields = {
  latitude: "",
  longitude: "",
  radiusKm: "5",
  baseFee: "0",
  includedKm: "0",
  perKm: "0",
  minimum: "0",
  freeFrom: "",
};

function decimal(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!normalized || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function majorToMinor(value: string): number | null {
  if (!value.trim()) return 0;
  const amount = decimal(value);
  if (amount === null) return null;
  const minor = amount * 100;
  return Number.isSafeInteger(Math.round(minor)) &&
    Math.abs(minor - Math.round(minor)) < 0.000001
    ? Math.round(minor)
    : null;
}

function policyToDeliveryFields(policy: WebStorePolicy): DeliveryFields {
  const delivery = policy.delivery;
  if (!delivery) return emptyDelivery;
  return {
    latitude:
      delivery.latitude === 0 && delivery.longitude === 0
        ? ""
        : String(delivery.latitude),
    longitude:
      delivery.latitude === 0 && delivery.longitude === 0
        ? ""
        : String(delivery.longitude),
    radiusKm: String(delivery.radiusMeters / 1000),
    baseFee: String(delivery.baseFeeMinor / 100),
    includedKm: String(delivery.includedMeters / 1000),
    perKm: String(delivery.perKmMinor / 100),
    minimum: String(delivery.minimumMinor / 100),
    freeFrom:
      delivery.freeFromMinor === null
        ? ""
        : String(delivery.freeFromMinor / 100),
  };
}

export function WebStorePolicyPanel({ products }: { products: ProductDto[] }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: () => window.gastronomy.getWebStorePolicy(),
    retry: false,
  });
  const [draft, setDraft] = useState<WebStorePolicy>(blank);
  const [deliveryFields, setDeliveryFields] = useState(emptyDelivery);
  const [originConfirmed, setOriginConfirmed] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [geoMessage, setGeoMessage] = useState("");
  const [savedPendingSync, setSavedPendingSync] = useState(false);
  const hydrated = useRef(false);
  const baseline = useRef<WebStorePolicy | null>(null);

  useEffect(() => {
    if (!query.data || hydrated.current) return;
    hydrated.current = true;
    baseline.current = query.data;
    setDraft(query.data);
    setDeliveryFields(policyToDeliveryFields(query.data));
    setOriginConfirmed(
      !!query.data.delivery &&
        (query.data.delivery.latitude !== 0 ||
          query.data.delivery.longitude !== 0),
    );
  }, [query.data]);

  const save = useMutation({
    mutationFn: async (snapshot: WebStorePolicy) => {
      await window.gastronomy.saveWebStorePolicy(snapshot);
      return snapshot;
    },
    onSuccess: (snapshot) => {
      baseline.current = snapshot;
      queryClient.setQueryData(key, snapshot);
      setError(null);
      setSavedPendingSync(true);
    },
    onError: (value) => setError(humanError(value)),
  });

  const activePublishedProducts = useMemo(
    () =>
      products.filter(
        (p) => p.active && p.webPublished === true && !p.comboDefinition,
      ),
    [products],
  );
  const categories = useMemo(
    () =>
      [
        ...new Set(
          activePublishedProducts
            .map((p) => p.categoryName.trim())
            .filter(Boolean),
        ),
      ].sort((a, b) => a.localeCompare(b)),
    [activePublishedProducts],
  );
  const matches = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return term
      ? activePublishedProducts
          .filter((p) =>
            `${p.name} ${p.code ?? ""}`.toLocaleLowerCase().includes(term),
          )
          .slice(0, 12)
      : [];
  }, [activePublishedProducts, search]);

  const fieldsToPolicy = (fields: DeliveryFields): WebStorePolicy => {
    if (!draft.delivery) return draft;
    const latitude = decimal(fields.latitude);
    const longitude = decimal(fields.longitude);
    const radiusKm = decimal(fields.radiusKm);
    const includedKm = decimal(fields.includedKm);
    const baseFeeMinor = majorToMinor(fields.baseFee);
    const perKmMinor = majorToMinor(fields.perKm);
    const minimumMinor = majorToMinor(fields.minimum);
    const freeFromMinor = fields.freeFrom.trim()
      ? majorToMinor(fields.freeFrom)
      : null;
    return {
      ...draft,
      delivery: {
        ...draft.delivery,
        latitude: latitude ?? Number.NaN,
        longitude: longitude ?? Number.NaN,
        radiusMeters:
          radiusKm === null ? Number.NaN : Math.round(radiusKm * 1000),
        includedMeters:
          includedKm === null ? Number.NaN : Math.round(includedKm * 1000),
        baseFeeMinor: baseFeeMinor ?? Number.NaN,
        perKmMinor: perKmMinor ?? Number.NaN,
        minimumMinor: minimumMinor ?? Number.NaN,
        freeFromMinor:
          freeFromMinor === null && fields.freeFrom.trim()
            ? Number.NaN
            : freeFromMinor,
      },
    };
  };
  const effectiveDraft = fieldsToPolicy(deliveryFields);
  const originError =
    draft.delivery && !originConfirmed
      ? "Elegí el punto de origen ingresando coordenadas o usando tu ubicación."
      : null;
  const invalid = originError ?? validateWebStorePolicy(effectiveDraft);
  const dirty =
    JSON.stringify(effectiveDraft) !== JSON.stringify(baseline.current);
  const update = (fn: (policy: WebStorePolicy) => WebStorePolicy) => {
    setDraft((current) => fn(current));
    setSavedPendingSync(false);
  };
  const changeDeliveryField = (name: keyof DeliveryFields, value: string) => {
    setDeliveryFields((current) => {
      const next = { ...current, [name]: value };
      if (name === "latitude" || name === "longitude") {
        setOriginConfirmed(
          decimal(next.latitude) !== null && decimal(next.longitude) !== null,
        );
      }
      return next;
    });
    setSavedPendingSync(false);
    if (name === "latitude" || name === "longitude") {
      setGeoMessage("");
    }
  };
  const addUpsell = (productRef: string) => {
    if (!category) return;
    const existing = draft.upsells.find((rule) => rule.category === category);
    if (!existing && draft.upsells.length >= MAX_POLICY_RULES) return;
    if (existing) {
      if (
        existing.productRefs.length >= MAX_UPSELL_PRODUCTS ||
        existing.productRefs.includes(productRef)
      )
        return;
      update((p) => ({
        ...p,
        upsells: p.upsells.map((rule) =>
          rule.category === category
            ? { ...rule, productRefs: [...rule.productRefs, productRef] }
            : rule,
        ),
      }));
    } else {
      update((p) => ({
        ...p,
        upsells: [...p.upsells, { category, productRefs: [productRef] }],
      }));
    }
    setCategory("");
  };
  const label = (id: string) => products.find((p) => p.id === id)?.name ?? "Artículo no disponible";
  const setGeo = () => {
    if (!navigator.geolocation) {
      setGeoMessage(
        "Este dispositivo no ofrece ubicación automática; ingresá las coordenadas manualmente.",
      );
      return;
    }
    setGeoMessage("Solicitando permiso de ubicación…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = String(position.coords.latitude);
        const longitude = String(position.coords.longitude);
        setDeliveryFields((current) => ({ ...current, latitude, longitude }));
        setOriginConfirmed(true);
        setGeoMessage("Punto de origen actualizado con tu ubicación.");
        setSavedPendingSync(false);
      },
      () =>
        setGeoMessage(
          "No se pudo obtener la ubicación. Revisá permisos o ingresá las coordenadas manualmente.",
        ),
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  };

  return (
    <section
      aria-label="Operación de tienda"
      className="grid gap-5 rounded-xl border border-slate-200 bg-white p-5"
    >
      <header>
        <h4 className="text-lg font-bold text-slate-900">
          Operación de tienda
        </h4>
      </header>
      {query.isPending || (!hydrated.current && !query.isError) ? (
        <p role="status" className="text-sm text-slate-600">
          Consultando configuración de operación…
        </p>
      ) : null}
      {query.isError ? (
        <p role="alert" className="text-sm text-rose-700">
          No se pudo consultar la operación: {humanError(query.error)}
        </p>
      ) : null}
      {hydrated.current ? (
        <>
          <div className="grid gap-3 rounded-lg bg-slate-50 p-4 lg:grid-cols-2">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={draft.paused}
                onChange={(e) =>
                  update((p) => ({ ...p, paused: e.target.checked }))
                }
              />
              <span>
                <strong className="block text-sm">
                  Pausar pedidos de la página
                </strong>
                <small className="text-sm leading-5 text-slate-600">
                  La carta sigue visible, pero no se aceptan nuevos pedidos.
                </small>
              </span>
            </label>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={draft.pauseOffline}
                onChange={(e) =>
                  update((p) => ({ ...p, pauseOffline: e.target.checked }))
                }
              />
              <span>
                <strong className="block text-sm">
                  Pausar pedidos si la caja pierde conexión
                </strong>
              </span>
            </label>
            <p
              aria-live="polite"
              className="text-sm font-semibold text-slate-700 lg:col-span-2"
            >
              {draft.paused
                ? "Pedidos pausados"
                : draft.pauseOffline
                  ? "Pedidos activos mientras la caja esté conectada"
                  : "Pedidos activos"}
            </p>
          </div>

          <section className="grid gap-3">
            <div>
              <div className="flex items-center gap-1">
                <h5 className="text-base font-semibold">Horarios semanales</h5>
                <HelpTip label="Cómo configurar los horarios">
                  Usá la hora argentina. Para cerrar después de medianoche, indicá por ejemplo de 18:00 a 02:00.
                </HelpTip>
              </div>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-600">
                {draft.weeklyHours.length
                  ? "La tienda abre solo en los horarios indicados. Los días sin horario queda cerrada."
                  : "Sin horarios, la tienda recibe pedidos las 24 horas."}
              </p>
            </div>
            <div className="grid gap-2 lg:grid-cols-2">
              {WEEKDAYS.map((day, index) => {
                const row = draft.weeklyHours.find(
                  (hours) => hours.day === index,
                );
                return (
                  <div
                    key={day}
                    className="grid grid-cols-[minmax(5rem,0.7fr)_1fr_1fr_auto] items-end gap-2 rounded-lg border border-slate-100 p-3"
                  >
                    <strong className="pb-2 text-sm">{day}</strong>
                    <Field label={`Abre, ${day}`}>
                      <Input
                        type="time"
                        value={row?.open ?? ""}
                        onChange={(e) =>
                          update((p) => ({
                            ...p,
                            weeklyHours: e.target.value
                              ? [
                                  ...p.weeklyHours.filter(
                                    (h) => h.day !== index,
                                  ),
                                  {
                                    day: index,
                                    open: e.target.value,
                                    close: row?.close || "23:59",
                                  },
                                ].sort((a, b) => a.day - b.day)
                              : p.weeklyHours.filter((h) => h.day !== index),
                          }))
                        }
                      />
                    </Field>
                    <Field label={`Cierra, ${day}`}>
                      <Input
                        type="time"
                        disabled={!row}
                        value={row?.close ?? ""}
                        onChange={(e) =>
                          update((p) => ({
                            ...p,
                            weeklyHours: p.weeklyHours.map((h) =>
                              h.day === index
                                ? { ...h, close: e.target.value }
                                : h,
                            ),
                          }))
                        }
                      />
                    </Field>
                    <span className="pb-2 text-xs text-slate-500">
                      {row
                        ? "Horario"
                        : draft.weeklyHours.length
                          ? "Cerrado"
                          : "Siempre"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="grid gap-3 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-1">
              <h5 className="text-base font-semibold">
                Sugerencias por categoría
              </h5>
              <HelpTip label="Qué artículos podés sugerir">
                Solo podés sugerir artículos activos y publicados en la carta.
              </HelpTip>
            </div>
            {draft.upsells.map((rule) => (
              <div
                key={rule.category}
                className="grid gap-2 rounded-lg border border-slate-200 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">{rule.category}</strong>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      update((p) => ({
                        ...p,
                        upsells: p.upsells.filter(
                          (u) => u.category !== rule.category,
                        ),
                      }))
                    }
                  >
                    Quitar categoría
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {rule.productRefs.map((ref) => (
                    <button
                      type="button"
                      key={ref}
                      className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm text-emerald-900"
                      onClick={() =>
                        update((p) => ({
                          ...p,
                          upsells: p.upsells
                            .map((u) =>
                              u.category === rule.category
                                ? {
                                    ...u,
                                    productRefs: u.productRefs.filter(
                                      (v) => v !== ref,
                                    ),
                                  }
                                : u,
                            )
                            .filter((u) => u.productRefs.length > 0),
                        }))
                      }
                    >
                      {label(ref)} ×
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-[minmax(12rem,0.7fr)_minmax(16rem,1.3fr)]">
              <Field label="Categoría">
                <select
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="">Elegí una categoría</option>
                  {categories.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </Field>
              <Field label="Buscar artículo del POS">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nombre o código"
                />
              </Field>
              {category && search.trim() ? (
                <div className="grid gap-1 sm:col-span-2">
                  {matches.map((product) => {
                    const current = draft.upsells.find(
                      (u) => u.category === category,
                    );
                    const selected =
                      current?.productRefs.includes(product.id) ?? false;
                    const full =
                      (current?.productRefs.length ?? 0) >= MAX_UPSELL_PRODUCTS;
                    return (
                      <button
                        key={product.id}
                        type="button"
                        className="rounded-md px-3 py-2 text-left text-sm hover:bg-white disabled:opacity-50"
                        disabled={
                          selected ||
                          full ||
                          (!current && draft.upsells.length >= MAX_POLICY_RULES)
                        }
                        onClick={() => addUpsell(product.id)}
                      >
                        {product.name}
                        {product.code ? ` · ${product.code}` : ""}
                        {selected ? " · Agregado" : ""}
                      </button>
                    );
                  })}
                  {matches.length === 0 ? (
                    <p className="px-3 py-2 text-sm text-slate-500">
                      No hay artículos activos publicados que coincidan.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <p className="text-sm text-slate-500">
              {draft.upsells.length} de {MAX_POLICY_RULES} categorías · Hasta{" "}
              {MAX_UPSELL_PRODUCTS} artículos por categoría.
            </p>
          </section>

          <section className="grid gap-3 border-t border-slate-200 pt-4">
            <div>
              <h5 className="text-base font-semibold">
                Envío por distancia
              </h5>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-600">
                La distancia se mide en línea recta, no por calles.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={!!draft.delivery}
                onChange={(e) => {
                  update((p) => ({
                    ...p,
                    delivery: e.target.checked
                      ? {
                          latitude: 0,
                          longitude: 0,
                          radiusMeters: 5_000,
                          baseFeeMinor: 0,
                          includedMeters: 0,
                          perKmMinor: 0,
                          minimumMinor: 0,
                          freeFromMinor: null,
                        }
                      : null,
                  }));
                  setDeliveryFields(emptyDelivery);
                  setOriginConfirmed(false);
                }}
              />
              Configurar tarifa por radio
            </label>
            {draft.delivery ? (
              <>
                <p className="text-sm font-medium text-amber-900">
                  Usá la ubicación del local. Se publicará en la carta.
                </p>
                <div className="grid gap-3 lg:grid-cols-2">
                  <Field label="Latitud del origen">
                    <Input
                      type="text"
                      inputMode="decimal"
                      placeholder="-34,123456"
                      value={deliveryFields.latitude}
                      onChange={(e) =>
                        changeDeliveryField("latitude", e.target.value)
                      }
                    />
                  </Field>
                  <Field label="Longitud del origen">
                    <Input
                      type="text"
                      inputMode="decimal"
                      placeholder="-58,123456"
                      value={deliveryFields.longitude}
                      onChange={(e) =>
                        changeDeliveryField("longitude", e.target.value)
                      }
                    />
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="button" variant="secondary" onClick={setGeo}>
                    Usar mi ubicación
                  </Button>
                  <a
                    className="text-sm text-brand-700 underline"
                    target="_blank"
                    rel="noreferrer"
                    href="https://support.google.com/maps/answer/18539?hl=es"
                  >
                    Cómo encontrar coordenadas en Google Maps
                  </a>
                </div>
                {geoMessage ? (
                  <p role="status" className="text-sm text-slate-600">
                    {geoMessage}
                  </p>
                ) : null}
                <div className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {(
                    [
                      ["radiusKm", "Radio máximo (km)", "5"],
                      ["baseFee", "Tarifa base (ARS)", "0"],
                      ["includedKm", "Kilómetros incluidos", "0"],
                      ["perKm", "Por cada km extra (ARS)", "0"],
                      ["minimum", "Compra mínima (ARS)", "0"],
                      [
                        "freeFrom",
                        "Envío gratis desde (ARS, opcional)",
                        "Opcional",
                      ],
                    ] as const
                  ).map(([name, title, placeholder]) => (
                    <Field key={name} label={title}>
                      <Input
                        type="text"
                        inputMode="decimal"
                        placeholder={placeholder}
                        value={deliveryFields[name]}
                        onChange={(e) =>
                          changeDeliveryField(name, e.target.value)
                        }
                      />
                    </Field>
                  ))}
                </div>
                <p className="text-sm leading-5 text-slate-600">
                  Se cobra cada km extra iniciado después de los {deliveryFields.includedKm || "0"} km incluidos.
                  El radio máximo es de 100 km.
                </p>
              </>
            ) : null}
          </section>

          {invalid ? (
            <p role="alert" className="text-sm text-rose-700">
              {invalid}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-rose-700">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
            <Button
              type="button"
              onClick={() => save.mutate(effectiveDraft)}
              disabled={
                query.isPending ||
                query.isError ||
                save.isPending ||
                !!invalid ||
                !dirty
              }
            >
              {save.isPending ? "Guardando…" : "Guardar operación"}
            </Button>
            {save.isPending ? (
              <span role="status" className="text-sm text-slate-600">
                Guardando una copia; tus ediciones actuales se conservarán.
              </span>
            ) : null}
            {!save.isPending && savedPendingSync ? (
              <span role="status" className="text-sm text-emerald-800">
                {dirty
                  ? "La copia enviada quedó guardada localmente, pendiente de sincronizar; las ediciones recientes siguen sin guardar."
                  : "Guardado en esta caja. La carta se actualizará al sincronizar."}
              </span>
            ) : null}
            {!save.isPending && dirty ? (
              <span className="text-sm text-amber-800">
                Hay cambios sin guardar.
              </span>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
