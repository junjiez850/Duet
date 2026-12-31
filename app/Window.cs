using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Collections.Generic;
using System.Linq;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;
using Map = System.Collections.Generic.Dictionary<string,object>;

[assembly: AssemblyTitle("Duet")]
[assembly: AssemblyDescription("双声 · 多 AI 群聊创作台")]
[assembly: AssemblyVersion("2.3.0.0")]
namespace Duet {
  static class Program {
    public static byte[] Resource(string name) {
      using(var data=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
      using(var buf=new MemoryStream()) {data.CopyTo(buf);return buf.ToArray();}
    }
    [STAThread]
    public static void Main() {
      Imports.Install();
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      bool created;
      using(var guard=new Mutex(true,@"Local\DuetDesk.Open.20261228",out created)) {
        if(!created) { MessageBox.Show("双声已在运行。若要切换版本，请先关闭另一个双声窗口。","双声");return; }
        try {
          var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DuetDesk");
          var loader=Path.Combine(root,"WebView2-1.0.4402.50");
          Directory.CreateDirectory(loader);
          var dll=Path.Combine(loader,"WebView2Loader.dll");
          var bytes=Resource("loader");
          if(!File.Exists(dll)||!File.ReadAllBytes(dll).SequenceEqual(bytes)) File.WriteAllBytes(dll,bytes);
          AppDomain.CurrentDomain.AssemblyResolve+=(s,e)=>{
            var name=new AssemblyName(e.Name).Name;
            if(name=="Microsoft.Web.WebView2.Core"||name=="Microsoft.Web.WebView2.WinForms")return Assembly.Load(Resource(name));
            return null;
          };
          Run(root,loader);
        }catch(Exception ex) { MessageBox.Show("无法启动。请检查当前账户的本地应用目录是否可写，并安装 Microsoft Edge WebView2 运行时。\n"+ex.Message,"双声");}
      }
    }
    [MethodImpl(MethodImplOptions.NoInlining)]
    static void Run(string root,string dll) {
      ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
      ServicePointManager.Expect100Continue=false;
      CoreWebView2Environment.SetLoaderDllFolderPath(dll);
      Application.Run(new Desk(new Storage(root)));
    }
  }
  class Desk:Form {
    readonly Storage store;
    readonly WebView2 view;
    string cli;
    CancellationTokenSource active;
    string activeId="";
    bool closing=false;
    bool historyLocked=false;
    CancellationTokenSource reading;
    public Desk(Storage s) {
      Text="双声  ·  Duet 2.3";
      store=s;cli=Models.FindCli();
      Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
      BackColor=Color.FromArgb(253,253,254);
      StartPosition=FormStartPosition.CenterScreen;
      AutoScaleMode=AutoScaleMode.None;
      var area=Screen.PrimaryScreen.WorkingArea;
      using(var g=Graphics.FromHwnd(IntPtr.Zero)){
        var scale=g.DpiX/96;
        MinimumSize=new Size(Math.Min(area.Width,(int)(460*scale)),Math.Min(area.Height,(int)(560*scale)));
        Size=new Size(Math.Min((int)(1280*scale),area.Width-28),Math.Min((int)(860*scale),area.Height-24));
      }
      view=new WebView2{Dock=DockStyle.Fill,AllowExternalDrop=true};
      Controls.Add(view);
      Shown+=Init;
      FormClosing+=(o,e)=>{
        if(active!=null && MessageBox.Show("关闭将中断当前回复。已完成的发言会保留，下次可从历史继续。","关闭双声？",MessageBoxButtons.OKCancel,MessageBoxIcon.Question)!=DialogResult.OK) {e.Cancel=true;return;}
        closing=true;
        if(reading!=null)reading.Cancel();
        if(active!=null)active.Cancel();
      };
    }
    async void Init(object sender, EventArgs e) {
      try {
        var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(store.Root,"View"));
        await view.EnsureCoreWebView2Async(env);
        var browser=view.CoreWebView2;
        var settings=browser.Settings;
        settings.IsPasswordAutosaveEnabled=false;settings.IsGeneralAutofillEnabled=false;
        settings.AreDevToolsEnabled=false;settings.AreDefaultContextMenusEnabled=false;
        settings.AreBrowserAcceleratorKeysEnabled=false;settings.IsStatusBarEnabled=false;
        settings.AreHostObjectsAllowed=false;
        settings.IsWebMessageEnabled=true;
        bool initialLoad=true;
        browser.NavigationStarting+=(o,n)=>{
          if(!initialLoad) n.Cancel=true;
          initialLoad=false;
        };
        browser.NavigationCompleted+=(o,n)=>{
          if(!n.IsSuccess && n.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled)
            MessageBox.Show("无法加载工作台，请重启程序。\n"+n.WebErrorStatus,"双声");
        };
        browser.NewWindowRequested+=(o,n)=>{n.Handled=true;};
        browser.PermissionRequested+=(o,n)=>{n.State=CoreWebView2PermissionState.Deny;};
        browser.WebMessageReceived+=Receive;
        browser.NavigateToString(Encoding.UTF8.GetString(Program.Resource("desk")));
      } catch(Exception ex) {MessageBox.Show("界面启动失败，请检查 WebView2 运行时。\n"+ex.Message,"双声");Close();}
    }
    void Post(object obj) {
      if(closing||view.IsDisposed)return;
      view.CoreWebView2.PostWebMessageAsJson(Json.Dump(obj));
    }
    object Status() {
      return new {cli=cli!=null,keys=Storage.Providers.ToDictionary(p=>p,p=>store.Source(p))};
    }
    object Boot() {
      string state="",warning=store.Warning;
      try {state=store.LoadWorkspace();}
      catch {historyLocked=true;warning="原有记录无法解密。为避免覆盖，已停用自动保存，请导出重要内容。";}
      return new {state,status=Status(),warning};
    }
    async Task<string> Generate(Map req,string id) {
      if(active!=null)throw new Friendly("上一条请求还未结束，请稍后重试。");
      var provider=req.S("provider");
      bool test=req.Yes("test");
      var key=test&&req.S("key").Trim()!=""?req.S("key").Trim():store.GetKey(provider);
      var input=test?"只回复 OK。":req.S("input");
      var instructions=test?"文字连通性测试。请用纯文本回答，不要调用任何工具。":req.S("instructions");
      if(input.Length>350000||instructions.Length>10000)throw new Friendly("讨论内容过长，请新建讨论并缩短材料。");
      using(var cancel=new CancellationTokenSource())
      using(var timer=new CancellationTokenSource(TimeSpan.FromSeconds(test?75:300)))
      using(var both=CancellationTokenSource.CreateLinkedTokenSource(cancel.Token,timer.Token)) {
        active=cancel;activeId=id;
        try {
          var ct=both.Token;
          if(provider=="cli"){
            cli=Models.FindCli();
            return await Task.Run(()=>Models.Cli(cli,store.Root,instructions,input,ct));
          }
          return await Models.Api(provider,key,req.S("model").Trim(),instructions,input,d=>{if(!test) Post(new{id,delta=d});},ct);
        } catch(Exception ex) {
          if(cancel.IsCancellationRequested)throw new Friendly("已中止本次请求。");
          if(timer.IsCancellationRequested)throw new Friendly("模型响应超时，请检查网络后重试。");
          if(ex is Friendly)throw;
          if(ex is IOException||ex is HttpRequestException||ex is WebException) throw new Friendly("连接中断，请检查网络后重试。");
          throw new Friendly("模型调用失败，请检查连接或更换模型。");
        } finally {active=null;activeId="";}
      }
    }
    static void Open(string dest) {
      string link;
      switch(dest) {
        case "ark":link="https://console.volcengine.com/ark/region:cn-beijing/apikey";break;
        case "list":link="https://console.volcengine.com/ark/region:cn-beijing/docs/model-list";break;
        case "openai":link="https://platform.openai.com/api-keys";break;
        case "deepseek":link="https://api-docs.deepseek.com/zh-cn/quick_start/your_first_api_call/";break;
        case "kimi":link="https://platform.kimi.com/docs/get-api-key";break;
        case "qwen":link="https://help.aliyun.com/zh/model-studio/get-api-key";break;
        case "doubao":link="https://www.doubao.com/chat/";break;
        default: throw new Friendly("链接不可用。");
      }
      Process.Start(new ProcessStartInfo(link){UseShellExecute=true});
    }
    bool Export(Map req) {
      bool plain=req.S("format")=="txt";
      var name=String.Concat(req.S("title").Take(60).Where(ch=>!Char.IsControl(ch)&&!Path.GetInvalidFileNameChars().Contains(ch)));
      using(var dlg=new SaveFileDialog()){
        dlg.Title="导出到本机";dlg.FileName=String.IsNullOrWhiteSpace(name)?"双声记录":name;
        dlg.DefaultExt=plain?"txt":"md";
        dlg.Filter=plain?"纯文本 (*.txt)|*.txt":"Markdown (*.md)|*.md";
        dlg.AddExtension=true;dlg.RestoreDirectory=true;
        if(dlg.ShowDialog(this)!=DialogResult.OK) return false;
        Storage.ExportText(dlg.FileName,plain?"txt":"md",req.S("text"));return true;
      }
    }
    async Task<object> ReadMaterials(string[] paths,string id){
      if(reading!=null)throw new Friendly("正在导入上一批资料。");
      using(var cancel=new CancellationTokenSource()){
        reading=cancel;
        try{
          var output=new List<object>();
          long staged=0;
          foreach(var path in paths.Take(12)){
            if(cancel.IsCancellationRequested)break;
            var name=Path.GetFileName(path);
            var progress=new Progress<string>(p=>Post(new{id,delta=name+" · "+p}));
            try{
              var file=await Task.Run(()=>Imports.Load(path,progress,cancel.Token));
              long chars=file.project==null?file.text.Length:file.project.items.Sum(x=>(long)x.text.Length+x.path.Length);
              if(chars+staged>6500000)output.Add(new{name,error="本批资料过大，请单独导入此项目。"});
              else {output.Add(file);staged+=chars;}
            }catch(OperationCanceledException){break;}
            catch(Exception ex){output.Add(new{name,error=Imports.Problem(ex)});}
          }
          if(paths.Length>12)output.Add(new{name="超出数量",error="每批最多导入 12 个文件，其余文件未读取。"});
          return new{files=output,cancelled=cancel.IsCancellationRequested};
        }finally{reading=null;}
      }
    }
    string[] SelectProjectFolder(){
      using(var dlg=new FolderBrowserDialog()){
        dlg.Description="选择应用或网站的项目目录，稍后可选择要引用的源码文件。";
        dlg.ShowNewFolderButton=false;
        return dlg.ShowDialog(this)==DialogResult.OK?new[]{dlg.SelectedPath}:new string[0];
      }
    }
    string[] SelectMaterials(){
      using(var dlg=new OpenFileDialog()){
        dlg.Title="导入讨论资料";dlg.Multiselect=true;dlg.CheckFileExists=true;
        dlg.RestoreDirectory=true;dlg.DereferenceLinks=false;
        dlg.Filter=Imports.Filters;
        return dlg.ShowDialog(this)==DialogResult.OK?dlg.FileNames:new string[0];
      }
    }
    async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e) {
      if(closing||e.Source!="about:blank")return;
      string id="",cmd="";
      try {
        var m=Json.Parse(e.TryGetWebMessageAsString());
        id=m.S("id");cmd=m.S("cmd");object value=true;
        switch(cmd){
          case "boot":value=Boot();break;
          case "openFiles":case "openFolder":case "dropFiles":{
            string[] chosen=cmd=="openFolder"?SelectProjectFolder():cmd=="openFiles"?SelectMaterials():
              e.AdditionalObjects.OfType<CoreWebView2File>().Select(x=>x.Path).ToArray();
            if(cmd=="dropFiles"&&chosen.Length==0)throw new Friendly("无法读取拖入的文件，请使用「导入文件」。");
            value=await ReadMaterials(chosen,id);break;
          }
          case "cancelImport":if(reading!=null)reading.Cancel();break;
          case "source":value=store.LoadSource(m.S("ref"));break;
          case "save":
            if(historyLocked) throw new Friendly("本次无法自动保存，请导出重要内容。");
            store.SaveWorkspace(m.S("state"),m.List("sources"));break;
          case "keys":store.Keys(m);cli=Models.FindCli();value=Status();break;
          case "generate":value=await Generate(m,id);break;
          case "cancel":if(active!=null&&activeId==m.S("request"))active.Cancel();break;
          case "copy":Clipboard.SetText(m.S("text"));break;
          case "export":value=Export(m);break;
          case "visit":Open(m.S("dest"));break;
          case "notice":value=Encoding.UTF8.GetString(Program.Resource("notice"));break;
          default:throw new Friendly("操作不受支持。");
        }
        Post(new{id,value});
      } catch (Exception err){
        string error=err is Friendly?err.Message:
          cmd=="save"||cmd=="keys"?"写入失败，请检查本机磁盘和权限。":
          cmd=="export"?"导出失败，请选择可写的目录。":"操作未完成，请重试。";
        Post(new{id,error});
      }
    }
  }
}
