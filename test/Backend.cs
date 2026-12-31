using System;
using System.IO;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Duet;
using Map = System.Collections.Generic.Dictionary<string,object>;
class Backend {
  static int count;
  static void Check(bool x,string what){if(!x)throw new Exception(what);Console.WriteLine("OK  "+what);count++;}
  static async Task Fail(Task t,string term){
    try{await t;}catch(Friendly e){Check(e.Message.Contains(term),term);return;}
    throw new Exception("Expected failure "+term);
  }
  static Task<string> Stream(string s){
    return Models.ParseStream(new MemoryStream(Encoding.UTF8.GetBytes(s)),d=>{},CancellationToken.None);
  }
  class Fake:HttpMessageHandler {
    public string host;public bool Chat;public int status=200;
    public string sse="event: response.output_text.delta\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"中文✔\"}\n\ndata: [DONE]\n";
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r,CancellationToken c){
      var p=Json.Parse(await r.Content.ReadAsStringAsync());
      Check(r.RequestUri.Host==host && r.RequestUri.Scheme=="https" && r.RequestUri.AbsolutePath.EndsWith(Chat?"/chat/completions":"/responses"),host);
      Check(r.Headers.Authorization.Parameter=="test-token"&&r.Headers.Authorization.Scheme=="Bearer","authorization");
      if(Chat)Check(p.Yes("stream")&&Json.Dump(p["messages"]).Contains("需求")&&Json.Dump(p["messages"]).Contains("规则")&&!p.ContainsKey("store"),"chat request");
      else Check((bool)p["store"]==false&&p.Yes("stream")&&p.S("input")=="需求"&&p.S("instructions")=="规则","request payload");
      return new HttpResponseMessage((HttpStatusCode)status){Content=new StringContent(sse,Encoding.UTF8,"text/event-stream")};
    }
  }
  static async Task Test(string[] argv){
    await ImportTests.Run();
    await ProjectTests.Run();
    string root=Path.GetFullPath("sandbox-"+Guid.NewGuid().ToString("N"));
    var vault=new Storage(root);
    foreach(var ext in new[]{"md","txt"}){
      var path=Path.Combine(root,"开业短片 - 讨论记录."+ext);
      string body="完整记录\n送给下班等车的你 🚉\n\n结尾保留车票。";
      Storage.ExportText(path,ext,body);
      Check(File.ReadAllText(path)==body&&File.ReadAllBytes(path)[0]==239,"UTF8 export "+ext);
      File.Delete(path);
    }
    vault.Save("state","测试稿");vault.Save("state","新内容");
    Check(vault.Load("state")=="新内容","atomic DPAPI save/load");
    vault.Save("groups","群聊");Check(vault.LoadWorkspace()=="群聊"&&vault.Load("state")=="新内容","legacy history untouched");
    File.Delete(Path.Combine(root,"groups.bin"));Check(vault.LoadWorkspace()=="新内容","v1 history import");
    string largeText=new String('源',1488000)+"end-of-file";
    var sampleId="fdemotest186";
    var snapshot=new Map{{"id",sampleId},{"text",largeText}};
    var refs=Json.Dump(new {draftFiles=new[]{new{sourceRef=sampleId,project=new{kind="ZIP"}}}});
    vault.SaveWorkspace(refs,new[]{snapshot});
    var cold=new Storage(root);
    Check(cold.LoadWorkspace()==refs&&cold.LoadSource(sampleId)==largeText,"1.48M encrypted source, exact cold start");
    var cachedFile=Path.Combine(root,"project-"+sampleId+".bin");
    var before=File.GetLastWriteTimeUtc(cachedFile);
    var moved=Json.Dump(new {sessions=new[]{new {files=new[]{new {sourceRef=sampleId,project=new{kind="ZIP"}}}}}});
    cold.SaveWorkspace(moved,new Map[0]);
    Check(cold.LoadSource(sampleId)==largeText&&File.GetLastWriteTimeUtc(cachedFile)==before,"draft to chat without rewriting large files");
    bool invalid=false;
    try{cold.LoadSource("../state");}catch(Friendly){invalid=true;}
    Check(invalid,"read only referenced source IDs");
    cold.SaveWorkspace("{}",new Map[0]);
    Check(!File.Exists(cachedFile),"unused test source removed after save");
    File.Delete(Path.Combine(root,"groups.bin"));
    vault.Save("keys",Json.Dump(new {ark="legacy-ark",openai="legacy-gpt"}));
    vault=new Storage(root);
    Check(vault.Source("ark")=="saved"&&vault.GetKey("openai")=="legacy-gpt","v1 credentials");
    var opts=new Map{{"provider","ark"},{"key","test-token"},{"remember",true}};
    vault.Keys(opts);Check(!Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(root,"keys.bin"))).Contains("test-token"),"encrypted");
    var next=new Storage(root);
    Check(next.GetKey("ark")=="test-token","restore");
    Check(next.GetKey("openai")=="legacy-gpt","editing one key preserves others");
    next.Keys(new Map{{"provider","openai"},{"drop",true}});
    next.Keys(new Map{{"provider","deepseek"},{"key","different-token"},{"remember",true}});
    next.Keys(new Map{{"provider","ark"},{"remember",false}});
    Check(!File.Exists(Path.Combine(root,"keys.bin")) && next.GetKey("ark")=="test-token","session-only option");
    var check=new Storage(root);
    Check(check.GetKey("deepseek")=="different-token"&&check.Source("ark")!="saved","provider keys stay separate");
    check.Keys(new Map{{"provider","deepseek"},{"drop",true}});
    var fake=new Fake();var client=new HttpClient(fake);
    foreach(string id in new[]{"ark","openai"}){
      fake.host=id=="ark"?"ark.cn-beijing.volces.com":"api.openai.com";
      string delta="";
      string final=await Models.Api(id,"test-token","model","规则","需求",d=>delta+=d,CancellationToken.None,client);
      Check(delta==final&&final=="中文✔","stream "+id);
    }
    fake.status=401;
    await Fail(Models.Api("openai","test-token","model","规则","需求",d=>{},CancellationToken.None,client),"密钥验证失败");
    fake.status=200;fake.Chat=true;
    fake.sse="data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"hidden\"}}]}\r\n\r\ndata: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"！\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n";
    var mapping=new Dictionary<string,string>{{"deepseek","api.deepseek.com"},{"qwen","dashscope.aliyuncs.com"},{"kimi","api.moonshot.cn"}};
    foreach(var pair in mapping){
      fake.host=pair.Value;
      string delta="";
      string reply=await Models.Api(pair.Key,"test-token","model","规则","需求",d=>delta+=d,CancellationToken.None,client);
      Check(delta=="你好！"&&reply==delta,"chat stream "+pair.Key);
    }
    await Fail(Models.Api("ark","test-token","apikey-demo","规则","需求",d=>{},CancellationToken.None,client),"密钥名称");
    await Fail(Models.Api("other","test-token","demo","规则","需求",d=>{},CancellationToken.None,client),"未知模型");
    fake.sse="data: {\"choices\":[{\"delta\":{\"content\":\"一半\"},\"finish_reason\":\"length\"}]}\n";
    await Fail(Models.Api("kimi","test-token","demo","规则","需求",d=>{},CancellationToken.None,client),"没有正常结束");
    await Fail(Stream("data: {\"type\":\"response.output_text.delta\",\"delta\":\"half\"}\r\n\r\n"),"中断");
    await Fail(Stream("data: {\"type\":\"response.incomplete\"}\n"),"未完成");
    await Fail(Stream("data: {\"type\":\"response.failed\"}\n"),"未完成");
    await Fail(Stream("data: [DONE]\n"),"没有返回文字");
    Check(await Stream("data: {\"type\":\"response.completed\",\"response\":{\"output\":[{\"type\":\"message\",\"content\":[{\"type\":\"output_text\",\"text\":\"成稿\"}]}]}}\n")=="成稿","completed");
    Check(Models.Error(429).Contains("额度"),"rate limit");
    if(Array.IndexOf(argv,"--codex")>=0) {
      using(var timeout=new CancellationTokenSource(90000)) {
        var x=await Models.Cli(Models.FindCli(),root,"只做文本连通测试。不使用任何工具。","仅回复“连接成功”这四个字。",timeout.Token);
        Check(x.Contains("连接成功"),"live CLI UTF8 response");
      }
    }
    File.Delete(Path.Combine(root,"state.bin"));
    if(Directory.Exists(Path.Combine(root,"sessions")))Directory.Delete(Path.Combine(root,"sessions"));
    Directory.Delete(root);
    Console.WriteLine("PASS "+count);
  }
  static void Main(string[] argv){Test(argv).GetAwaiter().GetResult();}
}
