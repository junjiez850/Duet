using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
using Windows.Data.Pdf;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;
using TextPdf=UglyToad.PdfPig.PdfDocument;
using Extractor=UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor.ContentOrderTextExtractor;

namespace Duet {
  static partial class Imports {
    static async Task WaitOperation(IAsyncInfo op,CancellationToken ct){
      int loops=0;
      while(op.Status==AsyncStatus.Started){
        if(ct.IsCancellationRequested||++loops>3000){
          op.Cancel();ct.ThrowIfCancellationRequested();
          throw new Friendly("本机识别耗时过长。请尝试缩小图片或拆分文档。");
        }
        await Task.Delay(15);
      }
      ct.ThrowIfCancellationRequested();
    }
    static async Task<T> Finish<T>(IAsyncOperation<T> op,CancellationToken ct){
      await WaitOperation(op,ct);return op.GetResults();
    }
    static async Task<InMemoryRandomAccessStream> ToStream(byte[] data,CancellationToken ct){
      var stream=new InMemoryRandomAccessStream();
      try{
        using(var writer=new DataWriter(stream)){
          writer.WriteBytes(data);await Finish(writer.StoreAsync(),ct);writer.DetachStream();
        }
        stream.Seek(0);return stream;
      }catch{stream.Dispose();throw;}
    }
    static async Task<string> Ocr(InMemoryRandomAccessStream stream,CancellationToken ct){
      var engine=OcrEngine.TryCreateFromUserProfileLanguages();
      if(engine==null)throw new Friendly("本机没有可用的 Windows OCR 语言包。请先安装或导入文字版资料。");
      stream.Seek(0);var decoder=await Finish(BitmapDecoder.CreateAsync(stream),ct);
      var w=decoder.PixelWidth;var h=decoder.PixelHeight;
      if((double)w*h>60000000||w<1||h<1)throw new Friendly("图片像素过大或无效，请缩小后重新导入。");
      double scale=Math.Min(1.0,Math.Min(3800.0,OcrEngine.MaxImageDimension)/Math.Max(w,h));
      var size=new BitmapTransform {ScaledWidth=(uint)Math.Max(1,Math.Round(w*scale)),ScaledHeight=(uint)Math.Max(1,Math.Round(h*scale))};
      using(var img=await Finish(decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8,BitmapAlphaMode.Ignore,size,ExifOrientationMode.RespectExifOrientation,ColorManagementMode.DoNotColorManage),ct)){
        var result=await Finish(engine.RecognizeAsync(img),ct);
        var lines=result.Lines.Select(l=>Regex.Replace(l.Text,@"(?<=[\u3000-\u9fff，。！？：]) +(?=[\u3000-\u9fff，。！？：])",""));
        return String.Join("\n",lines);
      }
    }
    static async Task<string> ReadImage(byte[] data,CancellationToken ct){
      try{using(var s=await ToStream(data,ct))return await Ocr(s,ct);}
      catch(OperationCanceledException){throw;}
      catch(Friendly){throw;}
      catch{throw new Friendly("此图片无法识别，请尝试清晰的 PNG 或 JPG，或检查 Windows OCR 语言包。");}
    }
    static async Task<string> PageOcr(PdfDocument doc,int i,CancellationToken ct){
      using(var page=doc.GetPage((uint)(i-1)))
      using(var buffer=new InMemoryRandomAccessStream()){
        if(page.Size.Width<=0||page.Size.Height<=0)return "";
        double scale=2200.0/Math.Max(page.Size.Width,page.Size.Height);
        var options=new PdfPageRenderOptions{DestinationWidth=(uint)Math.Max(1,page.Size.Width*scale),DestinationHeight=(uint)Math.Max(1,page.Size.Height*scale)};
        var render=page.RenderToStreamAsync(buffer,options);await WaitOperation(render,ct);render.GetResults();
        return await Ocr(buffer,ct);
      }
    }
    static async Task ReadPdf(byte[] data,Material result,IProgress<string> progress,CancellationToken ct){
      progress.Report("读取 PDF");
      PdfDocument raster=null;
      InMemoryRandomAccessStream source=null;
      TextPdf pdf=null;
      try{
        int count=0,recognized=0,missed=0,scanned=0;
        try{pdf=TextPdf.Open(data);count=pdf.NumberOfPages;}
        catch(Exception ex){
          if(ex.GetType().Name.IndexOf("Encrypt",StringComparison.OrdinalIgnoreCase)>=0)throw new Friendly("PDF 需要密码，请导入你有权阅读的未加密版本。");
        }
        if(pdf==null){
          source=await ToStream(data,ct);raster=await Finish(PdfDocument.LoadFromStreamAsync(source),ct);count=(int)raster.PageCount;
        }
        if(count<1)throw new Friendly("PDF 中没有页面。");
        if(count>1000)throw new Friendly("PDF 超过 1000 页，请按章节拆分。");
        for(int i=1;i<=count&&!result.truncated;i++){
          ct.ThrowIfCancellationRequested();
          progress.Report("第 "+i+" / "+count+" 页");
          string content="";
          if(pdf!=null){
            try{
              var p=pdf.GetPage(i);
              content=Extractor.GetText(p,false).Trim();
              if(content.Count(c=>c=='\ufffd')>content.Length/4)content="";
            }catch{}
          }
          if(String.IsNullOrWhiteSpace(content)){
            if(scanned>=80){result.Warn("已处理 80 页图像，其余无文字层页面未识别。请按章节拆分。");break;}
            scanned++;progress.Report("本机 OCR · 第 "+i+" / "+count+" 页");
            try{
              if(raster==null){
                if(source==null)source=await ToStream(data,ct);
                source.Seek(0);
                raster=await Finish(PdfDocument.LoadFromStreamAsync(source),ct);
              }
              content=await PageOcr(raster,i,ct);
              if(!String.IsNullOrWhiteSpace(content))recognized++;
            }catch(OperationCanceledException){throw;}
            catch{content="";}
          }
          if(String.IsNullOrWhiteSpace(content)){missed++;continue;}
          result.Line("\n[第 "+i+" 页]");result.Line(content);
        }
        result.detail="PDF · "+count+" 页"+(recognized>0?" · OCR "+recognized+" 页":"");
        if(recognized>0)result.Warn("部分内容由本机 OCR 识别，请核对关键文字和数字。");
        if(missed>0)result.Warn(missed+" 页为空白或未识别出文字。");
      }catch(OperationCanceledException){throw;}
      catch(Friendly){throw;}
      catch{throw new Friendly("PDF 读取失败。请检查是否加密或损坏。");}
      finally{
        if(pdf!=null)pdf.Dispose();
        if(source!=null)source.Dispose();
      }
    }
  }
}
