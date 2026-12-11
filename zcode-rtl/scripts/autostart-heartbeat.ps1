# Starts the RTL heartbeat at every logon, so the RTL layer is already on
# when ZCode opens instead of waiting for the first message of a session.
#   autostart-heartbeat.ps1        -> install the logon entry
#   autostart-heartbeat.ps1 -Off   -> remove it
#
# Why: a daemon spawned from inside ZCode (the SessionStart hook) inherits the
# app's kill-on-close job object and dies with it. The logon entry is launched
# by the shell, outside that job, so this daemon survives app restarts.
#
# Installs two files:
#   <Startup>\ZCode RTL heartbeat.lnk          wscript //B <launcher>
#   %USERPROFILE%\.zcode\rtl-heartbeat-autostart.vbs
# The launcher picks the highest cached plugin version itself, so it keeps
# working after a plugin update, and removes both files once the plugin cache
# is gone.
param([switch]$Off)

$ErrorActionPreference = "Stop"
$name = "ZCode RTL heartbeat"
$lnk = Join-Path ([Environment]::GetFolderPath("Startup")) "$name.lnk"
$launcher = Join-Path $env:USERPROFILE ".zcode\rtl-heartbeat-autostart.vbs"

if ($Off) {
  foreach ($f in $lnk, $launcher) {
    if (Test-Path $f) { Remove-Item $f; Write-Host "removed $f" } else { Write-Host "absent  $f" }
  }
  exit 0
}

$vbs = @'
' Logon launcher for the ZCode RTL heartbeat, written by autostart-heartbeat.ps1.
Option Explicit
Dim sh, fso, base, folder, best, bestV, lnk
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = sh.ExpandEnvironmentStrings("%USERPROFILE%") & "\.zcode\cli\plugins\cache\zcode-rtl-plugin\zcode-rtl"
If Not fso.FolderExists(base) Then
  ' The plugin is gone: take the shortcut along and remove this file.
  lnk = sh.SpecialFolders("Startup") & "\ZCode RTL heartbeat.lnk"
  If fso.FileExists(lnk) Then fso.DeleteFile lnk, True
  fso.DeleteFile WScript.ScriptFullName, True
  WScript.Quit 0
End If
best = ""
bestV = -1
For Each folder In fso.GetFolder(base).SubFolders
  If fso.FileExists(folder.Path & "\scripts\heartbeat-bg.vbs") Then
    If VersionValue(folder.Name) > bestV Then
      bestV = VersionValue(folder.Name)
      best = folder.Path
    End If
  End If
Next
If best = "" Then WScript.Quit 0
sh.Run "wscript.exe //B """ & best & "\scripts\heartbeat-bg.vbs""", 0, False

Function VersionValue(name)
  Dim p, re
  VersionValue = -1
  Set re = New RegExp
  re.Pattern = "^\d+\.\d+\.\d+$"
  If Not re.Test(name) Then Exit Function
  p = Split(name, ".")
  VersionValue = CLng(p(0)) * 1000000 + CLng(p(1)) * 1000 + CLng(p(2))
End Function
'@

New-Item -ItemType Directory -Force (Split-Path $launcher) | Out-Null
Set-Content -Path $launcher -Value $vbs -Encoding ASCII
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = Join-Path $env:SystemRoot "System32\wscript.exe"
$s.Arguments = '//B "' + $launcher + '"'
$s.WorkingDirectory = $env:USERPROFILE
$s.Description = "Starts the ZCode RTL heartbeat at logon (zcode-rtl plugin)"
$s.Save()
Write-Host "installed $lnk"
Write-Host "installed $launcher"
Write-Host "The heartbeat starts at the next logon."
