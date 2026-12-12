import {
  lstat,
  mkdir,
  readFile,
  readdir,
  rmdir,
  statfs,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import type { MessageBoxOptions } from "electron";
import { createValidatedBackup } from "./safe-backup.cjs";

// This is a single local slot. It does not participate in daily/shift retention.
export const updateSpaceReserve = 512n * 1024n * 1024n;
const noSpace =
  "No se pudo guardar la copia previa. Liberá espacio en el disco y volvé a intentar. Podés seguir usando el programa.";
const cannotSave =
  "No se pudo guardar la copia previa. Revisá el espacio y los permisos de la carpeta del programa. Podés seguir usando el programa y volver a intentar.";

async function freeBytes(directory: string) {
  const { bavail, bsize } = await statfs(directory, { bigint: true });
  return bavail * bsize;
}

async function info(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function regular(path: string) {
  const file = await info(path);
  if (file && (!file.isFile() || file.isSymbolicLink()))
    throw new Error("Invalid recovery file");
  return file;
}

// A hard stop can interrupt createValidatedBackup before its finally block.
// Only reclaim its own staging files, never recursively remove user folders.
async function discardInterruptedCopies(directory: string) {
  for (const name of await readdir(directory)) {
    if (!/^\.gastronomy-backup-[A-Za-z0-9]{6}$/.test(name)) continue;
    const folder = join(directory, name);
    const entry = await lstat(folder);
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const files = await readdir(folder);
    if (files.some((f) => !/^backup\.sqlite(?:-wal|-shm|-journal)?$/.test(f)))
      continue;
    for (const file of files) {
      const path = join(folder, file);
      if (await regular(path)) await unlink(path);
    }
    await rmdir(folder);
  }
}

export type UpdateSnapshot = {
  databaseBytes: bigint;
  backupTo: (path: string) => Promise<unknown>;
  validate: (path: string) => void | Promise<void>;
};

export class WindowsUpdateRecovery {
  private readonly directory: string;
  private readonly file: string;
  private readonly marker: string;
  private readonly space: typeof freeBytes;
  private pending = false;
  private notApplied = false;
  private savedAt?: string;

  constructor(profile: string, space = freeBytes) {
    this.directory = join(profile, "update-recovery");
    this.file = join(this.directory, "antes-de-actualizar.sqlite");
    this.marker = join(this.directory, "pending.json");
    this.space = space;
  }

  private async availableDirectory() {
    const dir = await info(this.directory);
    if (dir && (!dir.isDirectory() || dir.isSymbolicLink()))
      throw new Error("Invalid recovery folder");
    return !!dir;
  }

  // No writes, integrity scans or database copies on a normal launch.
  async initialize(currentVersion: string) {
    try {
      if (!(await this.availableDirectory())) return;
      const backup = await regular(this.file);
      if (backup?.size) this.savedAt = backup.mtime.toISOString();
      const pending = await regular(this.marker);
      if (!pending || pending.size > 512) return;
      const item = JSON.parse(await readFile(this.marker, "utf8"));
      if (typeof item?.from !== "string" || typeof item?.to !== "string")
        return;
      this.pending = true;
      this.notApplied =
        currentVersion === item.from && currentVersion !== item.to;
    } catch {
      /* Recovery metadata must never stop normal trading. */
    }
  }

  get status() {
    return {
      ...(this.savedAt ? { preUpdateBackupAt: this.savedAt } : {}),
      ...(this.notApplied ? { previousUpdateIncomplete: true } : {}),
    };
  }
  get awaitingStartup() {
    return this.pending;
  }

  // Runs before sign-in. Never select files, grant access, restore or
  // relaunch automatically from a failed startup.
  async guideFailedStart(
    show: (options: MessageBoxOptions) => Promise<{ response: number }>,
  ) {
    if (!this.pending) return false;
    const choice = await show({
      type: "warning",
      title: "Recuperar el inicio",
      message: "No pudimos abrir el programa después de actualizar.",
      detail:
        "Volvé a intentar. Si el problema continúa, no desinstales el programa ni borres la carpeta de datos. No se restauró ninguna copia automáticamente.",
      buttons: ["Volver a intentar", "Cómo recuperar los datos", "Cerrar"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (choice.response === 1)
      await show({
        type: "info",
        title: "Recuperar los datos",
        message: "Primero recuperá el acceso al programa con soporte.",
        detail: this.savedAt
          ? "Cuando puedas ingresar, revisá el historial de caja. Solo si faltan datos, entrá en Configuración → Copias de seguridad → Usar copia previa a la actualización. Necesitás caja cerrada y PIN de administrador. Restaurar reemplaza los datos actuales."
          : "No encontramos la copia previa. Conservá la carpeta de datos y tus copias disponibles para que soporte pueda ayudarte.",
        buttons: ["Cerrar"],
      });
    return choice.response === 0;
  }

  async clearPending() {
    if (!this.pending) return;
    this.pending = false;
    try {
      if ((await this.availableDirectory()) && (await regular(this.marker)))
        await unlink(this.marker);
    } catch {
      /* A stale notice is preferable to blocking startup or shutdown. */
    }
  }

  async restoreSource() {
    try {
      if ((await this.availableDirectory()) && (await regular(this.file))?.size)
        return this.file;
    } catch {
      /* Do not disclose local paths or follow links. */
    }
    throw new Error(
      "La copia previa a la actualización no está disponible. Elegí otra copia guardada.",
    );
  }

  async prepare(from: string, to: string, source: UpdateSnapshot) {
    try {
      if (!(await this.availableDirectory())) await mkdir(this.directory);
      if (!(await this.availableDirectory()))
        throw Error("Missing recovery folder");
      await regular(this.file);
      await regular(this.marker);
      await discardInterruptedCopies(this.directory);
      // Never reuse a database's sidecars from an externally opened snapshot.
      for (const suffix of ["-wal", "-shm", "-journal"]) {
        if (await info(this.file + suffix)) throw Error("Snapshot in use");
      }
      const checkSpace = async (needed: bigint) => {
        if ((await this.space(this.directory)) < needed + updateSpaceReserve)
          throw Object.assign(Error("Insufficient disk space"), {
            code: "ENOSPC",
          });
      };
      if (source.databaseBytes <= 0n) throw Error("Unknown database size");
      await checkSpace(source.databaseBytes);
      await createValidatedBackup(this.file, {
        backupTo: source.backupTo,
        validate: async (path) => {
          await source.validate(path);
          await checkSpace(0n);
        },
      });
      this.savedAt = (await lstat(this.file)).mtime.toISOString();
      this.notApplied = false;
      if (await regular(this.marker)) await unlink(this.marker);
      await writeFile(this.marker, JSON.stringify({ from, to }), {
        flag: "wx",
        mode: 0o600,
      });
      this.pending = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      throw new Error(
        code === "ENOSPC" || code === "SQLITE_FULL" ? noSpace : cannotSave,
      );
    }
  }
}
