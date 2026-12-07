/**
 * Reads the battery through Windows PowerShell and turns the numbers into rows to show.
 * Nothing here depends on Raycast, so it can be tested with plain Node.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

/** Battery values as Windows reports them. */
export type Reading = {
  /** Energy left, in mWh. */
  remaining: number;
  /** Energy held when fully charged, in mWh. */
  full: number;
  /** Energy the battery was designed to hold, in mWh. */
  design: number | null;
  cycles: number | null;
  /** In mW. */
  chargeRate: number;
  /** In mW. */
  dischargeRate: number;
  charging: boolean;
  pluggedIn: boolean;
  /** Estimated time left, in seconds. */
  runtime: number | null;
};

export type RowId = "time" | "level" | "power" | "condition" | "charge" | "cycles" | "health" | "source";

/** One line of the list. */
export type Row = { id: RowId; title: string; value: string };

/** Windows reports a huge number when it has no estimate, so anything longer than a week is ignored. */
const MAX_RUNTIME_SECONDS = 7 * 24 * 60 * 60;

const execFileAsync = promisify(execFile);

/**
 * PowerShell script that prints the battery values as one line of JSON.
 *
 * @param design The design capacity if already known, or 0 to read it.
 */
function buildScript(design: number): string {
  return `
$ErrorActionPreference = 'SilentlyContinue'

# [wmisearcher] is much faster than Get-CimInstance.
function Get-BatteryClass($name) {
  @([wmisearcher]::new('root\\wmi', 'SELECT * FROM ' + $name).Get())[0]
}

$status = Get-BatteryClass 'BatteryStatus'
$fullCharge = Get-BatteryClass 'BatteryFullChargedCapacity'
$cycleCount = Get-BatteryClass 'BatteryCycleCount'
$runtime = Get-BatteryClass 'BatteryRuntime'

# Only the battery report has the design capacity. Making one is slow and the value
# never changes, so this is skipped when the caller already knows it.
$design = ${design}
if (-not $design) {
  $report = [Environment]::GetFolderPath('LocalApplicationData') + '\\Temp\\battery-health-' + [guid]::NewGuid() + '.xml'
  $null = & ([Environment]::SystemDirectory + '\\powercfg.exe') /batteryreport /xml /output $report
  $xml = [xml][IO.File]::ReadAllText($report)
  $design = [int]@($xml.BatteryReport.Batteries.Battery)[0].DesignCapacity
  [IO.File]::Delete($report)
}

$values = [ordered]@{
  remaining = $status.RemainingCapacity
  full = $fullCharge.FullChargedCapacity
  design = $design
  cycles = $cycleCount.CycleCount
  chargeRate = $status.ChargeRate
  dischargeRate = $status.DischargeRate
  charging = $status.Charging
  pluggedIn = $status.PowerOnline
  runtime = $runtime.EstimatedRuntime
}

# The JSON is built by hand because loading ConvertTo-Json takes about 180 ms.
$pairs = foreach ($key in $values.Keys) {
  $value = $values[$key]
  $json = if ($null -eq $value) { 'null' } else { ([string]$value).ToLower() }
  '"' + $key + '":' + $json
}
'{' + ($pairs -join ',') + '}'
`;
}

/**
 * Reads the current battery values.
 *
 * @param knownDesign Design capacity from an earlier reading. Passing it makes the read faster.
 */
export async function readBattery(knownDesign?: number | null): Promise<Reading> {
  // Raycast does not pass the usual Windows variables to extensions. SystemRoot is needed
  // to find and start PowerShell. Without PATHEXT, PowerShell does not wait for powercfg
  // to finish before reading its report.
  const windows = process.env.SystemRoot || process.env.windir || "C:\\Windows";
  const env = { PATHEXT: ".COM;.EXE", ...process.env, SystemRoot: windows };

  // Only a whole number is ever placed into the script.
  const design = Number.isInteger(knownDesign) ? Number(knownDesign) : 0;

  const { stdout } = await execFileAsync(
    `${windows}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    ["-NoProfile", "-NonInteractive", "-Command", buildScript(design)],
    { env, timeout: 10_000, windowsHide: true },
  );

  return parseReading(stdout);
}

/** Parses the script output. Throws if the computer has no battery. */
export function parseReading(json: string): Reading {
  const reading = json.trim() ? (JSON.parse(json) as Reading) : null;

  if (!reading || !reading.full || reading.remaining === null) {
    throw new Error("No battery found");
  }

  return reading;
}

function formatWatts(milliwatts: number): string {
  return milliwatts > 0 ? `${(milliwatts / 1000).toFixed(1)} W` : "—";
}

function formatWattHours(milliwattHours: number): string {
  return (milliwattHours / 1000).toFixed(1);
}

/** Formats seconds as "6h 41m", or "33m" when under an hour. */
function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

/** Time until full while charging, otherwise time until empty. */
function getTimeRow({ charging, pluggedIn, chargeRate, full, remaining, runtime }: Reading): Row {
  if (charging) {
    const secondsToFull = (Math.max(full - remaining, 0) / chargeRate) * 3600;
    const value = chargeRate > 0 ? formatDuration(secondsToFull) : "Calculating…";

    return { id: "time", title: "Time to Full", value };
  }

  const title = "Time Remaining";

  if (pluggedIn) {
    return { id: "time", title, value: "—" };
  }

  const hasEstimate = runtime !== null && runtime > 0 && runtime < MAX_RUNTIME_SECONDS;

  return { id: "time", title, value: hasEstimate ? formatDuration(runtime) : "Calculating…" };
}

/** Rates the battery by how much of its design capacity it can still hold. */
function getCondition(healthPercent: number | null): string {
  if (healthPercent === null) return "Unknown";
  if (healthPercent >= 80) return "Good";
  if (healthPercent >= 60) return "Fair";
  return "Poor";
}

function getPowerSource({ pluggedIn, charging }: Reading): string {
  if (!pluggedIn) return "Battery";
  return charging ? "AC adapter (charging)" : "AC adapter (not charging)";
}

/** Turns a reading into the rows of the list, in display order. */
export function buildRows(reading: Reading): Row[] {
  const { remaining, full, design, cycles, charging, chargeRate, dischargeRate } = reading;

  const level = Math.min(Math.floor((remaining * 100) / full), 100);
  // Not capped at 100: a new battery often holds more than its design capacity.
  const health = design ? Math.floor((full * 100) / design) : null;

  return [
    getTimeRow(reading),
    { id: "level", title: "Charge Level", value: `${level}%` },
    {
      id: "power",
      title: charging ? "Charging Power" : "Power Draw",
      value: formatWatts(charging ? chargeRate : dischargeRate),
    },
    { id: "condition", title: "Condition", value: getCondition(health) },
    { id: "charge", title: "Charge", value: `${formatWattHours(remaining)} / ${formatWattHours(full)} Wh` },
    // Many laptops report 0 when they do not track cycles.
    { id: "cycles", title: "Cycle Count", value: cycles ? String(cycles) : "Unknown" },
    { id: "health", title: "Maximum Capacity", value: health === null ? "Unknown" : `${health}%` },
    { id: "source", title: "Power Source", value: getPowerSource(reading) },
  ];
}
