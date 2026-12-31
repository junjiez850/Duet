$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$rar=Join-Path $env:ProgramFiles 'WinRAR\Rar.exe'
if(!(Test-Path -LiteralPath $rar)){throw 'The optional archive fixture suite requires WinRAR. Run test.ps1 for regular tests.'}
$dir=New-Item -Path 'build\projects\sample-site' -ItemType Directory -Force
Set-Location $dir.FullName
New-Item -Path 'src/pages','src/admin','node_modules/other','dist','.git','.ssh','assets' -ItemType Directory -Force | Out-Null
'{"name":"workshop","scripts":{"build":"vite build"}}' | Set-Content -LiteralPath package.json -Encoding utf8
'# Sample website'|Set-Content -LiteralPath README.md -Encoding utf8
'<template><h1>城市读书会</h1></template>' | Set-Content -LiteralPath 'src/pages/index.vue' -Encoding utf8
'<template>后台</template>' | Set-Content -LiteralPath 'src/admin/index.vue' -Encoding utf8
'const list = ["one", "two"];' | Set-Content -LiteralPath 'src/菜单.ts' -Encoding utf8
'body { color: teal }' | Set-Content -LiteralPath 'src/theme.css' -Encoding utf8
'do-not-include' | Set-Content -LiteralPath .env,.env.local,credentials.json,.ssh/config,dist/main.js,node_modules/other/util.js,.git/test.txt
'const api_key = "DUMMY_DO_NOT_INCLUDE";' | Set-Content -LiteralPath 'src/demo-secret-test.js'
'const apiKey = "MOCKED_VALUE_123456";' | Set-Content -LiteralPath 'src/conf.js'
'not a text resource' | Set-Content -LiteralPath 'assets/picture.jpg'
[System.IO.File]::WriteAllBytes("$PWD\src\binary.ts",[byte[]](0,1,2,3,15))
Set-Location ..
foreach($ext in 'zip','7z','tar','tar.gz','tgz'){
  & tar.exe -a -cf "test.$ext" sample-site
  if($LASTEXITCODE -ne 0){throw "Cannot build $ext example"}
}
& $rar a -inul -r -m3 -o+ test.rar sample-site
if($LASTEXITCODE -ne 0){throw "Cannot build RAR sample"}
Set-Location $PSScriptRoot
$old=$env:DUET_PROJECT_TESTS
try {
 $env:DUET_PROJECT_TESTS='1'
 & .\test.ps1
} finally { $env:DUET_PROJECT_TESTS=$old }
