// Isolated development UI. No real model calls, credential persistence, or disk writes.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const mock=(()=>{
  let imports=0;let status={cli:true,keys:{ark:'saved'}},handler;
  window.chrome=window.chrome||{};
  window.chrome.webview={
    addEventListener(_,cb){handler=cb},
    postMessage(raw){
      let req=JSON.parse(raw);let send=(data)=>handler({data:{id:req.id,...data}});
      let ok=value=>send({value});
      switch(req.cmd){
        case 'boot':ok({status,state:sessionStorage.getItem('scratch')||''});break;
        case 'save':
          for(const snapshot of req.sources||[])sessionStorage.setItem('sample:'+snapshot.id,snapshot.text);
          sessionStorage.setItem('scratch',req.state);ok(true);break;
        case 'source':ok(sessionStorage.getItem('sample:'+req.ref));break;
        case 'keys':if(req.key)status.keys[req.provider]=req.remember?'saved':'memory';if(req.drop)status.keys[req.provider]='';ok(status);break;
        case 'openFolder':
        case 'openFiles':{
          if(location.search==='?big'){
            const items=Array.from({length:186},(_,i)=>({path:'site/src/'+String(i+1).padStart(3,'0')+'-页面.vue',text:('<template>演示页面 '+i+'</template>\n').padEnd(8000,' ') }));
            ok({files:[{name:'示例网站.zip',size:608000,project:{kind:'ZIP',items,ignored:1477,sensitive:0}}],cancelled:false});break;
          }
          if(location.search==='?project'){
            const material=JSON.parse(document.querySelector('script#testProject').textContent);
            if(req.cmd==='openFolder'){material.name='sample-site';material.project.kind='文件夹';}
            ok({files:[material],cancelled:false});break;
          }
          imports++;
          let rows=imports===1?[{name:'活动资料.docx',size:11379,detail:'Word · 3 段',text:'书店夜读会\n参加人数为 24 人\n预算 360 元'},{name:'客流.csv',size:74,detail:'CSV · UTF-8',text:'时间,人数\n16时,128\n19时,201'}]:
          [{name:'补充资料.md',size:254,detail:'MD · UTF-8',text:'补充的内容\n请重点分析活动成本'},{name:'空白文档.txt',error:'文件为空。'}];
          ok({files:rows,cancelled:false});break;
        }
        case 'generate':{
          if(req.test){ok('OK');break;}
          let s=JSON.parse(req.input),final=s.本次任务==='交付最终稿';
          let msg='测试回复 '+s.你的昵称+' · '+req.provider+' · 已收到 '+s.先前发言.length+' 条发言，'+s.用户补充.length+' 条补充。';
          if(s.参考文件?.[0]?.项目文件)msg+='\n'+s.参考文件[0].项目文件.map(f=>f.相对路径).join(' | '); 
          if(s.参考文件)msg+='收到 '+s.参考文件.length+' 份参考文件（'+s.参考文件.map(d=>d.文件名).join('、')+'）。';
          if(final)msg='# 测试成稿\n\n'+msg+'\n\n'+s.用户补充.join(' ');
          setTimeout(()=>send({delta:msg.slice(0,10)}),250);
          setTimeout(()=>ok(msg),650);break;
        }
        default:ok(true);
      }
    }
  };
}).toString();
http.createServer((req,res)=>{
  if(!['/','/?project','/?big'].includes(req.url)){res.writeHead(404);res.end();return;}
  let page=fs.readFileSync(path.resolve(__dirname,'../build/desk.html'),'utf8');
  let original=page.match(/<script>([\s\S]*?)<\/script>/)[1];
  let script='('+mock+')();\n'+original;
  let hash=crypto.createHash('sha256').update(script).digest('base64');
  page=page.replace(original,()=>script).replace(/sha256-[^']+/,()=>('sha256-'+hash));
  if(req.url==='/?project'){
    const json=fs.readFileSync(path.resolve(__dirname,'../build/projects/sample-for-ui.json'),'utf8').replaceAll('<','\\u003c');
    page=page.replace('</body>',()=>'<script type="application/json" id="testProject">'+json+'</script></body>');
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end(page);
}).listen(0,'127.0.0.1',function(){console.log('http://127.0.0.1:'+this.address().port+'/');});
