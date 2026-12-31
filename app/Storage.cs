using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Linq;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace Duet {
  class Storage {
    public readonly string Root;
    public string Warning="";
    public static readonly string[] Providers={"ark","openai","deepseek","qwen","kimi"};
    readonly Dictionary<string,string> keys=new Dictionary<string,string>();
    readonly HashSet<string> remembered=new HashSet<string>();
    readonly HashSet<string> locked=new HashSet<string>();
    static string Group(string p){return p=="ark"||p=="openai"?"keys":"keys-"+p;}
    public Storage(string root) {
      Root=root;Directory.CreateDirectory(Root);
      foreach(string p in Providers) {
        string group=Group(p);
        try {
          string stored=Load(group);
          if(stored!=""){
            var value=Json.Parse(stored).S(p);
            if(value!=""){keys[p]=value;remembered.Add(p);}
          }
        }catch{locked.Add(group);Warning="部分密钥无法解密，请检查是否使用了同一个 Windows 账户。";}
      }
    }
    HashSet<string> activeSources=new HashSet<string>();
    static string SourceFile(string id){
      if(!Regex.IsMatch(id??"",@"\Af[a-z0-9]{6,40}\z"))throw new Friendly("项目记录标识不正确。");
      return "project-"+id;
    }
    static HashSet<string> FindSources(string state){
      var found=new HashSet<string>();
      if(!state.Contains("\"sourceRef\""))return found;
      var data=Json.Parse(state);
      foreach(var file in data.List("draftFiles").Concat(data.List("sessions").SelectMany(s=>s.List("files")))){
        string id=file.S("sourceRef");
        if(file.M("project")==null||id=="")continue;
        SourceFile(id);
        found.Add(id);
      }
      return found;
    }
    public string LoadSource(string id){
      if(!activeSources.Contains(id))throw new Friendly("未找到这个项目的加密快照。");
      string text=Load(SourceFile(id));
      if(String.IsNullOrEmpty(text))throw new Friendly("项目快照缺失，请重新导入该项目。");
      return text;
    }
    public void SaveWorkspace(string state,IEnumerable<Map> sources){
      var ids=FindSources(state);
      foreach(var data in sources){
        string id=data.S("id");
        if(!ids.Contains(id)||activeSources.Contains(id))continue;
        var text=data.S("text");
        if(text.Length==0||text.Length>4000000)throw new Friendly("请检查项目源码快照的大小。");
        Save(SourceFile(id),text);
      }
      foreach(string id in ids)if(!File.Exists(FilePath(SourceFile(id))))throw new Friendly("缺少项目快照，本次自动保存未完成。");
      // A reference must not reach disk until its encrypted snapshot is durable.
      Save("groups",state);
      var previous=activeSources;
      activeSources=ids;
      foreach(string id in previous.Except(ids)){
        try{File.Delete(FilePath(SourceFile(id)));}catch(IOException){}catch(UnauthorizedAccessException){}
      }
    }
    public string LoadWorkspace() {
      var state=Load("groups");
      if(state=="")state=Load("state");
      activeSources=FindSources(state);
      return state;
    }
    string FilePath(string name){ return Path.Combine(Root,name+".bin"); }
    static byte[] Entropy(string name) { return Encoding.UTF8.GetBytes("Duet.Desktop.1."+name); }
    public string Load(string name) {
      var path=FilePath(name);
      if(!File.Exists(path)) return "";
      var bytes=ProtectedData.Unprotect(File.ReadAllBytes(path),Entropy(name),DataProtectionScope.CurrentUser);
      return Encoding.UTF8.GetString(bytes);
    }
    public void Save(string name,string text) {
      if(text.Length>26000000) throw new Friendly("本机记录过多，请先导出较早的讨论并清理历史。");
      var bytes=ProtectedData.Protect(Encoding.UTF8.GetBytes(text),Entropy(name),DataProtectionScope.CurrentUser);
      var path=FilePath(name);
      var staging=path+".new";
      File.WriteAllBytes(staging,bytes);
      if(File.Exists(path)) File.Replace(staging,path,null);
      else File.Move(staging,path);
    }
    public static void ExportText(string filename,string format,string text){
      if((format!="md" && format!="txt")||!String.Equals(Path.GetExtension(filename),"."+format,StringComparison.OrdinalIgnoreCase))
        throw new Friendly("请保留导出文件的原始扩展名。");
      File.WriteAllText(filename,text,new UTF8Encoding(true));
    }
    public static string Env(string provider) {
      string name;
      switch(provider){
        case "ark":name="ARK_API_KEY";break;
        case "openai":name="OPENAI_API_KEY";break;
        case "deepseek":name="DEEPSEEK_API_KEY";break;
        case "qwen":name="DASHSCOPE_API_KEY";break;
        case "kimi":name="MOONSHOT_API_KEY";break;
        default:return "";
      }
      return (Environment.GetEnvironmentVariable(name)??"").Trim();
    }
    public string GetKey(string p) {return keys.ContainsKey(p)?keys[p]:Env(p);}
    public string Source(string p) {
      return keys.ContainsKey(p)?(remembered.Contains(p)?"saved":"memory"):Env(p)!=""?"env":"";
    }
    public void Keys(Map options) {
      string p=options.S("provider");
      if(Array.IndexOf(Providers,p)<0)throw new Friendly("所选服务不使用密钥。");
      string group=Group(p);
      if(locked.Contains(group))throw new Friendly("无法解密该服务的原密钥，已保留旧文件。请使用原 Windows 账户。");
      string entered=options.S("key").Trim();
      if(entered.Length>1024||entered.IndexOfAny(new[]{'\n','\r',' '})>=0)throw new Friendly("请核对密钥格式。");
      string value=options.Yes("drop")?"":entered!=""?entered:keys.ContainsKey(p)?keys[p]:"";
      bool persist=options.Yes("remember")&&value!="";
      // Each change is scoped to a single service. Keep untouched v1 credentials.
      if(persist||remembered.Contains(p)){
        var next=new Map();
        foreach(string other in remembered)if(other!=p&&Group(other)==group)next[other]=keys[other];
        if(persist)next[p]=value;
        if(next.Count>0)Save(group,Json.Dump(next));
        else if(File.Exists(FilePath(group)))File.Delete(FilePath(group));
      }
      if(persist)remembered.Add(p);else remembered.Remove(p);
      if(value=="")keys.Remove(p);else keys[p]=value;
    }
  }
}
