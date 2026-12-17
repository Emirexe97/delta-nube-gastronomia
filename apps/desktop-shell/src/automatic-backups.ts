import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { AutomaticBackupStatus } from "@gastronomy/contracts";

const CONFIG_FILE = "automatic-backups.json";
const DEFAULT_KEEP = 10;
const DAILY_ZONE = "America/Argentina/Buenos_Aires";
type Trigger = "daily" | "close" | "manual";
type Config = {
  version: 1; installationId: string; daily: boolean; onClose: boolean; keep: number;
  directory: string; lastSuccessAt: string | null; lastFile: string | null; lastError: string | null;
  lastTrigger: Trigger | null; completedDailyDate: string | null; completedSessions: string[];
};

function validKeep(n: unknown): n is number { return Number.isInteger(n) && (n as number) >= 2 && (n as number) <= 60; }
function argentinaDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: DAILY_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function looksLikeConfig(value: unknown): value is Partial<Config> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function resetDestinationStatus(config: Config) {
  config.lastSuccessAt = null;
  config.lastFile = null;
  config.lastError = null;
  config.lastTrigger = null;
  config.completedDailyDate = null;
}

/** Local, serialized backup coordinator. The callback must produce a validated SQLite snapshot. */
export class AutomaticBackups {
  private readonly configPath: string;
  private readonly defaultDirectory: string;
  private readonly now: () => Date;
  private readonly writeBackup: (absoluteFile: string) => Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(userDataPath: string, writeBackup: (absoluteFile: string) => Promise<void>, now: () => Date = () => new Date()) {
    this.configPath = join(resolve(userDataPath), CONFIG_FILE);
    this.defaultDirectory = join(resolve(userDataPath), "automatic-backups");
    this.writeBackup = writeBackup;
    this.now = now;
  }

  private serialized<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async readConfig(): Promise<Config> {
    let raw: unknown;
    try { raw = JSON.parse(await readFile(this.configPath, "utf8")); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw new Error("No se pudo leer la configuración de copias. Revisá el almacenamiento del equipo.");
    }
    const parsed = looksLikeConfig(raw) ? raw : {};
    const safeDir = typeof parsed.directory === "string" && isAbsolute(parsed.directory) ? resolve(parsed.directory) : this.defaultDirectory;
    const config: Config = {
      version: 1, installationId: typeof parsed.installationId === "string" && /^[a-f0-9-]{36}$/i.test(parsed.installationId) ? parsed.installationId : randomUUID(),
      daily: typeof parsed.daily === "boolean" ? parsed.daily : true, onClose: typeof parsed.onClose === "boolean" ? parsed.onClose : true,
      keep: validKeep(parsed.keep) ? parsed.keep : DEFAULT_KEEP, directory: safeDir,
      lastSuccessAt: typeof parsed.lastSuccessAt === "string" ? parsed.lastSuccessAt : null,
      lastFile: typeof parsed.lastFile === "string" && isAbsolute(parsed.lastFile) ? parsed.lastFile : null,
      lastError: typeof parsed.lastError === "string" ? parsed.lastError : null,
      lastTrigger: parsed.lastTrigger === "daily" || parsed.lastTrigger === "close" || parsed.lastTrigger === "manual" ? parsed.lastTrigger : null,
      completedDailyDate: typeof parsed.completedDailyDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.completedDailyDate) ? parsed.completedDailyDate : null,
      completedSessions: Array.isArray(parsed.completedSessions) ? parsed.completedSessions.filter((x): x is string => typeof x === "string" && x.length <= 200) : [],
    };
    // Older versions kept the previous folder's success and daily receipt.
    if (config.lastFile && relative(config.directory, dirname(config.lastFile)) !== "") {
      const error = config.lastError;
      resetDestinationStatus(config);
      config.lastError = error;
    }
    return config;
  }

  private async writeConfig(config: Config): Promise<void> {
    const tmp = `${this.configPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(config), { flag: "wx", mode: 0o600 });
      await rename(tmp, this.configPath);
    } finally {
      await rm(tmp, { force: true }).catch(() => {});
    }
  }

  private statusOf(c: Config): AutomaticBackupStatus {
    return { daily: c.daily, onClose: c.onClose, keep: c.keep, directory: c.directory,
      defaultDirectory: relative(this.defaultDirectory, c.directory) === "",
      lastSuccessAt: c.lastSuccessAt, lastFile: c.lastFile, lastError: c.lastError, lastTrigger: c.lastTrigger };
  }

  status(): Promise<AutomaticBackupStatus> {
    return this.serialized(async () => this.statusOf(await this.readConfig()));
  }

  configure(options: { daily: boolean; onClose: boolean; keep: number; directory?: string }): Promise<AutomaticBackupStatus> {
    return this.serialized(async () => {
      const c = await this.readConfig();
      if (typeof options.daily !== "boolean" || typeof options.onClose !== "boolean" || !validKeep(options.keep)) throw new Error("Configuración de copias inválida.");
      if (options.directory !== undefined) {
        if (typeof options.directory !== "string" || !isAbsolute(options.directory)) throw new Error("La carpeta de copias debe ser una ruta absoluta.");
        const directory = resolve(options.directory);
        if (relative(c.directory, directory) !== "") resetDestinationStatus(c);
        c.directory = directory;
      }
      c.daily = options.daily; c.onClose = options.onClose; c.keep = options.keep;
      await this.writeConfig(c); return this.statusOf(c);
    });
  }

  run(trigger: Trigger, sessionId?: string): Promise<AutomaticBackupStatus> {
    return this.serialized(async () => {
      const c = await this.readConfig();
      try {
        if (trigger !== "daily" && trigger !== "close" && trigger !== "manual") throw new Error("Disparador de copia inválido.");
        if (trigger === "daily" && !c.daily) return this.statusOf(c);
        if (trigger === "close" && !c.onClose) return this.statusOf(c);
        const today = argentinaDate(this.now());
        if (trigger === "daily" && c.completedDailyDate === today) return this.statusOf(c);
        if (trigger === "close" && (!sessionId || sessionId.length > 200)) throw new Error("Identificador de cierre inválido.");
        if (trigger === "close" && c.completedSessions.includes(sessionId!)) return this.statusOf(c);

        // Only the built-in profile directory is created. An explicitly selected removable volume must already exist.
        if (c.directory === this.defaultDirectory) await mkdir(c.directory, { recursive: true });
        const dirInfo = await lstat(c.directory);
        if (!dirInfo.isDirectory() || dirInfo.isSymbolicLink()) throw new Error("La carpeta de copias no es un directorio seguro disponible.");
        const stamp = this.now().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
        const file = join(c.directory, `gastronomy-backup-${c.installationId}-${stamp}-${randomUUID()}.sqlite`);
        await this.writeBackup(file);
        const info = await lstat(file);
        if (!info.isFile() || info.isSymbolicLink() || extname(file) !== ".sqlite") throw new Error("La copia generada no es un archivo SQLite seguro.");
        c.lastSuccessAt = this.now().toISOString(); c.lastFile = file; c.lastError = null; c.lastTrigger = trigger;
        if (trigger === "daily") c.completedDailyDate = today;
        if (trigger === "close") c.completedSessions = [...c.completedSessions, sessionId!];
        await this.rotate(c);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        c.lastError = code === "ENOENT" || code === "ENODEV"
          ? "La carpeta no está disponible. Reconectá la unidad o elegí otra carpeta y volvé a crear la copia."
          : code === "ENOSPC" ? "No hay espacio suficiente para la copia. Liberá espacio o elegí otra unidad."
          : code === "EACCES" || code === "EPERM" ? "No se pudo escribir en la carpeta. Revisá sus permisos."
          : error instanceof Error ? error.message : String(error);
      }
      await this.writeConfig(c);
      return this.statusOf(c);
    });
  }

  private async rotate(c: Config): Promise<void> {
    const names = await readdir(c.directory);
    const owned: Array<{ path: string; mtime: number }> = [];
    const prefix = `gastronomy-backup-${c.installationId}-`;
    for (const name of names) {
      if (!name.startsWith(prefix) || basename(name) !== name ||
          !/^\d{8}T\d{6}Z-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.sqlite$/.test(name.slice(prefix.length))) continue;
      const path = join(c.directory, name);
      try { const info = await lstat(path); if (info.isFile() && !info.isSymbolicLink()) owned.push({ path, mtime: info.mtimeMs }); } catch { /* concurrently removed */ }
    }
    // Removable drives can assign the same mtime to consecutive files.
    owned.sort((a, b) => a.path === c.lastFile ? -1 : b.path === c.lastFile ? 1 : b.mtime - a.mtime);
    for (const old of owned.slice(c.keep)) await rm(old.path, { force: true });
  }
}
