using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace Duet {
  static class Json {
    static JavaScriptSerializer Serializer() { return new JavaScriptSerializer {MaxJsonLength=64000000,RecursionLimit=45}; }
    public static string Dump(object x) { return Serializer().Serialize(x); }
    public static Map Parse(string s) { return Serializer().Deserialize<Map>(s); }
    public static string S(this Map m, string k) { object o; return m!=null && m.TryGetValue(k,out o) ? o as string ?? "" : ""; }
    public static Map M(this Map m, string k) { object o; return m!=null && m.TryGetValue(k,out o) ? o as Map : null; }
    public static bool Yes(this Map m, string k) {object o;return m!=null && m.TryGetValue(k,out o) && o is bool && (bool)o;}
    public static IEnumerable<Map> List(this Map m,string k){
      var a=m!=null && m.ContainsKey(k) ? m[k] as System.Collections.IEnumerable : null;
      if(a!=null) foreach(var x in a) if(x is Map) yield return (Map)x;
    }
  }
  class Friendly : Exception { public Friendly(string s):base(s){} }
  class Models {
    public static string FindCli() {
      var basePath=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OpenAI","Codex","bin");
      try {
        if(Directory.Exists(basePath)) {
          var newest=Directory.GetDirectories(basePath).Select(d=>Path.Combine(d,"codex.exe")).Where(File.Exists)
            .OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
          if(newest!=null) return newest;
        }
      } catch {}
      foreach(var path in (Environment.GetEnvironmentVariable("PATH")??"").Split(';')) {
        try {
          var p=path.Trim().Trim('"');
          if(!Regex.IsMatch(p,@"^[A-Za-z]:\\")) continue;
          var candidate=Path.Combine(p,"codex.exe");
          if(File.Exists(candidate)) return candidate;
        }catch{}
      }
      return null;
    }
    public const string CliOptions=@"exec --skip-git-repo-check --ephemeral --sandbox read-only --ignore-user-config --no-subagents --disable apps --disable plugins --disable hooks --disable shell_tool --disable unified_exec --disable image_generation --disable browser_use --disable view_image --disable in_app_browser -c web_search=disabled -c project_doc_max_bytes=0 -c model_reasoning_effort=low --color never --json -";
    public static async Task<string> Cli(string exe,string root,string instructions,string input,CancellationToken ct) {
      if(String.IsNullOrEmpty(exe)) throw new Friendly("未检测到 Codex。请安装并登录 Codex，或在模型设置里选用 OpenAI API。");
      var dir=Path.Combine(root,"sessions",Guid.NewGuid().ToString("N"));
      Directory.CreateDirectory(dir);
      try {
        var si=new ProcessStartInfo(exe,CliOptions) {
          WorkingDirectory=dir, UseShellExecute=false,CreateNoWindow=true,
          RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
          StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        foreach(string name in new[]{"ARK_API_KEY","DOUBAO_API_KEY","OPENAI_API_KEY","OPENAI_BASE_URL","CODEX_API_KEY","CODEX_THREAD_ID","DASHSCOPE_API_KEY","MOONSHOT_API_KEY","DEEPSEEK_API_KEY"}) si.EnvironmentVariables.Remove(name);
        using(var p=new Process{StartInfo=si}) {
          ct.ThrowIfCancellationRequested();
          try { p.Start(); } catch { throw new Friendly("无法启动 Codex，请检查安装或切换至 OpenAI API。"); }
          Action kill=()=>{try {if(!p.HasExited) p.Kill();}catch{}};
          using(ct.Register(kill)) {
            try {
              var stderr=p.StandardError.ReadToEndAsync();
              byte[] data=new UTF8Encoding(false).GetBytes(instructions+"\n\n"+input);
              await p.StandardInput.BaseStream.WriteAsync(data,0,data.Length,ct);
              p.StandardInput.Close();
              string line,last="",failure="";
              bool done=false;
              while((line=await p.StandardOutput.ReadLineAsync())!=null) {
                ct.ThrowIfCancellationRequested();
                if(!line.StartsWith("{")) continue;
                Map e; try{e=Json.Parse(line);}catch{continue;}
                var item=e.M("item");
                if(e.S("type")=="item.completed" && item.S("type")=="agent_message" && item.S("phase")!="commentary")
                  last=item.S("text");
                if(e.S("type")=="turn.completed")done=true;
                if(e.S("type")=="turn.failed") failure=e.M("error").S("message");
              }
              p.WaitForExit();
              string hint=(failure+" "+(await stderr)).ToLowerInvariant();
              ct.ThrowIfCancellationRequested();
              if(done && p.ExitCode==0 && !String.IsNullOrWhiteSpace(last)) return last.Trim();
              if(hint.Contains("usage limit")||hint.Contains("rate limit")||hint.Contains("429"))
                throw new Friendly("Codex 暂无可用额度，请稍后重试或切换至 OpenAI API。");
              if(hint.Contains("unauthorized")||hint.Contains("login required")||hint.Contains("401"))
                throw new Friendly("Codex 登录已失效，请重新登录 Codex 后重试。");
              throw new Friendly("Codex 未返回完整结果。请检查本机登录、网络或 CLI 版本，也可以切换至 OpenAI API。");
            } finally {kill();}
          }
        }
      } finally {try {Directory.Delete(dir,false);}catch{}}
    }
    public static string Error(int code) {
      switch(code) {
        case 400: case 422: return "请求未被接受。请核对模型 ID、接口兼容性和输入长度。";
        case 401: return "密钥验证失败。请核对所选平台的 API Key。";
        case 403: return "没有调用权限。请确认账户已开通模型，并且密钥有权使用它。";
        case 404: return "未找到可用模型，请核对服务是否已开通、地区和模型 ID。不能填 API Key 名称。";
        case 429: return "触发限流或额度不足。请检查用量，稍后再试。";
        default: return "模型服务暂时不可用（HTTP "+code+"）。请稍后重试。";
      }
    }
    static string ReadAnswer(Map r) {
      var parts=new List<string>();
      foreach(var item in r.List("output")) if(item.S("type")=="message")
        foreach(var seg in item.List("content")) {
          if(seg.S("type")=="refusal") throw new Friendly("模型未能回答这项要求，请调整需求后再试。");
          if(seg.S("type")=="output_text") parts.Add(seg.S("text"));
        }
      return String.Join("\n",parts);
    }
    public static async Task<string> ParseStream(Stream stream,Action<string> delta,CancellationToken ct,bool chat=false) {
      using(ct.Register(()=>{try{stream.Close();}catch{}}))
      using(var reader=new StreamReader(stream,Encoding.UTF8)) {
        var answer=new StringBuilder();
        string line,complete="";
        bool done=false;
        while((line=await reader.ReadLineAsync())!=null) {
          ct.ThrowIfCancellationRequested();
          if(!line.StartsWith("data:",StringComparison.Ordinal)) continue;
          var payload=line.Substring(5).Trim();
          if(payload=="[DONE]") {done=true;break;}
          if(payload=="") continue;
          Map e;
          try {e=Json.Parse(payload);}catch {throw new Friendly("模型返回的数据格式异常，请重新连接。");}
          var t=e.S("type");
          if(chat){
            if(e.M("error")!=null||t=="error")throw new Friendly("服务端返回错误，请核对模型权限和可用额度。");
            foreach(var part in e.List("choices")){
              string reason=part.S("finish_reason");
              if(reason!=""&&reason!="stop")throw new Friendly("回复没有正常结束，请调整篇幅或输入内容。");
              string fragment=part.M("delta").S("content");
              if(answer.Length+fragment.Length>220000)throw new Friendly("回复过长，请缩短篇幅。");
              if(fragment!=""){answer.Append(fragment);delta(fragment);}
            }
            continue;
          }
          if(t=="response.output_text.delta") {
            string chunk=e.S("delta");
            if(answer.Length+chunk.Length>220000) throw new Friendly("输出超出单次显示上限，请缩短篇幅。");
            answer.Append(chunk);delta(chunk);
          } else if(t=="response.completed") {
            var result=e.M("response");
            if(result.S("status")=="incomplete"||result.S("status")=="failed") throw new Friendly("回复未完成，请缩短篇幅或更换模型。");
            complete=ReadAnswer(result);done=true;break;
          } else if(t=="response.failed"||t=="error"||t=="response.error"||t=="response.incomplete"||e.M("error")!=null) {
            throw new Friendly("模型未完成回复，请检查模型设置、额度和内容长度，再点击重试。");
          }
        }
        ct.ThrowIfCancellationRequested();
        if(!done) throw new Friendly("连接提前中断。未完成的内容不会计入讨论，请重试。");
        var resultText=(String.IsNullOrWhiteSpace(complete)?answer.ToString():complete).Trim();
        if(resultText=="") throw new Friendly("模型没有返回文字，请调整内容后重试。");
        return resultText;
      }
    }
    static readonly HttpClient client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate}){ Timeout=Timeout.InfiniteTimeSpan };
    public static async Task<string> Api(string provider,string key,string model,string instructions,string input,Action<string> notify,CancellationToken ct,HttpClient mock=null) {
      bool chat=false;
      string uri;
      switch(provider) {
        case "ark":uri="https://ark.cn-beijing.volces.com/api/v3/responses";break;
        case "openai":uri="https://api.openai.com/v1/responses";break;
        case "deepseek":uri="https://api.deepseek.com/chat/completions";chat=true;break;
        case "qwen":uri="https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";chat=true;break;
        case "kimi":uri="https://api.moonshot.cn/v1/chat/completions";chat=true;break;
        default:throw new Friendly("未知模型服务。");
      }
      if(Regex.IsMatch(model,@"^(?:apikey-|sk-)",RegexOptions.IgnoreCase))throw new Friendly("请使用模型 ID 或接入点 ID，不能填写密钥名称。");
      if(!Regex.IsMatch(model,@"^[A-Za-z0-9_:.\/-]{1,160}$")) throw new Friendly("请填写正确的模型 ID。");
      if(String.IsNullOrWhiteSpace(key)||key.Length>1024||!Regex.IsMatch(key,@"^[\x21-\x7E]+$")) throw new Friendly("请在模型设置中填写有效的 API Key。");

      using(var req=new HttpRequestMessage(HttpMethod.Post,uri)) {
        req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",key);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));
        string payload=chat?
          Json.Dump(new {model,stream=true,messages=new[]{new {role="system",content=instructions},new {role="user",content=input}}}):
          Json.Dump(new {model,instructions,input,stream=true,store=false});
        req.Content=new StringContent(payload,Encoding.UTF8,"application/json");
        using(var resp=await (mock??client).SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct)) {
          if(!resp.IsSuccessStatusCode) throw new Friendly(Error((int)resp.StatusCode));
          using(var stream=await resp.Content.ReadAsStreamAsync()) return await ParseStream(stream,notify,ct,chat);
        }
      }
    }
  }
}
