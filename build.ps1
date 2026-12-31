$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
New-Item -ItemType Directory -Path build,deps -Force | Out-Null
$compiler = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$dep='deps\webview'
if(!(Test-Path -LiteralPath "$dep\lib\net462\Microsoft.Web.WebView2.Core.dll")){
  $ProgressPreference='SilentlyContinue'
  $version='1.0.4402.50'
  $url="https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
  Invoke-WebRequest -Uri $url -OutFile deps\webview.zip -UseBasicParsing
  if((Get-FileHash deps\webview.zip).Hash -ne 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'){throw "WebView2 checksum error"}
  Expand-Archive -LiteralPath deps\webview.zip -DestinationPath $dep -Force
}
function Read-AssetText([string]$Path) {
   return [IO.File]::ReadAllText((Join-Path $PSScriptRoot $Path)).Replace("`r`n","`n").Replace("`r","`n")
}
$utf8=[Text.UTF8Encoding]::new($false)
$js=(@("core","art","view","talk","dialogs","team","run","files","project","events") | ForEach-Object {Read-AssetText "app\$_.js"}) -join "`n"
$style=(Read-AssetText 'app\layout.css')+"`n"+(Read-AssetText 'app\controls.css')+"`n"+(Read-AssetText 'app\group.css')+"`n"+(Read-AssetText 'app\files.css')+"`n"+(Read-AssetText 'app\project.css')
$sha=[Security.Cryptography.SHA256]::Create()
$digest=[Convert]::ToBase64String($sha.ComputeHash($utf8.GetBytes($js)))
$sha.Dispose()
$page=(Read-AssetText 'app\index.html').Replace('__HASH__',$digest).Replace('__STYLE__',$style).Replace('__ICONS__',(Read-AssetText 'app\icons.svg')).Replace('__CODE__',$js)
[IO.File]::WriteAllText("$PSScriptRoot\build\desk.html",$page,$utf8)
$notice="Microsoft WebView2 SDK 1.0.4402.50`n"+(Read-AssetText "$dep\LICENSE.txt")+"`n"+(Read-AssetText "$dep\NOTICE.txt")+"`nLucide 1.96.0`n"+(Read-AssetText 'app\Lucide-LICENSE.txt')+"`n"+(Read-AssetText 'app\Import-LICENSE.txt')+"`n"+(Read-AssetText 'app\Project-LICENSE.txt')
[IO.File]::WriteAllText("$PSScriptRoot\build\notices.txt",$notice,$utf8)
Add-Type -AssemblyName System.Drawing
$bitmap=New-Object System.Drawing.Bitmap 64,64
$g=[Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
$violet=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(107,97,248))
$deep=[Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(67,53,205))
$g.FillEllipse($violet,1,7,44,43)
$g.FillEllipse($deep,18,15,44,43)
$g.TranslateTransform(31,32)
$g.RotateTransform(35)
$g.FillEllipse([Drawing.Brushes]::White,-8,-20,16,40)
$g.FillEllipse($violet,-3,-12,6,24)
$ic=[Drawing.Icon]::FromHandle($bitmap.GetHicon())
$fs=[IO.File]::Create("$PSScriptRoot\build\app.ico")
$ic.Save($fs)
$fs.Dispose()
$ic.Dispose()
$g.Dispose()
$bitmap.Dispose()
$deep.Dispose()
$violet.Dispose()
$opts=@('/nologo','/optimize+','/platform:x64','/target:winexe','/codepage:65001','/out:build\Duet.exe','/win32icon:build\app.ico','/win32manifest:app\manifest.xml',
  '/r:System.Web.Extensions.dll','/r:System.Security.dll','/r:System.Net.Http.dll',
  '/resource:build\desk.html,desk','/resource:build\notices.txt,notice',"/resource:$dep\runtimes\win-x64\native\WebView2Loader.dll,loader")
foreach($assembly in 'Microsoft.Web.WebView2.Core','Microsoft.Web.WebView2.WinForms'){
  $opts+="/r:$dep\lib\net462\$assembly.dll"
  $opts+="/resource:$dep\lib\net462\$assembly.dll,$assembly"
}
. .\import-deps.ps1
& $compiler @opts @importRefs app\Files.cs app\Projects.cs app\ReadOffice.cs app\ReadPages.cs app\Window.cs app\Models.cs app\Storage.cs
if ($LASTEXITCODE -ne 0) {throw 'Compiler error'}
Get-Item -LiteralPath build\Duet.exe | Select-Object FullName,Length
