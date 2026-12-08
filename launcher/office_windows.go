//go:build windows

package main

// Microsoft Office ile dönüştürme (bilgisayarda Office kuruluysa): Word / Excel / PowerPoint, PowerShell üzerinden COM
// otomasyonuyla görünmez açılır. Office → PDF için ExportAsFixedFormat; PDF → Word için Word'ün PDF açma özelliği.
// Office yoksa ya da dönüştürme başarısızsa hata metni döner; arayüz kendi yerleşik dönüştürücüsüne düşer.

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

const psOffice = `
$ErrorActionPreference = 'Stop'
$op = $args[0]; $in = $args[1]; $out = $args[2]
try {
  switch ($op) {
    'word2pdf' { $a = New-Object -ComObject Word.Application; $a.Visible = $false; $a.DisplayAlerts = 0
      try { $d = $a.Documents.Open($in, $false, $true); $d.ExportAsFixedFormat($out, 17); $d.Close(0) } finally { $a.Quit() } }
    'pdf2word' { $a = New-Object -ComObject Word.Application; $a.Visible = $false; $a.DisplayAlerts = 0
      try { $d = $a.Documents.Open($in, $false, $true); $d.SaveAs2($out, 16); $d.Close(0) } finally { $a.Quit() } }
    'excel2pdf' { $a = New-Object -ComObject Excel.Application; $a.Visible = $false; $a.DisplayAlerts = $false
      try { $w = $a.Workbooks.Open($in, 0, $true); $w.ExportAsFixedFormat(0, $out); $w.Close($false) } finally { $a.Quit() } }
    'ppt2pdf' { $a = New-Object -ComObject PowerPoint.Application
      try { $p = $a.Presentations.Open($in, -1, 0, 0); $p.SaveAs($out, 32); $p.Close() } finally { $a.Quit() } }
    'check' { $n = @(); foreach ($c in 'Word.Application','Excel.Application','PowerPoint.Application') { if ([type]::GetTypeFromProgID($c)) { $n += $c.Split('.')[0] } }; Write-Output ($n -join ',') ; exit 0 }
    default { throw "bilinmeyen işlem" }
  }
  if (-not (Test-Path $out)) { throw "çıktı oluşmadı" }
  Write-Output 'ok'
} catch { Write-Output ('HATA: ' + $_.Exception.Message); exit 1 }
`

func officeRun(op, in, out string) string {
	ps := filepath.Join(os.Getenv("SystemRoot"), `System32\WindowsPowerShell\v1.0\powershell.exe`)
	if _, err := os.Stat(ps); err != nil {
		ps = "powershell.exe"
	}
	cmd := exec.Command(ps, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "& {"+psOffice+"}", op, in, out)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	b, _ := cmd.CombinedOutput()
	return strings.TrimSpace(string(b))
}
