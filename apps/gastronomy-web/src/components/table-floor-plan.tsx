import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type {
  BootstrapDto,
  FloorPlanShapeDto,
  RestaurantTableDto,
  TableSectorDto,
} from "@gastronomy/contracts";
import {
  ArrowCounterClockwise,
  ArrowsOutCardinal,
  Clock,
  CornersOut,
  FloppyDisk,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  MapTrifold,
  PencilSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
} from "@gastronomy/ui";
import { useApiMutation } from "../api";
import { OperationDialog, OperationFooter, OperationMetric, OperationNote, OperationSection } from "./operation-dialog";
import { OperationReview } from "./operation-review";
import {
  DEFAULT_RECT_TABLE_HEIGHT_PX,
  DEFAULT_RECT_TABLE_WIDTH_PX,
  DEFAULT_TABLE_HEIGHT_PX,
  DEFAULT_TABLE_WIDTH_PX,
  FLOOR_CANVAS_HEIGHT,
  FLOOR_CANVAS_WIDTH,
  findAvailableTablePosition,
  planCompactTableLayout,
  rectsOverlap,
  globalPointsToLocalGeometry,
  layoutSizeToPixels,
  pixelsToLayoutSize,
  resizeNormalizedRect,
  svgPoints,
  zoomPanToPoint,
  type NormalizedPoint,
  type NormalizedRect,
  type ResizeHandle,
} from "../floor-plan-geometry";
import { formatElapsed, formatMoney, humanError } from "../lib";
import { SalonCollectionInfo, SalonStateBadge, salonTableState, salonStateLabels, compactStateLabels, salonTableDescription, collectionMinutes } from "./salon-collection";

type TableDraft = Pick<
  RestaurantTableDto,
  "number" | "name" | "sectorId" | "layoutWidth" | "layoutHeight" | "shape"
>;

type Position = { x: number; y: number };
type TableArrangement = {
  sectorName: string;
  tables: RestaurantTableDto[];
  obstacles: NormalizedRect[];
};
type FloorShapeDraft = Pick<
  FloorPlanShapeDto,
  | "sectorId"
  | "kind"
  | "label"
  | "color"
  | "layoutWidth"
  | "layoutHeight"
  | "points"
  | "strokeColor"
  | "strokeWidth"
  | "fillOpacity"
>;

type ResizeTarget = "TABLE" | "SHAPE";
type ResizeState = {
  target: ResizeTarget;
  id: string;
  handle: ResizeHandle;
  startRect: NormalizedRect;
};
type DrawKind = "POLYGON" | "POLYLINE";
type NodeDragState = { shapeId: string; nodeIndex: number };

const shapeLabels: Record<RestaurantTableDto["shape"], string> = {
  ROUND: "Redonda",
  SQUARE: "Cuadrada",
  RECTANGLE: "Rectangular",
};

const floorShapeLabels: Record<FloorPlanShapeDto["kind"], string> = {
  RECTANGLE: "Rectángulo",
  ELLIPSE: "Círculo / óvalo",
  LINE: "Línea / barra",
  POLYGON: "Polígono",
  POLYLINE: "Línea por nodos",
};

const resizeHandles: Array<{
  handle: ResizeHandle;
  label: string;
  className: string;
  cursor: string;
}> = [
  {
    handle: "nw",
    label: "noroeste",
    className: "-left-2 -top-2",
    cursor: "nwse-resize",
  },
  {
    handle: "n",
    label: "norte",
    className: "left-1/2 -top-2 -translate-x-1/2",
    cursor: "ns-resize",
  },
  {
    handle: "ne",
    label: "noreste",
    className: "-right-2 -top-2",
    cursor: "nesw-resize",
  },
  {
    handle: "e",
    label: "este",
    className: "-right-2 top-1/2 -translate-y-1/2",
    cursor: "ew-resize",
  },
  {
    handle: "se",
    label: "sureste",
    className: "-bottom-2 -right-2",
    cursor: "nwse-resize",
  },
  {
    handle: "s",
    label: "sur",
    className: "-bottom-2 left-1/2 -translate-x-1/2",
    cursor: "ns-resize",
  },
  {
    handle: "sw",
    label: "suroeste",
    className: "-bottom-2 -left-2",
    cursor: "nesw-resize",
  },
  {
    handle: "w",
    label: "oeste",
    className: "-left-2 top-1/2 -translate-y-1/2",
    cursor: "ew-resize",
  },
];

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

const contrastColor = (background: string) => {
  const red = Number.parseInt(background.slice(1, 3), 16);
  const green = Number.parseInt(background.slice(3, 5), 16);
  const blue = Number.parseInt(background.slice(5, 7), 16);
  return red * 0.299 + green * 0.587 + blue * 0.114 > 150
    ? "#334155"
    : "#FFFFFF";
};

function tableDraft(table: RestaurantTableDto): TableDraft {
  return {
    number: table.number,
    name: table.name,
    sectorId: table.sectorId,
    layoutWidth: table.layoutWidth,
    layoutHeight: table.layoutHeight,
    shape: table.shape,
  };
}

function ResizeHandles({
  label,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  label: string;
  onPointerDown(
    handle: ResizeHandle,
    event: ReactPointerEvent<HTMLButtonElement>,
  ): void;
  onPointerMove(
    handle: ResizeHandle,
    event: ReactPointerEvent<HTMLButtonElement>,
  ): void;
  onPointerUp(
    handle: ResizeHandle,
    event: ReactPointerEvent<HTMLButtonElement>,
  ): void;
}) {
  return (
    <>
      {resizeHandles.map(({ handle, label: direction, className, cursor }) => (
        <button
          key={handle}
          type="button"
          aria-label={`Redimensionar ${label} hacia ${direction}`}
          title={`Redimensionar hacia ${direction}`}
          className={`absolute z-40 h-4 w-4 rounded-full border-2 border-white bg-brand-600 shadow-md outline-none ring-brand-200 transition hover:scale-125 focus:ring-4 ${className}`}
          style={{ cursor, touchAction: "none" }}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => onPointerDown(handle, event)}
          onPointerMove={(event) => onPointerMove(handle, event)}
          onPointerUp={(event) => onPointerUp(handle, event)}
          onPointerCancel={(event) => onPointerUp(handle, event)}
        />
      ))}
    </>
  );
}

export function TableFloorPlan({
  data,
  tables,
  availability = "ALL",
  now,
  canManageTables,
  onActivateTable,
  onRequestDeleteTable,
}: {
  data: BootstrapDto;
  tables: RestaurantTableDto[];
  availability?: import("./salon-toolbar").TableAvailability;
  now: number;
  canManageTables: boolean;
  onActivateTable(table: RestaurantTableDto): void;
  onRequestDeleteTable(table: RestaurantTableDto): void;
}) {
  const sectors = useMemo(
    () => [...data.tableSectors].sort((a, b) => a.sortOrder - b.sortOrder),
    [data.tableSectors],
  );
  const [activeSectorId, setActiveSectorId] = useState(sectors[0]?.id ?? "");
  const [editing, setEditing] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TableDraft | null>(null);
  const [shapeDraft, setShapeDraft] = useState<FloorShapeDraft | null>(null);
  const [positions, setPositions] = useState<Record<string, Position>>({});
  const [shapePositions, setShapePositions] = useState<
    Record<string, Position>
  >({});
  const [drag, setDrag] = useState<{
    tableId: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [shapeDrag, setShapeDrag] = useState<{
    shapeId: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [resize, setResize] = useState<ResizeState | null>(null);
  const [drawKind, setDrawKind] = useState<DrawKind | null>(null);
  const [drawingPoints, setDrawingPoints] = useState<NormalizedPoint[]>([]);
  const [nodeDrag, setNodeDrag] = useState<NodeDragState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sectorDialog, setSectorDialog] = useState<
    { mode: "CREATE" } | { mode: "RENAME"; sector: TableSectorDto } | null
  >(null);
  const [sectorName, setSectorName] = useState("");
  const [deletingSector, setDeletingSector] = useState<TableSectorDto | null>(
    null,
  );
  const [deletingShape, setDeletingShape] = useState<FloorPlanShapeDto | null>(
    null,
  );
  const deleteFloorShapeStartedRef = useRef(false);
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [newTableNumber, setNewTableNumber] = useState("");
  const [arrangement, setArrangement] = useState<TableArrangement | null>(null);
  const arrangedCountRef = useRef(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ zoom: 1, pan: { x: 0, y: 0 } });
  const zoom = view.zoom;
  const pan = view.pan;
  const viewRef = useRef(view);
  viewRef.current = view;
  const [panDrag, setPanDrag] = useState<{
    startX: number;
    startY: number;
    initialPanX: number;
    initialPanY: number;
  } | null>(null);
  const pinchRef = useRef<{
    distance: number;
    zoom: number;
    pan: Position;
    center: Position;
  } | null>(null);
  const pointerMoveRafRef = useRef<number | null>(null);
  const pendingPointerMoveRef = useRef<(() => void) | null>(null);

  const cancelPendingPointerMove = () => {
    if (pointerMoveRafRef.current !== null) {
      window.cancelAnimationFrame(pointerMoveRafRef.current);
      pointerMoveRafRef.current = null;
    }
    pendingPointerMoveRef.current = null;
  };

  const schedulePointerMove = (apply: () => void) => {
    pendingPointerMoveRef.current = apply;
    if (pointerMoveRafRef.current !== null) return;
    pointerMoveRafRef.current = window.requestAnimationFrame(() => {
      pointerMoveRafRef.current = null;
      const run = pendingPointerMoveRef.current;
      pendingPointerMoveRef.current = null;
      run?.();
    });
  };

  useEffect(() => cancelPendingPointerMove, []);

  const clampPan = (
    panX: number,
    panY: number,
    currentZoom: number,
    viewportWidth: number,
    viewportHeight: number,
  ): Position => {
    const boardW = FLOOR_CANVAS_WIDTH * currentZoom;
    const boardH = FLOOR_CANVAS_HEIGHT * currentZoom;
    const marginX = viewportWidth * 0.25;
    const marginY = viewportHeight * 0.25;
    const minX = Math.min(0, viewportWidth - boardW) - marginX;
    const maxX = Math.max(0, viewportWidth - boardW) + marginX;
    const minY = Math.min(0, viewportHeight - boardH) - marginY;
    const maxY = Math.max(0, viewportHeight - boardH) + marginY;
    return {
      x: Math.round(clamp(panX, minX, maxX)),
      y: Math.round(clamp(panY, minY, maxY)),
    };
  };

  const adjustZoom = (factor: number) => {
    const viewport = viewportRef.current;
    const bounds = viewport?.getBoundingClientRect();
    const centerX = bounds ? bounds.width / 2 : 0;
    const centerY = bounds ? bounds.height / 2 : 0;

    setView((current) => {
      const nextZoom = clamp(
        Math.round(current.zoom * factor * 100) / 100,
        0.35,
        3.0,
      );
      if (nextZoom === current.zoom) return current;
      if (!bounds) return { ...current, zoom: nextZoom };
      const anchoredPan = zoomPanToPoint(
        current.pan,
        { x: centerX, y: centerY },
        nextZoom / current.zoom,
      );
      return {
        zoom: nextZoom,
        pan: clampPan(
          anchoredPan.x,
          anchoredPan.y,
          nextZoom,
          bounds.width,
          bounds.height,
        ),
      };
    });
  };

  const resetZoom = () => {
    setView({ zoom: 1, pan: { x: 0, y: 0 } });
  };

  const fitToView = () => {
    const viewport = viewportRef.current;
    const bounds = viewport?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) {
      resetZoom();
      return;
    }
    const fitZoom = clamp(
      Math.round(
        Math.min(
          (bounds.width * 0.95) / FLOOR_CANVAS_WIDTH,
          (bounds.height * 0.95) / FLOOR_CANVAS_HEIGHT,
        ) * 100,
      ) / 100,
      0.35,
      1.0,
    );
    const boardW = FLOOR_CANVAS_WIDTH * fitZoom;
    const boardH = FLOOR_CANVAS_HEIGHT * fitZoom;
    setView({
      zoom: fitZoom,
      pan: {
        x: Math.round((bounds.width - boardW) / 2),
        y: Math.round((bounds.height - boardH) / 2),
      },
    });
  };

  useEffect(() => {
    // Start with an overview, not a cropped corner of the fixed-size canvas.
    const frame = window.requestAnimationFrame(fitToView);
    return () => window.cancelAnimationFrame(frame);
  }, [activeSectorId]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const bounds = viewport.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;

      const cursorX = event.clientX - bounds.left;
      const cursorY = event.clientY - bounds.top;

      setView((current) => {
        const factor = event.deltaY < 0 ? 1.15 : 0.87;
        const nextZoom = clamp(
          Math.round(current.zoom * factor * 100) / 100,
          0.35,
          3.0,
        );
        if (nextZoom === current.zoom) return current;
        // Keep the same canvas point under the wheel cursor. This update is
        // atomic so React StrictMode cannot apply pan twice from a nested setter.
        return {
          zoom: nextZoom,
          pan: zoomPanToPoint(
            current.pan,
            { x: cursorX, y: cursorY },
            nextZoom / current.zoom,
          ),
        };
      });
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        const t1 = event.touches[0];
        const t2 = event.touches[1];
        if (!t1 || !t2) return;
        event.preventDefault();
        setPanDrag(null);
        const distance = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY,
        );
        const bounds = viewport.getBoundingClientRect();
        const center = {
          x: (t1.clientX + t2.clientX) / 2 - bounds.left,
          y: (t1.clientY + t2.clientY) / 2 - bounds.top,
        };
        const currentView = viewRef.current;
        pinchRef.current = {
          distance,
          zoom: currentView.zoom,
          pan: currentView.pan,
          center,
        };
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (event.touches.length === 2 && pinchRef.current) {
        const t1 = event.touches[0];
        const t2 = event.touches[1];
        if (!t1 || !t2) return;
        event.preventDefault();
        const currentDist = Math.hypot(
          t2.clientX - t1.clientX,
          t2.clientY - t1.clientY,
        );
        const bounds = viewport.getBoundingClientRect();
        const currentCenter = {
          x: (t1.clientX + t2.clientX) / 2 - bounds.left,
          y: (t1.clientY + t2.clientY) / 2 - bounds.top,
        };
        const initial = pinchRef.current;
        const ratio = currentDist / Math.max(1, initial.distance);
        const nextZoom = clamp(
          Math.round(initial.zoom * ratio * 100) / 100,
          0.35,
          3.0,
        );

        const nextPanX =
          currentCenter.x -
          (initial.center.x - initial.pan.x) * (nextZoom / initial.zoom);
        const nextPanY =
          currentCenter.y -
          (initial.center.y - initial.pan.y) * (nextZoom / initial.zoom);

        setView({
          zoom: nextZoom,
          pan: clampPan(
            nextPanX,
            nextPanY,
            nextZoom,
            bounds.width,
            bounds.height,
          ),
        });
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        pinchRef.current = null;
      }
    };

    viewport.addEventListener("wheel", handleWheel, { passive: false });
    viewport.addEventListener("touchstart", handleTouchStart, {
      passive: false,
    });
    viewport.addEventListener("touchmove", handleTouchMove, {
      passive: false,
    });
    viewport.addEventListener("touchend", handleTouchEnd, { passive: true });
    viewport.addEventListener("touchcancel", handleTouchEnd, {
      passive: true,
    });
    return () => {
      viewport.removeEventListener("wheel", handleWheel);
      viewport.removeEventListener("touchstart", handleTouchStart);
      viewport.removeEventListener("touchmove", handleTouchMove);
      viewport.removeEventListener("touchend", handleTouchEnd);
      viewport.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, []);

  const onViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drawKind) return;
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        "button, select, input, [data-floor-drawing-toolbar], [data-testid='floor-plan-zoom-controls']",
      )
    ) {
      return;
    }
    setPanDrag({
      startX: event.clientX,
      startY: event.clientY,
      initialPanX: pan.x,
      initialPanY: pan.y,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!panDrag) return;
    const clientX = event.clientX;
    const clientY = event.clientY;
    const activePanDrag = panDrag;
    schedulePointerMove(() => {
      const bounds = viewportRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const dx = clientX - activePanDrag.startX;
      const dy = clientY - activePanDrag.startY;
      setView((current) => ({
        ...current,
        pan: clampPan(
          activePanDrag.initialPanX + dx,
          activePanDrag.initialPanY + dy,
          current.zoom,
          bounds.width,
          bounds.height,
        ),
      }));
    });
  };

  const onViewportPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!panDrag) return;
    cancelPendingPointerMove();
    const rawDx = event.clientX - panDrag.startX;
    const rawDy = event.clientY - panDrag.startY;
    const bounds = viewportRef.current?.getBoundingClientRect();
    if (bounds && (rawDx !== 0 || rawDy !== 0)) {
      const activePanDrag = panDrag;
      setView((current) => ({
        ...current,
        pan: clampPan(
          activePanDrag.initialPanX + rawDx,
          activePanDrag.initialPanY + rawDy,
          current.zoom,
          bounds.width,
          bounds.height,
        ),
      }));
    }
    const dx = Math.abs(rawDx);
    const dy = Math.abs(rawDy);
    setPanDrag(null);
    if (dx < 3 && dy < 3 && editing) {
      setSelectedTableId(null);
      setSelectedShapeId(null);
    }
  };

  useEffect(() => {
    if (!sectors.some((sector) => sector.id === activeSectorId))
      setActiveSectorId(sectors[0]?.id ?? "");
  }, [activeSectorId, sectors]);

  useEffect(() => {
    setPositions(
      Object.fromEntries(
        tables.map((table) => [
          table.id,
          { x: table.layoutX, y: table.layoutY },
        ]),
      ),
    );
  }, [tables]);

  useEffect(() => {
    setShapePositions(
      Object.fromEntries(
        data.floorPlanShapes.map((shape) => [
          shape.id,
          { x: shape.layoutX, y: shape.layoutY },
        ]),
      ),
    );
  }, [data.floorPlanShapes]);

  const selectedTable = tables.find((table) => table.id === selectedTableId);
  useEffect(() => {
    setDraft(selectedTable ? tableDraft(selectedTable) : null);
  }, [selectedTable]);
  const selectedShape = data.floorPlanShapes.find(
    (shape) => shape.id === selectedShapeId,
  );
  useEffect(() => {
    setShapeDraft(
      selectedShape
        ? {
            sectorId: selectedShape.sectorId,
            kind: selectedShape.kind,
            label: selectedShape.label,
            color: selectedShape.color,
            layoutWidth: selectedShape.layoutWidth,
            layoutHeight: selectedShape.layoutHeight,
            points: selectedShape.points,
            strokeColor: selectedShape.strokeColor,
            strokeWidth: selectedShape.strokeWidth,
            fillOpacity: selectedShape.fillOpacity,
          }
        : null,
    );
  }, [selectedShape]);

  const sectorTableCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const table of tables) {
      counts.set(table.sectorId, (counts.get(table.sectorId) ?? 0) + 1);
    }
    return counts;
  }, [tables]);
  const sectorTables = useMemo(
    () =>
      tables
        .filter((table) => table.sectorId === activeSectorId)
        .sort((left, right) => left.number - right.number),
    [tables, activeSectorId],
  );
  // Filtering the rendered tables keeps geometry, fit and editing data intact.
  const filtering = availability !== "ALL" && !editing;
  const visibleSectorTables =
    filtering
      ? sectorTables.filter((table) => {
          const state = salonTableState(table);
          return availability === "FREE" ? state === "FREE"
            : availability === "DUE" ? state === "DUE" || state === "PARTIAL"
            : state === "OCCUPIED" || state === "PARTIAL_OPEN" || state === "PAID";
        })
      : sectorTables;
  const sectorShapes = data.floorPlanShapes.filter(
    (shape) => shape.sectorId === activeSectorId,
  );
  const activeSector = sectors.find((sector) => sector.id === activeSectorId);

  const updateTable = useApiMutation(
    (input: Parameters<typeof window.gastronomy.updateTable>[0]) =>
      window.gastronomy.updateTable(input),
    {
      onSuccess: () => setMessage("Plano guardado."),
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const arrangeTables = useApiMutation(
    async (input: TableArrangement) => {
      arrangedCountRef.current = 0;
      const layout = planCompactTableLayout(input.tables, input.obstacles);
      if (!layout)
        throw new Error(
          "No hay espacio suficiente para ordenar todas las mesas sin superponerlas. Mové o reducí las figuras y volvé a intentar.",
        );
      const latestTables = new Map(
        (await window.gastronomy.bootstrap()).tables.map((table) => [
          table.id,
          table,
        ]),
      );
      for (const entry of layout) {
        const table = latestTables.get(entry.tableId);
        const original = input.tables.find(
          (candidate) => candidate.id === entry.tableId,
        )!;
        if (!table?.active || table.sectorId !== original.sectorId)
          throw new Error(
            "El sector cambió mientras se ordenaba. Revisá el plano antes de reintentar.",
          );
        // Required metadata passes through; sector, shape and order state stay intact.
        await window.gastronomy.updateTable({
          tableId: entry.tableId,
          number: table.number,
          name: table.name,
          active: table.active,
          layoutX: entry.rect.x,
          layoutY: entry.rect.y,
          layoutWidth: entry.rect.width,
          layoutHeight: entry.rect.height,
        });
        arrangedCountRef.current += 1;
      }
    },
    {
      onSuccess: () => {
        setArrangement(null);
        setSelectedTableId(null);
        setSelectedShapeId(null);
        setMessage("Plano guardado.");
        window.requestAnimationFrame(fitToView);
      },
      onError: (value, input) => {
        setArrangement(null);
        setSelectedTableId(null);
        setSelectedShapeId(null);
        setMessage(
          arrangedCountRef.current
            ? `Se ordenaron ${arrangedCountRef.current} de ${input.tables.length} mesas. ${humanError(value)} Las restantes conservan su disposición. Podés reintentar Ordenar mesas.`
            : humanError(value),
        );
      },
    },
  );
  const createSector = useApiMutation(
    (input: { name: string }) => window.gastronomy.createTableSector(input),
    {
      onSuccess: (sector) => {
        setActiveSectorId(sector.id);
        setSectorDialog(null);
        setSectorName("");
        setMessage(`Sector “${sector.name}” creado.`);
      },
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const renameSector = useApiMutation(
    (input: { sectorId: string; name: string }) =>
      window.gastronomy.updateTableSector(input),
    {
      onSuccess: (sector) => {
        setSectorDialog(null);
        setSectorName("");
        setMessage(`Sector renombrado a “${sector.name}”.`);
      },
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const deleteSector = useApiMutation(
    (input: { sectorId: string }) => window.gastronomy.deleteTableSector(input),
    {
      onSuccess: (result) => {
        setActiveSectorId(result.fallbackSectorId);
        setDeletingSector(null);
        setSelectedTableId(null);
        setMessage("Sector eliminado; sus mesas pasaron al sector principal.");
      },
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const createTable = useApiMutation(
    async (input: { number: number; sectorId: string }) => {
      const existing = data.tables.find(
        (table) => table.number === input.number && table.active,
      );
      if (existing)
        throw new Error("Ya existe una mesa activa con ese número.");
      const sectorTables = tables.filter(
        (t) => t.sectorId === input.sectorId && t.active,
      );
      const sectorShapes = data.floorPlanShapes.filter(
        (s) => s.sectorId === input.sectorId,
      );
      const existingElements: NormalizedRect[] = [
        ...sectorTables.map((t) => ({
          x: positions[t.id]?.x ?? t.layoutX,
          y: positions[t.id]?.y ?? t.layoutY,
          width: t.layoutWidth,
          height: t.layoutHeight,
        })),
        ...sectorShapes.map((s) => ({
          x: shapePositions[s.id]?.x ?? s.layoutX,
          y: shapePositions[s.id]?.y ?? s.layoutY,
          width: s.layoutWidth,
          height: s.layoutHeight,
        })),
      ];
      const defaultWidth = pixelsToLayoutSize(
        DEFAULT_TABLE_WIDTH_PX,
        FLOOR_CANVAS_WIDTH,
      );
      const defaultHeight = pixelsToLayoutSize(
        DEFAULT_TABLE_HEIGHT_PX,
        FLOOR_CANVAS_HEIGHT,
      );
      const targetPos = findAvailableTablePosition(
        existingElements,
        defaultWidth,
        defaultHeight,
      );
      if (!targetPos)
        throw new Error(
          "No hay espacio suficiente para otra mesa sin superponerla. Ordená las mesas o mové las figuras antes de agregarla.",
        );
      const table = await window.gastronomy.ensureTable({
        number: input.number,
      });

      return window.gastronomy.updateTable({
        tableId: table.id,
        number: table.number,
        name: table.name,
        active: true,
        sortOrder: table.sortOrder,
        sectorId: input.sectorId,
        layoutX: targetPos.x,
        layoutY: targetPos.y,
        layoutWidth: defaultWidth,
        layoutHeight: defaultHeight,
        shape: "SQUARE",
      });
    },
    {
      onSuccess: (table) => {
        setPositions((current) => ({
          ...current,
          [table.id]: { x: table.layoutX, y: table.layoutY },
        }));
        setSelectedTableId(table.id);
        setAddTableOpen(false);
        setNewTableNumber("");
        setMessage(`Mesa ${table.number} agregada al plano.`);
      },
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const createFloorShape = useApiMutation(
    (input: Parameters<typeof window.gastronomy.createFloorPlanShape>[0]) =>
      window.gastronomy.createFloorPlanShape(input),
    {
      onSuccess: (shape) => {
        setSelectedTableId(null);
        setSelectedShapeId(shape.id);
        setMessage("Plano guardado.");
      },
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const updateFloorShape = useApiMutation(
    (input: Parameters<typeof window.gastronomy.updateFloorPlanShape>[0]) =>
      window.gastronomy.updateFloorPlanShape(input),
    {
      onSuccess: () => setMessage("Figura guardada."),
      onError: (value) => setMessage(humanError(value)),
    },
  );
  const deleteFloorShape = useApiMutation(
    (input: { shapeId: string }) =>
      window.gastronomy.deleteFloorPlanShape(input),
    {
      onSuccess: () => {
        deleteFloorShapeStartedRef.current = false;
        setSelectedShapeId(null);
        setDeletingShape(null);
        setMessage("Figura eliminada.");
      },
      onError: (value) => {
        deleteFloorShapeStartedRef.current = false;
        setMessage(humanError(value));
      },
    },
  );

  const persistTableGeometry = (
    table: RestaurantTableDto,
    geometry: NormalizedRect,
  ) => {
    updateTable.mutate({
      tableId: table.id,
      number: table.number,
      name: table.name,
      active: table.active,
      sortOrder: table.sortOrder,
      sectorId: table.sectorId,
      layoutX: geometry.x,
      layoutY: geometry.y,
      layoutWidth: geometry.width,
      layoutHeight: geometry.height,
      shape: table.shape,
    });
  };

  const persistPosition = (table: RestaurantTableDto, position: Position) =>
    persistTableGeometry(table, {
      x: position.x,
      y: position.y,
      width:
        selectedTableId === table.id && draft
          ? draft.layoutWidth
          : table.layoutWidth,
      height:
        selectedTableId === table.id && draft
          ? draft.layoutHeight
          : table.layoutHeight,
    });

  const positionFromPointer = (
    table: RestaurantTableDto,
    clientX: number,
    clientY: number,
    offsetX: number,
    offsetY: number,
  ) => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds)
      return positions[table.id] ?? { x: table.layoutX, y: table.layoutY };
    return {
      x:
        Math.round(
          clamp(
            ((clientX - bounds.left) / bounds.width) * 100 - offsetX,
            0,
            100 - table.layoutWidth,
          ) * 10,
        ) / 10,
      y:
        Math.round(
          clamp(
            ((clientY - bounds.top) / bounds.height) * 100 - offsetY,
            0,
            100 - table.layoutHeight,
          ) * 10,
        ) / 10,
    };
  };

  const saveDraft = () => {
    if (!selectedTable || !draft) return;
    const currentPosition = positions[selectedTable.id] ?? {
      x: selectedTable.layoutX,
      y: selectedTable.layoutY,
    };
    const width = Number(draft.layoutWidth);
    const height = Number(draft.layoutHeight);
    updateTable.mutate({
      tableId: selectedTable.id,
      number: Number(draft.number),
      name: draft.name,
      active: selectedTable.active,
      sortOrder: selectedTable.sortOrder,
      sectorId: draft.sectorId,
      layoutX: clamp(currentPosition.x, 0, 100 - width),
      layoutY: clamp(currentPosition.y, 0, 100 - height),
      layoutWidth: width,
      layoutHeight: height,
      shape: draft.shape,
    });
    if (draft.sectorId !== activeSectorId) {
      setActiveSectorId(draft.sectorId);
      setSelectedTableId(null);
    }
  };

  const shapePositionFromPointer = (
    shape: FloorPlanShapeDto,
    clientX: number,
    clientY: number,
    offsetX: number,
    offsetY: number,
  ) => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds)
      return (
        shapePositions[shape.id] ?? {
          x: shape.layoutX,
          y: shape.layoutY,
        }
      );
    return {
      x:
        Math.round(
          clamp(
            ((clientX - bounds.left) / bounds.width) * 100 - offsetX,
            0,
            100 - shape.layoutWidth,
          ) * 10,
        ) / 10,
      y:
        Math.round(
          clamp(
            ((clientY - bounds.top) / bounds.height) * 100 - offsetY,
            0,
            100 - shape.layoutHeight,
          ) * 10,
        ) / 10,
    };
  };

  const persistShape = (
    shape: FloorPlanShapeDto,
    position: Position,
    nextDraft: FloorShapeDraft = {
      sectorId: shape.sectorId,
      kind: shape.kind,
      label: shape.label,
      color: shape.color,
      layoutWidth: shape.layoutWidth,
      layoutHeight: shape.layoutHeight,
      points: shape.points,
      strokeColor: shape.strokeColor,
      strokeWidth: shape.strokeWidth,
      fillOpacity: shape.fillOpacity,
    },
  ) =>
    updateFloorShape.mutate({
      shapeId: shape.id,
      ...nextDraft,
      layoutX: clamp(position.x, 0, 100 - nextDraft.layoutWidth),
      layoutY: clamp(position.y, 0, 100 - nextDraft.layoutHeight),
      sortOrder: shape.sortOrder,
    });

  const saveShapeDraft = () => {
    if (!selectedShape || !shapeDraft) return;
    const position = shapePositions[selectedShape.id] ?? {
      x: selectedShape.layoutX,
      y: selectedShape.layoutY,
    };
    persistShape(selectedShape, position, shapeDraft);
    if (shapeDraft.sectorId !== activeSectorId) {
      setActiveSectorId(shapeDraft.sectorId);
      setSelectedShapeId(null);
    }
  };

  const canvasPointFromClient = (
    clientX: number,
    clientY: number,
  ): NormalizedPoint | null => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    return {
      x:
        Math.round(
          clamp(((clientX - bounds.left) / bounds.width) * 100, 0, 100) * 10,
        ) / 10,
      y:
        Math.round(
          clamp(((clientY - bounds.top) / bounds.height) * 100, 0, 100) * 10,
        ) / 10,
    };
  };

  const currentTableRect = (table: RestaurantTableDto): NormalizedRect => {
    const position = positions[table.id] ?? {
      x: table.layoutX,
      y: table.layoutY,
    };
    return {
      ...position,
      width:
        selectedTableId === table.id && draft
          ? draft.layoutWidth
          : table.layoutWidth,
      height:
        selectedTableId === table.id && draft
          ? draft.layoutHeight
          : table.layoutHeight,
    };
  };

  const currentShapeRect = (shape: FloorPlanShapeDto): NormalizedRect => {
    const position = shapePositions[shape.id] ?? {
      x: shape.layoutX,
      y: shape.layoutY,
    };
    return {
      ...position,
      width:
        selectedShapeId === shape.id && shapeDraft
          ? shapeDraft.layoutWidth
          : shape.layoutWidth,
      height:
        selectedShapeId === shape.id && shapeDraft
          ? shapeDraft.layoutHeight
          : shape.layoutHeight,
    };
  };

  const resizedRect = (
    state: ResizeState,
    clientX: number,
    clientY: number,
  ) => {
    const pointer = canvasPointFromClient(clientX, clientY);
    if (!pointer) return state.startRect;
    return resizeNormalizedRect(
      state.startRect,
      state.handle,
      pointer,
      state.target === "TABLE" ? 6 : 2,
      state.target === "TABLE" ? 7 : 2,
      state.target === "TABLE" ? 40 : 100,
      state.target === "TABLE" ? 40 : 100,
    );
  };

  const applyResize = (state: ResizeState, rect: NormalizedRect) => {
    if (state.target === "TABLE") {
      setPositions((current) => ({
        ...current,
        [state.id]: { x: rect.x, y: rect.y },
      }));
      setDraft((current) =>
        current
          ? { ...current, layoutWidth: rect.width, layoutHeight: rect.height }
          : current,
      );
      return;
    }
    setShapePositions((current) => ({
      ...current,
      [state.id]: { x: rect.x, y: rect.y },
    }));
    setShapeDraft((current) =>
      current
        ? { ...current, layoutWidth: rect.width, layoutHeight: rect.height }
        : current,
    );
  };

  const startResize = (
    target: ResizeTarget,
    id: string,
    handle: ResizeHandle,
    event: ReactPointerEvent<HTMLButtonElement>,
    rect: NormalizedRect,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    cancelPendingPointerMove();
    setDrag(null);
    setShapeDrag(null);
    setResize({ target, id, handle, startRect: rect });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveResize = (
    target: ResizeTarget,
    id: string,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (!resize || resize.target !== target || resize.id !== id) return;
    event.preventDefault();
    event.stopPropagation();
    const clientX = event.clientX;
    const clientY = event.clientY;
    const activeResize = resize;
    schedulePointerMove(() => {
      applyResize(activeResize, resizedRect(activeResize, clientX, clientY));
    });
  };

  const finishResize = (
    target: ResizeTarget,
    id: string,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (!resize || resize.target !== target || resize.id !== id) return;
    event.preventDefault();
    event.stopPropagation();
    cancelPendingPointerMove();
    const next = resizedRect(resize, event.clientX, event.clientY);
    applyResize(resize, next);
    setResize(null);
    if (target === "TABLE") {
      const table = tables.find((candidate) => candidate.id === id);
      if (table) persistTableGeometry(table, next);
      return;
    }
    const shape = data.floorPlanShapes.find((candidate) => candidate.id === id);
    if (shape) {
      const nextDraft = shapeDraft
        ? {
            ...shapeDraft,
            layoutWidth: next.width,
            layoutHeight: next.height,
          }
        : undefined;
      persistShape(shape, { x: next.x, y: next.y }, nextDraft);
    }
  };

  const startDrawing = (kind: DrawKind) => {
    setDrawKind(kind);
    setDrawingPoints([]);
    setSelectedTableId(null);
    setSelectedShapeId(null);
    setMessage(
      kind === "POLYGON"
        ? "Marcá al menos tres nodos y cerrá el polígono."
        : "Marcá al menos dos nodos y finalizá la línea.",
    );
  };

  const cancelDrawing = () => {
    setDrawKind(null);
    setDrawingPoints([]);
    setMessage("Dibujo cancelado.");
  };

  const finishDrawing = () => {
    if (!drawKind || !activeSector) return;
    const minimum = drawKind === "POLYGON" ? 3 : 2;
    if (drawingPoints.length < minimum) {
      setMessage(
        drawKind === "POLYGON"
          ? "El polígono necesita al menos tres nodos."
          : "La línea necesita al menos dos nodos.",
      );
      return;
    }
    const geometry = globalPointsToLocalGeometry(drawingPoints);
    const width = Math.max(2, geometry.bounds.width);
    const height = Math.max(2, geometry.bounds.height);
    createFloorShape.mutate({
      sectorId: activeSector.id,
      kind: drawKind,
      label: drawKind === "POLYGON" ? "Área dibujada" : "Línea dibujada",
      color: "#FDBA74",
      layoutX: clamp(geometry.bounds.x, 0, 100 - width),
      layoutY: clamp(geometry.bounds.y, 0, 100 - height),
      layoutWidth: width,
      layoutHeight: height,
      points: geometry.points,
      strokeColor: "#C2410C",
      strokeWidth: 2,
      fillOpacity: drawKind === "POLYGON" ? 0.32 : 0,
    });
    setDrawKind(null);
    setDrawingPoints([]);
  };

  const updateShapeNode = (
    shape: FloorPlanShapeDto,
    nodeIndex: number,
    clientX: number,
    clientY: number,
    persist: boolean,
  ) => {
    if (!shapeDraft) return;
    const canvasPoint = canvasPointFromClient(clientX, clientY);
    if (!canvasPoint) return;
    const rect = currentShapeRect(shape);
    const nextPoint = {
      x:
        Math.round(
          clamp(((canvasPoint.x - rect.x) / rect.width) * 100, 0, 100) * 10,
        ) / 10,
      y:
        Math.round(
          clamp(((canvasPoint.y - rect.y) / rect.height) * 100, 0, 100) * 10,
        ) / 10,
    };
    const points = shapeDraft.points.map((point, index) =>
      index === nodeIndex ? nextPoint : point,
    );
    const nextDraft = { ...shapeDraft, points };
    setShapeDraft(nextDraft);
    if (persist) persistShape(shape, { x: rect.x, y: rect.y }, nextDraft);
  };

  const handleFloorKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (drawKind) {
      if (event.key === "Escape") cancelDrawing();
      if (event.key === "Enter") finishDrawing();
      if (event.key === "Backspace") {
        event.preventDefault();
        setDrawingPoints((current) => current.slice(0, -1));
      }
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      adjustZoom(1.15);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      adjustZoom(0.87);
    } else if (event.key === "0") {
      event.preventDefault();
      resetZoom();
    }
  };

  const hasOverlappingTables = useMemo(() => {
    const rects = sectorTables.map(currentTableRect);
    for (let i = 0; i < rects.length; i += 1) {
      const rectA = rects[i]!;
      for (let j = i + 1; j < rects.length; j += 1) {
        if (rectsOverlap(rectA, rects[j]!, 0)) return true;
      }
    }
    return false;
  }, [sectorTables, positions, selectedTableId, draft]);

  return (
    <div className="space-y-3">
      <Card className="p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex min-w-0 items-center gap-2 overflow-x-auto"
            role="tablist"
            aria-label="Sectores del salón"
          >
            {sectors.map((sector) => {
              const count = sectorTableCounts.get(sector.id) ?? 0;
              return (
                <button
                  key={sector.id}
                  type="button"
                  role="tab"
                  aria-selected={sector.id === activeSectorId}
                  onClick={() => {
                    setActiveSectorId(sector.id);
                    setSelectedTableId(null);
                    setSelectedShapeId(null);
                  }}
                  className={`whitespace-nowrap rounded-xl px-3 py-2 text-xs font-extrabold transition ${sector.id === activeSectorId ? "bg-brand-700 text-white shadow-sm" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                >
                  {sector.name} · {count}
                </button>
              );
            })}
            {canManageTables ? (
              <button
                type="button"
                aria-label="Crear sector"
                onClick={() => {
                  setSectorName("");
                  setSectorDialog({ mode: "CREATE" });
                }}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-dashed border-brand-300 text-brand-600 transition hover:bg-brand-50"
              >
                <Plus size={16} weight="bold" />
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              data-testid="floor-plan-zoom-controls"
              className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white p-1"
              onKeyDown={handleFloorKeyDown}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                aria-label="Alejar plano"
                title="Alejar plano (-)"
                onClick={() => adjustZoom(0.85)}
                disabled={zoom <= 0.35}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
              >
                <MagnifyingGlassMinus size={17} weight="bold" />
              </button>
              <button
                type="button"
                aria-label="Restablecer zoom"
                title="Restablecer a 100%"
                onClick={resetZoom}
                className="px-2 py-1 text-xs font-bold text-slate-700 hover:text-brand-600 transition"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Acercar plano"
                title="Acercar plano (+)"
                onClick={() => adjustZoom(1.18)}
                disabled={zoom >= 3.0}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
              >
                <MagnifyingGlassPlus size={17} weight="bold" />
              </button>
              <button
                type="button"
                aria-label="Ajustar al área"
                title="Ajustar al tamaño visible"
                onClick={fitToView}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-600 transition hover:bg-slate-100"
              >
                <CornersOut size={16} weight="bold" />
              </button>
              <button
                type="button"
                aria-label="Centrar y restablecer"
                title="Centrar vista"
                onClick={resetZoom}
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-brand-600"
              >
                <ArrowCounterClockwise size={15} weight="bold" />
              </button>
            </div>

            {canManageTables && editing && activeSector ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setSectorName(activeSector.name);
                    setSectorDialog({ mode: "RENAME", sector: activeSector });
                  }}
                >
                  <PencilSimple size={15} /> Renombrar sector
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    createTable.reset();
                    setMessage(null);
                    setAddTableOpen(true);
                  }}
                >
                  <Plus size={15} /> Nueva mesa
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={
                    !sectorTables.length ||
                    updateTable.isPending ||
                    createTable.isPending ||
                    drawKind !== null
                  }
                  onClick={() => {
                    setMessage(null);
                    setArrangement({
                      sectorName: activeSector.name,
                      tables: sectorTables,
                      obstacles: sectorShapes.map(currentShapeRect),
                    });
                  }}
                >
                  <MapTrifold size={15} /> Ordenar mesas
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    createFloorShape.mutate({
                      sectorId: activeSector.id,
                      kind: "RECTANGLE",
                      label: "Nueva figura",
                      color: "#CBD5E1",
                      layoutX: 12 + (sectorShapes.length % 4) * 6,
                      layoutY: 16 + (sectorShapes.length % 4) * 6,
                      layoutWidth: 30,
                      layoutHeight: 12,
                    })
                  }
                  disabled={createFloorShape.isPending}
                >
                  <Plus size={15} /> Nueva figura
                </Button>
                <Button
                  type="button"
                  variant={drawKind === "POLYGON" ? "primary" : "secondary"}
                  onClick={() => startDrawing("POLYGON")}
                  disabled={createFloorShape.isPending}
                >
                  <PencilSimple size={15} /> Dibujar área
                </Button>
                <Button
                  type="button"
                  variant={drawKind === "POLYLINE" ? "primary" : "secondary"}
                  onClick={() => startDrawing("POLYLINE")}
                  disabled={createFloorShape.isPending}
                >
                  <PencilSimple size={15} /> Dibujar línea
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={sectors.length <= 1}
                  onClick={() => setDeletingSector(activeSector)}
                >
                  <Trash size={15} /> Sector
                </Button>
              </>
            ) : null}
            {canManageTables ? (
              <Button
                type="button"
                variant={editing ? "primary" : "secondary"}
                onClick={() => {
                  setEditing((value) => !value);
                  setSelectedTableId(null);
                  setSelectedShapeId(null);
                  setDrawKind(null);
                  setDrawingPoints([]);
                  setMessage(null);
                }}
              >
                {editing ? (
                  <FloppyDisk size={16} />
                ) : (
                  <PencilSimple size={16} />
                )}
                {editing ? "Terminar edición" : "Editar plano"}
              </Button>
            ) : null}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-600">
          {editing
            ? availability !== "ALL"
              ? "Al editar se muestran todas las mesas. Arrastrá las mesas y figuras para ubicarlas."
              : "Arrastrá las mesas y figuras para ubicarlas. También podés dibujar áreas y líneas."
            : "Elegí un sector y tocá una mesa para abrirla o continuar su pedido."}
        </p>
        {hasOverlappingTables ? (
          <p className="mt-1 text-xs font-semibold text-amber-800">
            Hay mesas superpuestas en este sector.
            {canManageTables
              ? editing
                ? " Usá Ordenar mesas para compactarlas y separarlas."
                : " Podés ordenarlas desde Editar plano."
              : ""}
          </p>
        ) : null}
        {message && !addTableOpen ? (
          <p
            className={`mt-2 rounded-lg px-3 py-2 text-xs font-semibold ${arrangeTables.isError || updateTable.isError || createSector.isError || renameSector.isError || deleteSector.isError || createTable.isError || createFloorShape.isError || updateFloorShape.isError || deleteFloorShape.isError ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}
            role="status"
          >
            {message}
          </p>
        ) : null}
      </Card>

      <div
        className={
          editing ? "grid gap-3 xl:grid-cols-[minmax(0,1fr)_290px]" : ""
        }
      >
        <Card className="overflow-hidden p-0">
          <div
            ref={viewportRef}
            role="region"
            aria-label="Editor del plano"
            tabIndex={0}
            onKeyDown={handleFloorKeyDown}
            onPointerDown={onViewportPointerDown}
            onPointerMove={onViewportPointerMove}
            onPointerUp={onViewportPointerUp}
            onPointerCancel={() => {
              cancelPendingPointerMove();
              setPanDrag(null);
            }}
            className={`relative min-h-[420px] overflow-hidden bg-slate-200/70 sm:min-h-[480px] lg:min-h-[540px] select-none touch-none ${panDrag ? "cursor-grabbing" : drawKind ? "cursor-crosshair" : "cursor-grab"}`}
          >
            <div
              ref={canvasRef}
              data-floor-canvas
              className="absolute left-0 top-0 border border-slate-300/80 bg-slate-50 shadow-md"
              style={{
                width: `${FLOOR_CANVAS_WIDTH}px`,
                height: `${FLOOR_CANVAS_HEIGHT}px`,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "0 0",
                backgroundImage:
                  "linear-gradient(to right, rgb(226 232 240 / .75) 1px, transparent 1px), linear-gradient(to bottom, rgb(226 232 240 / .75) 1px, transparent 1px)",
                backgroundSize: "28px 28px",
              }}
            >
              {drawKind ? (
                <div
                  data-floor-drawing-toolbar
                  className="absolute right-4 top-4 z-50 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-brand-100 bg-white/95 p-2 shadow-lg backdrop-blur"
                  onClick={(event) => event.stopPropagation()}
                >
                  <span className="px-1 text-xs font-extrabold text-slate-600">
                    {drawingPoints.length} nodos
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      setDrawingPoints((current) => current.slice(0, -1))
                    }
                    disabled={!drawingPoints.length}
                  >
                    Deshacer nodo
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={cancelDrawing}
                  >
                    Cancelar dibujo
                  </Button>
                  <Button
                    type="button"
                    onClick={finishDrawing}
                    disabled={
                      drawingPoints.length < (drawKind === "POLYGON" ? 3 : 2) ||
                      createFloorShape.isPending
                    }
                  >
                    {drawKind === "POLYGON"
                      ? "Cerrar polígono"
                      : "Finalizar línea"}
                  </Button>
                </div>
              ) : null}
              {drawKind ? (
                <div
                  className="absolute inset-0 z-40 cursor-crosshair"
                  aria-label="Área de dibujo por nodos"
                  onClick={(event) => {
                    const point = canvasPointFromClient(
                      event.clientX,
                      event.clientY,
                    );
                    if (point)
                      setDrawingPoints((current) =>
                        current.length < 64 ? [...current, point] : current,
                      );
                  }}
                />
              ) : null}
              {drawKind && drawingPoints.length ? (
                <svg
                  className="pointer-events-none absolute inset-0 z-30 h-full w-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {drawKind === "POLYGON" ? (
                    <polygon
                      points={svgPoints(drawingPoints)}
                      fill="#FDBA7452"
                      stroke="#C2410C"
                      strokeWidth="0.55"
                      strokeDasharray="1.4 1"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : (
                    <polyline
                      points={svgPoints(drawingPoints)}
                      fill="none"
                      stroke="#C2410C"
                      strokeWidth="0.75"
                      strokeDasharray="1.4 1"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                  {drawingPoints.map((point, index) => (
                    <circle
                      key={`${point.x}-${point.y}-${index}`}
                      cx={point.x}
                      cy={point.y}
                      r="0.8"
                      fill="#FFFFFF"
                      stroke="#C2410C"
                      strokeWidth="0.35"
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>
              ) : null}
              {!visibleSectorTables.length &&
              (!sectorShapes.length || filtering) ? (
                <div className="pointer-events-none absolute left-10 top-16 z-20 flex items-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-white/90 p-6 shadow-sm backdrop-blur">
                  <MapTrifold
                    className="shrink-0 text-slate-400"
                    size={40}
                    weight="duotone"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-700">
                      {filtering
                        ? (availability === "OCCUPIED" ? "No hay mesas ocupadas en este sector." : availability === "DUE" ? "No hay mesas por cobrar en este sector." : "No hay mesas libres en este sector.")
                        : "Este sector todavía no tiene elementos"}
                    </p>
                    {canManageTables && !filtering ? (
                      <p className="mt-0.5 text-xs text-slate-600">
                        Activá “Editar plano” para agregar mesas y figuras.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {sectorShapes.map((shape) => {
                const position = shapePositions[shape.id] ?? {
                  x: shape.layoutX,
                  y: shape.layoutY,
                };
                const selected = selectedShapeId === shape.id;
                const appearance: FloorPlanShapeDto =
                  selected && shapeDraft ? { ...shape, ...shapeDraft } : shape;
                const isVector =
                  appearance.kind === "POLYGON" ||
                  appearance.kind === "POLYLINE";
                const style = {
                  left: `${position.x}%`,
                  top: `${position.y}%`,
                  width: `${appearance.layoutWidth}%`,
                  height: `${appearance.layoutHeight}%`,
                  touchAction: "none",
                };
                const visual = (
                  <>
                    {isVector ? (
                      <svg
                        className="absolute inset-0 h-full w-full overflow-visible"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        {appearance.kind === "POLYGON" ? (
                          <polygon
                            points={svgPoints(appearance.points)}
                            fill={appearance.color}
                            fillOpacity={appearance.fillOpacity}
                            stroke={appearance.strokeColor}
                            strokeWidth={appearance.strokeWidth}
                            vectorEffect="non-scaling-stroke"
                          />
                        ) : (
                          <polyline
                            points={svgPoints(appearance.points)}
                            fill="none"
                            stroke={appearance.strokeColor}
                            strokeWidth={appearance.strokeWidth}
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </svg>
                    ) : null}
                    <span
                      className={`relative z-10 min-w-0 truncate rounded-md px-1 ${isVector ? "bg-white/80 py-0.5 shadow-sm" : ""}`}
                    >
                      {editing ? (
                        <ArrowsOutCardinal
                          className="mx-auto mb-0.5 opacity-50"
                          size={13}
                        />
                      ) : null}
                      {appearance.label || floorShapeLabels[appearance.kind]}
                    </span>
                  </>
                );
                const isDraggingShape =
                  shapeDrag?.shapeId === shape.id ||
                  (resize?.target === "SHAPE" && resize.id === shape.id);
                return (
                  <div
                    key={shape.id}
                    className={`absolute ${editing ? "z-20" : "pointer-events-none z-0"}`}
                    style={style}
                  >
                    <button
                      type="button"
                      aria-label={`Editar figura ${appearance.label || floorShapeLabels[appearance.kind]}`}
                      tabIndex={editing ? 0 : -1}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedTableId(null);
                        setSelectedShapeId(shape.id);
                      }}
                      onPointerDown={(event) => {
                        if (!editing || drawKind) return;
                        event.preventDefault();
                        event.stopPropagation();
                        cancelPendingPointerMove();
                        const bounds =
                          canvasRef.current?.getBoundingClientRect();
                        if (!bounds) return;
                        setSelectedTableId(null);
                        setSelectedShapeId(shape.id);
                        setShapeDrag({
                          shapeId: shape.id,
                          offsetX:
                            ((event.clientX - bounds.left) / bounds.width) *
                              100 -
                            position.x,
                          offsetY:
                            ((event.clientY - bounds.top) / bounds.height) *
                              100 -
                            position.y,
                        });
                        event.currentTarget.setPointerCapture(event.pointerId);
                      }}
                      onPointerMove={(event) => {
                        if (shapeDrag?.shapeId !== shape.id) return;
                        const clientX = event.clientX;
                        const clientY = event.clientY;
                        const activeShapeDrag = shapeDrag;
                        schedulePointerMove(() => {
                          const next = shapePositionFromPointer(
                            appearance,
                            clientX,
                            clientY,
                            activeShapeDrag.offsetX,
                            activeShapeDrag.offsetY,
                          );
                          setShapePositions((current) => ({
                            ...current,
                            [shape.id]: next,
                          }));
                        });
                      }}
                      onPointerUp={(event) => {
                        if (shapeDrag?.shapeId !== shape.id) return;
                        cancelPendingPointerMove();
                        const next = shapePositionFromPointer(
                          appearance,
                          event.clientX,
                          event.clientY,
                          shapeDrag.offsetX,
                          shapeDrag.offsetY,
                        );
                        setShapePositions((current) => ({
                          ...current,
                          [shape.id]: next,
                        }));
                        setShapeDrag(null);
                        persistShape(
                          shape,
                          next,
                          selected && shapeDraft ? shapeDraft : undefined,
                        );
                      }}
                      onPointerCancel={() => {
                        cancelPendingPointerMove();
                        setShapeDrag(null);
                      }}
                      className={`absolute inset-0 grid place-items-center px-2 text-center text-xs font-bold shadow-sm outline-none ${isDraggingShape ? "" : "transition "}focus:ring-4 focus:ring-brand-200 ${isVector ? "border-0 bg-transparent text-slate-800" : "border-2 border-black/15"} ${appearance.kind === "ELLIPSE" ? "rounded-full" : "rounded-lg"} ${editing ? "cursor-grab active:cursor-grabbing" : "cursor-default"} ${selected ? "ring-4 ring-amber-300" : ""}`}
                      style={
                        isVector
                          ? { color: appearance.strokeColor }
                          : {
                              backgroundColor: appearance.color,
                              color: contrastColor(appearance.color),
                            }
                      }
                    >
                      {visual}
                    </button>
                    {editing && selected ? (
                      <ResizeHandles
                        label={`figura ${appearance.label || floorShapeLabels[appearance.kind]}`}
                        onPointerDown={(handle, event) =>
                          startResize(
                            "SHAPE",
                            shape.id,
                            handle,
                            event,
                            currentShapeRect(shape),
                          )
                        }
                        onPointerMove={(_, event) =>
                          moveResize("SHAPE", shape.id, event)
                        }
                        onPointerUp={(_, event) =>
                          finishResize("SHAPE", shape.id, event)
                        }
                      />
                    ) : null}
                    {editing && selected && isVector
                      ? appearance.points.map((point, nodeIndex) => (
                          <button
                            key={`${shape.id}-node-${nodeIndex}`}
                            type="button"
                            aria-label={`Editar nodo ${nodeIndex + 1} de figura ${appearance.label || floorShapeLabels[appearance.kind]}`}
                            title={`Nodo ${nodeIndex + 1}`}
                            className="absolute z-50 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand-700 bg-white shadow-md outline-none ring-brand-200 hover:scale-125 focus:ring-4"
                            style={{
                              left: `${point.x}%`,
                              top: `${point.y}%`,
                              cursor: "crosshair",
                              touchAction: "none",
                            }}
                            onClick={(event) => event.stopPropagation()}
                            onPointerDown={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              cancelPendingPointerMove();
                              setNodeDrag({ shapeId: shape.id, nodeIndex });
                              event.currentTarget.setPointerCapture(
                                event.pointerId,
                              );
                            }}
                            onPointerMove={(event) => {
                              if (
                                nodeDrag?.shapeId !== shape.id ||
                                nodeDrag.nodeIndex !== nodeIndex
                              )
                                return;
                              const clientX = event.clientX;
                              const clientY = event.clientY;
                              schedulePointerMove(() => {
                                updateShapeNode(
                                  shape,
                                  nodeIndex,
                                  clientX,
                                  clientY,
                                  false,
                                );
                              });
                            }}
                            onPointerUp={(event) => {
                              if (
                                nodeDrag?.shapeId !== shape.id ||
                                nodeDrag.nodeIndex !== nodeIndex
                              )
                                return;
                              cancelPendingPointerMove();
                              updateShapeNode(
                                shape,
                                nodeIndex,
                                event.clientX,
                                event.clientY,
                                true,
                              );
                              setNodeDrag(null);
                            }}
                            onPointerCancel={() => {
                              cancelPendingPointerMove();
                              setNodeDrag(null);
                            }}
                          />
                        ))
                      : null}
                  </div>
                );
              })}
              {visibleSectorTables.map((table) => {
                const occupied = Boolean(table.currentOrderId);
                const state = salonTableState(table);
                const collection = occupied ? table.collection : undefined;
                const late = collection && state !== "PAID" && (collectionMinutes(table, now) ?? 0) >= 10;
                const position = positions[table.id] ?? {
                  x: table.layoutX,
                  y: table.layoutY,
                };
                const selected = selectedTableId === table.id;
                const width =
                  selected && draft ? draft.layoutWidth : table.layoutWidth;
                const height =
                  selected && draft ? draft.layoutHeight : table.layoutHeight;
                const compact = zoom < 0.8;
                const showBalance = !editing && !compact && height >= 6 && width >= 5;
                const isDraggingTable =
                  drag?.tableId === table.id ||
                  (resize?.target === "TABLE" && resize.id === table.id);
                return (
                  <div
                    key={table.id}
                    style={{
                      left: `${position.x}%`,
                      top: `${position.y}%`,
                      width: `${layoutSizeToPixels(width, FLOOR_CANVAS_WIDTH)}px`,
                      height: `${layoutSizeToPixels(height, FLOOR_CANVAS_HEIGHT)}px`,
                    }}
                    className="absolute z-10"
                  >
                    <button
                      type="button"
                      aria-label={`${editing ? "Editar" : occupied ? "Abrir pedido de" : "Abrir"} mesa ${table.number}`}
                      aria-description={salonTableDescription(table, now)}
                      data-state={state}
                      title={`Mesa ${table.number}${table.name ? ` · ${table.name}` : ""} · ${salonTableDescription(table, now)}${occupied ? ` · Total ${formatMoney(table.currentTotalMinor)} · ${table.waiterName ?? "Sin mesero"} · ${formatElapsed(table.openedAt)}` : ""}`}
                      disabled={!editing && !occupied && !data.cashSession}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (editing) {
                          setSelectedShapeId(null);
                          setSelectedTableId(table.id);
                        } else onActivateTable(table);
                      }}
                      onPointerDown={(event) => {
                        if (!editing || drawKind) return;
                        event.preventDefault();
                        event.stopPropagation();
                        cancelPendingPointerMove();
                        const bounds =
                          canvasRef.current?.getBoundingClientRect();
                        if (!bounds) return;
                        setSelectedTableId(table.id);
                        setSelectedShapeId(null);
                        setDrag({
                          tableId: table.id,
                          offsetX:
                            ((event.clientX - bounds.left) / bounds.width) *
                              100 -
                            position.x,
                          offsetY:
                            ((event.clientY - bounds.top) / bounds.height) *
                              100 -
                            position.y,
                        });
                        event.currentTarget.setPointerCapture(event.pointerId);
                      }}
                      onPointerMove={(event) => {
                        if (!editing || drag?.tableId !== table.id) return;
                        const clientX = event.clientX;
                        const clientY = event.clientY;
                        const activeDrag = drag;
                        const tableForDrag = {
                          ...table,
                          layoutWidth: width,
                          layoutHeight: height,
                        };
                        schedulePointerMove(() => {
                          const next = positionFromPointer(
                            tableForDrag,
                            clientX,
                            clientY,
                            activeDrag.offsetX,
                            activeDrag.offsetY,
                          );
                          setPositions((current) => ({
                            ...current,
                            [table.id]: next,
                          }));
                        });
                      }}
                      onPointerUp={(event) => {
                        if (!editing || drag?.tableId !== table.id) return;
                        cancelPendingPointerMove();
                        const next = positionFromPointer(
                          {
                            ...table,
                            layoutWidth: width,
                            layoutHeight: height,
                          },
                          event.clientX,
                          event.clientY,
                          drag.offsetX,
                          drag.offsetY,
                        );
                        setPositions((current) => ({
                          ...current,
                          [table.id]: next,
                        }));
                        setDrag(null);
                        persistPosition(table, next);
                      }}
                      onPointerCancel={() => {
                        cancelPendingPointerMove();
                        setDrag(null);
                      }}
                      onKeyDown={(event) => {
                        if (
                          !editing ||
                          ![
                            "ArrowLeft",
                            "ArrowRight",
                            "ArrowUp",
                            "ArrowDown",
                          ].includes(event.key)
                        )
                          return;
                        event.preventDefault();
                        const delta = event.shiftKey ? 5 : 1;
                        const next = {
                          x: clamp(
                            position.x +
                              (event.key === "ArrowLeft"
                                ? -delta
                                : event.key === "ArrowRight"
                                  ? delta
                                  : 0),
                            0,
                            100 - width,
                          ),
                          y: clamp(
                            position.y +
                              (event.key === "ArrowUp"
                                ? -delta
                                : event.key === "ArrowDown"
                                  ? delta
                                  : 0),
                            0,
                            100 - height,
                          ),
                        };
                        setPositions((current) => ({
                          ...current,
                          [table.id]: next,
                        }));
                        persistPosition(table, next);
                      }}
                      className={`salon-plan-table absolute inset-0 grid place-items-center overflow-hidden border-2 px-1 text-center shadow-sm ${isDraggingTable ? "" : "transition "}focus:outline-none focus:ring-4 focus:ring-brand-200 disabled:cursor-not-allowed disabled:opacity-60 ${table.shape === "ROUND" ? "rounded-full" : table.shape === "SQUARE" ? "rounded-xl" : "rounded-lg"} ${selected ? "ring-4 ring-amber-300" : ""} ${editing ? "cursor-grab select-none active:cursor-grabbing" : "hover:shadow-md"}`}
                      style={{ touchAction: "none" }}
                    >
                      <span className="min-w-0 max-h-full max-w-full overflow-hidden">
                        {editing && !compact ? (
                          <ArrowsOutCardinal
                            className="mx-auto mb-0.5 opacity-60"
                            size={13}
                          />
                        ) : null}
                        <strong
                          className="block truncate text-sm leading-tight"
                          style={
                            compact ? { fontSize: `${13 / zoom}px` } : undefined
                          }
                        >
                          {compact ? table.number : `Mesa ${table.number}`}
                        </strong>
                        {table.name && !compact && !collection ? (
                          <span className="block truncate text-xs leading-tight">
                            {table.name}
                          </span>
                        ) : null}
                        <span
                          className="block truncate text-xs font-bold leading-tight"
                          style={
                            compact ? { fontSize: `${10 / zoom}px` } : undefined
                          }
                        >
                          {compact ? compactStateLabels[state] : state === "OCCUPIED"
                            ? formatMoney(table.currentTotalMinor)
                            : state === "PAID" ? "Cobrada" : salonStateLabels[state]}
                        </span>
                        {collection ? (
                          showBalance && state !== "PAID" && (
                            <span className="block truncate text-xs font-bold">{formatMoney(collection.balanceMinor)}</span>
                          )
                        ) : occupied && !compact ? (
                          <span className="block truncate text-xs leading-tight">
                            {table.waiterName ?? "Sin mesero"} ·{" "}
                            {formatElapsed(table.openedAt)}
                          </span>
                        ) : null}
                      </span>
                      {!editing && (late || collection?.needsReprint) && (
                        <span aria-hidden="true" className="salon-plan-alert">
                          {late && <Clock size={14} weight="bold" />}
                          {collection?.needsReprint && "!"}
                        </span>
                      )}
                    </button>
                    {editing && selected ? (
                      <ResizeHandles
                        label={`mesa ${table.number}`}
                        onPointerDown={(handle, event) =>
                          startResize(
                            "TABLE",
                            table.id,
                            handle,
                            event,
                            currentTableRect(table),
                          )
                        }
                        onPointerMove={(_, event) =>
                          moveResize("TABLE", table.id, event)
                        }
                        onPointerUp={(_, event) =>
                          finishResize("TABLE", table.id, event)
                        }
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </Card>

        {!editing && visibleSectorTables.some(table => table.currentOrderId && table.collection) && (
          <section className="salon-plan-collection-list" aria-label="Cuentas del sector">
            <h3 className="text-sm font-bold">Cuentas del sector</h3>
            {visibleSectorTables.filter(table => table.currentOrderId && table.collection).map(table => (
              <div className="salon-plan-collection-row" key={table.id}>
                <button type="button" onClick={() => onActivateTable(table)}>Mesa {table.number}</button>
                <SalonStateBadge table={table} />
                <SalonCollectionInfo table={table} now={now} />
              </div>
            ))}
          </section>
        )}

        {editing ? (
          <Card className="h-fit p-4">
            <h3 className="text-sm font-extrabold">
              {selectedShape
                ? "Propiedades de la figura"
                : "Propiedades de la mesa"}
            </h3>
            {selectedTable && draft ? (
              <div className="mt-4 grid gap-3">
                <Field label="Número">
                  <Input
                    type="number"
                    min={1}
                    max={9999}
                    value={draft.number}
                    onChange={(event) =>
                      setDraft({ ...draft, number: Number(event.target.value) })
                    }
                  />
                </Field>
                <Field label="Nombre opcional">
                  <Input
                    value={draft.name ?? ""}
                    placeholder="Ej. Ventana"
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value })
                    }
                  />
                </Field>
                <Field label="Sector">
                  <Select
                    value={draft.sectorId}
                    onChange={(event) =>
                      setDraft({ ...draft, sectorId: event.target.value })
                    }
                  >
                    {sectors.map((sector) => (
                      <option key={sector.id} value={sector.id}>
                        {sector.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Forma">
                  <Select
                    value={draft.shape}
                    onChange={(event) => {
                      const shape = event.target
                        .value as RestaurantTableDto["shape"];
                      setDraft({
                        ...draft,
                        shape,
                        layoutWidth:
                          shape === "RECTANGLE"
                            ? pixelsToLayoutSize(
                                DEFAULT_RECT_TABLE_WIDTH_PX,
                                FLOOR_CANVAS_WIDTH,
                              )
                            : pixelsToLayoutSize(
                                DEFAULT_TABLE_WIDTH_PX,
                                FLOOR_CANVAS_WIDTH,
                              ),
                        layoutHeight:
                          shape === "RECTANGLE"
                            ? pixelsToLayoutSize(
                                DEFAULT_RECT_TABLE_HEIGHT_PX,
                                FLOOR_CANVAS_HEIGHT,
                              )
                            : pixelsToLayoutSize(
                                DEFAULT_TABLE_HEIGHT_PX,
                                FLOOR_CANVAS_HEIGHT,
                              ),
                      });
                    }}
                  >
                    {Object.entries(shapeLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Ancho (px)">
                    <Input
                      type="number"
                      min={108}
                      max={720}
                      value={Math.round(
                        layoutSizeToPixels(
                          draft.layoutWidth,
                          FLOOR_CANVAS_WIDTH,
                        ),
                      )}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          layoutWidth: pixelsToLayoutSize(
                            Number(event.target.value),
                            FLOOR_CANVAS_WIDTH,
                          ),
                        })
                      }
                    />
                  </Field>
                  <Field label="Alto (px)">
                    <Input
                      type="number"
                      min={84}
                      max={480}
                      value={Math.round(
                        layoutSizeToPixels(
                          draft.layoutHeight,
                          FLOOR_CANVAS_HEIGHT,
                        ),
                      )}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          layoutHeight: pixelsToLayoutSize(
                            Number(event.target.value),
                            FLOOR_CANVAS_HEIGHT,
                          ),
                        })
                      }
                    />
                  </Field>
                </div>
                <Button
                  type="button"
                  onClick={saveDraft}
                  disabled={updateTable.isPending}
                >
                  <FloppyDisk size={16} /> Guardar mesa
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => onRequestDeleteTable(selectedTable)}
                  disabled={updateTable.isPending}
                >
                  <Trash size={16} /> Eliminar mesa
                </Button>
              </div>
            ) : selectedShape && shapeDraft ? (
              <div className="mt-4 grid gap-3">
                <Field label="Tipo de figura">
                  <Select
                    value={shapeDraft.kind}
                    onChange={(event) => {
                      const kind = event.target
                        .value as FloorPlanShapeDto["kind"];
                      setShapeDraft({
                        ...shapeDraft,
                        kind,
                        layoutWidth: kind === "LINE" ? 34 : 24,
                        layoutHeight: kind === "LINE" ? 4 : 16,
                        points:
                          kind === "POLYGON"
                            ? [
                                { x: 10, y: 10 },
                                { x: 90, y: 20 },
                                { x: 75, y: 90 },
                                { x: 20, y: 80 },
                              ]
                            : kind === "POLYLINE"
                              ? [
                                  { x: 0, y: 50 },
                                  { x: 50, y: 20 },
                                  { x: 100, y: 70 },
                                ]
                              : [],
                        fillOpacity:
                          kind === "POLYGON"
                            ? 0.32
                            : kind === "POLYLINE"
                              ? 0
                              : 1,
                      });
                    }}
                  >
                    {Object.entries(floorShapeLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Etiqueta opcional">
                  <Input
                    value={shapeDraft.label ?? ""}
                    maxLength={60}
                    placeholder="Ej. Barra, pared, entrada"
                    onChange={(event) =>
                      setShapeDraft({
                        ...shapeDraft,
                        label: event.target.value,
                      })
                    }
                  />
                </Field>
                <Field label="Color de relleno">
                  <div className="flex items-center gap-2">
                    <Input
                      type="color"
                      value={shapeDraft.color}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          color: event.target.value.toUpperCase(),
                        })
                      }
                      className="w-16 cursor-pointer p-1"
                    />
                    <Input
                      value={shapeDraft.color}
                      maxLength={7}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          color: event.target.value.toUpperCase(),
                        })
                      }
                      aria-label="Código de color"
                    />
                  </div>
                </Field>
                <Field label="Color del borde">
                  <div className="flex items-center gap-2">
                    <Input
                      type="color"
                      value={shapeDraft.strokeColor}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          strokeColor: event.target.value.toUpperCase(),
                        })
                      }
                      className="w-16 cursor-pointer p-1"
                    />
                    <Input
                      value={shapeDraft.strokeColor}
                      maxLength={7}
                      aria-label="Hexadecimal del borde"
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          strokeColor: event.target.value.toUpperCase(),
                        })
                      }
                    />
                  </div>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Grosor del borde">
                    <Input
                      type="number"
                      min={1}
                      max={12}
                      step={0.5}
                      value={shapeDraft.strokeWidth}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          strokeWidth: Number(event.target.value),
                        })
                      }
                    />
                  </Field>
                  <Field label="Opacidad del relleno">
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={Math.round(shapeDraft.fillOpacity * 100)}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          fillOpacity: Number(event.target.value) / 100,
                        })
                      }
                    />
                  </Field>
                </div>
                {shapeDraft.kind === "POLYGON" ||
                shapeDraft.kind === "POLYLINE" ? (
                  <div className="rounded-xl border border-brand-100 bg-brand-50/60 px-3 py-2 text-xs font-semibold text-brand-800">
                    {shapeDraft.points.length} nodos · Arrastrá los puntos
                    blancos del dibujo para ajustar su forma.
                  </div>
                ) : null}
                <Field label="Sector de la figura">
                  <Select
                    value={shapeDraft.sectorId}
                    onChange={(event) =>
                      setShapeDraft({
                        ...shapeDraft,
                        sectorId: event.target.value,
                      })
                    }
                  >
                    {sectors.map((sector) => (
                      <option key={sector.id} value={sector.id}>
                        {sector.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Ancho figura %">
                    <Input
                      type="number"
                      min={2}
                      max={100}
                      value={shapeDraft.layoutWidth}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          layoutWidth: Number(event.target.value),
                        })
                      }
                    />
                  </Field>
                  <Field label="Alto figura %">
                    <Input
                      type="number"
                      min={2}
                      max={100}
                      value={shapeDraft.layoutHeight}
                      onChange={(event) =>
                        setShapeDraft({
                          ...shapeDraft,
                          layoutHeight: Number(event.target.value),
                        })
                      }
                    />
                  </Field>
                </div>
                <Button
                  type="button"
                  onClick={saveShapeDraft}
                  disabled={
                    updateFloorShape.isPending ||
                    !/^#[0-9A-F]{6}$/i.test(shapeDraft.color) ||
                    !/^#[0-9A-F]{6}$/i.test(shapeDraft.strokeColor) ||
                    shapeDraft.strokeWidth < 1 ||
                    shapeDraft.strokeWidth > 12 ||
                    shapeDraft.fillOpacity < 0 ||
                    shapeDraft.fillOpacity > 1 ||
                    shapeDraft.layoutWidth < 2 ||
                    shapeDraft.layoutHeight < 2
                  }
                >
                  <FloppyDisk size={16} /> Guardar figura
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setDeletingShape(selectedShape)}
                  disabled={deleteFloorShape.isPending}
                >
                  <Trash size={16} /> Eliminar figura
                </Button>
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-600">
                Seleccioná una mesa o figura del plano para editarla.
              </div>
            )}
            <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <Badge tone="green">Libre</Badge> se puede abrir ·{" "}
              <Badge tone="orange">Ocupada</Badge> conserva su pedido mientras
              la movés. Violeta: por cobrar o pago parcial · Azul: cobrada sin finalizar.
            </div>
          </Card>
        ) : null}
      </div>

      <OperationDialog
        open={Boolean(arrangement)}
        onClose={() => { if (!arrangeTables.isPending) setArrangement(null); }}
        closeDisabled={arrangeTables.isPending}
        title={`Ordenar mesas de ${arrangement?.sectorName ?? "sector"}`}
        description="Se reemplazarán la posición y el tamaño de las mesas de este sector por una distribución compacta, ordenada por número."
        area="Salón"
        crumb="Plano / Ordenar mesas"
        headingBadge="Organización"
      >
        <OperationReview id="plano-ordenar-mesas" facts={[{ label: "Sector", value: arrangement?.sectorName ?? "—" }, { label: "Mesas", value: String(arrangement?.tables.length ?? 0) }]}>
          <p>Se ordenarán {arrangement?.tables.length ?? 0} mesas. Sus números, nombres y formas se conservan. Las figuras no se mueven ni se ocupan sus espacios. Los pedidos, cobros y stock no se modifican.</p>
          <OperationNote tone="warning">Esta acción reemplaza tu disposición actual. Cancelar la conserva.</OperationNote>
        </OperationReview>
        <OperationFooter>
          <Button type="button" variant="secondary" disabled={arrangeTables.isPending} onClick={() => setArrangement(null)}>Cancelar</Button>
          <Button type="button" disabled={arrangeTables.isPending || !arrangement} onClick={() => { if (arrangement) arrangeTables.mutate(arrangement); }}>{arrangeTables.isPending ? "Ordenando mesas…" : "Ordenar y compactar"}</Button>
        </OperationFooter>
      </OperationDialog>

      <OperationDialog
        open={Boolean(sectorDialog)}
        onClose={() => setSectorDialog(null)}
        title={sectorDialog?.mode === "RENAME" ? "Renombrar sector" : "Crear sector"}
        area="Salón"
        crumb={`Plano / ${sectorDialog?.mode === "RENAME" ? "Renombrar sector" : "Crear sector"}`}
        headingBadge={sectorDialog?.mode === "RENAME" ? "Edición" : "Nuevo"}
      >
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (sectorDialog?.mode === "RENAME") renameSector.mutate({ sectorId: sectorDialog.sector.id, name: sectorName }); else createSector.mutate({ name: sectorName }); }}>
          <OperationReview id={sectorDialog?.mode === "RENAME" ? "plano-renombrar-sector" : "plano-crear-sector"} facts={sectorDialog?.mode === "RENAME" ? [{ label: "Sector actual", value: sectorDialog.sector.name }] : undefined}>
            <Field label="Nombre del sector"><Input autoFocus value={sectorName} onChange={(event) => setSectorName(event.target.value)} placeholder="Ej. Terraza" /></Field>
          </OperationReview>
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={() => setSectorDialog(null)}>Cancelar</Button>
            <Button type="submit" disabled={sectorName.trim().length < 2 || createSector.isPending || renameSector.isPending}>{createSector.isPending || renameSector.isPending ? "Guardando…" : "Guardar"}</Button>
          </OperationFooter>
        </form>
      </OperationDialog>

      <OperationDialog
        open={addTableOpen}
        onClose={() => setAddTableOpen(false)}
        title={`Agregar mesa a ${activeSector?.name ?? "sector"}`}
        area="Salón"
        crumb="Plano / Agregar mesa"
        headingBadge="Nuevo"
      >
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); const number = Number(newTableNumber); if (Number.isInteger(number) && number > 0 && activeSectorId) createTable.mutate({ number, sectorId: activeSectorId }); }}>
          <OperationReview id="plano-agregar-mesa" facts={[{ label: "Sector destino", value: activeSector?.name ?? "—" }]}>
            {createTable.isError && message ? <p role="alert" className="text-sm text-rose-700">{message}</p> : null}
            <Field label="Número de mesa"><Input autoFocus type="number" min={1} max={9999} value={newTableNumber} onChange={(event) => setNewTableNumber(event.target.value)} /></Field>
          </OperationReview>
          <OperationFooter>
            <Button type="button" variant="secondary" onClick={() => setAddTableOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={!newTableNumber || createTable.isPending}>{createTable.isPending ? "Agregando…" : "Agregar mesa"}</Button>
          </OperationFooter>
        </form>
      </OperationDialog>

      <OperationDialog
        open={Boolean(deletingSector)}
        onClose={() => setDeletingSector(null)}
        title={`Eliminar sector ${deletingSector?.name ?? ""}`}
        description="Las mesas no se eliminan: pasarán automáticamente al primer sector disponible."
        area="Salón"
        crumb="Plano / Eliminar sector"
        headingBadge="Acción irreversible"
      >
        <OperationReview id="plano-eliminar-sector" facts={[{ label: "Sector", value: deletingSector?.name ?? "—" }, { label: "Destino de mesas", value: sectors.find((sector) => sector.id !== deletingSector?.id)?.name ?? "Sin destino disponible" }]}>
          <p>Las mesas se conservarán y pasarán al primer sector disponible. El historial no se elimina.</p>
        </OperationReview>
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={() => setDeletingSector(null)}>Cancelar</Button>
          <Button type="button" onClick={() => deletingSector && deleteSector.mutate({ sectorId: deletingSector.id })} disabled={deleteSector.isPending}>{deleteSector.isPending ? "Eliminando…" : "Eliminar sector"}</Button>
        </OperationFooter>
      </OperationDialog>

      <OperationDialog
        open={Boolean(deletingShape)}
        onClose={() => {
          if (!deleteFloorShape.isPending) setDeletingShape(null);
        }}
        closeDisabled={deleteFloorShape.isPending}
        title="Eliminar figura"
        description="Esta acción elimina la figura del plano. No modifica mesas ni pedidos."
        area="Salón"
        crumb="Plano / Eliminar figura"
        headingBadge="Acción irreversible"
      >
        <OperationSection title="Qué se elimina" aside="Revisá el alcance antes de confirmar">
          <div className="op-grid op-grid-2">
            <OperationMetric label="Figura" value={deletingShape?.label || (deletingShape ? floorShapeLabels[deletingShape.kind] : "—")} />
            <OperationMetric label="Tipo" value={deletingShape ? floorShapeLabels[deletingShape.kind] : "—"} />
            <OperationMetric label="Sector" value={sectors.find((sector) => sector.id === deletingShape?.sectorId)?.name ?? "—"} />
            <OperationMetric label="Alcance" value="Solo esta figura" tone="warning" />
          </div>
          <p>Se quitará esta figura únicamente del plano del sector indicado. Las mesas, sus posiciones y sus pedidos se conservan.</p>
          <OperationNote tone="warning">No se puede deshacer desde este diálogo. Cancelar o presionar Escape conserva la figura.</OperationNote>
        </OperationSection>
        <OperationFooter>
          <Button type="button" variant="secondary" onClick={() => setDeletingShape(null)} disabled={deleteFloorShape.isPending}>Cancelar</Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              if (!deletingShape || deleteFloorShapeStartedRef.current) return;
              deleteFloorShapeStartedRef.current = true;
              deleteFloorShape.mutate({ shapeId: deletingShape.id });
            }}
            disabled={deleteFloorShape.isPending}
          >
            {deleteFloorShape.isPending ? "Eliminando…" : "Eliminar figura"}
          </Button>
        </OperationFooter>
      </OperationDialog>
    </div>
  );
}
