# Age sobre as janelas de um programa já aberto e escreve o resultado na saída.
#   -Action focus : traz a janela para a frente (restaura se estiver minimizada) -> "ok" | "none"
#   -Action close : pede para fechar, como clicar no X                          -> "ok <n>" | "none"
#   -Action kill  : encerra o processo à força                                  -> "ok <n>" | "none"
# O programa é achado pelo nome do processo (-Exe) e/ou pela pasta onde ele está (-Dir).
# Com os dois, só conta o processo com esse nome DENTRO da pasta: dois programas diferentes
# com o mesmo nome de executável não se confundem.
# Apps da Store mudam a versão no nome da pasta (WindowsApps\Pacote_1.2.3_x64__id): a versão é ignorada.
param(
  [Parameter(Mandatory = $true)][ValidateSet('focus', 'close', 'kill')][string]$Action,
  [string]$Exe = '',
  [string]$Dir = '',
  [switch]$AllowNoPath   # processo sem caminho legível (ex.: rodando como administrador) também conta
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

function Norm([string]$p) {
  if (-not $p) { return '' }
  return ($p -replace '(?i)\\windowsapps\\([^\\_]+)_[^\\]*?__([^\\]+)', '\windowsapps\$1__$2').ToLower()
}
$d = if ($Dir) { (Norm $Dir).TrimEnd('\') + '\' } else { '' }
$all = if ($Exe) { @(Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($Exe))) } else { @(Get-Process) }
$procs = @($all | Where-Object {
  if (-not $d) { return $true }
  $pp = Norm $_.Path
  if (-not $pp) { return ($AllowNoPath -and $Exe) }
  return $pp.StartsWith($d)
})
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
