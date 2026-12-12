import { useCallback, useState, type ThHTMLAttributes } from "react";
import { ArrowDown, ArrowUp, CaretUpDown } from "@phosphor-icons/react";
import type { TableSortRequest } from "@gastronomy/contracts";
import { sortTableRows, type SortKeys } from "@gastronomy/domain";
import "./table-sort.css";

export function useTableSort(onChange?: () => void) {
  const [request, setRequest] = useState<TableSortRequest>();
  const rows = useCallback(
    <T,>(items: readonly T[], keys: SortKeys<T>) =>
      sortTableRows(items, request, keys),
    [request],
  );
  const reset = useCallback(() => setRequest(undefined), []);
  function toggle(column: string) {
    setRequest((current) => ({
      column,
      direction:
        current?.column === column && current.direction === "ascending"
          ? "descending"
          : "ascending",
    }));
    onChange?.();
  }
  return {
    request,
    rows,
    toggle,
    reset,
    column: request?.column ?? null,
    direction: request?.direction ?? "ascending",
  };
}

export type TableSort = ReturnType<typeof useTableSort>;

export function SortHeader({
  sort,
  column,
  children,
  className = "",
  title,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & {
  sort: TableSort;
  column: string;
}) {
  const direction = sort.column === column ? sort.direction : undefined;
  const Icon = !direction
    ? CaretUpDown
    : direction === "ascending"
      ? ArrowUp
      : ArrowDown;
  return (
    <th
      scope="col"
      {...props}
      className={`dn-sortable ${className}`}
      aria-sort={direction}
    >
      <button
        type="button"
        className="dn-sort-button"
        title={
          title ??
          (direction === "ascending" ? "Orden descendente" : "Orden ascendente")
        }
        onClick={() => sort.toggle(column)}
      >
        {children}
        <Icon size={13} weight="bold" aria-hidden />
      </button>
    </th>
  );
}

// Some report tables receive formatted cells instead of the source DTO.
export function formattedSortValue(value: string | number | null | undefined) {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!text || text === "—" || text === "-") return null;
  const date =
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      text,
    );
  if (date)
    return Date.UTC(
      +date[3]!,
      +date[2]! - 1,
      +date[1]!,
      Number(date[4] ?? 0),
      Number(date[5] ?? 0),
      Number(date[6] ?? 0),
    );
  const amount = text.replace(/[\s$%]/g, "").replace("−", "-");
  if (/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/.test(amount))
    return Number(amount.replace(/\./g, "").replace(",", "."));
  return text;
}
