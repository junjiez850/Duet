using Duet;
using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Text;
class ProjectTests {
  static int count;
  static void Check(bool ok,string what){
    if(!ok)throw new Exception(what);
    Console.WriteLine("OK  "+what);count++;
  }
  static void Put(ZipArchive zip,string key,string content){
    using(var dst=new StreamWriter(zip.CreateEntry(key).Open(),new UTF8Encoding(false)))dst.Write(content);
  }
  internal static async Task Run(){
    var folder=Path.GetFullPath("projects");Directory.CreateDirectory(folder);
    var zipPath=Path.Combine(folder,"smoke.zip");
    using(var fs=new FileStream(zipPath,FileMode.Create,FileAccess.Write))
    using(var z=new ZipArchive(fs,ZipArchiveMode.Create)){
      Put(z,"src/pages/index.vue","<h1>用户界面</h1>");Put(z,"src/admin/index.vue","<h1>后台</h1>");
      Put(z,"../outside.txt","SKIP");Put(z,"/etc/sample.json","SKIP");Put(z,"C:/nested/file.cs","SKIP");
      Put(z,@"..\sibling\main.js","SKIP");Put(z,"src/.env.local","SKIP");
      Put(z,"api/credentials.json","SKIP");Put(z,"cert/key.pem","SKIP");Put(z,"src/config.ts","const apiKey = 'SKIP_EXAMPLE';");
      Put(z,"node_modules/a.js","SKIP");Put(z,"dist/a.js","SKIP");Put(z,".git/config","SKIP");Put(z,"media/thumb.png","SKIP");
      Put(z,"tool.zip","SKIP");Put(z,"src/源代码.swift","struct Test {}");Put(z,"Dockerfile","FROM scratch");
      Put(z,"package.json","{}");Put(z,"src/stuff.min.js","SKIP");
      Put(z,"huge.js",new string('x',1024*1024+2));Put(z,"data.css","\0\0binary");
      Put(z,"src/empty.ts","");Put(z,"Product.csproj","<Project />");
    }
    var data=await ImportTests.Load(zipPath);
    var result=data.project;Check(result!=null,"archive recognized");
    Check(result.items.Count==6&&result.items.All(i=>!i.text.Contains("SKIP")),"only source files are visible");
    Check(result.links>=4&&!File.Exists(Path.Combine(folder,"outside.txt")),"no extraction or unsafe path names");
    Check(result.items.Count(i=>i.path.EndsWith("/index.vue"))==2,"relative paths survive");
    Check(result.sensitive>=4&&result.ignored>=3,"credentials and dependencies skipped");
    Check(result.oversize>0&&result.binary>0,"file limits and binary filtering");
    Check(Json.Dump(data).Contains("源代码.swift"),"Chinese filenames in JSON");
    using(var cts=new CancellationTokenSource()){
      cts.Cancel();try{await Imports.Load(zipPath,new Progress<string>(),cts.Token);throw new Exception("ignored cancellation");}
      catch(OperationCanceledException){Check(true,"cancelled scan");}
    }
    var malformed=Path.Combine(folder,"broken.rar");File.WriteAllText(malformed,"not an archive");
    try{await ImportTests.Load(malformed);throw new Exception("bad archive accepted");}catch(Friendly){Check(true,"corrupt archive rejected");}
    string bulk=Path.Combine(folder,"large-source.zip");
    using(var fs=File.Create(bulk))
    using(var z=new ZipArchive(fs,ZipArchiveMode.Create)){
      for(int i=1;i<=186;i++)Put(z,"src/views/"+i.ToString("000")+".vue",("<template>第 "+i+" 份</template>").PadRight(7999,' ')+";");
      for(int i=1;i<=1477;i++)Put(z,"node_modules/excluded/"+i+".ts","skip");
    }
    var selected=await ImportTests.Load(bulk);
    Check(selected.project.items.Count==186&&selected.project.ignored==1477,"exact 186/186 ZIP and 1,477 excluded");
    Check(selected.project.items.Sum(x=>x.text.Length)==1488000&&selected.project.items.Last().text.Contains("186 份"),"ZIP with 1.488 million source characters");
    string one=Path.Combine(folder,"large-single.zip");
    using(var fs=File.Create(one))
    using(var z=new ZipArchive(fs,ZipArchiveMode.Create)){Put(z,"src/app.ts","const t=1;".PadRight(320000,' '));}
    Check((await ImportTests.Load(one)).project.items[0].text.Length==320000,"single source passes old 200k ceiling");
    if(Environment.GetEnvironmentVariable("DUET_PROJECT_TESTS")=="1"){
      var expected=new[]{"README.md","package.json","src/admin/index.vue","src/pages/index.vue","src/theme.css","src/菜单.ts"};
      foreach(var file in new[]{"sample-site","test.zip","test.7z","test.rar","test.tar","test.tar.gz","test.tgz"}){
        Console.WriteLine("Read "+file);
        var sample=await ImportTests.Load(Path.Combine(folder,file));
        if(file=="test.zip")File.WriteAllText(Path.Combine(folder,"sample-for-ui.json"),Json.Dump(sample),new UTF8Encoding(false));
        var paths=sample.project.items.Select(x=>x.path.StartsWith("sample-site/")?x.path.Substring(12):x.path).ToArray();
        if(!new HashSet<string>(paths).SetEquals(expected))Console.WriteLine("Actual "+String.Join(",",paths));
        Check(new HashSet<string>(paths).SetEquals(expected)&&sample.project.items.Any(x=>x.text.Contains("城市读书会")),file+" source snapshot");
      }
    }
    Console.WriteLine("PROJECT PASS "+count);
  }
}
