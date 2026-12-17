import { useEffect, useState } from "react";
import { FiscalVatSettings } from "./fiscal-vat-settings";
import { FiscalVatDetail } from "./fiscal-vat-detail";
import { FiscalSimulationPanel } from "./fiscal-simulation";
import { finalConsumerIdThresholdMinor } from "@gastronomy/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Receipt } from "@phosphor-icons/react";
import { Button, Field, Input, Modal, Select } from "@gastronomy/ui";
import type {
  FiscalProfile,
  FiscalIssuer,
  FiscalReceiver,
  FiscalReview,
  FiscalReviewInput,
  FiscalReceiverDocument,
  OrderDto,
} from "@gastronomy/contracts";
import { bootstrapKey } from "../api";
import { formatMoney, humanError } from "../lib";
import { ArcaHomologation } from "./arca-homologation";

const conditions = {
  RESPONSABLE_INSCRIPTO: "Responsable inscripto",
  MONOTRIBUTO: "Monotributista",
  EXENTO: "Exento",
  CONSUMIDOR_FINAL: "Consumidor final",
};
function Conditions({ issuer = false }: { issuer?: boolean }) {
  return (
    <>
      <option value="">Elegí una condición</option>
      {Object.entries(conditions)
        .filter(([key]) => !issuer || key !== "CONSUMIDOR_FINAL")
        .map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
    </>
  );
}

export function FiscalSettingsCard({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [vatOpen, setVatOpen] = useState(false);
  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm">
      <Receipt size={26} aria-hidden="true" className="text-slate-600" />
      <div className="flex-1 min-w-52">
        <strong>Facturación</strong>
        <p className="text-[13px] text-slate-600">
          {enabled ? "Modo de prueba" : "Desactivada"} · Sin emisión real.
        </p>
      </div>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Configurar facturación
      </Button>
      {typeof window !== "undefined" &&
        window.gastronomy?.getFiscalVatRules &&
        window.gastronomy.saveFiscalVatRules && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setVatOpen(true)}
          >
            IVA por producto
          </Button>
        )}
      {vatOpen && <FiscalVatSettings onClose={() => setVatOpen(false)} />}
      {typeof window !== "undefined" && window.gastronomy?.arcaHomologation && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => setTestOpen(true)}
        >
          Homologación ARCA
        </Button>
      )}
      {testOpen && <ArcaHomologation onClose={() => setTestOpen(false)} />}
      {open && <FiscalSetup onClose={() => setOpen(false)} />}
    </div>
  );
}

function FiscalSetup({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [condition, setCondition] = useState<FiscalIssuer | "">("");
  const [point, setPoint] = useState("");
  useEffect(() => {
    window.gastronomy.getFiscalProfile!()
      .then((profile) => {
        if (profile) {
          setEnabled(profile.enabled);
          setName(profile.taxpayerName);
          setTaxId(profile.taxId);
          setCondition(profile.issuerTaxCondition);
          setPoint(String(profile.pointOfSaleNumber).padStart(5, "0"));
        }
        setLoaded(true);
      })
      .catch((e) => setError(humanError(e)))
      .finally(() => setBusy(false));
  }, []);
  async function save() {
    if (!loaded || busy || !condition) return;
    const profile: FiscalProfile = {
      enabled,
      taxpayerName: name,
      taxId,
      issuerTaxCondition: condition,
      pointOfSaleNumber: Number(point),
    };
    setBusy(true);
    setError("");
    try {
      await window.gastronomy.saveFiscalProfile!(profile);
      await client.invalidateQueries({ queryKey: bootstrapKey });
      onClose();
    } catch (e) {
      setError(humanError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title="Facturación · Preparación local"
      width="max-w-xl"
      onClose={onClose}
      closeDisabled={busy}
    >
      <div className="grid gap-4 text-sm">
        <p>
          La revisión de pedidos es local y no cambia la cuenta no fiscal. Para
          comprobar el punto de venta de prueba, guardá el emisor y abrí
          Homologación ARCA por separado.
        </p>
        {loaded && (
          <fieldset disabled={busy} className="grid gap-4">
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Habilitar revisión de facturas en pedidos cobrados
            </label>
            <Field label="Razón social del emisor">
              <Input
                value={name}
                autoComplete="off"
                maxLength={120}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="CUIT del emisor">
                <Input
                  value={taxId}
                  autoComplete="off"
                  inputMode="numeric"
                  maxLength={13}
                  onChange={(e) => setTaxId(e.target.value)}
                />
              </Field>
              <Field label="Punto de venta">
                <Input
                  value={point}
                  placeholder="Ej. 00001"
                  inputMode="numeric"
                  maxLength={5}
                  onChange={(e) => {
                    if (/^\d*$/.test(e.target.value)) setPoint(e.target.value);
                  }}
                />
              </Field>
            </div>
            <Field label="Condición fiscal del emisor">
              <Select
                value={condition}
                onChange={(e) =>
                  setCondition(e.target.value as FiscalIssuer | "")
                }
              >
                <Conditions issuer />
              </Select>
            </Field>
            <p className="text-xs text-slate-600">
              Los datos del emisor quedan en la base local y sus copias de
              seguridad. Desactivar la revisión conserva estos datos.
            </p>
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={
              busy || !loaded || !condition || !taxId || !name.trim() || !point
            }
            onClick={() => void save()}
          >
            {busy ? "Procesando…" : "Guardar emisor"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function FiscalOrderReview({
  order,
  canSimulate,
  onClose,
}: {
  order: OrderDto;
  canSimulate: boolean;
  onClose: () => void;
}) {
  const [receiver, setReceiver] = useState<FiscalReceiver | "">("");
  const [taxId, setTaxId] = useState("");
  const [documentType, setDocumentType] =
    useState<FiscalReceiverDocument>("NONE");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [reviewedInput, setReviewedInput] = useState<FiscalReviewInput>();
  const [result, setResult] = useState<FiscalReview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const consumer = receiver === "CONSUMIDOR_FINAL";
  const advance = order.depositMinor > 0 && order.paymentStatus !== "PAID";
  const identify =
    consumer &&
    order.totalMinor + order.depositMinor >= finalConsumerIdThresholdMinor;
  const needsId = !!receiver && (!consumer || documentType !== "NONE");
  function resetReview() {
    setError("");
    setResult(undefined);
    setReviewedInput(undefined);
  }
  async function review(includeDeposit = false) {
    if (!receiver || busy || order.version === undefined) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const input: FiscalReviewInput = {
        orderId: order.id,
        depositMode: advance
          ? "DEPOSIT"
          : includeDeposit
            ? "INCLUDE"
            : undefined,
        version: order.version,
        receiver,
        receiverDocumentType: consumer ? documentType : "CUIT",
        receiverTaxId: needsId ? taxId : undefined,
        receiverName: consumer ? undefined : name,
        receiverAddress: consumer ? undefined : address,
      };
      setResult(await window.gastronomy.reviewFiscalOrder!(input));
      setReviewedInput(input);
    } catch (e) {
      setError(humanError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={
        (advance ? "Revisar seña" : "Revisar factura") +
        " · Pedido #" +
        order.number
      }
      width="max-w-xl"
      onClose={onClose}
      closeDisabled={busy}
    >
      <div className="grid gap-4 text-sm">
        <p className="rounded-xl bg-amber-50 p-3 text-amber-950">
          <strong>Vista previa sin valor fiscal.</strong> No modifica el cobro.
        </p>
        {advance && !result && (
          <p>
            Seña registrada: <strong>{formatMoney(order.depositMinor)}</strong>
          </p>
        )}
        <fieldset disabled={busy} className="grid gap-3">
          <Field label="Condición fiscal del receptor">
            <Select
              value={receiver}
              onChange={(e) => {
                setReceiver(e.target.value as FiscalReceiver | "");
                setTaxId("");
                setName("");
                setAddress("");
                setDocumentType("NONE");
                resetReview();
              }}
            >
              <Conditions />
            </Select>
          </Field>
          {consumer && (
            <Field
              label="Documento del consumidor final"
              hintMode="inline"
              hint={
                identify
                  ? "Obligatorio para este importe."
                  : "Opcional. Para deducir Ganancias, elegí CUIT."
              }
            >
              <Select
                value={documentType}
                onChange={(e) => {
                  setDocumentType(e.target.value as FiscalReceiverDocument);
                  setTaxId("");
                  resetReview();
                }}
              >
                <option value="NONE">
                  {identify ? "Elegí un documento" : "Sin identificar"}
                </option>
                <option value="DNI">DNI</option>
                <option value="CUIL">CUIL</option>
                <option value="CDI">CDI</option>
                <option value="CUIT">CUIT para deducción de Ganancias</option>
                <option value="PASSPORT">Pasaporte</option>
                <option value="FOREIGN_ID">Documento extranjero</option>
              </Select>
            </Field>
          )}
          {needsId && (
            <Field
              label={consumer ? "Número de documento" : "CUIT del receptor"}
              hintMode="inline"
              hint="Usá datos ficticios."
            >
              <Input
                autoComplete="off"
                inputMode={
                  consumer &&
                  (documentType === "PASSPORT" || documentType === "FOREIGN_ID")
                    ? "text"
                    : "numeric"
                }
                value={taxId}
                maxLength={consumer ? 20 : 13}
                onChange={(e) => {
                  setTaxId(e.target.value);
                  resetReview();
                }}
              />
            </Field>
          )}
          {receiver && !consumer && (
            <>
              <Field label="Nombre o razón social del receptor">
                <Input
                  autoComplete="off"
                  value={name}
                  maxLength={120}
                  onChange={(e) => {
                    setName(e.target.value);
                    resetReview();
                  }}
                />
              </Field>
              <Field label="Domicilio del receptor">
                <Input
                  autoComplete="off"
                  value={address}
                  maxLength={180}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    resetReview();
                  }}
                />
              </Field>
            </>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="text-rose-700">
            {error}
          </p>
        )}
        {result && (
          <section
            aria-label="Resultado de la revisión"
            aria-live="polite"
            className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <div className="flex justify-between gap-2 font-bold">
              <span>Clase sugerida: Factura {result.suggestedClass}</span>
              {result.amountMinor !== null && (
                <span>{formatMoney(result.amountMinor)}</span>
              )}
            </div>
            <p className="break-words">
              {result.taxpayerName} · {conditions[result.issuerTaxCondition]} ·
              Punto de venta {String(result.pointOfSaleNumber).padStart(5, "0")}
            </p>
            {result.deposit?.mode === "CONFIRM" &&
            result.reviewReasons.length === 1 ? (
              <div className="grid gap-2">
                <p>
                  Seña de {formatMoney(result.deposit.amountMinor)}. Incluila
                  solo si todavía no se facturó.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void review(true)}
                >
                  Incluir seña sin facturar
                </Button>
              </div>
            ) : null}
            {result.amountMinor !== null && result.deposit && (
              <p className="text-sm">
                {result.deposit.mode === "DEPOSIT"
                  ? "Solo la seña · Saldo: " +
                    formatMoney(result.deposit.balanceMinor)
                  : result.deposit.mode === "BALANCE"
                    ? "Solo el saldo · Seña ya facturada: " +
                      formatMoney(result.deposit.amountMinor)
                    : "Incluye la seña de " +
                      formatMoney(result.deposit.amountMinor)}
              </p>
            )}
            {result.amountMinor !== null && !!result.discountMinor && (
              <p className="text-sm">
                Descuentos aplicados: {formatMoney(result.discountMinor)}
              </p>
            )}
            {result.vat && <FiscalVatDetail vat={result.vat} />}
            {result.reviewReasons.length > 0 &&
              !(
                result.deposit?.mode === "CONFIRM" &&
                result.reviewReasons.length === 1
              ) && (
                <div className="text-amber-900">
                  <strong>Importe pendiente de revisión</strong>
                  <ul className="list-disc pl-5">
                    {result.reviewReasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
          </section>
        )}
        {canSimulate &&
          result?.previewKey &&
          reviewedInput &&
          window.gastronomy.fiscalSimulation && (
            <FiscalSimulationPanel
              input={reviewedInput}
              previewKey={result.previewKey}
              busy={busy}
              setBusy={setBusy}
            />
          )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cerrar revisión
          </Button>
          {!result && (
            <Button
              type="button"
              disabled={
                busy ||
                !receiver ||
                (identify && documentType === "NONE") ||
                (needsId && !taxId.trim()) ||
                (!consumer && (!name.trim() || !address.trim()))
              }
              onClick={() => void review()}
            >
              {busy ? "Revisando…" : "Ver sugerencia"}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
