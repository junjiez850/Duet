'use strict';
const ports=new Map();
const native=window.chrome?.webview;
let seq=0,draftTimer,epoch=0,draftFiles=[],importBusy=false;
function call(cmd,args={},onDelta,objects){
  const id='m'+(++seq);
  const p=new Promise((resolve,reject)=>{
    ports.set(id,{resolve,reject,onDelta});
    if(!native){ports.delete(id);reject(new Error('请打开双声桌面版。'));return;}
    try{
      const payload=JSON.stringify({id,cmd,...args});
      if(objects)native.postMessageWithAdditionalObjects(payload,objects);
      else native.postMessage(payload);
    }catch{ports.delete(id);reject(new Error('请求未成功，请改用「导入文件」按钮。'));}
  });
  p.id=id;return p;
}
native?.addEventListener('message',e=>{
  const {id,value,error,delta}=e.data,job=ports.get(id);if(!job)return;
  if(delta!==undefined){job.onDelta?.(delta);return;}
  ports.delete(id);if(error)job.reject(new Error(error));else job.resolve(value);
});
const storedSources=new Set();
function save(){
  clearTimeout(draftTimer);
  const data=C.serializeWorkspace({version:3,topic,prefs,config,sessions,draftFiles},storedSources);
  return call('save',data).then(()=>{
    for(const src of data.sources)storedSources.add(src.id);
    if(saveFailed){saveFailed=false;header();}
  }).catch(e=>{if(!saveFailed)toast(e.message,true);saveFailed=true;header();});
}
const later=()=>{clearTimeout(draftTimer);draftTimer=setTimeout(save,300);};
function cancelRequest(id){if(id)call('cancel',{request:id}).catch(()=>{});}
const pauseFor=ms=>new Promise(r=>setTimeout(r,ms));
async function boot(){
  try{
    const init=await call('boot');conn=init.status;
    if(init.state){
      const state=JSON.parse(init.state);
      for(const p of Object.keys(prefs))if(state.prefs?.[p])prefs[p]=state.prefs[p];
      config=C.upgrade(state.config||{},state.prefs||{});
      draftFiles=state.draftFiles||[];topic=state.topic||'';sessions=(state.sessions||[]).map(C.restore);
      for(const f of C.projectDocs(draftFiles,sessions)){
        if(!f.sourceRef)continue;
        try{
          const text=await call('source',{ref:f.sourceRef});
          if(text.length!==f.project.parts.reduce((n,p)=>n+p.length,0))throw new Error('长度不符');
          f.text=text;storedSources.add(f.id);
        }catch{
          f.enabled=false;f.missing=true;
          toast(f.name+' 加密快照读取失败，已停用。请重新导入。',true);
        }
      }
    }else if(!conn.cli)config=C.defaults('openai');
    if(init.warning)toast(init.warning,true);
    home();
  }catch(e){
    $('#page').innerHTML=`<div class="home"><p>${esc(e.message)}</p></div>`;
  }
}
function ready(members){
  const absent=members.find(m=>!isReady(m.provider));
  if(!absent)return true;
  settingsDialog(absent.provider);
  $('#prefError').textContent='请先连接 '+absent.name+' 使用的服务，或在群聊设置中更换服务。';
  return false;
}
function inputRounds(){
  const el=$('#rounds');if(!el)return;
  config.rounds=C.positive(el.value);availability();
}
function start(demo=false){
  if(working||testing||current||importBusy)return;
  inputRounds();
  if(!demo){
    topic=$('#topic').value;
    if(!topic.trim()&&C.materials(draftFiles).count)topic=starter(draftFiles);
    if(!topic.trim()){$('#topic').focus();toast('请先写下需求或导入文件。');return;}
    if(!ready(config.team))return;
  }
  const s=C.create(demo?C.sampleTopic:topic,config,prefs,demo);
  if(!demo){s.files=draftFiles;draftFiles=[];topic='';}
  current=s;view='talk';demoSpeed=1;manualText='';shown=60;
  sessions.unshift(s);resume();
}
async function offline(s,job,chunk){
  let text=C.scripted(s);
  await pauseFor(450/demoSpeed);
  const chars=Array.from(text);
  for(let i=0;i<chars.length;i+=3){
    if(job.abort)return '';
    chunk(chars.slice(i,i+3).join(''));
    await pauseFor(67/demoSpeed);
  }
  return text;
}
function schedule(s,ms=900){
  const job=++epoch;
  setTimeout(()=>{
    if(job!==epoch||current!==s||s.status!=='running'||working||s.gate)return;
    if(s.draft?.trim()){
      pause();toast('检测到未发送的补充，已暂停。点击继续会一并提交。');return;
    }
    runTurn(s);
  },ms);
}
function kick(s){
  s.status='running';s.error='';s.updated=Date.now();
  sessions=[s,...sessions.filter(x=>x.id!==s.id)];
  ++epoch;save();runTurn(s);
}
function resume(){
  const s=current;
  if(!s||s.result||s.gate||testing||importBusy)return;
  if(working){
    if(s.status==='pausing'||s.stopAfter){s.stopAfter=false;s.status='running';save();talk(false);}
    return;
  }
  if(s.mode!=='demo'&&!ready(s.team))return;
  if(!submitDraft(true))return;
  kick(s);
}
function choose(action){
  const s=current;
  if(!s||!C.pending(s)||working||testing||importBusy)return;
  const editor=$('#finalEditor').value;
  if(s.mode!=='demo'&&!ready(action==='approve'?[C.find(s,editor)]:s.team))return;
  let rounds=action==='extend'?C.positive($('#moreRounds').value):1;
  if(!submitDraft(true))return;
  s.editor=editor;s.plusRounds=1;
  s.pasteDraft='';manualText='';
  if(action==='approve')C.confirm(s,editor);
  else if(action==='extend')C.extend(s,rounds);
  else C.asPlanned(s);
  kick(s);
}
async function runTurn(s){
  if(working||s.status!=='running'||s.result||s!==current)return;
  const turn=C.next(s);
  if(!turn){C.stop(s);save();talk();return;}
  if(turn.provider==='manual'){s.status='waiting';save();talk();return;}
  const job=working={session:s.id,turn,start:Date.now(),index:s.messages.length,text:'',abort:false};
  function chunk(d){if(working===job&&!job.abort){job.text+=d;showDelta();}}
  const follow=atEnd();talk(follow);
  try{
    const req=turn.provider==='demo'?offline(s,job,chunk):call('generate',C.build(s,prefs),chunk);
    job.id=req.id;
    const text=await req;
    if(job.abort)return;
    C.commit(s,turn,text,job.index);
    if(turn.final)view='result';
    else if(s.status==='pausing')s.status='paused';
  }catch(e){
    if(!job.abort)C.stop(s,e.message);
  }finally{
    if(working===job){
      working=null;
      if(job.abort)C.stop(s);
      save();talk(atEnd()||view==='result'||!!s.error);
      if(s.status==='running'&&current===s&&!s.gate&&!s.result)schedule(s,1100/(s.mode==='demo'?demoSpeed:1));
    }
  }
}
function pause(){
  if(!current||current.result||C.pending(current))return;
  if(working?.turn.final)return toast('正在定稿，需要时可先中止定稿。');
  ++epoch;
  if(!working)C.stop(current);
  else {current.stopAfter=false;current.status='pausing';}
  save();talk(false);
  if(working)toast('当前发言结束后暂停。');
}
function abortTurn(){
  if(!working||working.abort)return;
  ++epoch;working.abort=true;cancelRequest(working.id);
  toast('正在中止本次回复…');
}
function submitDraft(silent=false){
  const s=current;
  if(!s||s.result)return false;
  if(!s.draft?.trim()){if(!silent)toast('请写下想补充的内容。');return silent;}
  if(C.next(s)?.final)return false;
  if(s.messages.filter(m=>m.who==='me').reduce((n,m)=>n+m.text.length,0)+s.draft.length>90000){
    toast('群消息总字数已超过本次上下文容量，请精简补充内容。');return false;
  }
  C.intervene(s,s.draft);save();
  if(!silent){talk();toast(s.mode==='demo'?'已记录为演示批注。':s.status==='waiting'?'请重新复制包含这条消息的提示词。':'已发到群聊。');$('#note')?.focus();}
  return true;
}
function early(){
  const s=current;
  if(!s||s.result||s.gate||working?.turn.final)return;
  C.early(s,!!working);
  ++epoch;
  if(working){
    s.status='running';toast('等这次发言结束后，由你选择定稿或继续。');
  }
  save();talk(false);
}
function sendManual(){
  const s=current;
  if(s?.status!=='waiting'||C.next(s)?.provider!=='manual')return;
  const text=$('#paste').value.trim();
  if(!text)return toast('请先粘贴回复。');
  if(s.draft?.trim())return toast('请先发送补充，或清空补充输入框。');
  const t=C.next(s);
  s.status='running';C.commit(s,t,text);manualText='';s.pasteDraft='';
  if(t.final)view='result';
  save();talk();if(s.status==='running')schedule(s);
}
async function clipboard(text,label='已复制'){
  if(!text)return;
  await call('copy',{text});if(label)toast(label);
}
async function download(part,format){
  let s=current;
  let just=part==='final';
  let text=C.dump(s,just,format==='txt');
  const done=await call('export',{title:s.title+(just?' - 最终稿':' - 讨论记录'),format,text});
  if(done){closeModal();toast('已导出到本机。');}
}
function navigate(id){
  if(current?.id===id&&id){$('#desk').classList.remove('opened');return;}
  if(working){
    if(current.status==='running'&&!working.turn.final&&!current.stopAfter)pause();
    return toast('等当前发言结束后即可切换，也可以中止当前回复。');
  }
  ++epoch;
  if(current&&!current.result)C.stop(current,current.error);
  save();manualText='';shown=60;$('#desk').classList.remove('opened');
  if(!id){home();$('#topic').focus();return;}
  current=sessions.find(x=>x.id===id);
  if(!current)return home();
  manualText=current.pasteDraft||'';
  view=current.result?'result':'talk';talk();
}
