using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Collections.Generic;
using System.Reflection;
using System.Text.RegularExpressions;

namespace Duet {
  sealed class Material {
    public string name,detail,warning,text;
    public ProjectData project;
    public long size;
    public bool truncated;
    readonly StringBuilder content=new StringBuilder();
    public const int MaxChars=200000;
    public void Add(string s){
      if(s==null||truncated)return;
      int avail=MaxChars-content.Length;
      if(s.Length>avail){
        if(avail>0&&Char.IsHighSurrogate(s[avail-1]))avail--;
        content.Append(s,0,avail);
        truncated=true;
      }else content.Append(s);
    }
    public void Line(string s){Add(s);Add("\n");}
    public void Warn(string s){warning=String.IsNullOrEmpty(warning)?s:warning+" "+s;}
    public void Finish(){
      text=Regex.Replace(content.ToString().Replace("\r\n","\n").Replace('\r','\n'),@"[\x00-\x08\x0B\x0C\x0E-\x1F]","").Trim();
      if(text.Length==0)throw new Friendly("没有可用文字，请检查文件内容。");
      if(truncated)Warn("达到提取上限，只保留前 20 万字符。建议按章节拆分。");
    }
  }
  static partial class Imports {
    const string Plain="txt md markdown csv tsv json jsonl jsonc yaml yml xml html htm css scss less log srt vtt ini toml py js jsx cjs mjs ts tsx java c cc cpp h hpp cs go rs rb php sh sql vue kt r swift dart lua tex rst";
    const string Pictures="png jpg jpeg bmp tif tiff";
    const string Office="docx xlsx pptx";
    public const int MaxBytes=25*1024*1024;
    static string Pattern(string ext){return String.Join(";",ext.Split(' ').Select(s=>"*."+s));}
    public static string Filters {
      get {return "可导入的资料|"+Pattern(Office+" pdf "+Pictures+" "+Plain+" "+ArchiveTypes)+
        "|项目压缩包|"+Pattern(ArchiveTypes)+
        "|文档和表格|"+Pattern(Office+" pdf txt csv md tsv")+
        "|图片文字识别|"+Pattern(Pictures)+"|文本和代码|"+Pattern(Plain)+"|所有文件|*.*";}
    }
    public static void Install(){
      var app=Assembly.GetExecutingAssembly();
      var cache=new Dictionary<string,Assembly>();
      AppDomain.CurrentDomain.AssemblyResolve+=(sender,e)=>{
        string id="imp."+new AssemblyName(e.Name).Name;
        if(!app.GetManifestResourceNames().Contains(id))return null;
        lock(cache){
          if(!cache.ContainsKey(id))using(var src=app.GetManifestResourceStream(id))
          using(var buf=new MemoryStream()){src.CopyTo(buf);cache[id]=Assembly.Load(buf.ToArray());}
          return cache[id];
        }
      };
    }
    public static string Problem(Exception ex){
      if(ex is Friendly)return ex.Message;
      if(ex is UnauthorizedAccessException||ex is IOException)return "无法读取文件，可能正在被占用或没有访问权限。";
      if(ex is DecoderFallbackException)return "无法识别文字编码，请另存为 UTF-8 后重试。";
      if(ex is InvalidDataException||ex is System.Xml.XmlException)return "文档损坏、已加密或格式不符合扩展名。";
      return "提取失败。请检查文件格式与内容，或另存为 PDF、TXT 再试。";
    }
    static string Decode(byte[] b,out string encoding){
      Encoding enc=new UTF8Encoding(false,true);int start=0;
      if(b.Length>=3&&b[0]==239&&b[1]==187&&b[2]==191)start=3;
      else if(b.Length>=2&&b[0]==255&&b[1]==254){enc=Encoding.Unicode;start=2;}
      else if(b.Length>=2&&b[0]==254&&b[1]==255){enc=Encoding.BigEndianUnicode;start=2;}
      else if(b.Take(8192).Any(n=>n==0))throw new Friendly("这看起来是二进制文件，请另存为 UTF-8 文本。");
      string text;
      try{text=enc.GetString(b,start,b.Length-start);}
      catch(DecoderFallbackException){
        enc=Encoding.GetEncoding(54936,EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback);
        text=enc.GetString(b);
      }
      encoding=enc.WebName.ToUpperInvariant();
      return text;
    }
    public static async Task<Material> Load(string path,IProgress<string> status,CancellationToken ct) {
      ct.ThrowIfCancellationRequested();
      if(Directory.Exists(path)||IsPackage(path))return LoadProject(path,status,ct);
      if(!File.Exists(path))throw new Friendly("找不到文件或选择了文件夹。");
      var info=new FileInfo(path);
      var ext=info.Extension.TrimStart('.').ToLowerInvariant();
      if(ext=="doc"||ext=="xls"||ext=="ppt")throw new Friendly("旧版 Office 格式，请用 WPS 或 Office 另存为 ."+ext+"x 后导入。");
      bool plain=Plain.Split(' ').Contains(ext),photo=Pictures.Split(' ').Contains(ext);
      if(!plain&&!photo&&ext!="pdf"&&!Office.Split(' ').Contains(ext))
        throw new Friendly("暂不支持该格式。可使用 PDF、DOCX、XLSX、PPTX、图片或文本。");
      var file=new Material{name=info.Name};
      status.Report("正在读取");
      byte[] bytes;
      using(var fs=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
        file.size=fs.Length;
        if(file.size<=0)throw new Friendly("文件为空。");
        if(file.size>MaxBytes)throw new Friendly("单个文件不能超过 25 MB，请拆分后导入。");
        bytes=new byte[(int)file.size];
        for(int i=0;i<bytes.Length;){
          ct.ThrowIfCancellationRequested();int n=fs.Read(bytes,i,bytes.Length-i);
          if(n==0)throw new Friendly("文件在读取过程中发生变化，请重试。");i+=n;
        }
      }
      if(plain){
        string encoding;
        file.Add(Decode(bytes,out encoding));file.detail=ext.ToUpperInvariant()+" · "+encoding;
      }else if(photo){
        status.Report("本机识别图片文字");
        file.Add(await ReadImage(bytes,ct));
        file.detail="图片 · OCR";file.Warn("只提取图片中的文字，请核对识别结果。");
      }else if(ext=="pdf")await ReadPdf(bytes,file,status,ct);
      else {status.Report("提取文档文字");ReadOffice(bytes,ext,file,status,ct);}
      ct.ThrowIfCancellationRequested();file.Finish();return file;
    }
  }
}
