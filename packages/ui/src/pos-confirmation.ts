/** One decision at a time; a second caller must never reuse the first caller's approval. */
export interface PosConfirmationOptions {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  context?: string;
  destructive?: boolean;
  signal?: AbortSignal;
}

type Request = Readonly<Omit<PosConfirmationOptions, "signal"> & { id: number }>;
let current: Request | null = null;
let finish: ((answer: boolean) => void) | null = null;
let nextId = 0;
let hosts = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
export const getPosConfirmation = () => current;
export const isPosConfirmationPending = () => current !== null;
export function subscribePosConfirmation(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function answerPosConfirmation(id: number, answer: boolean) {
  if (current?.id !== id) return;
  const resolve = finish;
  current = null;
  finish = null;
  notify();
  resolve?.(answer);
}
export function registerPosConfirmationHost() {
  hosts++;
  return () => {
    if (--hosts === 0 && current) answerPosConfirmation(current.id, false);
  };
}
export function confirmPosAction({ signal, ...options }: PosConfirmationOptions): Promise<boolean> {
  if (!hosts || current || signal?.aborted) return Promise.resolve(false);
  const id = ++nextId;
  return new Promise<boolean>((resolve) => {
    const abort = () => answerPosConfirmation(id, false);
    finish = (answer) => {
      signal?.removeEventListener("abort", abort);
      resolve(answer);
    };
    current = { ...options, id };
    signal?.addEventListener("abort", abort, { once: true });
    notify();
  });
}
