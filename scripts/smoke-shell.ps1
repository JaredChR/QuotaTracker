# Checks the tray, the windows and the single instance of a release build, and measures memory.
# Usage: pwsh scripts/smoke-shell.ps1 <path to argos-desktop.exe>
# It takes a little over a minute, because a hidden popover lives for 60 seconds.
# Do not use other windows meanwhile: the popover hides when it loses the focus.
param([Parameter(Mandatory)][string]$Exe)
$ErrorActionPreference = 'Stop'
# A copy with another name and identifier can run next to the installed app.
if (Get-Process ([IO.Path]::GetFileNameWithoutExtension($Exe)) -ErrorAction SilentlyContinue) { throw 'Quit Argos first: only one instance can run.' }
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr p);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static List<string> Of(int pid) {
    var found = new List<string>();
    EnumWindows((h, p) => { uint o; GetWindowThreadProcessId(h, out o); if (o == pid) {
      var c = new StringBuilder(256); var t = new StringBuilder(256); GetClassName(h, c, 256); GetWindowText(h, t, 256);
      found.Add(h + "|" + c + "|" + t + "|" + IsWindowVisible(h)); } return true; }, IntPtr.Zero);
    return found;
  }
}
'@
$data = Join-Path ([IO.Path]::GetTempPath()) ("argos-shell-" + [guid]::NewGuid())
$env:ARGOS_DATA_DIR = $data
$env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $data 'webview'
$results = [ordered]@{}
$app = Start-Process $Exe '--tray' -PassThru
function Webviews { @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id) AND Name='msedgewebview2.exe'").Count }
function Shown { @([Win]::Of($app.Id) | Where-Object { $_ -match '\|Argos\|True$' }) }
function Wait-Until([scriptblock]$Condition, [int]$Seconds = 15) {
  $end = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $end) { if (& $Condition) { return $true }; Start-Sleep -Milliseconds 100 }
  return $false
}
# 6002 is the private message of the `tray-icon` crate; 0x0202 is a left click that ends.
function Send-TrayClick {
  $tray = [Win]::Of($app.Id) | Where-Object { $_ -match '\|tray_icon_app\|' } | Select-Object -First 1
  [void][Win]::PostMessage([IntPtr][long]($tray -split '\|')[0], 6002, [IntPtr]::Zero, [IntPtr]0x0202)
}
try {
  $results['tray icon exists'] = Wait-Until { [Win]::Of($app.Id) -match '\|tray_icon_app\|' }
  $results['cold start to tray, seconds'] = [math]::Round(((Get-Date) - $app.StartTime).TotalSeconds, 2)
  Start-Sleep 5
  $results['no webview while only the tray runs'] = (Webviews) -eq 0 -and (Shown).Count -eq 0
  $app.Refresh()
  $results['tray only, working set MB'] = [math]::Round($app.WorkingSet64 / 1MB, 1)
  $results['tray only, private MB'] = [math]::Round($app.PrivateMemorySize64 / 1MB, 1)

  Send-TrayClick
  $results['a click opens the popover'] = Wait-Until { (Shown).Count -eq 1 }
  Start-Sleep 1
  Send-TrayClick
  $results['a second click hides it'] = Wait-Until { (Shown).Count -eq 0 } 5

  $second = Start-Process $Exe -PassThru
  $results['a second start ends'] = $second.WaitForExit(10000)
  $results['and shows the main window'] = Wait-Until { (Shown).Count -eq 1 }
  Start-Sleep 4
  # Windows uses the ids of ended processes again, so an older process is not a child, whatever its parent id says.
  $tree = @($app.Id); $all = Get-CimInstance Win32_Process | Where-Object CreationDate -ge $app.StartTime
  for ($i = 0; $i -lt $tree.Count; $i++) { $tree += @($all | Where-Object ParentProcessId -eq $tree[$i] | ForEach-Object { [int]$_.ProcessId }) }
  $private = (Get-Process -Id $tree -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum
  $results['main window open after the popover, private MB of the process tree'] = [math]::Round($private / 1MB, 1)

  $window = @(Shown)[0]
  [void][Win]::PostMessage([IntPtr][long]($window -split '\|')[0], 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
  $results['closing it removes the window'] = Wait-Until { (Shown).Count -eq 0 } 5
  $results['a minute later no webview is left'] = Wait-Until { (Webviews) -eq 0 } 70
  $results['and the app stays in the tray'] = -not $app.HasExited
  Start-Sleep 2; $app.Refresh(); $before = $app.TotalProcessorTime; Start-Sleep 8; $app.Refresh()
  $results['idle CPU, percent of one core'] = [math]::Round(($app.TotalProcessorTime - $before).TotalSeconds / 8 * 100, 3)
}
finally { if (-not $app.HasExited) { Stop-Process -Id $app.Id } }
$results | Format-Table -HideTableHeaders -AutoSize -Wrap
if ($results.Values | Where-Object { $_ -is [bool] -and -not $_ }) { exit 1 }
