const fs = require("node:fs/promises");
const { basename, dirname, join, resolve } = require("node:path");
const { createValidatedBackup, publishCompleteFile } = require("./safe-backup.cjs");

async function cleanOwnedDirectory(directory, parent, prefix) {
  if (
    dirname(resolve(directory)) !== resolve(parent) ||
    !basename(directory).startsWith(prefix)
  )
    throw new Error("La carpeta temporal no pertenece a esta restauración.");
  try {
    await fs.rm(directory, { recursive: true, force: true });
  } catch (error) {
    console.warn("No se pudo limpiar el temporal de restauración.", error);
  }
}

// Both preview and restore inspect private bytes, never the operator's original.
// A restore always stages again: a previous successful preview is not authority.
async function withStagedCopy({ source, databasePath, validate }, review) {
  const parent = dirname(resolve(databasePath));
  const normalize = (path) =>
    process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
  if (
    [databasePath, `${databasePath}-wal`, `${databasePath}-shm`].some(
      (path) => normalize(path) === normalize(source),
    )
  )
    throw new Error("Elegí una copia guardada, no los datos que están en uso.");
  const stagingDirectory = await fs.mkdtemp(
    join(parent, ".gastronomy-restore-"),
  );
  const stagedSource = join(stagingDirectory, "selected.sqlite");
  try {
    const sourceStat = await fs.lstat(source);
    if (!sourceStat.isFile() || sourceStat.isSymbolicLink())
      throw new Error("Elegí un archivo de copia de seguridad, no un enlace ni una carpeta.");
    const wal = await fs.stat(`${source}-wal`).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (wal?.size)
      throw new Error("Hay datos pendientes junto al archivo. Creá una copia desde el POS de origen.");
    await fs.copyFile(source, stagedSource);
    const after = await fs.lstat(source);
    if (sourceStat.size !== after.size || sourceStat.mtimeMs !== after.mtimeMs || sourceStat.ino !== after.ino)
      throw new Error("El archivo cambió durante la lectura. Volvé a elegir la copia.");
    await validate(stagedSource);
    return await review({
      stagedSource,
      stagingDirectory,
      fileName: basename(source),
      modifiedAt: sourceStat.mtime,
      sizeBytes: sourceStat.size,
    });
  } finally {
    await cleanOwnedDirectory(stagingDirectory, parent, ".gastronomy-restore-");
  }
}

async function restoreValidatedCopy(operations) {
  return withStagedCopy(operations, async (staged) => {
    if (!(await operations.confirm(staged)))
      return { restored: false, recoveryPath: null };
    return replaceFromStagedCopy(operations, staged);
  });
}

async function replaceFromStagedCopy(
  { databasePath, backupTo, validate, validateRecovery = validate, close, open },
  { stagingDirectory, stagedSource },
) {
  const parent = dirname(resolve(databasePath));
  let recoveryDirectory;
  let recoveryPath;
  let recoveryReady = false;
  try {
    const recoveryParent = join(parent, "recovery");
    await fs.mkdir(recoveryParent, { recursive: true });
    recoveryDirectory = await fs.mkdtemp(
      join(recoveryParent, "before-restore-"),
    );
    recoveryPath = join(recoveryDirectory, "current.sqlite");
    await createValidatedBackup(recoveryPath, { backupTo, validate: validateRecovery });
    recoveryReady = true;
    // Do not close or replace the live database before its recovery copy is validated.
    await close();
    let replaced = false;
    try {
      // close() attempts a TRUNCATE checkpoint. If a second connection kept
      // it from completing, leave the original database AND its WAL together.
      const wal = await fs.stat(`${databasePath}-wal`).catch((error) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
      if (wal?.size) throw new Error("Todavía hay operaciones pendientes de guardar.");
      await fs.rm(`${databasePath}-wal`, { force: true });
      await fs.rm(`${databasePath}-shm`, { force: true });
      await publishCompleteFile(stagedSource, databasePath);
      replaced = true;
      await open();
    } catch (error) {
      try {
        if (replaced) {
          // Only the failed replacement's sidecars are disposable. Keep the
          // recovery snapshot even if publishing the rollback also fails.
          await close();
          const rollback = join(stagingDirectory, "rollback.sqlite");
          await fs.copyFile(recoveryPath, rollback);
          await fs.rm(`${databasePath}-wal`, { force: true });
          await fs.rm(`${databasePath}-shm`, { force: true });
          await publishCompleteFile(rollback, databasePath);
        }
        await open();
      } catch (rollbackError) {
        throw new Error(
          `No se pudieron recuperar los datos automáticamente. La copia previa está en ${recoveryPath}.`,
          { cause: rollbackError },
        );
      }
      throw new Error(
        `No se restauró la copia. Se recuperaron los datos anteriores. Copia previa: ${recoveryPath}.`,
        { cause: error },
      );
    }
    return { restored: true, recoveryPath };
  } finally {
    if (recoveryDirectory && !recoveryReady)
      await cleanOwnedDirectory(
        recoveryDirectory,
        join(parent, "recovery"),
        "before-restore-",
      );
  }
}

module.exports = { restoreValidatedCopy, withStagedCopy };
