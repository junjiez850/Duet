using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Collections.Generic;
using SharpCompress.Archives;
using SharpCompress.Common;
using SharpCompress.Readers;

namespace Duet {
  sealed class CodePart {
    public string path,text;
    public long size;
  }
  sealed class ProjectData {
    public List<CodePart> items=new List<CodePart>();
    public int ignored,sensitive,binary,oversize,unreadable,links;
    public bool capped;
    public string kind;
  }
  static partial class Imports {
    public const string ArchiveTypes="zip 7z rar tar tgz tar.gz";
    const int MiB=1024*1024;
    const int ArchiveLimit=128*MiB, ExpandedLimit=256*MiB;
    static readonly HashSet<string> SourceExtensions=Words(Plain+
      " hpp hxx hh cxx m mm swift kt kts gradle groovy dart scala lua gemspec java jsp jspx ftl csproj vbproj props targets sln slnx fs fsx vb vbhtml cshtml razor xaml axaml aspx ascx asm cmake make mk" +
      " envsample ruby erb haml r js vbscript jsx es6 coffee astro svelte mjs ejs pug nunjucks njk twig mustache hbs php phtml styl sass scss less postcss svg graphql gql proto thrift prisma sql vue nvue wxml wxss wxt wxs axml acss uts uvue tsx php3 mdx mdown ipynb" +
      " gitignore editorconfig gitattributes java properties conf cfg config toml ini json5 jsonc schema webmanifest lockfile manifest csx ps1 bash zsh fish pl pm bat cmd rb rs ex exs elixir erl hrl hs clj cljs jl cr zig sol stylus mod sum xml plist strings storyboard xib pbxproj htmlx go dockerfile xcconfig cmakelists avsc v gradle vuex jsonnet");
    static readonly HashSet<string> SpecialNames=Words("readme license notice authors changelog copying makefile gnumakefile gemfile rakefile brewfile podfile dockerfile containerfile procfile vagrantfile cmakelists.txt build.gradle settings.gradle gradlew .gitignore .gitattributes .editorconfig .dockerignore .prettierrc .eslintrc .babelrc .stylelintrc .nvmrc .browserslistrc .npmignore .prettierignore .eslintignore .htaccess robots.txt");
    static readonly HashSet<string> SkipDirs=Words("node_modules .git .hg .svn __macosx paxheader paxheaders.0 .next .nuxt .output .cache .turbo .vite .svelte-kit .parcel-cache dist build out coverage vendor bower_components generated target .gradle .dart_tool .pub-cache .venv venv env __pycache__ .pytest_cache .mypy_cache .tox .vscode .idea .vs bin obj .angular .yarn pods deriveddata .build .serverless .terraform .vercel .netlify .history .pnpm-store .pnpm .bundle tmp temp logs cache .expo .godot .cxx .sass-cache");
    static readonly HashSet<string> SkipFiles=Words("package-lock.json npm-shrinkwrap.json pnpm-lock.yaml yarn.lock composer.lock cargo.lock poetry.lock go.sum pipfile.lock .ds_store desktop.ini thumbs.db .pnp.cjs bun.lock deno.lock");
    static readonly HashSet<string> PrivateDirs=Words(".ssh .aws .gnupg .azure .kube .gcloud .docker .secrets .codex .cursor .claude .vault secrets credentials keystore keys .config");
    static readonly HashSet<string> PrivateNames=Words("google-services.json googleservice-info.plist local.properties .npmrc .yarnrc .pypirc .netrc .git-credentials .env .envrc .htpasswd known_hosts settings.local.json id_rsa id_ecdsa id_dsa id_ed25519 .bash_history .zsh_history wp-config.php auth.json secrets.json .dev.vars");
    static readonly HashSet<string> SecretExt=Words("pem key p12 pfx jks keystore kdbx cer crt der mobileprovision provisionprofile snk ppks ppk ovpn tfvars");
    static readonly HashSet<string> Archives=Words(ArchiveTypes);
    static HashSet<string> Words(string s){return new HashSet<string>(s.Split(new[]{' '},StringSplitOptions.RemoveEmptyEntries),StringComparer.OrdinalIgnoreCase);}
    static readonly Regex PrivateFile=new Regex(@"(^|[._-])(env|private[-_]?key|credentials?|secrets?|tokens?|keystore|service[-_]?account|api[-_]?keys?|access[-_]?keys?|passwd|passwords?|id_rsa|id_ed25519)([._-]|$)|^appsettings\.(local|production)\.",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    // Conservative check for common embedded credentials. It is not a guarantee.
    static readonly Regex EmbeddedSecret=new Regex(
      @"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:sk-(?:proj-)?|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza)[A-Za-z0-9_\-]{16,}|\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|https?)://[^\s/:]+:[^\s/@]+@|(?:password|passwd|api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|authorization|secret|token)['""]?\s*[:=]\s*['""][^'""\r\n]{6,}['""]",
      RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(220));
    static bool PrivateFileName(string leaf){
      string ext=Path.GetExtension(leaf).TrimStart('.');
      return SecretExt.Contains(ext)||PrivateNames.Contains(leaf)||PrivateFile.IsMatch(leaf);
    }
    static bool IsPackage(string name){
      return name.EndsWith(".tar.gz",StringComparison.OrdinalIgnoreCase)||Archives.Contains(Path.GetExtension(name).TrimStart('.'));
    }
    static string ValidRelative(string raw){
      if(String.IsNullOrWhiteSpace(raw))return null;
      string path=raw.Replace('\\','/');
      while(path.StartsWith("./",StringComparison.Ordinal))path=path.Substring(2);
      if(path.Length==0||path.Length>440||path.StartsWith("/")||path.IndexOfAny(new[]{':','?','*','"','<','>','|'})>=0||
        path.Any(ch=>Char.IsControl(ch)||(ch>='\u202a'&&ch<='\u202e')||(ch>='\u2066'&&ch<='\u2069')))return null;
      string[] parts=path.Split('/');
      if(parts.Length>40||parts.Any(s=>s==""||s=="."||s==".."||s.EndsWith(".")||s!=s.Trim()))return null;
      return path;
    }
    static bool SkipFolder(ProjectData data,string name){
      if(PrivateDirs.Contains(name)){data.sensitive++;return true;}
      if(SkipDirs.Contains(name)||name.StartsWith(".",StringComparison.Ordinal)&&name!=".github"){data.ignored++;return true;}
      return false;
    }
    static bool IsCode(ProjectData data,string path,long size){
      var parts=path.Split('/');
      for(int i=0;i<parts.Length-1;i++)if(SkipFolder(data,parts[i]))return false;
      string leaf=parts.Last(),ext=Path.GetExtension(leaf).TrimStart('.');
      if(PrivateFileName(leaf)){data.sensitive++;return false;}
      if(SkipFiles.Contains(leaf)||Regex.IsMatch(leaf,@"\.(min|bundle|chunk|prod|vendor)\.(c?js|mjs|css)$|\.map$|\.generated\.|^~\$",RegexOptions.IgnoreCase)){
        data.ignored++;return false;
      }
      if(!SpecialNames.Contains(leaf)&&(!SourceExtensions.Contains(ext)||leaf.StartsWith("."))&&!leaf.StartsWith("Dockerfile.",StringComparison.OrdinalIgnoreCase)){
        data.binary++;return false;
      }
      if(size<=0||size>MiB){data.oversize++;return false;}
      return true;
    }

    sealed class Collect {
      public readonly ProjectData data=new ProjectData();
      public readonly CancellationToken token;
      readonly IProgress<string> progress;
      readonly HashSet<string> names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      int count,characters;
      long byteCount;
      public Collect(string kind,IProgress<string> status,CancellationToken ct){
        data.kind=kind;progress=status;token=ct;
      }
      public bool Continue(){
        token.ThrowIfCancellationRequested();
        if(++count>40000||data.items.Count>=2000||characters>=4000000||byteCount>=48*MiB){
          data.capped=true;return false;
        }
        if(count==1||count%150==0)progress.Report("扫描项目 · 可选 "+data.items.Count+" 份源码");
        return true;
      }
      public void Read(string raw,long size,Func<Stream> open){
        string path=ValidRelative(raw);
        if(path==null||!names.Add(path)){data.links++;return;}
        if(!IsCode(data,path,size))return;
        byteCount+=size;
        try{
          byte[] bytes=new byte[(int)size];
          using(var input=open()){
            for(int i=0;i<bytes.Length;){
              token.ThrowIfCancellationRequested();int n=input.Read(bytes,i,bytes.Length-i);
              if(n<=0){data.unreadable++;return;}i+=n;
            }
          }
          string enc;
          var source=Decode(bytes,out enc).Replace("\r\n","\n").Replace('\r','\n');
          if(source.Length>MiB){data.oversize++;return;}
          if(String.IsNullOrWhiteSpace(source)||source.Any(c=>Char.IsControl(c)&&c!='\t'&&c!='\n'&&c!='\f')){
            data.binary++;return;
          }
          if(EmbeddedSecret.IsMatch(source)){data.sensitive++;return;}
          if(source.Length+characters>4000000){data.capped=true;return;}
          data.items.Add(new CodePart{path=path,text=source,size=size});characters+=source.Length;
        }catch(OperationCanceledException){throw;}
        catch(RegexMatchTimeoutException){data.sensitive++;}
        catch(Friendly){data.binary++;}
        catch(DecoderFallbackException){data.binary++;}
        catch(IOException){data.unreadable++;}
        catch(UnauthorizedAccessException){data.unreadable++;}
      }
    }
    static void WalkFolder(string path,Collect c){
      var root=new DirectoryInfo(path);
      if(root.Parent==null||root.Attributes.HasFlag(FileAttributes.ReparsePoint))
        throw new Friendly("请直接选择项目所在文件夹，不要选择磁盘根目录或文件夹链接。");
      var prefix=root.FullName.TrimEnd('\\')+"\\";
      var pending=new Queue<DirectoryInfo>();pending.Enqueue(root);
      while(pending.Count>0){
        c.token.ThrowIfCancellationRequested();
        var folder=pending.Dequeue();
        try{
          if(folder.Attributes.HasFlag(FileAttributes.ReparsePoint)){c.data.links++;continue;}
          foreach(var entry in folder.EnumerateFileSystemInfos()){
            if(!c.Continue())return;
            try{
              if(!entry.FullName.StartsWith(prefix,StringComparison.OrdinalIgnoreCase)||
                 (entry.Attributes&(FileAttributes.ReparsePoint|FileAttributes.System|FileAttributes.Device))!=0){c.data.links++;continue;}
              string rel=entry.FullName.Substring(prefix.Length);
              if(entry is DirectoryInfo){
                if(SkipFolder(c.data,entry.Name))continue;
                if(ValidRelative(rel)==null){c.data.links++;continue;}
                pending.Enqueue((DirectoryInfo)entry);
              }else{
                var file=(FileInfo)entry;
                c.Read(rel,file.Length,()=>file.Open(FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete));
              }
            }catch(IOException){c.data.unreadable++;}
            catch(UnauthorizedAccessException){c.data.unreadable++;}
          }
        }catch(UnauthorizedAccessException){c.data.unreadable++;}
        catch(IOException){c.data.unreadable++;}
      }
    }
    static bool IsLink(IEntry item){
      if(!String.IsNullOrEmpty(item.LinkTarget))return true;
      // TAR exposes LinkTarget, but has no Windows file attribute accessor.
      int attrs;
      try{attrs=item.Attrib??0;}catch(NotImplementedException){return false;}catch(NotSupportedException){return false;}
      return ((attrs>>16)&0xF000)==0xA000||(attrs&(int)FileAttributes.ReparsePoint)!=0;
    }
    static void InspectArchive(Stream stream,Collect c){
      var options=new ReaderOptions{LeaveStreamOpen=true};
      if(c.data.kind=="TAR"||c.data.kind=="TGZ"||c.data.kind=="TAR.GZ")options.ArchiveEncoding=new ArchiveEncoding{Default=Encoding.UTF8};
      using(var archive=ArchiveFactory.Open(stream,options)){
        if(archive.Type!=ArchiveType.SevenZip&&archive.Type!=ArchiveType.Rar&&archive.Type!=ArchiveType.Zip&&archive.Type!=ArchiveType.Tar)
          throw new Friendly("压缩包类型不匹配，请改用 ZIP。");
        long total=0;int count=0;
        foreach(var entry in archive.Entries){
          c.token.ThrowIfCancellationRequested();
          if(++count>40000)throw new Friendly("压缩包内条目超过 4 万，请移除依赖、构建目录后重试，或选择项目文件夹。");
          if(entry.IsEncrypted||entry.IsSplitAfter)throw new Friendly("请改用无密码、非分卷的项目压缩包。");
          if(entry.IsDirectory)continue;
          if(entry.Size<0||entry.Size>ExpandedLimit-total)throw new Friendly("压缩包展开后超过 256 MB，请精简或改用「项目文件夹」。");
          total+=entry.Size;
        }
        if(archive.IsSolid||archive.Type==ArchiveType.SevenZip){
          using(var reader=archive.ExtractAllEntries()){
            while(reader.MoveToNextEntry()){
              if(!c.Continue())break;
              var entry=reader.Entry;
              if(entry.IsDirectory)continue;
              if(IsLink(entry)){c.data.links++;continue;}
              c.Read(entry.Key,entry.Size,()=>reader.OpenEntryStream());
            }
          }
        }else{
          foreach(var entry in archive.Entries){
            if(!c.Continue())break;
            if(entry.IsDirectory)continue;
            if(IsLink(entry)){c.data.links++;continue;}
            c.Read(entry.Key,entry.Size,()=>entry.OpenEntryStream());
          }
        }
      }
    }
    static void WalkArchive(string path,Collect c){
      using(var fs=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
        if(fs.Length==0||fs.Length>ArchiveLimit)throw new Friendly("请使用不超过 128 MB 的非空压缩包，或直接选择项目文件夹。");
        if(!path.EndsWith(".tgz",StringComparison.OrdinalIgnoreCase)&&!path.EndsWith(".tar.gz",StringComparison.OrdinalIgnoreCase)){
          InspectArchive(fs,c);return;
        }
        using(var gzip=new GZipStream(fs,CompressionMode.Decompress,true))
        using(var inner=new MemoryStream()){
          var buffer=new byte[65536];int n;
          while((n=gzip.Read(buffer,0,buffer.Length))>0){
            c.token.ThrowIfCancellationRequested();
            if(inner.Length+n>ExpandedLimit)throw new Friendly("TAR 展开后超过 256 MB，请拆分项目或直接导入文件夹。");
            inner.Write(buffer,0,n);
          }
          inner.Position=0;InspectArchive(inner,c);
        }
      }
    }
    static Material LoadProject(string path,IProgress<string> status,CancellationToken token){
      bool folder=Directory.Exists(path);
      string label=folder?"文件夹":path.EndsWith(".tar.gz",StringComparison.OrdinalIgnoreCase)?"TAR.GZ":Path.GetExtension(path).TrimStart('.').ToUpperInvariant();
      var col=new Collect(label,status,token);
      status.Report("正在扫描"+label);
      try{
        if(folder)WalkFolder(path,col);else WalkArchive(path,col);
      }catch(OperationCanceledException){throw;}
      catch(Friendly){throw;}
      catch(Exception){throw new Friendly(folder?"无法访问该文件夹，请确认当前用户有读取权限。":"压缩包读取失败。请检查是否损坏、加密、分卷或格式不受支持。");}
      var data=col.data;
      if(!data.items.Any())throw new Friendly("未找到可导入的源码或文本。已跳过依赖、二进制文件和可能敏感的内容。文档、图片请单独导入。");
      token.ThrowIfCancellationRequested();
      data.items.Sort((a,b)=>StringComparer.OrdinalIgnoreCase.Compare(a.path,b.path));
      return new Material{name=folder?new DirectoryInfo(path).Name:Path.GetFileName(path),project=data,
        size=folder?data.items.Sum(v=>v.size):new FileInfo(path).Length,detail=label+" · "+data.items.Count+" 个源码文件"};
    }
  }
}
