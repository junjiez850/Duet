param([switch]$Live)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
New-Item -ItemType Directory -Path build -Force | Out-Null
$compiler = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
. .\import-deps.ps1
& $compiler @importRefs /codepage:65001 /nologo /out:build\backendtest.exe /r:System.Web.Extensions.dll /r:System.Security.dll /r:System.Net.Http.dll app\Files.cs app\Projects.cs app\ReadOffice.cs app\ReadPages.cs test\ImportTests.cs test\ProjectTests.cs app\Models.cs app\Storage.cs test\Backend.cs
if($LASTEXITCODE -ne 0) {throw 'Compilation failed'}
Push-Location build
try {
 if($Live) { & .\backendtest.exe --codex } else { & .\backendtest.exe }
 if($LASTEXITCODE -ne 0) { throw 'Tests failed' }
} finally { Pop-Location }
if(Test-Path -LiteralPath 'test\core.test.cjs') {
  & node --test test\core.test.cjs test\files.test.cjs
  if($LASTEXITCODE -ne 0) {throw 'JS tests failed'}
}
