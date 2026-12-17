import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_DATE_EXCEPTIONS,
  WebOrderValidationError,
  parseWebCatalogSnapshot,
  parseWebStorePolicy,
  webScheduleStatus,
} from "../dist/index.js";

const base = { paused: false, pauseOffline: false, weeklyHours: [], upsells: [], delivery: null };
const lunch = { open: "12:00", close: "15:00" };
const dinner = { open: "19:00", close: "01:00" };
const date = "2026-12-25";
const closed = { date, hours: [] };
const at = (policy, local) => webScheduleStatus(policy, Date.parse(local + ":00-03:00"));

test("weekly intervals and optional exceptions survive strict parsing without changing old catalogs", () => {
  assert.deepEqual(parseWebStorePolicy(base), base);
  const weeklyHours = Array.from({ length: 7 }, (_, day) => [
    { day, ...lunch },
    { day, ...dinner },
  ]).flat();
  const policy = {
    ...base,
    weeklyHours,
    dateExceptions: [closed, { date: "2026-12-31", hours: [lunch, dinner] }],
  };
  const catalog = { products: [], policy };
  assert.deepEqual(parseWebCatalogSnapshot(catalog), catalog);
  const legacy = {
    ...base,
    weeklyHours: [
      { day: 6, ...dinner },
      { day: 0, open: "00:30", close: "04:00" },
    ],
  };
  assert.deepEqual(parseWebStorePolicy(legacy), legacy);
  const extended = {
    ...base,
    weeklyHours: [...legacy.weeklyHours, { day: 3, ...lunch }, { day: 3, ...dinner }],
  };
  assert.deepEqual(parseWebStorePolicy(extended), extended);
});

test("rejects invalid times, duplicates, oversized schedules and extra fields", () => {
  const parse = (patch) => parseWebStorePolicy({ ...base, ...patch });
  for (const weeklyHours of [
    [{ day: 8, ...lunch }],
    [{ day: 1, ...lunch, open: "24:00" }],
    [{ day: 1, ...lunch, close: "12:00" }],
    [{ day: 1, ...lunch, hidden: true }],
    [
      { day: 3, ...lunch },
      { day: 3, ...lunch },
    ],
    [
      { day: 3, ...lunch },
      { day: 3, open: "14:00", close: "00:00" },
    ],
    [
      { day: 6, ...lunch },
      { day: 6, ...dinner },
      { day: 0, open: "00:30", close: "04:00" },
    ],
    Array.from({ length: 7 }, (_, i) => ({
      day: 1,
      open: "0" + i + ":00",
      close: "0" + i + ":30",
    })),
  ])
    assert.throws(() => parse({ weeklyHours }), WebOrderValidationError);
  for (const dateExceptions of [
    null,
    [null],
    [closed, closed],
    [{ date: "2026-02-29", hours: [] }],
    [{ date: "0000-01-01", hours: [] }],
    [{ date: "2026-2-01", hours: [] }],
    [{ date, hours: null }],
    [{ date, hours: [{ ...lunch, day: 1 }] }],
    [{ date, hours: [lunch, lunch] }],
    [{ ...closed, reason: "private" }],
    Array(MAX_DATE_EXCEPTIONS + 1).fill(closed),
  ])
    assert.throws(() => parse({ dateExceptions }), WebOrderValidationError);
  assert.doesNotThrow(() => parse({ dateExceptions: [{ date: "2028-02-29", hours: [] }] }));
  assert.doesNotThrow(() =>
    parse({
      weeklyHours: [
        { day: 1, ...lunch },
        { day: 1, open: "15:00", close: "19:00" },
      ],
    }),
  );
});

test("exceptions override a 24-hour shop and the regular day resumes at midnight", () => {
  const policy = {
    ...base,
    dateExceptions: [closed, { date: "2026-12-26", hours: [dinner, lunch] }],
  };
  assert.equal(at(policy, "2026-12-24T23:59").open, true);
  assert.deepEqual(at(policy, "2026-12-25T00:00"), { open: false, next: "mañana a las 12:00" });
  assert.deepEqual(at(policy, "2026-12-26T15:00"), { open: false, next: "hoy a las 19:00" });
  assert.equal(at(policy, "2026-12-26T19:00").open, true);
  assert.equal(at(policy, "2026-12-27T10:00").open, true);
});

test("closed days replace carry at year boundaries and next opening skips consecutive exceptions", () => {
  const policy = {
    ...base,
    weeklyHours: [{ day: 4, ...dinner }],
    dateExceptions: [
      { date: "2027-01-01", hours: [] },
      { date: "2027-01-07", hours: [] },
      { date: "2027-01-14", hours: [] },
      { date: "2027-01-16", hours: [lunch] },
    ],
  };
  assert.equal(at(policy, "2026-12-31T23:59").open, true);
  assert.deepEqual(at(policy, "2027-01-01T00:00"), {
    open: false,
    next: "el 16/01/2027 a las 12:00",
  });
});
