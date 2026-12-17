import type {
  AutomaticBackupStatus,
  ShiftDiagnostics,
} from "@gastronomy/contracts";

type Sources = {
  printing(): Promise<ShiftDiagnostics["printing"]>;
  mobile(): ShiftDiagnostics["mobile"];
  store(): ShiftDiagnostics["store"];
  inbox(): ShiftDiagnostics["inbox"];
  backup(): Promise<AutomaticBackupStatus>;
};

// OS enumeration or a backup already in progress must not hold the operator
// gate indefinitely. A missing observation isn't evidence of an outage.
async function observe<T>(
  read: () => T | Promise<T>,
  timeoutMs: number,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function readShiftDiagnostics(
  sources: Sources,
  timeoutMs = 3000,
): Promise<ShiftDiagnostics> {
  const [printing, automatic] = await Promise.all([
    observe(sources.printing, timeoutMs),
    observe(sources.backup, timeoutMs),
  ]);
  const [mobile, store, inbox] = await Promise.all([
    observe(sources.mobile, timeoutMs),
    observe(sources.store, timeoutMs),
    observe(sources.inbox, timeoutMs),
  ]);
  return {
    checkedAt: new Date().toISOString(),
    printing,
    mobile,
    store,
    inbox,
    backup: automatic && {
      daily: automatic.daily,
      onClose: automatic.onClose,
      defaultDirectory: automatic.defaultDirectory,
      lastSuccessAt: automatic.lastSuccessAt,
      failed: !!automatic.lastError,
    },
  };
}
