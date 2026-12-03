# Age sobre as janelas de um programa já aberto e escreve o resultado na saída.
#   -Action focus : traz a janela para a frente (restaura se estiver minimizada) -> "ok" | "none"
#   -Action close : pede para fechar, como clicar no X                          -> "ok <n>" | "none"
#   -Action kill  : encerra o processo à força                                  -> "ok <n>" | "none"
# O programa é achado pelo nome do processo (-Exe notepad.exe) ou pela pasta (-Dir, jogos da Steam).
param(
  [Parameter(Mandatory = $true)][ValidateSet('focus', 'close', 'kill')][string]$Action,
  [string]$Exe = '',
  [string]$Dir = ''
)
$ErrorActionPreference = 'SilentlyContinue'

if (-not ('LauncherWin' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LauncherWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static void Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
    // O Windows só deixa trocar a janela da frente depois de uma tecla; um Alt solto libera
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
  }
}
'@
}

$procs = @()
if ($Exe) { $procs = @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($Exe))) }
elseif ($Dir) {
  $d = $Dir.TrimEnd('\') + '\'
  $procs = @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) })
}
if (-not $procs) { 'none'; exit }

switch ($Action) {
  'focus' {
    $w = $procs | Where-Object { $_.MainWindowHandle -ne 0 } | Sort-Object StartTime -Descending | Select-Object -First 1
    if (-not $w) { 'none'; exit }
    [LauncherWin]::Focus($w.MainWindowHandle)
    'ok'
  }
  'close' {
    $n = 0
    foreach ($p in $procs) { if ($p.MainWindowHandle -ne 0 -and $p.CloseMainWindow()) { $n++ } }
    if ($n) { "ok $n" } else { 'none' }
  }
  'kill' {
    $procs | Stop-Process -Force
    "ok $($procs.Count)"
  }
}
