import { describe, expect, it, vi } from "vitest";
import type {
  BootstrapDto,
  FinanceReportDto,
  OwnerPaceDto,
} from "@gastronomy/contracts";
import { summarizeDiningPerformance } from "@gastronomy/contracts";
import { answerPosQuestion, POS_ASSISTANT_QUESTIONS } from "./pos-assistant";
import { localDateValue } from "./lib";
import { readPins } from "./owner-pins";

const day = "2026-01-02";
const data = (permissions = ["reports.view"], diningRoom = true) =>
  ({
    currentUser: { permissions },
    settings: { modules: { diningRoom } },
    cashSession: { id: "open", businessDate: day },
  }) as unknown as BootstrapDto;

describe("Indicadores del dueño en Preguntale al POS", () => {
  it("revalida permisos antes de solicitar un informe, también en favoritos", async () => {
    const reader = vi.fn();
    const ids = POS_ASSISTANT_QUESTIONS.map((q) => q.id).filter((id) =>
      id.startsWith("owner-"),
    );
    expect(ids).toHaveLength(6);
    for (const id of ids) {
      const answer = await answerPosQuestion(id, {
        data: data(
          id === "owner-channel-margin" ? ["reports.view"] : ["finance.view"],
        ),
        getOwnerPace: reader,
        getFinanceReport: reader,
        getDiningPerformance: reader,
        getOwnerExceptions: reader,
      });
      expect(answer.source).toBe("permission");
    }
    expect(reader).not.toHaveBeenCalled();
    expect(readPins(JSON.stringify(ids), ["finance.view"])).toEqual([
      "owner-channel-margin",
    ]);
  });
  it("usa el mes calendario de Dinero, no la caja anterior; no destaca ganadores con costos incompletos", async () => {
    const report = {
      unknownCostItems: 0,
      unknownCostSalesMinor: 0,
      channelMargins: [
        {
          channel: "DINE_IN",
          salesMinor: 20000,
          grossMarginMinor: 12000,
          orderCount: 3,
        },
        {
          channel: "TAKEAWAY",
          salesMinor: 18000,
          grossMarginMinor: 9000,
          orderCount: 1,
        },
      ],
    } as FinanceReportDto;
    const getFinanceReport = vi.fn(async () => report);
    const ask = () =>
      answerPosQuestion("owner-channel-margin", {
        data: data(["finance.view"]),
        getFinanceReport,
      });
    const text = (await ask()).answer;
    const today = localDateValue();
    expect(getFinanceReport).toHaveBeenCalledWith({
      from: today.slice(0, 8) + "01",
      to: today,
      readOnly: true,
    });
    expect(text).toContain("Mayor margen bruto total estimado: Salón");
    expect(text).toContain("60%");
    expect(text).toContain("40 por pedido");
    report.unknownCostItems = 1;
    expect((await ask()).answer).toContain("Faltan costos");
    report.unknownCostItems = 0;
    report.channelMargins = [];
    expect((await ask()).answer).toContain("No hay ventas");
  });
  it("separa importes de Control y calcula el rango comercial sin filtrar datos de pedidos", async () => {
    const group = {
      count: 2,
      amountMinor: 4500,
      items: [
        {
          id: "e",
          orderId: "privado",
          orderNumber: 1,
          businessDate: day,
          amountMinor: 4500,
          reason: "no exponer",
          detail: "",
        },
      ],
    };
    const getOwnerExceptions = vi.fn(async () => ({
      dateFrom: day,
      dateTo: day,
      discounts: group,
      refunds: { ...group, count: 1, amountMinor: 500 },
      voids: group,
    }));
    for (const [id, from] of [
      ["owner-exceptions", day],
      ["owner-exceptions-week", "2025-12-27"],
      ["owner-exceptions-month", "2026-01-01"],
    ] as const) {
      const answer = await answerPosQuestion(id, {
        data: data(),
        getOwnerExceptions,
      });
      expect(getOwnerExceptions).toHaveBeenLastCalledWith({
        dateFrom: from,
        dateTo: day,
      });
      expect(answer.answer).toMatch(
        /Descuentos de pedido: 2.*Devoluciones: 1.*Cancelaciones: 2.*nominal/,
      );
      expect(answer.answer).not.toMatch(/privado|no exponer/);
    }
  });
  it("explica caja cerrada, muestra insuficiente y promedio cero sin inventar porcentajes", async () => {
    const pace = {
      status: "insufficient-history",
      sampleSize: 2,
      currentOrders: 4,
      comparisonOrders: null,
      percent: null,
    } as OwnerPaceDto;
    const getOwnerPace = vi.fn(async () => pace);
    const closed = data();
    closed.cashSession = null;
    expect(
      (await answerPosQuestion("owner-pace", { data: closed, getOwnerPace }))
        .answer,
    ).toContain("No hay una caja abierta");
    expect(getOwnerPace).not.toHaveBeenCalled();
    const ask = () =>
      answerPosQuestion("owner-pace", { data: data(), getOwnerPace });
    expect((await ask()).answer).toContain("mínimo de 3");
    Object.assign(pace, {
      status: "ready",
      comparisonOrders: 0,
      sampleSize: 4,
    });
    const answer = await ask();
    expect(answer.answer).toContain("0 pedidos");
    expect(answer.answer).not.toContain("%");
      Object.assign(pace, { comparisonOrders: 1, percent: 300 });
      expect((await ask()).answer).toContain("1 pedido (+300%)");
  });
  it("no infiere cubiertos, respeta el módulo y usa sólo servicios finalizados", async () => {
    const range = { from: day, to: day };
    const dining = summarizeDiningPerformance(range, [
      {
        businessDate: day,
        status: "COMPLETED",
        openedAt: day + "T13:00:00Z",
        releasedAt: day + "T13:45:00Z",
        guests: null,
        spendMinor: 8900,
      },
    ]);
    const getDiningPerformance = vi.fn(async () => dining);
    const ask = (enabled = true) =>
      answerPosQuestion("owner-dining", {
        data: data(["reports.view"], enabled),
        getDiningPerformance,
      });
    expect((await ask(false)).answer).toContain("desactivado");
    expect(getDiningPerformance).not.toHaveBeenCalled();
    const result = await ask();
    expect(result.answer).toContain("No se registraron comensales");
    expect(result.answer).toContain("45 min");
    expect(result.answer).not.toContain("$");
    expect(getDiningPerformance).toHaveBeenCalledWith(range);
  });
});
