import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CategoryDto, ProductDto } from "@gastronomy/contracts";
import { Button, confirmPosAction } from "@gastronomy/ui";
import { useApiMutation } from "../api";
import { humanError } from "../lib";
import { OperationDialog, OperationFooter, OperationMetric, OperationNote, OperationSection } from "./operation-dialog";
import { CSV_TEMPLATE, MAX_CSV_BYTES, decodeCatalogCsvBytes, parseCatalogCsv, type ImportRow } from "../catalog-import-csv";
import { SortHeader, useTableSort } from "./table-sort";

type Batch = { idempotencyKey: string; rows: ImportRow[] };
export function CatalogImportModal({ open, onClose, categories, products }: { open: boolean; onClose(): void; categories: CategoryDto[]; products: ProductDto[] }) {
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [batch, setBatch] = useState<Batch | null>(null);
  const [visibleCount, setVisibleCount] = useState(100);
  const sort = useTableSort();
  const busy = useRef(false);
  const approvalScope = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    approvalScope.current = controller;
    return () => {
      controller.abort();
      approvalScope.current = null;
    };
  }, [open]);
  const fileSequence = useRef(0);
  const succeeded = useRef(false);
  const preview = useMemo(() => parseCatalogCsv(text, categories, products), [text, categories, products]);
  const usable = useMemo(() => preview.rows.filter((r) => r.data).length, [preview.rows]);
  const sortedRows = sort.rows(preview.rows, {
    line: (row) => row.line,
    code: (row) => row.data?.code ?? row.values[0] ?? "",
    name: (row) => row.data?.name ?? row.values[1] ?? "",
    category: (row) => row.values[2] ?? "",
    price: (row) => row.data?.basePriceMinor ?? row.values[3] ?? "",
    status: (row) => row.errors.length ? "Con errores" : "Lista para importar",
  });
  const visibleRows = useMemo(
    () => (sortedRows.length > 100 ? sortedRows.slice(0, visibleCount) : sortedRows),
    [sortedRows, visibleCount],
  );
  const mutation = useApiMutation(
    (input: Batch) => window.gastronomy.importProducts(input),
    {
      onSuccess: (created) => { succeeded.current = true; setStatus(created.length === 1 ? "Se creó 1 producto." : `Se crearon ${created.length} productos.`); setText(""); setFileName(""); setBatch(null); setError(""); setVisibleCount(100); },
      onError: (e) => { succeeded.current = false; setError(humanError(e)); },
      onSettled: () => { busy.current = false; },
    },
  );
  const close = () => {
    if (busy.current || mutation.isPending || fileLoading) return;
    if (succeeded.current) { setStatus(""); succeeded.current = false; }
    onClose();
  };
  const discardBatch = async () => {
    if (!batch || busy.current || !approvalScope.current) return;
    busy.current = true;
    const confirmed = await confirmPosAction({
      context: "Productos / Importación",
      title: "¿Descartar este lote?",
      description: "Descartar no elimina productos ya importados. Si se perdió la respuesta, revisá primero el catálogo: los códigos existentes se rechazan. No cambies los códigos para repetir una importación.",
      confirmLabel: "Descartar lote", cancelLabel: "Conservar lote", destructive: true,
      signal: approvalScope.current.signal,
    });
    if (!confirmed) { busy.current = false; return; }
    setBatch(null); setText(""); setFileName(""); setError(""); setFileError(""); setStatus(""); setVisibleCount(100);
    busy.current = false;
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "plantilla-productos.csv"; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return <OperationDialog
    open={open}
    onClose={close}
    title="Importar productos desde CSV"
    description="Importa productos nuevos; no modifica productos existentes ni su stock."
    area="Productos"
    crumb="Importación"
    width={845}
  >
    <div className="op-form grid gap-4">
      <OperationSection title="Archivo de origen" aside="CSV UTF-8 · máximo 1 MiB">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <p className="text-sm text-slate-600">
            Excel: guardá/exportá como CSV UTF-8. Separador coma o punto y coma. Los
            productos importados comienzan con stock 0 en categorías con control de
            stock.
          </p>
          <Button type="button" variant="secondary" onClick={download}>
            Descargar plantilla CSV
          </Button>
        </div>
        <label className="grid gap-1 text-sm font-semibold">
          Archivo CSV
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={mutation.isPending || fileLoading || Boolean(batch)}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const sequence = ++fileSequence.current;
              setFileLoading(true);
              setText("");
              setFileName(file.name);
              setFileError("");
              setError("");
              setStatus("");
              setBatch(null);
              setVisibleCount(100);
              if (file.size > MAX_CSV_BYTES) {
                setFileError("El archivo supera el máximo de 1 MiB.");
                setFileLoading(false);
                return;
              }
              try {
                const contents = decodeCatalogCsvBytes(await file.arrayBuffer());
                if (sequence === fileSequence.current) setText(contents);
              } catch {
                if (sequence === fileSequence.current)
                  setFileError(
                    "No se pudo leer el archivo. Guardalo como CSV UTF-8 y volvé a intentarlo.",
                  );
              } finally {
                if (sequence === fileSequence.current) setFileLoading(false);
              }
            }}
          />
        </label>
        {fileName && (
          <p className="text-sm text-slate-600" aria-live="polite">
            Archivo seleccionado: <strong>{fileName}</strong>
          </p>
        )}
      </OperationSection>
      {fileLoading && (
        <p role="status" className="text-sm text-slate-600">
          Leyendo archivo…
        </p>
      )}
      {fileError && (
        <p role="alert" className="text-sm text-rose-700">
          {fileError}
        </p>
      )}
      {status && (
        <p
          role="status"
          aria-live="polite"
          className="rounded bg-emerald-50 p-2 text-sm text-emerald-800"
        >
          {status}
        </p>
      )}
      {text && (
        <>
          <OperationSection title="Validación de filas">
            <div className="grid gap-2 sm:grid-cols-2">
              <OperationMetric
                label="Listas para importar"
                value={`${usable} ${usable === 1 ? "fila" : "filas"}`}
                tone="positive"
              />
              <OperationMetric
                label="Con errores"
                value={`${preview.rows.length - usable} ${preview.rows.length - usable === 1 ? "fila" : "filas"}`}
                tone={preview.rows.length === usable ? "neutral" : "warning"}
              />
            </div>
            <p aria-live="polite" className="text-sm font-semibold">
              {usable} válidas · {preview.rows.length - usable} filas con errores
              {preview.errors.length
                ? ` · ${preview.errors.length} errores generales`
                : ""}
            </p>
            {preview.errors.length > 0 && (
              <ul className="text-sm text-rose-700">
                {preview.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
          </OperationSection>
          <OperationSection title="Vista previa" aside={`${preview.rows.length} filas`}>
            <div
              className="max-h-64 overflow-auto rounded-lg border border-slate-200"
              role="region"
              aria-label="Vista previa CSV"
              tabIndex={0}
            >
              <table className="min-w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100">
                  <tr>
                    <SortHeader sort={sort} column="line" className="p-2">Fila</SortHeader>
                    <SortHeader sort={sort} column="code" className="p-2">Código</SortHeader>
                    <SortHeader sort={sort} column="name" className="p-2">Nombre</SortHeader>
                    <SortHeader sort={sort} column="category" className="p-2">Categoría</SortHeader>
                    <SortHeader sort={sort} column="price" className="p-2">Precio</SortHeader>
                    <SortHeader sort={sort} column="status" className="p-2">Estado</SortHeader>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => (
                    <tr key={r.line} className="border-t">
                      <td className="p-2">{r.line}</td>
                      {r.values.map((v, i) => (
                        <td key={i} className="p-2">
                          {v}
                        </td>
                      ))}
                      <td className="p-2">
                        {r.errors.length ? (
                          <span className="text-rose-700">{r.errors.join(" ")}</span>
                        ) : (
                          "Lista para importar"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.rows.length > visibleRows.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Mostrando {visibleRows.length} de {preview.rows.length} filas
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setVisibleCount((count) => count + 200)}
                >
                  Mostrar más filas
                </Button>
              </div>
            )}
          </OperationSection>
          <OperationNote>
            Solo se crean productos nuevos. Los existentes y su stock no cambian. Los
            nuevos comienzan en 0 si su categoría controla stock.
          </OperationNote>
        </>
      )}
      {batch && error && (
        <>
          <p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-800">
            {error} No cambies el lote: reintentá con la misma clave. Si la respuesta se
            perdió, consultá el catálogo para confirmar si ya se crearon productos.
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={mutation.isPending}
            onClick={discardBatch}
          >
            Descartar lote y elegir otro archivo…
          </Button>
        </>
      )}
      {error && !batch && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
      <OperationFooter>
        <Button
          type="button"
          variant="secondary"
          onClick={close}
          disabled={mutation.isPending || fileLoading}
        >
          Cerrar
        </Button>
        <Button
          type="button"
          disabled={
            mutation.isPending ||
            fileLoading ||
            Boolean(fileError) ||
            (!batch &&
              (!usable || usable !== preview.rows.length || preview.errors.length > 0))
          }
          onClick={async () => {
            if (busy.current) return;
            if (!batch) {
              if (
                !usable ||
                usable !== preview.rows.length ||
                preview.errors.length > 0
              )
                return;
              const frozen = {
                idempotencyKey: crypto.randomUUID(),
                rows: preview.rows.map((r) => r.data!),
              };
              busy.current = true;
              const confirmed = await confirmPosAction({
                context: "Productos / Importación", title: "Importar productos",
                description: `${usable === 1 ? "Se creará 1 producto nuevo" : `Se crearán ${usable} productos nuevos`}. Esta operación no modifica productos existentes ni su stock.`,
                confirmLabel: `Crear ${usable} ${usable === 1 ? "producto" : "productos"}`,
                cancelLabel: "Volver a la vista previa", signal: approvalScope.current?.signal,
              });
              if (!confirmed) { busy.current = false; return; }
              setBatch(frozen);
              setError("");
              mutation.mutate(frozen);
              return;
            }
            busy.current = true;
            mutation.mutate(batch);
          }}
        >
          {mutation.isPending
            ? "Importando…"
            : batch
              ? "Reintentar mismo lote"
              : `Importar ${usable} ${usable === 1 ? "producto" : "productos"}`}
        </Button>
      </OperationFooter>
    </div>
  </OperationDialog>;
}
