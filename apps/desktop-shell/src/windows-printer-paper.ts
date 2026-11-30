import { execFile as nodeExecFile } from "node:child_process";
import type { ExecFileException, ExecFileOptions } from "node:child_process";
import path from "node:path";

const CACHE_TTL_MS = 10_000;
const FAILURE_CACHE_TTL_MS = 2_000;
const TIMEOUT_MS = 2_500;
const MAX_BUFFER = 256 * 1024;

type ExecFile = (
  file: string,
  args: readonly string[],
  options: ExecFileOptions,
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void,
) => unknown;

type RawPaper = {
  Name?: unknown;
  PaperName?: unknown;
  Width?: unknown;
  Height?: unknown;
  Kind?: unknown;
};
export type WindowsPrinterDefaults = {
  papers: ReadonlyMap<string, string>;
  defaultPrinter: string | null;
};

// Keep the script input-free: printer names are read by PowerShell itself, so
// a queue name can never become part of a command line or script expression.
const POWERSHELL_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Drawing
$result = foreach ($printerName in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) {
  try {
    $settings = New-Object System.Drawing.Printing.PrinterSettings
    $settings.PrinterName = [string]$printerName
    if (-not $settings.IsValid) { continue }
    $size = $settings.DefaultPageSettings.PaperSize
    if ($null -eq $size) { continue }
    [pscustomobject]@{
      Name = [string]$printerName
      PaperName = if ([string]$size.Kind -in @('A4', 'A5')) { [string]$size.Kind } else { [string]$size.PaperName }
      Width = [int]$size.Width
      Height = [int]$size.Height
      Kind = [int]$size.Kind
    }
  } catch {
    # A broken queue must not discard healthy queues.
    continue
  }
}
$defaultSettings = New-Object System.Drawing.Printing.PrinterSettings
$defaultPrinter = if ($defaultSettings.IsValid) { [string]$defaultSettings.PrinterName } else { $null }
[pscustomobject]@{ Papers = @($result); DefaultPrinter = $defaultPrinter } | ConvertTo-Json -Compress
`;

let execFile: ExecFile = nodeExecFile as unknown as ExecFile;
let platform: NodeJS.Platform = process.platform;
let cached: { value: WindowsPrinterDefaults; expiresAt: number } | undefined;
let pending: Promise<WindowsPrinterDefaults> | undefined;

function dimensionName(width: number, height: number): string | undefined {
  if (!(width > 0 && height > 0)) return undefined;
  // System.Drawing reports hundredths of an inch. Keep one decimal mm so
  // custom thermal sizes remain useful while avoiding fabricated paper names.
  const mm = (value: number) => Math.round(value * 0.254 * 10) / 10;
  return `${mm(width)}x${mm(height)}mm`;
}

function parsePapers(stdout: string): WindowsPrinterDefaults {
  let decoded: unknown;
  try {
    decoded = JSON.parse(stdout);
  } catch {
    return { papers: new Map(), defaultPrinter: null };
  }
  const envelope = decoded && typeof decoded === "object" && !Array.isArray(decoded) ? decoded as { Papers?: unknown; DefaultPrinter?: unknown } : {};
  const rows = Array.isArray(envelope.Papers) ? envelope.Papers : [];
  const result = new Map<string, string>();
  for (const row of rows as RawPaper[]) {
    const name = typeof row.Name === "string" ? row.Name : "";
    if (!name) continue;
    const paper = typeof row.PaperName === "string" ? row.PaperName.trim() : "";
    const kind = typeof row.Kind === "number" ? row.Kind : Number(row.Kind);
    const width = typeof row.Width === "number" ? row.Width : Number(row.Width);
    const height = typeof row.Height === "number" ? row.Height : Number(row.Height);
    const usableName = kind === 0
      ? dimensionName(width, height)
      : paper && !/^(custom|user defined|unknown)$/i.test(paper)
      ? paper
      : dimensionName(width, height);
    if (usableName) result.set(name, usableName);
  }
  const defaultPrinter = typeof envelope.DefaultPrinter === "string" && envelope.DefaultPrinter ? envelope.DefaultPrinter : null;
  return { papers: result, defaultPrinter };
}

function query(): Promise<WindowsPrinterDefaults> {
  return new Promise((resolve) => {
    execFile(
      path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", POWERSHELL_SCRIPT],
      { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, shell: false },
      (error, stdout) => resolve(error ? { papers: new Map(), defaultPrinter: null } : parsePapers(stdout)),
    );
  });
}

/** Reads active paper settings for every installed Windows printer queue. */
export function readWindowsPrinterDefaults(): Promise<WindowsPrinterDefaults> {
  if (platform !== "win32") return Promise.resolve({ papers: new Map(), defaultPrinter: null });
  const now = Date.now();
  if (cached && cached.expiresAt > now) return Promise.resolve(cached.value);
  if (pending) return pending;
  pending = query().then((value) => {
    cached = { value, expiresAt: Date.now() + (value.papers.size ? CACHE_TTL_MS : FAILURE_CACHE_TTL_MS) };
    return value;
  }).catch(() => {
    const value = { papers: new Map<string, string>(), defaultPrinter: null };
    cached = { value, expiresAt: Date.now() + FAILURE_CACHE_TTL_MS };
    return value;
  }).finally(() => { pending = undefined; });
  return pending;
}

// Test seams intentionally not part of the application API.
export function __setWindowsPrinterPaperTestHooks(hooks: { execFile?: ExecFile; platform?: NodeJS.Platform }): void {
  if (hooks.execFile) execFile = hooks.execFile;
  if (hooks.platform) platform = hooks.platform;
  cached = undefined;
  pending = undefined;
}
