interface CopySource {
  source: string;
  databasePath: string;
  validate(path: string): void | Promise<void>;
}
interface StagedCopy {
  fileName: string;
  modifiedAt: Date;
  sizeBytes: number;
  stagedSource: string;
}
export function withStagedCopy<T>(
  operations: CopySource,
  review: (details: StagedCopy) => T | Promise<T>,
): Promise<T>;
export function restoreValidatedCopy(operations: CopySource & {
  backupTo(path: string): Promise<unknown>;
  validateRecovery?(path: string): void | Promise<void>;
  confirm(details: StagedCopy): Promise<boolean>;
  close(): void | Promise<void>;
  open(): void | Promise<void>;
}): Promise<{ restored: boolean; recoveryPath: string | null }>;
