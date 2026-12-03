# Fica rodando e escreve, uma linha por mudança, a lista de processos abertos com o caminho
# do executável: [["nome.exe","C:\caminho\nome.exe"], ...] (caminho "" quando o Windows não deixa ler).
# Encerra sozinho quando o plugin (-ParentPid) fecha.
param([int]$ParentPid = 0, [int]$IntervalMs = 2000)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)

if (-not ('LauncherProcs' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class LauncherProcs {
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  public static string PathOf(int pid) {
    IntPtr h = OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid);
    if (h == IntPtr.Zero) return "";
    try {
      var sb = new StringBuilder(1024); int size = sb.Capacity;
      return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : "";
    } finally { CloseHandle(h); }
  }

  static string J(string s) { return s.Replace("\\", "\\\\").Replace("\"", "\\\""); }

  public static string Snapshot() {
    var parts = new System.Collections.Generic.List<string>();
    foreach (var p in Process.GetProcesses()) {
      try {
        if (p.Id == 0 || p.Id == 4) continue;
        parts.Add("[\"" + J(p.ProcessName + ".exe") + "\",\"" + J(PathOf(p.Id)) + "\"]");
      } catch { } finally { p.Dispose(); }
    }
    parts.Sort(StringComparer.Ordinal);
    return "[" + string.Join(",", parts) + "]";
  }
}
'@
}

$last = ''
while ($true) {
  if ($ParentPid -and -not (Get-Process -Id $ParentPid)) { exit }
  $s = [LauncherProcs]::Snapshot()
  if ($s -ne $last) { [Console]::Out.WriteLine($s); [Console]::Out.Flush(); $last = $s }
  Start-Sleep -Milliseconds $IntervalMs
}
