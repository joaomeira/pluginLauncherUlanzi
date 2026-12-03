# Lista os programas instalados e escreve um JSON na saída:
#   [{ kind: 'app'|'steam', id, name, exe, args, store, steamId, installDir }]
# - app:   tudo que aparece no menu Iniciar (programas comuns e apps da Microsoft Store),
#          abre com  explorer.exe shell:AppsFolder\<id>
# - steam: jogos instalados, lidos dos arquivos da Steam, abre com steam://rungameid/<id>
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$items = New-Object System.Collections.Generic.List[object]

# ---- pastas conhecidas usadas nos IDs de programas comuns ({GUID}\caminho\app.exe)
$known = @{
  '{6D809377-6AF0-444B-8957-A3773F02200E}' = $env:ProgramW6432
  '{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}' = ${env:ProgramFiles(x86)}
  '{905E63B6-C1BF-494E-B29C-65B732D3D21A}' = $env:ProgramFiles
  '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}' = [Environment]::GetFolderPath('System')
  '{D65231B0-B2F1-4857-A4CE-A8E7C6EA7D27}' = [Environment]::GetFolderPath('SystemX86')
  '{F38BF404-1D43-42F2-9305-67DE0B28FC23}' = $env:WINDIR
  '{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}' = $env:LOCALAPPDATA
  '{3EB685DB-65F9-4CF6-A03A-E3EF65729F3D}' = $env:APPDATA
  '{62AB5D82-FDC1-4DC3-A9DD-070D1D495D97}' = $env:ProgramData
  '{5E6C858F-0E22-4760-9AFE-EA3317B67173}' = $env:USERPROFILE
}
function Resolve-AppPath([string]$id) {
  if ($id -match '^(\{[0-9A-Fa-f-]+\})\\(.+)$') {
    $base = $known[$matches[1].ToUpper()]
    if ($base) { return (Join-Path $base $matches[2]) }
    return $null
  }
  if ($id -match '^[A-Za-z]:\\') { return $id }
  return $null
}

# ---- apps da Store: família do pacote -> pasta + executável de cada Application Id
$pkgExe = @{}
foreach ($p in Get-AppxPackage) {
  if (-not $p.InstallLocation) { continue }
  $mf = Join-Path $p.InstallLocation 'AppxManifest.xml'
  if (-not (Test-Path $mf)) { continue }
  try {
    [xml]$x = Get-Content $mf -Raw
    foreach ($a in $x.Package.Applications.Application) {
      if ($a.Executable) { $pkgExe["$($p.PackageFamilyName)!$($a.Id)"] = Join-Path $p.InstallLocation $a.Executable }
    }
  } catch {}
}

# ---- atalhos do menu Iniciar: nome -> alvo (para achar o .exe de programas registrados só por AppID)
$lnk = @{}
$wsh = New-Object -ComObject WScript.Shell
foreach ($dir in @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs")) {
  foreach ($f in Get-ChildItem $dir -Filter *.lnk -Recurse) {
    try {
      $sc = $wsh.CreateShortcut($f.FullName)
      if ($sc.TargetPath -and $sc.TargetPath -match '(?i)\.exe$') {
        $k = $f.BaseName.ToLower()
        if (-not $lnk.ContainsKey($k)) { $lnk[$k] = @{ exe = $sc.TargetPath; args = $sc.Arguments } }
      }
    } catch {}
  }
}

# ---- menu Iniciar
$skip = '(?i)(uninstall|desinstal|unins\d*\.exe|readme|leia-me|help|ajuda|manual|documenta|release notes|license|licen[cç]a|website|site da web)'
$seen = @{}
foreach ($a in Get-StartApps) {
  $id = $a.AppID
  if (-not $id -or -not $a.Name) { continue }
  if ($id -match '^(?i)(https?|steam|mailto|ms-settings):') { continue }   # links, jogos Steam (vêm da lista própria)
  if ($id -match '(?i)\.(url|txt|pdf|html?|chm|rtf|md|ini|log)$') { continue }
  if ($a.Name -match $skip) { continue }
  $key = $a.Name.ToLower()
  if ($seen.ContainsKey($key)) { continue }
  $seen[$key] = 1

  $store = $id -match '![^\\]+$' -and $id -notmatch '\\'
  $exe = if ($store) { $pkgExe[$id] } else { Resolve-AppPath $id }
  $lnkArgs = ''
  if (-not $exe -and -not $store -and $lnk.ContainsKey($key)) { $exe = $lnk[$key].exe; $lnkArgs = $lnk[$key].args }
  $items.Add([ordered]@{ kind = 'app'; id = $id; name = $a.Name; exe = $exe; args = $lnkArgs; store = [bool]$store })
}

# ---- Steam
$steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam').SteamPath
if ($steam) {
  $steam = $steam -replace '/', '\'
  $libs = @($steam)
  $vdf = Join-Path $steam 'steamapps\libraryfolders.vdf'
  if (Test-Path $vdf) {
    foreach ($m in [regex]::Matches((Get-Content $vdf -Raw), '"path"\s+"([^"]+)"')) { $libs += ($m.Groups[1].Value -replace '\\\\', '\') }
  }
  $tools = '(?i)(redistributable|steamworks|proton|steam linux runtime|steamvr|dedicated server|sdk$|benchmark)'
  $done = @{}
  foreach ($lib in $libs) {
    $lk = $lib.TrimEnd('').ToLower()
    if ($done.ContainsKey($lk)) { continue }
    $done[$lk] = 1
    foreach ($f in Get-ChildItem (Join-Path $lib 'steamapps') -Filter 'appmanifest_*.acf') {
      $t = Get-Content $f.FullName -Raw
      $sid = [regex]::Match($t, '"appid"\s+"(\d+)"').Groups[1].Value
      $name = [regex]::Match($t, '"name"\s+"([^"]+)"').Groups[1].Value
      $dir = [regex]::Match($t, '"installdir"\s+"([^"]+)"').Groups[1].Value
      if (-not $sid -or -not $name -or $name -match $tools) { continue }
      $items.Add([ordered]@{ kind = 'steam'; id = "steam:$sid"; name = $name; steamId = $sid; installDir = (Join-Path $lib "steamapps\common\$dir") })
    }
  }
}

$sorted = $items | Sort-Object { $_.name }
[Console]::Out.Write((ConvertTo-Json -InputObject @($sorted) -Compress -Depth 3))
