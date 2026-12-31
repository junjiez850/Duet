using System;
using System.Threading;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Drawing;
using System.Drawing.Imaging;
using Duet;
class ImportTests {
  static int count;
  static void Check(bool ok,string label){
    if(!ok)throw new Exception(label);
    Console.WriteLine("OK  "+label);count++;
  }
  internal static Task<Material> Load(string file){return Imports.Load(file,new Progress<string>(),CancellationToken.None);}
  internal static async Task Run(){
    Imports.Install();
    string path=Path.Combine(Directory.GetCurrentDirectory(),"examples");
    Directory.CreateDirectory(path);
    var gb=Path.Combine(path,"中文GBK.txt");
    File.WriteAllText(gb,"用户测试 425",Encoding.GetEncoding(936));
    Check((await Load(gb)).text=="用户测试 425","GBK text");
    var unicode=Path.Combine(path,"Unicode.txt");File.WriteAllText(unicode,"书店",Encoding.Unicode);
    Check((await Load(unicode)).text=="书店","Unicode text");
    var empty=Path.Combine(path,"empty.txt");File.WriteAllBytes(empty,new byte[0]);
    try{await Load(empty);throw new Exception("empty accepted");}catch(Friendly){Check(true,"empty rejected");}
    var pic=Path.Combine(path,"海报.png");
    using(var img=new Bitmap(1320,600))
    using(var g=Graphics.FromImage(img))
    using(var f=new Font("Microsoft YaHei",56,FontStyle.Regular)){
      g.Clear(Color.White);
      g.DrawString("社区书店 活动计划",f,Brushes.Black,90,100);
      g.DrawString("2026   4826",f,Brushes.Black,90,270);
      img.Save(pic,ImageFormat.Png);
    }
    if(Environment.GetEnvironmentVariable("DUET_IMPORT_TESTS")=="1"){
      foreach(var name in new[]{"海报.png","活动资料.docx","流程.pptx","排期.xlsx","文字测试.pdf","扫描测试.pdf","要点.txt","简介.md","示例.csv","长文.txt"}){
        string file=Path.Combine(path,name);
        if(!File.Exists(file))continue;
        var parsed=await Load(file);string text=parsed.text;
        Console.WriteLine(name+" "+parsed.detail+" "+text.Substring(0,Math.Min(125,text.Length)));
        if(name=="活动资料.docx")Check(text.Contains("360")&&text.Contains("24"),"docx table and paragraphs");
        if(name=="流程.pptx")Check(text.Contains("第一场")&&text.IndexOf("第一场")<text.IndexOf("第二场"),"slides in displayed order");
        if(name=="排期.xlsx")Check(text.Contains("55%")&&text.Contains("经费")&&!text.Contains("NEVER-EXPORT")&&text.Contains("=SUM")&&text.Contains("2026-11-05"),"xlsx values, dates, formulas and hidden sheets");
        if(name=="文字测试.pdf")Check(text.Contains("4826")&&text.Replace(" ","").Contains("书店")&&text.Contains("第 2 页"),"pdf text and pagination");
        if(name=="扫描测试.pdf"||name=="海报.png")Check(text.Replace(" ","").Contains("4826"),"OCR digits");
        if(name=="长文.txt")Check(parsed.truncated&&text.Length<=200000,"visible truncation");
      }
    }
    Console.WriteLine("IMPORT PASS "+count);
  }
}
