import {
  CustomerProfileHeading,
  CustomerProfileHistory,
  CustomerProfileSummary,
} from "./customer-profile-overview";
import { CustomerProfileDetails } from "./customer-profile-details";
import { MergeCustomerModal } from "./customer-merge-dialog";
import { CustomerStatusModal } from "./customer-status-dialog";
import { CustomerEditNotice } from "./customer-edit-notice";
import { diffCustomerEdits, type CustomerEditSnapshot } from "./customer-edit-diff";
import "./customer-profile-workspace.css";
import "./customer-form-workspace.css";
import { CustomerFormAddresses, CustomerFormHeading } from "./customer-form-panels";
import {
  formatCustomerDeliveryFee,
  parseCustomerDeliveryFee,
  readAddressFields,
  type AddressField,
  type AddressRowIssue,
  type EditableAddress,
} from "./customer-form-model";
import { CustomerDirectoryBoard } from "./customer-directory-board";
import { SortHeader, useTableSort } from "../components/table-sort";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type {
  AdjustCustomerAccountInput,
  BootstrapDto,
  CustomerAddressInput,
  CustomerDto,
  CustomerProfileDto,
} from "@gastronomy/contracts";
import {
  Archive,
  ArrowsMerge,
  CaretLeft,
  CaretRight,
  PencilSimple,
  Phone,
  Plus,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  Textarea,
} from "@gastronomy/ui";
import { useApiMutation } from "../api";
import { OrderEditor } from "../components/order-editor";
import { RepeatOrderModal } from "../components/repeat-order-modal";
import { NewOrderModal } from "./orders-page";
import { isRepeatOrderEligible } from "../repeat-order";
import { useDebouncedValue } from "../hooks/use-debounced-value";
import {
  formatMoney,
  moneyInputValue,
  formatTime,
  humanError,
  parseMoneyInput,
  parsePriceInput,
  paymentStatusLabels,
  statusLabels,
  typeLabels,
} from "../lib";

const CUSTOMER_PAGE_SIZE = 24;

export function CustomersPage({ data }: { data: BootstrapDto }) {
  const navigate = useNavigate();
  const [routeParams, setRouteParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const [results, setResults] = useState<CustomerDto[]>([]);
  const [directory, setDirectory] = useState<CustomerDto[]>([]);
  const [page, setPage] = useState(1);
  const directorySort = useTableSort(() => setPage(1));
  const [pageCount, setPageCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<"ACTIVE" | "ARCHIVED">(
    "ACTIVE",
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerDto | null>(null);
  const [viewing, setViewing] = useState<CustomerDto | null>(null);
  const [searching, setSearching] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const customerId = routeParams.get("ver");
    if (!customerId) return;
    let active = true;
    window.gastronomy.getCustomerProfile({customerId, page:1, pageSize:1})
      .then((profile)=>{if(active) setViewing(profile.customer);})
      .catch((cause)=>{if(active) setError(humanError(cause));})
      .finally(()=>{
        if (!active) return;
        const next=new URLSearchParams(routeParams);
        next.delete("ver");
        setRouteParams(next,{replace:true});
      });
    return ()=>{active=false;};
  },[routeParams,setRouteParams]);
  const [repeatSource, setRepeatSource] = useState<import("@gastronomy/contracts").OrderDto | null>(null);
  const [createdDraft, setCreatedDraft] = useState<import("@gastronomy/contracts").OrderDto | null>(null);
  const [editingRepeatedOrder, setEditingRepeatedOrder] = useState<import("@gastronomy/contracts").OrderDto | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery]);

  useEffect(() => {
    const value = debouncedQuery.trim();
    let current = true;
    setSearching(true);
    window.gastronomy
      .searchCustomersPage({
        query: value,
        page,
        pageSize: CUSTOMER_PAGE_SIZE,
        status: statusFilter,
        sort: directorySort.request,
      })
      .then((result) => {
        if (!current) return;
        setResults(result.items);
        setTotal(result.total);
        setPageCount(result.pageCount);
        if (result.page !== page) setPage(result.page);
        setDirectory((known) => {
          const byId = new Map(
            known.map((customer) => [customer.id, customer]),
          );
          for (const customer of result.items) byId.set(customer.id, customer);
          return [...byId.values()];
        });
        setError(null);
        setLoadedOnce(true);
      })
      .catch((value) => {
        if (current) setError(humanError(value));
      })
      .finally(() => {
        if (current) setSearching(false);
      });
    return () => {
      current = false;
    };
  }, [debouncedQuery, page, reload, statusFilter, directorySort.request]);

  const waiting = query.trim() !== debouncedQuery.trim();
  const visibleResults = waiting || searching ? [] : results;
  const orderStats = useMemo(() => {
    const grouped = new Map<
      string,
      {
        count: number;
        paidMinor: number;
        totalMinor: number;
        pendingCount: number;
        lastOrderAt: string;
      }
    >();
    for (const order of data.orders) {
      if (!order.customerId || order.operationalStatus === "CANCELLED")
        continue;
      const current = grouped.get(order.customerId);
      if (!current) {
        grouped.set(order.customerId, {
          count: 1,
          paidMinor: order.paidMinor,
          totalMinor: order.totalMinor,
          pendingCount: ["DELIVERED", "CANCELLED"].includes(
            order.operationalStatus,
          )
            ? 0
            : 1,
          lastOrderAt: order.createdAt,
        });
        continue;
      }
      current.count += 1;
      current.paidMinor += order.paidMinor;
      current.totalMinor += order.totalMinor;
      if (!["DELIVERED", "CANCELLED"].includes(order.operationalStatus))
        current.pendingCount += 1;
      if (order.createdAt > current.lastOrderAt)
        current.lastOrderAt = order.createdAt;
    }
    return grouped;
  }, [data.orders]);
  const saveResult = (customer: CustomerDto) => {
    setCreateOpen(false);
    setEditing(null);
    setResults((current) => {
      const remaining = current.filter((item) => item.id !== customer.id);
      const belongs =
        statusFilter === "ACTIVE" ? customer.active : !customer.active;
      return belongs ? [customer, ...remaining] : remaining;
    });
    setDirectory((current) => [
      customer,
      ...current.filter((item) => item.id !== customer.id),
    ]);
    setViewing((current) => (current?.id === customer.id ? customer : current));
    setQuery("");
    setPage(1);
    setReload((current) => current + 1);
  };
  const range = customerResultRange(page, CUSTOMER_PAGE_SIZE, total);
  const pagination = { page, pageCount, busy: waiting || searching, onPageChange: setPage };

  return (
    <div className="panel-enter">
      <CustomerDirectoryBoard
        rows={visibleResults.map((customer) => {
          const stats = orderStats.get(customer.id);
          return {
            customer,
            hasDebt: customerHasAccountDebt(customer),
            orders: customer.orderCount ?? stats?.count ?? 0,
            pending: customer.pendingCount ?? stats?.pendingCount ?? 0,
            paidMinor: customer.totalPaidMinor ?? stats?.paidMinor ?? 0,
            last: customer.lastOrderAt ?? stats?.lastOrderAt ?? null,
          };
        })}
        total={total}
        status={statusFilter}
        chooseStatus={(value) => {
          setStatusFilter(value);
          setPage(1);
        }}
        query={query}
        changeQuery={setQuery}
        waiting={waiting}
        searching={searching}
        loaded={loadedOnce}
        error={error}
        retry={() => setReload((value) => value + 1)}
        range={range}
        pagesTop={<CustomerPagination {...pagination} label="Paginación de clientes" />}
        pagesBottom={<CustomerPagination {...pagination} label="Paginación de clientes al pie" />}
        add={() => setCreateOpen(true)}
        view={setViewing}
        edit={setEditing}
        addressLabel={addressDisplayLabel}
        sort={directorySort}
      />
      {(createOpen || editing) && (
        <CustomerModal
          key={editing?.id ?? "new"}
          customer={editing}
          initialQuery={query}
          knownCustomers={directory}
          paymentMethods={data.paymentMethods}
          onClose={() => {
            setCreateOpen(false);
            setEditing(null);
          }}
          onSaved={saveResult}
        />
      )}
      <CustomerProfileModal
        customer={viewing}
        paymentMethods={data.paymentMethods}
        cashOpen={Boolean(data.cashSession)}
        canCreateOrders={data.currentUser.permissions.includes("orders.create") || data.currentUser.permissions.includes("*")}
        onClose={() => setViewing(null)}
        onEdit={() => {
          if (!viewing) return;
          setEditing(viewing);
          setViewing(null);
        }}
        onUpdated={(customer) => {
          saveResult(customer);
          setViewing(customer);
          setReload((current) => current + 1);
        }}
        onDebtAdjusted={() => setReload((current) => current + 1)}
        onNewOrder={(customer) => {
          setViewing(null);
          navigate(
            `/pedidos?nuevo=DELIVERY&cliente=${encodeURIComponent(customer.id)}`,
          );
        }}
        onRepeatOrder={setRepeatSource}
      />
      <RepeatOrderModal source={repeatSource} customer={viewing} cashOpen={Boolean(data.cashSession)} onClose={() => setRepeatSource(null)} onCreated={(order) => { setRepeatSource(null); setViewing(null); setCreatedDraft(order); }} />
      <OrderEditor data={data} orderId={editingRepeatedOrder ? null : createdDraft?.id ?? null} fallbackOrder={createdDraft} onClose={() => setCreatedDraft(null)} onEditDraft={(orderId) => setEditingRepeatedOrder(data.orders.find((order) => order.id === orderId) ?? createdDraft)} />
      <NewOrderModal open={Boolean(editingRepeatedOrder)} type={editingRepeatedOrder?.type ?? "TAKEAWAY"} data={data} editingOrder={editingRepeatedOrder} initialCustomer={null} onClose={() => setEditingRepeatedOrder(null)} onSaved={(order) => { setCreatedDraft(order); setEditingRepeatedOrder(null); }} />
    </div>
  );
}

function CustomerPagination({
  label, page, pageCount, busy, onPageChange,
}: {
  label: string;
  page: number;
  pageCount: number;
  busy: boolean;
  onPageChange(page: number): void;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav
      aria-label={label}
      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2"
    >
      <Button type="button" variant="secondary" className="h-8"
        disabled={page <= 1 || busy} onClick={() => onPageChange(page - 1)}>
        <CaretLeft size={14} /> Anterior
      </Button>
      <span className="text-xs font-bold text-slate-600">
        Página {page} de {pageCount}
      </span>
      <Button type="button" variant="secondary" className="h-8"
        disabled={page >= pageCount || busy} onClick={() => onPageChange(page + 1)}>
        Siguiente <CaretRight size={14} />
      </Button>
    </nav>
  );
}

export type PotentialCustomerDuplicate = {
  customerId: string;
  customerName: string;
  reasons: string[];
};

const normalizeText = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("es-AR");

const normalizePhone = (value: string) => value.replace(/\D/g, "");

export function customerHasAccountDebt(
  customer?: Pick<CustomerDto, "outstandingMinor"> | null,
): boolean {
  return Boolean(customer?.outstandingMinor && customer.outstandingMinor > 0);
}

export function customerResultRange(
  page: number,
  pageSize: number,
  total: number,
) {
  if (total <= 0) return { from: 0, to: 0 };
  const from = (Math.max(1, page) - 1) * pageSize + 1;
  return { from, to: Math.min(total, from + pageSize - 1) };
}

export function filterCustomersForQuery(
  customers: CustomerDto[],
  query: string,
) {
  const normalized = normalizeText(query);
  const digits = normalizePhone(query);
  const hasLetters = /[a-záéíóúñ]/i.test(query);
  if (!normalized) return customers;
  return customers.filter((customer) => {
    const text = normalizeText(
      `${customer.name} ${customer.phone} ${customer.addresses
        .map((address) => `${address.address} ${address.notes ?? ""}`)
        .join(" ")}`,
    );
    if (hasLetters) return text.includes(normalized);
    if (digits) return normalizePhone(customer.phone).includes(digits);
    return text.includes(normalized);
  });
}

export function addressDisplayLabel(label: string, index: number) {
  const clean = label.trim();
  if (index === 0)
    return clean && normalizeText(clean) !== "principal"
      ? `Principal · ${clean}`
      : "Principal";
  return !clean || normalizeText(clean) === "principal"
    ? `Alternativa ${index}`
    : clean;
}

export function findPotentialCustomerDuplicates(
  customers: CustomerDto[],
  input: {
    customerId?: string | null;
    name: string;
    phone: string;
    addresses: Array<{ address: string }>;
  },
): PotentialCustomerDuplicate[] {
  const name = normalizeText(input.name);
  const phone = normalizePhone(input.phone);
  const addresses = new Set(
    input.addresses
      .map((address) => normalizeText(address.address))
      .filter(Boolean),
  );
  return customers.flatMap((customer) => {
    if (customer.id === input.customerId) return [];
    const reasons: string[] = [];
    if (name && normalizeText(customer.name) === name)
      reasons.push("mismo nombre");
    if (phone && normalizePhone(customer.phone) === phone)
      reasons.push("mismo teléfono");
    if (
      addresses.size &&
      customer.addresses.some((address) =>
        addresses.has(normalizeText(address.address)),
      )
    )
      reasons.push("misma dirección");
    return reasons.length
      ? [{ customerId: customer.id, customerName: customer.name, reasons }]
      : [];
  });
}

export function validateAddressRows(addresses: EditableAddress[]) {
  const issues: AddressRowIssue[] = [];
  const seen = new Set<string>();
  const valid: CustomerAddressInput[] = [];
  addresses.forEach((row, index) => {
    const address = row.address.trim();
    const notes = row.notes?.trim() ?? "";
    const fee = parseCustomerDeliveryFee(row.deliveryFee);
    const generatedLabel =
      !row.label.trim() || normalizeText(row.label) === "principal"
        ? index === 0
          ? "Casa"
          : `Alternativa ${index}`
        : row.label.trim();
    const hasPartialContent =
      Boolean(address || notes) ||
      (row.deliveryFee.trim() !== "" && fee !== 0) ||
      !["casa", `alternativa ${index}`].includes(normalizeText(row.label));
    if (!address) {
      if (hasPartialContent)
        issues.push({
          key: row.key,
          message: "Completá la dirección o eliminá esta fila incompleta.",
        });
      return;
    }
    if (fee == null) {
      issues.push({
        key: row.key,
        message: "Ingresá un valor de envío válido.",
      });
      return;
    }
    const normalizedAddress = normalizeText(address);
    if (seen.has(normalizedAddress)) {
      issues.push({
        key: row.key,
        message: "Esta dirección está repetida dentro de la ficha.",
      });
      return;
    }
    seen.add(normalizedAddress);
    valid.push({
      id: row.id,
      label: generatedLabel,
      address,
      notes: notes || null,
      deliveryFeeMinor: fee,
    });
  });
  return { issues, valid };
}

function emptyAddress(index: number): EditableAddress {
  return {
    key: `${Date.now()}-${index}-${Math.random()}`,
    label: index === 0 ? "Casa" : `Alternativa ${index}`,
    address: "",
    notes: null,
    deliveryFee: "0",
  };
}

function editSnapshot(
  customer: CustomerDto | null,
  initialQuery = "",
): CustomerEditSnapshot {
  if (customer) {
    return {
      name: customer.name,
      phone: customer.phone,
      notes: customer.notes ?? "",
      preferences: customer.preferences ?? "",
      tags: customer.tags.join(", "),
      preferredPaymentMethodCode: customer.preferredPaymentMethodCode ?? "",
      addresses: customer.addresses.length
        ? customer.addresses.map(
            ({ id, label, address, notes, deliveryFeeMinor }, index) => ({
              id,
              key: id,
              address,
              notes,
              label:
                !label.trim() || normalizeText(label) === "principal"
                  ? index === 0
                    ? "Casa"
                    : `Alternativa ${index}`
                  : label,
              deliveryFee: formatCustomerDeliveryFee(deliveryFeeMinor),
            }),
          )
        : [emptyAddress(0)],
    };
  }
  const looksLikePhone =
    /^[+\d\s()-]+$/.test(initialQuery.trim()) &&
    normalizePhone(initialQuery).length >= 6;
  const looksLikeAddress =
    /\p{L}/u.test(initialQuery) &&
    /\d/.test(initialQuery) &&
    /\s/.test(initialQuery.trim());
  return {
    name: looksLikeAddress || looksLikePhone ? "" : initialQuery,
    phone: looksLikePhone ? initialQuery : "",
    notes: "",
    preferences: "",
    tags: "",
    preferredPaymentMethodCode: "",
    addresses: [
      {
        ...emptyAddress(0),
        address: looksLikeAddress ? initialQuery.trim() : "",
      },
    ],
  };
}

function CustomerModal({
  customer,
  initialQuery,
  knownCustomers,
  paymentMethods,
  onClose,
  onSaved,
}: {
  customer: CustomerDto | null;
  initialQuery: string;
  knownCustomers: CustomerDto[];
  paymentMethods: BootstrapDto["paymentMethods"];
  onClose(): void;
  onSaved(value: CustomerDto): void;
}) {
  const [baseline, setBaseline] = useState(() =>
    editSnapshot(customer, initialQuery),
  );
  const [name, setName] = useState(baseline.name);
  const [phone, setPhone] = useState(baseline.phone);
  const [notes, setNotes] = useState(baseline.notes);
  const [preferences, setPreferences] = useState(baseline.preferences);
  const [tagsText, setTagsText] = useState(baseline.tags);
  const [preferredPaymentMethodCode, setPreferredPaymentMethodCode] = useState(
    baseline.preferredPaymentMethodCode,
  );
  const [addresses, setAddresses] = useState(baseline.addresses);
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(customer?.updatedAt ?? "");
  const [conflict, setConflict] = useState<{
    saved: CustomerEditSnapshot;
    updatedAt: string;
  } | null>(null);
  const [unsavedChanges, setUnsavedChanges] = useState<ReturnType<
    typeof diffCustomerEdits
  > | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const submitting = useRef(false);

  const mutation = useApiMutation(
    async (input: {
      name: string;
      phone: string;
      notes: string | null;
      preferences: string | null;
      tags: string[];
      preferredPaymentMethodCode: string | null;
      addresses: CustomerAddressInput[];
    }) =>
      customer
        ? window.gastronomy.updateCustomer({
            customerId: customer.id,
            expectedUpdatedAt: baseUpdatedAt || customer.updatedAt,
            ...input,
          })
        : window.gastronomy.createCustomer(input),
    {
      retry: false,
      onSuccess: onSaved,
      onError: async (value) => {
        const message = humanError(value);
        setError(message);
        if (customer && /otra ventana|Recargá la ficha/i.test(message)) {
          try {
            const { customer: remote } =
              await window.gastronomy.getCustomerProfile({
                customerId: customer.id,
                page: 1,
                pageSize: 1,
              });
            setConflict({
              saved: editSnapshot(remote),
              updatedAt: remote.updatedAt,
            });
          } catch (readError) {
            setError(
              `No se pudo cargar la versión guardada. Tu borrador sigue en el formulario. ${humanError(readError)}`,
            );
          }
        }
      },
      onSettled: () => {
        submitting.current = false;
      },
    },
  );

  // Acknowledge only the version the operator actually compared. Neither choice
  // sends a write; a later Guardar still checks expectedUpdatedAt on the service.
  function resolveConflict(keepDraft: boolean) {
    if (!conflict) return;
    const { saved, updatedAt } = conflict;
    if (!keepDraft) {
      setName(saved.name);
      setPhone(saved.phone);
      setNotes(saved.notes);
      setPreferences(saved.preferences);
      setTagsText(saved.tags);
      setPreferredPaymentMethodCode(saved.preferredPaymentMethodCode);
      setAddresses(saved.addresses);
    }
    setBaseline(saved);
    setBaseUpdatedAt(updatedAt);
    setConflict(null);
    setError(null);
    setFeedback(
      keepDraft
        ? "Borrador conservado. Revisalo y volvé a guardar para aplicar tus cambios."
        : "",
    );
  }

  const updateAddress = (key: string, field: AddressField, value: string) => {
    setError(null);
    setAddresses((current) =>
      current.map((address) =>
        address.key === key ? { ...address, [field]: value } : address,
      ),
    );
  };

  const addressValidation = validateAddressRows(addresses);
  const draft: CustomerEditSnapshot = {
    name,
    phone,
    notes,
    preferences,
    tags: tagsText,
    preferredPaymentMethodCode,
    addresses,
  };
  const reference = conflict?.saved ?? baseline;
  const identity = {
    name: (customer ? reference.name : name).trim() || "Nuevo cliente",
    detail: [
      (customer ? reference.phone : phone).trim(),
      conflict && reference.addresses[0]?.address === addresses[0]?.address
        ? reference.addresses[0]?.address
        : "",
    ]
      .filter(Boolean)
      .join("  ·  "),
  };
  const nameValid = name.trim().length >= 2;
  const phoneValid = normalizePhone(phone).length >= 6;
  const duplicates = findPotentialCustomerDuplicates(knownCustomers, {
    customerId: customer?.id,
    name,
    phone,
    addresses: addressValidation.valid,
  });
  const requestClose = () => {
    if (submitting.current || mutation.isPending) return;
    const changes = diffCustomerEdits(draft, baseline, paymentMethods);
    if (changes.length) setUnsavedChanges(changes);
    else onClose();
  };

  return (
    <Modal
      open
      onClose={requestClose}
      width="cfe-dialog"
      title={customer ? `Editar · ${customer.name}` : "Nuevo cliente"}
      renderHeading={(titleId) => (
        <CustomerFormHeading titleId={titleId} customerName={customer?.name} />
      )}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (submitting.current || conflict || unsavedChanges) return;
          const formData = new FormData(event.currentTarget);
          const submittedName = String(formData.get("customerName") ?? "");
          const submittedPhone = String(formData.get("customerPhone") ?? "");
          const submittedNotes = String(formData.get("customerNotes") ?? "");
          const submittedAddressRows = readAddressFields(addresses, formData);
          const submittedAddressValidation =
            validateAddressRows(submittedAddressRows);
          if (
            submittedName.trim().length < 2 ||
            normalizePhone(submittedPhone).length < 6 ||
            submittedAddressValidation.issues.length
          ) {
            setError(
              submittedAddressValidation.issues[0]?.message ??
                "Revisá el nombre y el teléfono antes de guardar.",
            );
            return;
          }
          submitting.current = true;
          setFeedback("");
          setError(null);
          mutation.mutate({
            name: submittedName.trim(),
            phone: submittedPhone.trim(),
            notes: submittedNotes.trim() || null,
            preferences:
              String(
                formData.get("customerPreferences") ?? preferences,
              ).trim() || null,
            tags: String(formData.get("customerTags") ?? tagsText)
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean),
            preferredPaymentMethodCode:
              String(
                formData.get("preferredPaymentMethodCode") ??
                  preferredPaymentMethodCode,
              ).trim() || null,
            addresses: submittedAddressValidation.valid,
          });
        }}
        className="cfe-form"
      >
        <div className="cfe-work">
          <div className="cfe-col">
            <section className="cfe-panel" aria-labelledby="cfe-contact-title">
              <header className="cfe-band">
                <h3 id="cfe-contact-title">Datos de contacto</h3>
              </header>
              <div className="cfe-gridfields">
                <Field
                  label="Teléfono"
                  hintMode={phone && !phoneValid ? "inline" : "help"}
                  hint={
                    phone && !phoneValid
                      ? "Ingresá al menos 6 dígitos."
                      : "Puede compartirse entre integrantes de una familia."
                  }
                >
                  <Input
                    aria-label="Teléfono"
                    autoFocus
                    name="customerPhone"
                    value={phone}
                    onChange={(event) => {
                      setPhone(event.target.value);
                    }}
                    inputMode="tel"
                    maxLength={40}
                    aria-invalid={Boolean(phone && !phoneValid)}
                    required
                  />
                </Field>
                <Field
                  label="Nombre"
                  hintMode={name && !nameValid ? "inline" : "help"}
                  hint={
                    name && !nameValid
                      ? "Ingresá un nombre más descriptivo."
                      : undefined
                  }
                >
                  <Input
                    aria-label="Nombre"
                    name="customerName"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                    }}
                    aria-invalid={Boolean(name && !nameValid)}
                    maxLength={120}
                    required
                  />
                </Field>
                <Field
                  label="Etiquetas"
                  hint="Separadas por coma: frecuente, empresa, no llamar…"
                >
                  <Input
                    name="customerTags"
                    value={tagsText}
                    onChange={(event) => setTagsText(event.target.value)}
                    placeholder="Frecuente, Empresa"
                    maxLength={380}
                  />
                </Field>
                <Field label="Medio de pago preferido">
                  <Select
                    name="preferredPaymentMethodCode"
                    value={preferredPaymentMethodCode}
                    onChange={(event) =>
                      setPreferredPaymentMethodCode(event.target.value)
                    }
                  >
                    <option value="">Sin preferencia</option>
                    {paymentMethods
                      .filter((method) => method.active)
                      .map((method) => (
                        <option key={method.id} value={method.code}>
                          {method.name}
                        </option>
                      ))}
                  </Select>
                </Field>
              </div>
            </section>
            {(duplicates.length > 0 || error) && (
              <div className="cfe-alerts">
                {duplicates.length ? (
                  <div
                    role="status"
                    className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                  >
                    <p className="flex items-center gap-1.5 font-bold">
                      <WarningCircle size={16} weight="fill" /> Posibles
                      coincidencias
                    </p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">
                      {duplicates.map((duplicate) => (
                        <li key={duplicate.customerId}>
                          {duplicate.customerName}:{" "}
                          {duplicate.reasons.join(", ")}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs">
                      Es sólo una advertencia: podés guardar igualmente, incluso
                      si el teléfono es compartido.
                    </p>
                  </div>
                ) : null}
                {feedback && !error && (
                  <p
                    role="status"
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700"
                  >
                    {feedback}
                  </p>
                )}
                {error && (
                  <p
                    role="alert"
                    className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
                  >
                    {error}
                  </p>
                )}
              </div>
            )}
            <section className="cfe-panel" aria-labelledby="cfe-notes-title">
              <header className="cfe-band">
                <h3 id="cfe-notes-title">Notas y preferencias</h3>
              </header>
              <div className="cfe-notefields">
                <Field label="Notas del cliente">
                  <Textarea
                    name="customerNotes"
                    value={notes}
                    onChange={(event) => {
                      setNotes(event.target.value);
                    }}
                    placeholder="Preferencias, indicaciones generales o datos útiles"
                    maxLength={1000}
                  />
                </Field>
                <Field label="Preferencias">
                  <Textarea
                    name="customerPreferences"
                    value={preferences}
                    onChange={(event) => setPreferences(event.target.value)}
                    placeholder="Productos habituales, horarios, contacto, indicaciones…"
                    maxLength={1000}
                  />
                </Field>
              </div>
            </section>
          </div>
          <CustomerFormAddresses
            addresses={addresses}
            issues={addressValidation.issues}
            update={updateAddress}
            add={() => {
              setAddresses((current) => [
                ...current,
                emptyAddress(current.length),
              ]);
            }}
            remove={(key) => {
              setAddresses((current) =>
                current.filter((row) => row.key !== key),
              );
            }}
            makePrimary={(key) => {
              setAddresses((current) => {
                const row = current.find((item) => item.key === key);
                return row
                  ? [row, ...current.filter((item) => item.key !== key)]
                  : current;
              });
            }}
          />
        </div>
        <footer className="cfe-foot">
          <p className="cfe-footnote">* Campos obligatorios</p>
          <div>
            <Button type="button" variant="secondary" onClick={requestClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              className="cfe-save"
              disabled={
                !name.trim() ||
                !phone.trim() ||
                !nameValid ||
                !phoneValid ||
                addressValidation.issues.length > 0 ||
                mutation.isPending
              }
            >
              {customer ? "Guardar cambios" : "Guardar cliente"}
            </Button>
          </div>
        </footer>
      </form>
      {(conflict || unsavedChanges) && (
        <CustomerEditNotice
          mode={conflict ? "conflict" : "dirty"}
          identity={identity}
          changes={
            conflict
              ? diffCustomerEdits(draft, conflict.saved, paymentMethods)
              : (unsavedChanges ?? [])
          }
          isNew={!customer}
          onReturn={() => {
            setConflict(null);
            setUnsavedChanges(null);
          }}
          onDiscard={onClose}
          onReload={() => resolveConflict(false)}
          onKeep={() => resolveConflict(true)}
        />
      )}
    </Modal>
  );
}

function CustomerProfileModal({
  customer,
  paymentMethods,
  cashOpen,
  canCreateOrders,
  onClose,
  onEdit,
  onUpdated,
  onDebtAdjusted,
  onNewOrder,
  onRepeatOrder,
}: {
  customer: CustomerDto | null;
  paymentMethods: BootstrapDto["paymentMethods"];
  cashOpen: boolean;
  canCreateOrders: boolean;
  onClose(): void;
  onEdit(): void;
  onUpdated(customer: CustomerDto): void;
  onDebtAdjusted(): void;
  onNewOrder(customer: CustomerDto): void;
  onRepeatOrder(order: import("@gastronomy/contracts").OrderDto): void;
}) {
  const [profileResult, setProfile] = useState<CustomerProfileDto | null>(null);
  const [page, setPage] = useState(1);
  const historySort = useTableSort(() => setPage(1));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<Pick<CustomerDto, "id" | "active"> | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleMethod, setSettleMethod] = useState("CASH");
  const [settleReference, setSettleReference] = useState("");
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);
  const settleLockRef = useRef(false);

  useEffect(() => {
    if (!customer) {
      setProfile(null);
      setError(null);
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    window.gastronomy
      .getCustomerProfile({ customerId: customer.id, page, pageSize: 10, sort: historySort.request })
      .then((result) => {
        if (!current) return;
        setProfile(result);
        setPage(result.history.page);
        setError(null);
      })
      .catch((value) => {
        if (!current) return;
        setProfile(null);
        setError(humanError(value));
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [customer, page, historySort.request]);

  useEffect(() => {
    setPage(1);
    setStatusTarget(null);
    setSettleOpen(false);
    setAdjustOpen(false);
    setSelectedOrders([]);
  }, [customer?.id]);

  // A late response must never show another customer's balance or orders.
  const profile =
    profileResult?.customer.id === customer?.id ? profileResult : null;
  const currentCustomer = profile?.customer ?? customer;
  const preferredPayment = paymentMethods.find(
    (method) => method.code === currentCustomer?.preferredPaymentMethodCode,
  );
  const metrics = profile?.metrics;
  const openCharges = profile?.accountCharges.filter((charge) => charge.outstandingMinor > 0) ?? [];
  const editableCharges = profile?.accountCharges.filter(
    (charge) => charge.outstandingMinor > 0 || charge.adjustmentMinor < 0,
  ) ?? [];
  const selectedBalance = selectedOrders.length
    ? openCharges.filter((charge) => selectedOrders.includes(charge.orderId)).reduce((sum, charge) => sum + charge.outstandingMinor, 0)
    : metrics?.outstandingMinor ?? 0;
  return (
    <Modal
      open={Boolean(customer)}
      onClose={onClose}
      width="cpf-dialog"
      title={
        currentCustomer ? `Ficha · ${currentCustomer.name}` : "Ficha de cliente"
      }
      renderHeading={
        currentCustomer
          ? (titleId) => (
              <CustomerProfileHeading titleId={titleId} customer={currentCustomer} />
            )
          : undefined
      }
    >
      {currentCustomer ? (
        <>
          <div className="cpf-surface" aria-busy={loading}>
            {error ? (
              <p
                role="alert"
                className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700"
              >
                {error}
              </p>
            ) : null}
            <CustomerProfileSummary metrics={metrics} />
            <CustomerProfileDetails
              customer={currentCustomer}
              profile={profile}
              preferredPaymentName={preferredPayment?.name}
              addressLabel={addressDisplayLabel}
            />
            <section
              className="cpf-box cpf-account"
              aria-labelledby="customer-account-title"
              data-owing={Boolean(metrics && metrics.outstandingMinor > 0)}
            >
              <header className="cpf-account-head">
                <span className="cpf-indicator" aria-hidden="true">
                  <Wallet size={16} />
                </span>
                <div>
                  <h3 id="customer-account-title">Cuenta corriente</h3>
                  <p className="cpf-state">
                    Deuda pendiente: <strong>{metrics ? formatMoney(metrics.outstandingMinor) : "—"}</strong>
                  </p>
                </div>
                <div className="cpf-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!currentCustomer.active || !editableCharges.length || adjustOpen || settling || loading}
                    onClick={() => {
                      setSettleOpen(false);
                      setAdjustOpen(true);
                    }}
                  >
                    Ajustar deuda
                  </Button>
                  <Button
                    type="button"
                    className="cpf-primary"
                    disabled={!cashOpen || !metrics?.outstandingMinor || settling || adjustOpen}
                    onClick={() => {
                      setSettleOpen(true);
                      setSettleAmount(moneyInputValue(metrics?.outstandingMinor ?? 0));
                      setSelectedOrders([]);
                      setSettleError(null);
                    }}
                  >
                    Registrar pago
                  </Button>
                </div>
              </header>
              {!cashOpen ? <p className="text-xs text-amber-700">Abrí una caja para registrar cobros.</p> : null}
              {adjustOpen ? (
                <CustomerDebtAdjustmentForm
                  key={currentCustomer.id}
                  customerId={currentCustomer.id}
                  charges={editableCharges}
                  onCancel={() => setAdjustOpen(false)}
                  onUpdated={onDebtAdjusted}
                  onSaved={(result) => {
                    setProfile(result);
                    setPage(result.history.page);
                    setAdjustOpen(false);
                  }}
                />
              ) : null}
              {openCharges.length ? <div className="space-y-1 text-xs">
                {openCharges.map((charge) => <div key={charge.orderId} className="flex justify-between gap-2 rounded bg-white p-2"><span>Pedido #{charge.orderNumber} · {new Date(charge.createdAt).toLocaleDateString("es-AR")}</span><b>{formatMoney(charge.outstandingMinor)}</b></div>)}
              </div> : null}
              {profile?.accountReceipts.length ? <div className="border-t border-slate-200 pt-2">
                <h4 className="text-xs font-bold text-slate-700">Recibos registrados</h4>
                {profile.accountReceipts.map((receipt) => <div key={receipt.id} className="mt-1 rounded bg-white p-2 text-xs">
                  <b>{formatMoney(receipt.amountMinor)}</b> · {receipt.methodName} · {new Date(receipt.createdAt).toLocaleString("es-AR")}
                  <span className="block text-slate-600">Recibo {receipt.id.slice(0, 8)} · Pedidos {receipt.allocations.map((allocation) => `#${allocation.orderNumber} (${formatMoney(allocation.amountMinor)})`).join(", ")}{receipt.reference ? ` · ${receipt.reference}` : ""}</span>
                </div>)}
              </div> : null}
            </section>

            {settleOpen ? <section className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-bold">Registrar cobro de deuda</h3>
              <p className="text-xs text-slate-600">Sin selección se imputará a los pedidos más antiguos. Podés elegir pedidos concretos.</p>
              <div className="space-y-1">{openCharges.map((charge) => <label key={charge.orderId} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={selectedOrders.includes(charge.orderId)} onChange={(event) => setSelectedOrders((current) => event.target.checked ? [...current, charge.orderId] : current.filter((id) => id !== charge.orderId))} /> Pedido #{charge.orderNumber} · {formatMoney(charge.outstandingMinor)}</label>)}</div>
              <p className="text-xs">Disponible para imputar: <b>{formatMoney(selectedBalance)}</b></p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Importe"><Input inputMode="decimal" value={settleAmount} onChange={(event) => setSettleAmount(event.target.value)} /></Field>
                <Field label="Medio de cobro"><Select value={settleMethod} onChange={(event) => setSettleMethod(event.target.value)}>{paymentMethods.filter((method) => method.active && method.code !== "ACCOUNT").map((method) => <option key={method.code} value={method.code}>{method.name}</option>)}</Select></Field>
              </div>
              <Field label="Referencia / comprobante (opcional)"><Input value={settleReference} onChange={(event) => setSettleReference(event.target.value)} /></Field>
              {settleError ? <p role="alert" className="text-xs text-rose-700">{settleError}</p> : null}
              <div className="flex gap-2"><Button type="button" disabled={settling || !parseMoneyInput(settleAmount) || (parseMoneyInput(settleAmount) ?? 0) > selectedBalance} onClick={async () => {
                if (!customer || settleLockRef.current) return;
                const amountMinor = parseMoneyInput(settleAmount);
                if (!amountMinor) return;
                settleLockRef.current = true;
                setSettling(true);
                try {
                  const result = await window.gastronomy.settleCustomerAccount({customerId: customer.id, amountMinor, methodCode: settleMethod, reference: settleReference.trim() || null, orderIds: selectedOrders.length ? selectedOrders : undefined, idempotencyKey: crypto.randomUUID()});
                  setProfile(result); onUpdated(result.customer); setSettleOpen(false); setSelectedOrders([]); setSettleReference(""); setSettleError(null);
                } catch (value) { setSettleError(humanError(value)); }
                finally { settleLockRef.current = false; setSettling(false); }
              }}>{settling ? "Registrando…" : "Confirmar cobro"}</Button><Button type="button" variant="secondary" disabled={settling} onClick={() => setSettleOpen(false)}>Cancelar</Button></div>
            </section> : null}

            <CustomerProfileHistory
              history={profile?.history}
              page={page}
              loading={loading}
              unavailable={Boolean(error)}
              onPageChange={setPage}
              canRepeat={(order) =>
                canCreateOrders && isRepeatOrderEligible(order, currentCustomer.active)
              }
              onRepeat={onRepeatOrder}
              sort={historySort}
            />
          </div>

          <footer className="cpf-foot">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            {currentCustomer.active ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setMergeOpen(true)}
              >
                <ArrowsMerge size={15} /> Fusionar duplicado
              </Button>
            ) : null}
            {!currentCustomer.mergedIntoCustomerId ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStatusTarget({ id: currentCustomer.id, active: currentCustomer.active })}
              >
                <Archive size={15} />{" "}
                {currentCustomer.active ? "Archivar" : "Reactivar"}
              </Button>
            ) : null}
            {currentCustomer.active ? (
              <>
                <Button type="button" variant="secondary" onClick={onEdit}>
                  <PencilSimple size={15} /> Editar datos
                </Button>
                <Button
                  type="button"
                  className="cpf-primary"
                  onClick={() => onNewOrder(currentCustomer)}
                >
                  <Plus size={15} /> Nuevo pedido
                </Button>
              </>
            ) : null}
          </footer>

          {statusTarget?.id === currentCustomer.id &&
            statusTarget.active === currentCustomer.active &&
            !currentCustomer.mergedIntoCustomerId && (
              <CustomerStatusModal
                key={currentCustomer.id}
                customer={currentCustomer}
                onClose={() => setStatusTarget(null)}
                onSaved={(updated) => {
                  setStatusTarget(null);
                  setProfile((current) =>
                    current ? { ...current, customer: updated } : current,
                  );
                  onUpdated(updated);
                }}
              />
            )}
          {mergeOpen && (
            <MergeCustomerModal
              key={currentCustomer.id}
              source={currentCustomer}
              onClose={() => setMergeOpen(false)}
              onMerged={(updated) => {
                setMergeOpen(false);
                setProfile(null);
                onUpdated(updated);
              }}
            />
          )}
        </>
      ) : null}
    </Modal>
  );
}

function CustomerDebtAdjustmentForm({
  customerId, charges, onCancel, onUpdated, onSaved,
}: {
  customerId: string;
  charges: CustomerProfileDto["accountCharges"];
  onCancel(): void;
  onUpdated(): void;
  onSaved(result: CustomerProfileDto): void;
}) {
  const [rows, setRows] = useState(() => charges.map((charge) => ({
    ...charge,
    value: moneyInputValue(charge.outstandingMinor),
  })));
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const adjustment = useApiMutation(
    (input: AdjustCustomerAccountInput) => window.gastronomy.adjustCustomerAccount(input),
    { onSuccess: onUpdated, retry: false },
  );
  const balances = rows.map((row) => parsePriceInput(row.value));
  const hasChanges = rows.some((row, index) => balances[index] !== row.outstandingMinor);
  const canSave = hasChanges && balances.every((balance) => balance !== null) &&
    reason.trim().length >= 4 && /^\d{4,8}$/.test(pin) && !adjustment.isPending;

  return (
    <form
      className="space-y-3 rounded-xl border border-indigo-200 bg-white p-4"
      aria-labelledby="customer-debt-adjustment-title"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        adjustment.mutate({
          customerId,
          reason: reason.trim(),
          authorizerPin: pin,
          charges: rows.flatMap((row, index) => {
            const outstandingMinor = balances[index];
            return outstandingMinor == null || outstandingMinor === row.outstandingMinor ? [] : [{
              orderId: row.orderId,
              expectedOutstandingMinor: row.outstandingMinor,
              outstandingMinor,
            }];
          }),
        }, { onSuccess: onSaved });
      }}
    >
      <h3 id="customer-debt-adjustment-title" className="text-sm font-bold">Ajustar deuda</h3>
      <p className="text-xs text-slate-600">
        Indicá el saldo pendiente de cada pedido. El ajuste queda en auditoría y se realiza fuera de caja.
      </p>
      <div className="max-h-64 space-y-2 overflow-auto">
        {rows.map((row) => (
          <div key={row.orderId} className="grid items-end gap-2 rounded bg-slate-50 p-2 sm:grid-cols-2">
            <div className="text-xs">
              <b>Pedido #{row.orderNumber}</b>
              <p className="text-slate-600">Saldo actual {formatMoney(row.outstandingMinor)}</p>
              {row.settledMinor > 0 ? <p className="text-slate-600">Ya cobrado {formatMoney(row.settledMinor)}</p> : null}
            </div>
            <Field label={`Nuevo saldo del pedido #${row.orderNumber}`}>
              <Input
                inputMode="decimal"
                required
                value={row.value}
                disabled={adjustment.isPending}
                onChange={(event) => {
                  const value = event.target.value;
                  setRows((current) => current.map((item) => item.orderId === row.orderId ? { ...item, value } : item));
                }}
              />
            </Field>
          </div>
        ))}
      </div>
      <Button type="button" variant="secondary"
        disabled={adjustment.isPending || balances.every((balance) => balance === 0)}
        onClick={() => setRows((current) => current.map((row) => ({ ...row, value: "0" })))}>
        Eliminar toda la deuda
      </Button>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Motivo">
          <Input value={reason} required disabled={adjustment.isPending} onChange={(event) => setReason(event.target.value)} />
        </Field>
        <Field label="PIN de autorización">
          <Input type="password" inputMode="numeric" maxLength={8} required value={pin}
            disabled={adjustment.isPending} onChange={(event) => setPin(event.target.value)} />
        </Field>
      </div>
      {adjustment.error ? <p role="alert" className="text-xs text-rose-700">{humanError(adjustment.error)}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" disabled={adjustment.isPending} onClick={onCancel}>Cancelar</Button>
        <Button type="submit" disabled={!canSave}>{adjustment.isPending ? "Guardando…" : "Guardar ajuste"}</Button>
      </div>
    </form>
  );
}

function LegacyCustomerProfileModal({
  customer,
  orders,
  onClose,
  onEdit,
}: {
  customer: CustomerDto | null;
  orders: BootstrapDto["orders"];
  onClose(): void;
  onEdit(): void;
}) {
  const sort = useTableSort();
  const sortedOrders = sort.rows(orders, {
    number: (order) => order.number,
    channel: (order) => typeLabels[order.type],
    status: (order) => order.lifecycleStatus === "DRAFT" ? "Borrador" : statusLabels[order.operationalStatus],
    payment: (order) => paymentStatusLabels[order.paymentStatus],
    total: (order) => order.totalMinor,
  });
  const metricOrders = orders.filter(
    (order) => order.operationalStatus !== "CANCELLED",
  );
  const paidMinor = metricOrders.reduce(
    (total, order) => total + order.paidMinor,
    0,
  );
  const totalMinor = metricOrders.reduce(
    (total, order) => total + order.totalMinor,
    0,
  );
  const pending = orders.filter(
    (order) => !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
  ).length;
  return (
    <Modal
      open={Boolean(customer)}
      onClose={onClose}
      width="max-w-3xl"
      title={customer ? `Ficha · ${customer.name}` : "Ficha de cliente"}
      description="Datos de contacto, direcciones y actividad vinculada disponible en este equipo."
    >
      {customer ? (
        <div className="space-y-4">
          <section
            aria-label="Resumen del cliente"
            className="grid gap-2 sm:grid-cols-4"
          >
            <Card className="p-3 sm:col-span-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Contacto
              </p>
              <p className="mt-1 text-sm font-extrabold text-slate-900">
                {customer.name}
              </p>
              <a
                className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline"
                href={`tel:${customer.phone}`}
              >
                <Phone size={13} /> {customer.phone}
              </a>
            </Card>
            <Card className="p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Pedidos
              </p>
              <p className="mt-1 text-xl font-extrabold">
                {metricOrders.length}
              </p>
              <p className="text-xs text-slate-600">
                {pending} pendiente{pending === 1 ? "" : "s"}
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Cobrado
              </p>
              <p className="mt-1 text-sm font-extrabold">
                {formatMoney(paidMinor)}
              </p>
              <p className="text-xs text-slate-600">
                sobre {formatMoney(totalMinor)}
              </p>
            </Card>
          </section>

          <section
            aria-labelledby="customer-addresses-title"
            className="rounded-xl border border-slate-200 p-3"
          >
            <h3
              id="customer-addresses-title"
              className="text-xs font-extrabold text-slate-700"
            >
              Direcciones guardadas
            </h3>
            {customer.addresses.length ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {customer.addresses.map((address, index) => (
                  <article
                    key={address.id}
                    className="rounded-lg bg-slate-50 p-3 text-xs"
                  >
                    <p className="font-extrabold text-slate-700">
                      {addressDisplayLabel(address.label, index)}
                    </p>
                    <p className="mt-1 text-slate-600">{address.address}</p>
                    {address.notes ? (
                      <p className="mt-1 text-xs text-slate-600">
                        {address.notes}
                      </p>
                    ) : null}
                    <p className="mt-2 font-bold text-brand-700">
                      Envío habitual: {formatMoney(address.deliveryFeeMinor)}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-600">
                No tiene direcciones guardadas.
              </p>
            )}
          </section>

          {customer.notes ? (
            <section className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <h3 className="text-xs font-extrabold text-slate-700">Notas</h3>
              <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-600">
                {customer.notes}
              </p>
            </section>
          ) : null}

          <section aria-labelledby="customer-history-title">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="customer-history-title"
                className="text-xs font-extrabold text-slate-700"
              >
                Historial reciente
              </h3>
              <span className="text-xs text-slate-600">
                {orders.length} registro{orders.length === 1 ? "" : "s"}
              </span>
            </div>
            {orders.length ? (
              <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-slate-200">
                <table className="dn-table min-w-[640px]">
                  <thead>
                    <tr>
                      <SortHeader sort={sort} column="number">Pedido</SortHeader>
                      <SortHeader sort={sort} column="channel">Canal</SortHeader>
                      <SortHeader sort={sort} column="status">Estado</SortHeader>
                      <SortHeader sort={sort} column="payment">Pago</SortHeader>
                      <SortHeader sort={sort} column="total" className="text-right">Total</SortHeader>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedOrders.map((order) => (
                      <tr key={order.id}>
                        <td>
                          <b>#{order.number}</b>
                          <span className="block text-xs text-slate-600">
                            {new Date(order.createdAt).toLocaleDateString(
                              "es-AR",
                            )}{" "}
                            · {formatTime(order.createdAt)}
                          </span>
                        </td>
                        <td>{typeLabels[order.type]}</td>
                        <td>
                          {order.lifecycleStatus === "DRAFT"
                            ? "Borrador"
                            : statusLabels[order.operationalStatus]}
                        </td>
                        <td>{paymentStatusLabels[order.paymentStatus]}</td>
                        <td className="text-right font-bold">
                          {formatMoney(order.totalMinor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-2 rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-600">
                Todavía no hay pedidos vinculados a esta ficha.
              </div>
            )}
          </section>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            <Button type="button" onClick={onEdit}>
              <PencilSimple size={15} /> Editar datos
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
