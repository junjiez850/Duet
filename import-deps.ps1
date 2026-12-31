# Use the .NET Framework 4.7.1 PdfPig binary and its pinned dependencies.
$importLibs=@()
$packages=@(
  @("pdfpig","0.1.16","net471","D67171846EA8C28F50359137065FEC4514266D7A32B23EAE6C5F2EBED8FFCFC4"),
  @("microsoft.bcl.hashcode","6.0.0","net462","F3B9B2BAB0BF8CC717D5FDF6D7AEE3EC54E36D9E85BD41347ACAE161319CBD6B"),
  @("system.memory","4.6.3","net462","26078AEB758C9AE985E8BF851F973026061DA6A5EB4837204D0C2D2204C72955"),
  @("system.buffers","4.6.1","net462","B00451E91D016FBEC091AD1E361F3A7015E1D91D4047F7E48A74455B2A673D79"),
  @("system.runtime.compilerservices.unsafe","6.1.2","net462","5F6A7F53AF3465F92BEB6DA873EBE0E496206C313313B98BADEE4355A6B25937"),
  @("system.numerics.vectors","4.6.1","net462","2BC500A86DCB02F2032D6D877F9E2D6E9E4A79080E57239B4198679D4031F2C7"),
  @("microsoft.bcl.asyncinterfaces","10.0.0","net462","9463C891BFD03BE08936A5A35365377BBC24E48EB2CA47FBB5DB12E96D8EDF8D"),
  @("system.threading.tasks.extensions","4.6.3","net462","1ABC92C7517A021EAD7E79D0B7F3C70BE75BCE0FAC7CFE3B38E157D32245FF1A"),
  @("system.text.encoding.codepages","10.0.0","net462","681A50AFD5E35161E0E3B22F1121D9EC9519A0EB312C416B47B9BDFBBFCFA964"),
  @("sharpcompress","1.0.0","net48","5F3E8FD8CB13A8B9A8AC86002EC262839520A28B7BFD340D013831D8434612F8")
)
New-Item -ItemType Directory -Path deps\archives -Force | Out-Null
foreach($pkg in $packages){
  $id,$ver,$target,$hash=$pkg
  $parent=if($id -eq "pdfpig" -or $id -eq "microsoft.bcl.hashcode"){"deps"}else{"deps\archives"}
  $file="$parent\$id.zip"
  if(!(Test-Path -LiteralPath $file)){
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/$id/$ver/$id.$ver.nupkg" -OutFile $file
  }
  if((Get-FileHash -LiteralPath $file).Hash -ne $hash){throw "Checksum mismatch for $id"}
  if(!(Test-Path -LiteralPath "$parent\$id\lib\$target")){
    Expand-Archive -LiteralPath $file -DestinationPath "$parent\$id" -Force
  }
  $importLibs+=@(Get-ChildItem -LiteralPath "$parent\$id\lib\$target" -Filter '*.dll' | Where-Object {$_.Name -ne "UglyToad.PdfPig.Package.dll"})
}
$importRefs=@('/utf8output','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:System.Xml.Linq.dll','/r:System.Runtime.dll','/r:System.Runtime.WindowsRuntime.dll','/r:System.Runtime.InteropServices.WindowsRuntime.dll','/r:System.Threading.Tasks.dll','/r:System.Threading.dll','/r:System.Collections.dll')
foreach ($wm in 'Foundation','Globalization','Data','Media','Graphics','Storage') {
 $importRefs+="/r:$env:windir\System32\WinMetadata\Windows.$wm.winmd"
}
foreach($lib in $importLibs){
  if($lib.Name.StartsWith('UglyToad.') -or $lib.Name -in @('System.Memory.dll','SharpCompress.dll','Microsoft.Bcl.AsyncInterfaces.dll','System.Threading.Tasks.Extensions.dll')){$importRefs+="/r:$($lib.FullName)"}
  $importRefs+="/resource:$($lib.FullName),imp.$($lib.BaseName)"
}
