import { execFile as nodeExecFile } from "node:child_process";

type ExecFileCallback = (error: Error | null, stdout: string, stderr: string) => void;
type ExecFileLike = (
  file: string,
  args: readonly string[],
  options: { shell: false; timeout: number; maxBuffer: number; env: NodeJS.ProcessEnv },
  callback: ExecFileCallback,
) => unknown;

export type CupsPrinterReadOptions = {
  /** Dependency injection for deterministic tests. */
  execFile?: ExecFileLike;
  /** Dependency injection for tests running on non-macOS hosts. */
  platform?: NodeJS.Platform | string;
  /** Dependency injection for deterministic cache tests. */
  now?: () => number;
};

const LPSTAT_PATH = "/usr/bin/lpstat";
const LPOPTIONS_PATH = "/usr/bin/lpoptions";
const COMMAND_TIMEOUT_MS = 1_500;
const MAX_OUTPUT_BYTES = 32 * 1024;
const CACHE_TTL_MS = 2_000;

const defaultExecFile = nodeExecFile as unknown as ExecFileLike;
const functionIds = new WeakMap<Function, number>();
let nextFunctionId = 1;
function dependencyId(execFile: ExecFileLike): number {
  let id = functionIds.get(execFile);
  if (!id) {
    id = nextFunctionId++;
    functionIds.set(execFile, id);
  }
  return id;
}

type CacheEntry = { expiresAt: number; value: string | null };
const defaultCache = new Map<string, CacheEntry>();
const paperCache = new Map<string, CacheEntry>();
const defaultInflight = new Map<string, Promise<string | null>>();
const paperInflight = new Map<string, Promise<string | null>>();

function isDarwin(options?: CupsPrinterReadOptions): boolean {
  return (options?.platform ?? process.platform) === "darwin";
}

function runCommand(
  file: string,
  args: readonly string[],
  options: CupsPrinterReadOptions,
): Promise<string> {
  const execFile = options.execFile ?? defaultExecFile;
  return new Promise((resolve, reject) => {
    try {
      execFile(
        file,
        args,
        {
          shell: false,
          timeout: COMMAND_TIMEOUT_MS,
          maxBuffer: MAX_OUTPUT_BYTES,
          env: { ...process.env, LANG: "C", LC_ALL: "C" },
        },
        (error, stdout) => {
          if (error) {
            reject(error);
            return;
          }
          resolve(stdout);
        },
      );
    } catch (error) {
      reject(error);
    }
  });
}

function validQueue(queue: string): boolean {
  return (
    queue.length > 0 &&
    queue.length <= 255 &&
    !queue.startsWith("-") &&
    !/[\u0000-\u0020\u007f\s/#]/u.test(queue)
  );
}

function readCached(
  cache: Map<string, CacheEntry>,
  key: string,
  now: () => number,
): string | null | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

/** Reads the real CUPS default queue. Returns null outside macOS or on any CUPS error. */
export function readCupsDefaultPrinter(options: CupsPrinterReadOptions = {}): Promise<string | null> {
  if (!isDarwin(options)) return Promise.resolve(null);
  const execFile = options.execFile ?? defaultExecFile;
  const now = options.now ?? Date.now;
  const key = `${options.platform ?? process.platform}:${dependencyId(execFile)}`;
  const cached = readCached(defaultCache, key, now);
  if (cached !== undefined) return Promise.resolve(cached);
  const active = defaultInflight.get(key);
  if (active) return active;

  const request = runCommand(LPSTAT_PATH, ["-d"], options)
    .then((stdout) => {
      const match = /^system default destination:\s*(\S+)\s*$/im.exec(stdout);
      return match?.[1] ?? null;
    })
    .catch(() => null)
    .then((value) => {
      defaultCache.set(key, { value, expiresAt: now() + CACHE_TTL_MS });
      defaultInflight.delete(key);
      return value;
    });
  defaultInflight.set(key, request);
  return request;
}

/** Reads only the active (*) PageSize value from a CUPS queue's options. */
export function readCupsPrinterPaper(
  queue: string,
  options: CupsPrinterReadOptions = {},
): Promise<string | null> {
  if (!isDarwin(options) || !validQueue(queue)) return Promise.resolve(null);
  const execFile = options.execFile ?? defaultExecFile;
  const now = options.now ?? Date.now;
  const key = `${options.platform ?? process.platform}:${dependencyId(execFile)}:${queue}`;
  const cached = readCached(paperCache, key, now);
  if (cached !== undefined) return Promise.resolve(cached);
  const active = paperInflight.get(key);
  if (active) return active;

  const request = runCommand(LPOPTIONS_PATH, ["-p", queue, "-l"], options)
    .then((stdout) => {
      const line = stdout.split(/\r?\n/u).find((candidate) => /^PageSize(?:\/[^:]+)?:/i.test(candidate));
      if (!line) return null;
      const marked = line.slice(line.indexOf(":") + 1).trim().split(/\s+/).filter((v) => v.startsWith("*"));
      return marked.length === 1 ? marked[0]!.slice(1) || null : null;
    })
    .catch(() => null)
    .then((value) => {
      paperCache.set(key, { value, expiresAt: now() + CACHE_TTL_MS });
      paperInflight.delete(key);
      return value;
    });
  paperInflight.set(key, request);
  return request;
}
