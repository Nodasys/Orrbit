import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { app, type BrowserWindow, type IpcMain } from "electron";
import { NOW_PLAYING_CHANNELS } from "../ipc-channels.js";
import type {
  MachineSettings,
  MediaSessionSnapshot,
  NowPlayingState,
} from "../preload/bridge-types.js";
import { diagnosticLog } from "./diagnostics.js";
import { onMachineSettingsChanged } from "./machine-settings.js";
import { parseMediaSessions } from "./now-playing-core.js";

/**
 * Reads what Windows shows in its media controls (title, artist, player). Nothing
 * leaves this computer from here: the renderer decides, with the person's choices,
 * what to share. It only runs while sharing is switched on or the settings page is
 * open.
 *
 * The work is done by orrbit-helper (Rust, native/orrbit-helper), which Windows
 * notifies of every change. When it is missing or keeps failing, a PowerShell loop
 * that checks every second takes over; both write the same JSON lines.
 */
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$parentPid = __PARENT_PID__
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1') })[0]
  function Await($op, [Type]$type) { $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); if (-not $t.Wait(5000)) { return $null }; $t.Result }
  [void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch { exit 3 }
if ($null -eq $mgr) { exit 3 }
$procCache = @{}
$last = $null
$lastAt = [DateTime]::MinValue
while ($true) {
  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { exit 0 }
  $list = New-Object System.Collections.ArrayList
  try {
    foreach ($s in $mgr.GetSessions()) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      if ($null -eq $p) { continue }
      $i = $s.GetPlaybackInfo()
      $tl = $s.GetTimelineProperties()
      $app = [string]$s.SourceAppUserModelId
      $title = [string]$p.Title
      $proc = $procCache[$app]
      if (-not $proc -and $title.Length -ge 2) {
        $match = Get-Process | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Contains($title) } | Select-Object -First 1
        if ($match) { $proc = $match.ProcessName; $procCache[$app] = $proc }
      }
      $type = 0
      if ($null -ne $i.PlaybackType) { $type = [int]$i.PlaybackType.Value }
      $status = [int]$i.PlaybackStatus
      $end = [int64]$tl.EndTime.TotalMilliseconds
      $pos = [int64]$tl.Position.TotalMilliseconds
      $stamp = [int64]0
      try { $stamp = $tl.LastUpdatedTime.UtcTicks } catch { }
      # Players report where they were at LastUpdatedTime, which can be long ago.
      if ($status -eq 4 -and $stamp -gt 0) {
        $since = ([DateTime]::UtcNow.Ticks - $stamp) / 10000
        if ($since -ge 0 -and ($end -le 0 -or $pos + $since -le $end + 2000)) { $pos = [int64]($pos + $since) }
        if ($end -gt 0 -and $pos -gt $end) { $pos = $end }
      }
      [void]$list.Add([ordered]@{ app = $app; proc = [string]$proc; title = $title; artist = [string]$p.Artist; album = [string]$p.AlbumTitle; status = $status; type = $type; pos = $pos; end = $end; stamp = $stamp })
    }
  } catch { }
  # A seek, pause or play changes the timeline stamp: report it at once.
  $sig = ($list | ForEach-Object { "$($_.app)|$($_.title)|$($_.artist)|$($_.album)|$($_.status)|$($_.type)|$($_.end)|$($_.stamp)" }) -join "|"
  $now = Get-Date
  if ($sig -ne $last -or ($now - $lastAt).TotalSeconds -ge 30) {
    $last = $sig
    $lastAt = $now
    $out = @($list | ForEach-Object { $o = [ordered]@{}; foreach ($k in $_.Keys) { if ($k -ne 'stamp') { $o[$k] = $_[$k] } }; $o })
    [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 3 -InputObject $out))
    [Console]::Out.Flush()
  }
  Start-Sleep -Milliseconds 1000
}
`;

const RESTART_DELAYS_MS = [3_000, 10_000, 30_000, 120_000];
/** After this many failed starts in a row, use PowerShell instead of the helper. */
const NATIVE_FAILURES_BEFORE_FALLBACK = 2;

let child: ChildProcess | null = null;
let wanted = false;
let shareEnabled = false;
let previewRequests = 0;
let restartTimer: NodeJS.Timeout | null = null;
let failures = 0;
let nativeFailures = 0;
let stopSettings: (() => void) | null = null;
let getWindow: () => BrowserWindow | null = () => null;
let state: NowPlayingState = {
  supported: process.platform === "win32",
  running: false,
  sessions: [],
};

function publish(next: Partial<NowPlayingState>): void {
  state = { ...state, ...next };
  const win = getWindow();
  if (win && !win.isDestroyed()) win.webContents.send(NOW_PLAYING_CHANNELS.CHANGED, state);
}

function powershellPath(): string {
  return join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
}

function nativeHelperPath(): string | null {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, "bin", "orrbit-helper.exe")]
    : [
        join(app.getAppPath(), "resources", "bin", "orrbit-helper.exe"),
        join(
          app.getAppPath(),
          "..",
          "..",
          "native",
          "orrbit-helper",
          "target",
          "release",
          "orrbit-helper.exe",
        ),
      ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function spawnWatcher(): { proc: ChildProcess; native: boolean } {
  const helper = nativeFailures < NATIVE_FAILURES_BEFORE_FALLBACK ? nativeHelperPath() : null;
  if (helper) {
    // Our end of its stdin closing (even on a crash) tells it to stop.
    const proc = spawn(helper, ["media", "--exit-with-stdin"], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    return { proc, native: true };
  }
  const script = SCRIPT.replace("__PARENT_PID__", String(process.pid));
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const proc = spawn(
    powershellPath(),
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
  );
  return { proc, native: false };
}

function start(): void {
  if (child || !state.supported) return;
  let proc: ChildProcess;
  let native: boolean;
  try {
    ({ proc, native } = spawnWatcher());
  } catch (error) {
    diagnosticLog("warn", "now-playing-spawn-failed", { message: String(error) });
    publish({ supported: false, running: false, sessions: [] });
    return;
  }
  child = proc;
  publish({ running: true });

  const lines = createInterface({ input: proc.stdout! });
  lines.on("line", (line) => {
    const sessions: MediaSessionSnapshot[] | null = parseMediaSessions(line);
    if (sessions) {
      failures = 0;
      if (native) nativeFailures = 0;
      publish({ sessions });
    }
  });

  // Writing never happens, but a closed pipe must not raise an unhandled error.
  proc.stdin?.on("error", () => undefined);
  proc.once("error", (error) => {
    diagnosticLog("warn", "now-playing-error", { message: error.message, native });
    // It never started (e.g. the file is blocked): no "exit" will follow.
    if (proc.pid === undefined) proc.emit("exit", -1, null);
  });
  proc.once("exit", (code) => {
    lines.close();
    if (child === proc) child = null;
    publish({ running: false, sessions: [] });
    if (code === 3) {
      // This Windows has no media controls API: stop trying.
      diagnosticLog("info", "now-playing-unsupported");
      publish({ supported: false });
      return;
    }
    if (!wanted) return;
    if (native && code !== 0) nativeFailures += 1;
    const delay = RESTART_DELAYS_MS[Math.min(failures, RESTART_DELAYS_MS.length - 1)]!;
    failures += 1;
    diagnosticLog("warn", "now-playing-exited", { code, native, retryInMs: delay });
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (wanted) start();
    }, delay);
  });
}

function stop(): void {
  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = null;
  const proc = child;
  child = null;
  if (proc && proc.exitCode === null) proc.kill();
  publish({ running: false, sessions: [] });
}

function reconcile(): void {
  wanted = state.supported && (shareEnabled || previewRequests > 0);
  if (wanted) start();
  else stop();
}

export function registerNowPlaying(
  ipcMain: IpcMain,
  settings: MachineSettings,
  windowGetter: () => BrowserWindow | null,
): void {
  getWindow = windowGetter;
  shareEnabled = settings.listeningShareEnabled;
  ipcMain.handle(NOW_PLAYING_CHANNELS.GET, () => state);
  ipcMain.handle(NOW_PLAYING_CHANNELS.SET_PREVIEW, (_event, value: unknown) => {
    // The settings page watches while open so people can pick players before sharing.
    previewRequests = Math.max(0, previewRequests + (value === true ? 1 : -1));
    reconcile();
    return state;
  });
  stopSettings = onMachineSettingsChanged((next) => {
    shareEnabled = next.listeningShareEnabled;
    reconcile();
  });
  reconcile();
}

export function disposeNowPlaying(): void {
  stopSettings?.();
  stopSettings = null;
  wanted = false;
  stop();
}
