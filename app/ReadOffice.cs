using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using System.Globalization;
using System.Threading;
using System.Collections.Generic;
using System.IO.Compression;
using System.Text.RegularExpressions;

namespace Duet {
  static partial class Imports {
    static string Attr(XElement el,string key){
      var a=el.Attributes().FirstOrDefault(x=>x.Name.LocalName==key);
      return a==null?"":a.Value;
    }
    static IEnumerable<XElement> Nodes(XContainer root,string tag){return root.Descendants().Where(e=>e.Name.LocalName==tag);}
    static string JoinText(XContainer root){return String.Concat(Nodes(root,"t").Select(t=>t.Value));}
    static XDocument Part(ZipArchive z,string path,bool optional=false){
      var entry=z.GetEntry(path);
      if(entry==null){
        if(optional)return new XDocument();
        throw new Friendly("文档缺少必要的内容。请另存为标准 Office 文件。");
      }
      if(entry.Length>32*1024*1024)throw new Friendly("文档内部数据过大，请按工作表或章节拆分。");
      var cfg=new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=33554432};
      using(var s=entry.Open())using(var r=XmlReader.Create(s,cfg))return XDocument.Load(r,LoadOptions.PreserveWhitespace);
    }
    static Dictionary<string,string> Relations(ZipArchive z,string folder,string part){
      var map=new Dictionary<string,string>();
      foreach(var rel in Nodes(Part(z,folder+"/_rels/"+part+".xml.rels"),"Relationship")){
        string target=Attr(rel,"Target");
        if(Attr(rel,"TargetMode")=="External"||target.Contains(":")||target.Contains(".."))continue;
        map[Attr(rel,"Id")]=target.StartsWith("/")?target.TrimStart('/'):folder+"/"+target;
      }
      return map;
    }
    static string Paragraph(XElement p){
      var s=new StringBuilder();
      foreach(var t in p.Descendants()){
        string tag=t.Name.LocalName;
        if(tag=="t"&&!t.Ancestors().Any(n=>n.Name.LocalName=="del"||n.Name.LocalName=="moveFrom"||
          (n.Name.LocalName=="r"&&n.Elements().Any(el=>el.Name.LocalName=="rPr"&&el.Elements().Any(h=>h.Name.LocalName=="vanish")))))s.Append(t.Value);
        if(tag=="tab")s.Append('\t');
        if(tag=="br"||tag=="cr")s.Append('\n');
      }
      return s.ToString().Trim();
    }
    static void Word(ZipArchive z,Material result,CancellationToken ct){
      var body=Part(z,"word/document.xml");
      int paragraphs=0;
      foreach(var el in body.Descendants().Where(n=>n.Name.LocalName=="p"||n.Name.LocalName=="tr")){
        ct.ThrowIfCancellationRequested();if(result.truncated)break;
        if(el.Ancestors().Any(n=>n.Name.LocalName=="tr"||n.Name.LocalName=="p"))continue;
        string txt;
        if(el.Name.LocalName=="tr"){
          var cells=el.Elements().Where(x=>x.Name.LocalName=="tc").Select(c=>String.Join(" ",Nodes(c,"p").Select(Paragraph)));
          txt=String.Join("\t",cells);
        }else txt=Paragraph(el);
        if(!String.IsNullOrWhiteSpace(txt)){result.Line(txt);paragraphs++;}
      }
      result.detail="Word · "+paragraphs+" 段 / 表格行";
    }
    static void Slides(ZipArchive z,Material result,CancellationToken ct){
      var parts=Nodes(Part(z,"ppt/presentation.xml"),"sldId").ToList();
      var links=Relations(z,"ppt","presentation");int count=0,skipped=0;
      foreach(var slide in parts){
        ct.ThrowIfCancellationRequested();if(result.truncated)break;
        count++;string id=slide.Attributes().Where(a=>a.Name.LocalName=="id"&&a.Name.NamespaceName!="").Select(a=>a.Value).FirstOrDefault();
        if(id==null||!links.ContainsKey(id)){skipped++;continue;}
        var doc=Part(z,links[id]);
        if(Attr(doc.Root,"show")=="0"||Attr(doc.Root,"show")=="false"){skipped++;continue;}
        var lines=Nodes(doc,"p").Select(Paragraph).Where(x=>!String.IsNullOrWhiteSpace(x)).ToList();
        if(lines.Count==0){skipped++;continue;}
        result.Line("\n[幻灯片 "+count+"]");foreach(var line in lines)result.Line(line);
      }
      result.detail="PowerPoint · "+parts.Count+" 页";
      if(skipped>0)result.Warn(skipped+" 页隐藏或没有可读文字，未导入。");
    }
    static List<int> NumberFormats(ZipArchive z){
      var styles=Part(z,"xl/styles.xml",true);
      var dates=new HashSet<string>(Nodes(styles,"numFmt").Where(n=>Regex.IsMatch(Attr(n,"formatCode"),@"(yy|dd|hh)",RegexOptions.IgnoreCase)).Select(n=>Attr(n,"numFmtId")));
      var values=new List<int>();
      foreach(var xf in Nodes(styles,"cellXfs").SelectMany(e=>e.Elements())){
        int n;string id=Attr(xf,"numFmtId");Int32.TryParse(id,out n);
        values.Add(n==9||n==10?1:dates.Contains(id)||(n>=14&&n<=22)||(n>=27&&n<=36)||(n>=45&&n<=47)||(n>=50&&n<=58)?2:0);
      }
      return values;
    }
    static string Cell(XElement cell,List<string> shared,List<int> styles,bool longEpoch){
      var kind=Attr(cell,"t");
      if(kind=="inlineStr")return JoinText(cell);
      var raw=Nodes(cell,"v").FirstOrDefault();var f=Nodes(cell,"f").FirstOrDefault();
      if(raw==null||raw.Value=="")return f==null?"":"="+f.Value;
      int i;string v=raw.Value;
      if(kind=="s"&&Int32.TryParse(v,out i))return i>=0&&i<shared.Count?shared[i]:"";
      if(kind=="b")return v=="1"?"TRUE":"FALSE";
      if((kind==""||kind=="n")&&Int32.TryParse(Attr(cell,"s"),out i)&&i>=0&&i<styles.Count){
        double x;
        if(Double.TryParse(v,NumberStyles.Float,CultureInfo.InvariantCulture,out x)){
          if(styles[i]==1)return (x*100).ToString("0.##########",CultureInfo.InvariantCulture)+"%";
          if(styles[i]==2&&x>=0&&x<2956800){
            if(x<1&&!longEpoch)return DateTime.FromOADate(x).ToString("HH:mm:ss");
            return DateTime.FromOADate(x+(longEpoch?1462:0)).ToString(x%1==0?"yyyy-MM-dd":"yyyy-MM-dd HH:mm:ss",CultureInfo.InvariantCulture);
          }
        }
      }
      return v;
    }
    static void Workbook(ZipArchive z,Material result,CancellationToken ct){
      var book=Part(z,"xl/workbook.xml");var links=Relations(z,"xl","workbook");
      var shared=Nodes(Part(z,"xl/sharedStrings.xml",true),"si").Select(JoinText).ToList();
      var styles=NumberFormats(z);
      bool longEpoch=Nodes(book,"workbookPr").Any(v=>new[]{"1","true"}.Contains(Attr(v,"date1904")));
      int sheets=0,rows=0;bool hidden=false,formula=false;
      foreach(var sheet in Nodes(book,"sheet")){
        ct.ThrowIfCancellationRequested();if(result.truncated)break;
        string id=Attr(sheet,"id");
        if((Attr(sheet,"state")!=""&&Attr(sheet,"state")!="visible")||!links.ContainsKey(id)||!links[id].Contains("/worksheets/")){hidden=true;continue;}
        var doc=Part(z,links[id]);bool first=true;
        var hiddenCols=new HashSet<int>();
        foreach(var col in Nodes(doc,"col").Where(c=>new[]{"1","true"}.Contains(Attr(c,"hidden")))){
          int min,max;if(Int32.TryParse(Attr(col,"min"),out min)&&Int32.TryParse(Attr(col,"max"),out max))
          for(int k=Math.Max(min,1);k<=Math.Min(16384,max);k++)hiddenCols.Add(k);
        }
        foreach(var row in Nodes(doc,"row")){
          ct.ThrowIfCancellationRequested();if(result.truncated)break;
          if(Attr(row,"hidden")=="1"||Attr(row,"hidden")=="true"){hidden=true;continue;}
          var cells=new List<string>();int last=0;
          foreach(var cell in row.Elements().Where(c=>c.Name.LocalName=="c")){
            string reference=Attr(cell,"r");int pos=0;
            foreach(char ch in reference){if(ch<'A'||ch>'Z')break;pos=pos*26+(ch-'A'+1);if(pos>16384)break;}
            if(pos<=0||pos>16384)pos=last+1;last=pos;
            if(hiddenCols.Contains(pos)){hidden=true;continue;}
            if(Nodes(cell,"f").Any())formula=true;
            var txt=Cell(cell,shared,styles,longEpoch);
            if(!String.IsNullOrWhiteSpace(txt))cells.Add((reference==""?"列"+pos:reference)+(txt.StartsWith("=")?"":"=")+txt.Replace('\t',' ').Replace('\n',' '));
          }
          if(cells.Count==0)continue;
          if(first){result.Line("\n[工作表 "+Attr(sheet,"name")+"]");first=false;sheets++;}
          result.Line(String.Join("\t",cells));rows++;
        }
      }
      result.detail="Excel · "+sheets+" 张表 · "+rows+" 行";
      if(hidden)result.Warn("已跳过隐藏的工作表、行列或非数据表。");
      if(formula)result.Warn("公式优先取文件中保存的计算结果，缺少结果时列出公式，不重新计算。");
    }
    static void ReadOffice(byte[] data,string ext,Material result,IProgress<string> progress,CancellationToken ct){
      if(data.Length<4||data[0]!=80||data[1]!=75)throw new Friendly("Office 文件已加密、已损坏或扩展名不正确，请检查后重试。");
      using(var z=new ZipArchive(new MemoryStream(data,false),ZipArchiveMode.Read)){
        if(z.Entries.Count>10000||z.Entries.Where(e=>e.FullName.EndsWith(".xml")||e.FullName.EndsWith(".rels")).Sum(e=>e.Length)>96*1024*1024)
          throw new Friendly("文件展开后内容过大，请按章节或工作表拆分。");
        if(ext=="docx")Word(z,result,ct);
        if(ext=="pptx")Slides(z,result,ct);
        if(ext=="xlsx")Workbook(z,result,ct);
      }
    }
  }
}
