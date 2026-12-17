import { useEffect, useReducer, useRef, useState } from "react";
import type { WebInboxEntry, WebInboxSnapshot } from "@gastronomy/contracts";
import { INBOX_STALE_MS, webInboxStatus } from "./web-inbox-status";

type Reading = {
  operator: string;
  snapshot?: WebInboxSnapshot | null;
  failed: boolean;
};

// One local poll shared by the dispatch tab and the open queue. It never starts
// another network scheduler. Only the explicit refresh action requests a retry.
export function useWebInbox(
  active: boolean,
  operator: string | null,
  view: "count" | "pending" | "inbox",
) {
  const [reading, setReading] = useState<Reading>();
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const [retrying, setRetrying] = useState(false);
  const serial = useRef(0);

  useEffect(() => {
    if (!operator) {
      setReading(undefined);
      return;
    }
    if (!active) return;
    let timeout: number;
    const read = async () => {
      const request = ++serial.current;
      const fail = () => {
        if (request !== serial.current) return;
        setReading((old) => ({
          operator,
          failed: true,
          snapshot: old?.operator === operator ? old.snapshot : undefined,
        }));
      };
      timeout = window.setTimeout(fail, 8_000);
      try {
        const snapshot = await window.gastronomy.getWebInboxSnapshot({
          includeEntries: view === "inbox",
          includePending: view === "pending",
        });
        if (request === serial.current) setReading({ operator, snapshot, failed: false });
      } catch {
        fail();
      } finally {
        if (request === serial.current) window.clearTimeout(timeout);
      }
    };
    void read();
    const timer = window.setInterval(read, 15_000);
    return () => {
      serial.current++;
      window.clearInterval(timer);
      window.clearTimeout(timeout);
    };
  }, [active, operator, view, revision]);

  const own = reading?.operator === operator ? reading : undefined;
  const snapshot = own?.snapshot;
  const status = webInboxStatus(snapshot, own?.failed ?? false, Date.now());
  const checked = snapshot?.reception.lastCheckedAt;
  useEffect(() => {
    if (!active || !status.current || !checked) return;
    // Expire a previously valid zero even if the worker stalls between polls.
    const timer = window.setTimeout(
      refresh,
      Math.max(0, Date.parse(checked) + INBOX_STALE_MS - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [active, status.current, checked]);

  const retry = async () => {
    if (retrying || !operator || !active) return;
    setRetrying(true);
    try {
      if (snapshot) await window.gastronomy.retryWebSync();
      refresh();
    } catch {
      setReading((old) => (old?.operator === operator ? { ...old, failed: true } : old));
    } finally {
      setRetrying(false);
    }
  };

  // Keep the badge and rows consistent after a local decision, even offline.
  const updateEntry = (updated: WebInboxEntry) => {
    serial.current++;
    setReading((old) => {
      if (old?.operator !== operator || !old.snapshot?.entries) return old;
      const entries = old.snapshot.entries.map((row) =>
        row.original.id === updated.original.id ? updated : row,
      );
      const pendingCount = entries.filter((row) => row.status === "PENDING").length;
      return { ...old, snapshot: { ...old.snapshot, entries, pendingCount } };
    });
    refresh();
  };

  return { snapshot, status, retry, retrying, updateEntry };
}

export type WebInbox = ReturnType<typeof useWebInbox>;
