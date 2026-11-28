# Cash-Collect-Proto: Import Sim Results
#
# Loads a tab-delimited simulation report (default reports\sim-latest.txt) into
# the math workbook's "Sim Results" tab, by driving Excel from outside (no
# workbook macros needed). If the workbook is open in Excel, the tab is filled
# in there and you save it yourself; otherwise the workbook is opened hidden,
# updated and saved. Run it through "Import Sim Results.bat".

param([string]$Report)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$sheetName = 'Sim Results'

function Say($msg)  { Write-Host "  $msg" }
function Fail($msg) { Write-Host ""; Write-Host "  $msg" -ForegroundColor Red; exit 1 }

if (-not $Report) { $Report = Join-Path $root 'reports\sim-latest.txt' }
if (-not (Test-Path $Report)) { Fail "No simulation results found ($Report). Run ""Run Simulation.bat"" first." }
$Report = (Resolve-Path $Report).Path

$xlsm = Join-Path $root 'math\CashCollect.xlsm'
$xlsx = Join-Path $root 'math\CashCollect.xlsx'
if (Test-Path $xlsm) { $wbPath = $xlsm } elseif (Test-Path $xlsx) { $wbPath = $xlsx } else { Fail "Can't find math\CashCollect.xlsm or math\CashCollect.xlsx" }

# Read the report (UTF-8; the byte-order mark is dropped) into a grid of cells.
$lines = [System.IO.File]::ReadAllLines($Report, [System.Text.Encoding]::UTF8) | Where-Object { $_ -ne '' }
if ($lines.Count -eq 0) { Fail "The report is empty: $Report" }
$rows = @($lines | ForEach-Object { , ($_ -split "`t") })
$n = $rows.Count
$cols = ($rows | ForEach-Object { $_.Count } | Measure-Object -Maximum).Maximum
$data = New-Object 'object[,]' $n, $cols
for ($r = 0; $r -lt $n; $r++) {
  for ($c = 0; $c -lt $rows[$r].Count; $c++) {
    $v = $rows[$r][$c]
    # Plain numbers (counts, seeds) become numbers; everything else stays text exactly as written.
    if ($v -match '^-?\d+(\.\d+)?$' -and $v.Length -le 15) {
      $data[$r, $c] = [double]::Parse($v, [System.Globalization.CultureInfo]::InvariantCulture)
    } elseif ($v -ne '') {
      $data[$r, $c] = "'" + $v
    }
  }
}

function Fill($wb) {
  $ws = $null
  foreach ($s in $wb.Worksheets) { if ($s.Name -eq $sheetName) { $ws = $s } }
  if (-not $ws) {
    $ws = $wb.Worksheets.Add([Type]::Missing, $wb.Worksheets.Item($wb.Worksheets.Count))
    $ws.Name = $sheetName
  }
  $ws.Cells.Clear() | Out-Null
  $ws.Range('A1').Value2 = "Imported $(Get-Date -Format 'yyyy-MM-dd HH:mm') from $Report"
  $ws.Range('A1').Font.Italic = $true
  $ws.Range('A3').Resize($n, $cols).Value2 = $data
  $ws.Range('A3').Resize(1, $cols).Font.Bold = $true
  $ws.Range('A3').Resize($n, $cols).Columns.AutoFit() | Out-Null
  $ws.Columns.Item(1).ColumnWidth = 20
  return $ws
}

# Use the workbook if it is already open in Excel.
$excel = $null
try { $excel = [System.Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application') } catch { }
$openWb = $null
if ($excel) {
  foreach ($wb in $excel.Workbooks) { if ($wb.FullName -ieq $wbPath) { $openWb = $wb } }
}

try {
  if ($openWb) {
    $ws = Fill $openWb
    $ws.Activate()
    Write-Host ""
    Write-Host "  Imported $n rows into the '$sheetName' tab of the open workbook." -ForegroundColor Green
    Say "Save the workbook in Excel to keep them."
  } else {
    Say "Opening $(Split-Path $wbPath -Leaf) in Excel (hidden)..."
    $app = New-Object -ComObject Excel.Application
    $app.Visible = $false
    $app.DisplayAlerts = $false
    try {
      $wb = $app.Workbooks.Open($wbPath)
      if ($wb.ReadOnly) { throw "The workbook is open somewhere else (read-only here). Close it, or open it in Excel and run this again." }
      Fill $wb | Out-Null
      $wb.Save()
      $wb.Close($false) | Out-Null
    } finally {
      $app.Quit()
      [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($app)
      [GC]::Collect()
      [GC]::WaitForPendingFinalizers()
    }
    Write-Host ""
    Write-Host "  Imported $n rows into the '$sheetName' tab and saved $(Split-Path $wbPath -Leaf)." -ForegroundColor Green
  }
} catch {
  Fail $_.Exception.Message
}
