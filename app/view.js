'use strict';
const $=s=>document.querySelector(s), I=(name,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" class="ic" style="--is:${size}px"><use href="#i-${name}"/></svg>`;
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
function av(provider,cls=''){
  const spec=C.sources[provider];
  const icon=spec?.icon||'user-round';
  const body=icon.startsWith('agent-')?`<svg aria-hidden="true"><use href="#${icon}"/></svg>`:I(icon,cls.includes('tiny')?14:cls.includes('mini')?16:19);
  return `<span class="avatar ${spec?.tone||'me'} ${cls}">${body}</span>`;
}
const ib=(action,icon,title,data='',size=17)=>`<button class="iconbtn" type="button" aria-label="${title}" title="${title}" data-do="${action}" data-id="${data}">${I(icon,size)}</button>`;
const btn=(action,title,icon='',classes='',data='')=>`<button type="button" data-do="${action}" class="btn ${classes}" data-id="${data}">${icon?I(icon,16):''}${title}</button>`;
const time=t=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
function toast(s,long=false){
  let n=document.createElement('div');n.className='toast';n.textContent=s;
  ($('#modal').open?$('#modal'):$('#toasts')).append(n);setTimeout(()=>n.remove(),long?6200:3000);
}
function markup(text) {
  // Escape first. Do not interpret HTML tags, links, embeds or model-generated controls.
  function line(str){return esc(str).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>');}
  const a=text.replace(/\r\n/g,'\n').split('\n');let out=[];
  for(let i=0;i<a.length;i++){
    let s=a[i],m;
    if(/^```/.test(s)){
      let c=[];while(++i<a.length&&!a[i].startsWith('```'))c.push(a[i]);
      out.push('<pre>'+esc(c.join('\n'))+'</pre>');
    }else if(s.includes('|')&&i+1<a.length&&/^\s*\|?[\s:|-]*---[\s:|-]*$/.test(a[i+1])){
      const row=(txt,tag)=>'<tr>'+txt.trim().replace(/^\||\|$/g,'').split('|').map(t=>'<'+tag+'>'+line(t.trim())+'</'+tag+'>').join('')+'</tr>';
      let html=row(s,'th');i++;while(i+1<a.length&&a[i+1].includes('|'))html+=row(a[++i],'td');
      out.push('<div class="table"><table>'+html+'</table></div>');
    }else if((m=s.match(/^(#{1,6})\s+(.+)$/)))out.push('<div class="mh h'+Math.min(m[1].length,3)+'">'+line(m[2])+'</div>');
    else if(/^\s*([-*]_?){3,}\s*$/.test(s))out.push('<hr>');
    else if(/^>\s?/.test(s))out.push('<blockquote>'+line(s.replace(/^>\s?/,''))+'</blockquote>');
    else if(/^\s*[-*]\s/.test(s))out.push('<div class="bullet">'+line(s.replace(/^\s*[-*]\s/,''))+'</div>');
    else if(!s.trim()){if(a[i-1]?.trim())out.push('<div class="space"></div>');}
    else out.push('<div class="ln">'+line(s)+'</div>');
  }
  return out.join('');
}
const samples=[
  ['clapperboard','短视频脚本',Duet.sampleTopic],
  ['megaphone','社交文案','为周末的城市散步活动写一篇小红书招募文案。面向在附近上学或工作的年轻人。给出 3 个标题和一篇 300 字以内的正文，语气轻松，不编造时间地点。'],
  ['lightbulb','创意策划','给一家社区咖啡店策划一场老顾客带新朋友的周末活动。预算 1000 元以内，现场只有两名店员。先比较三个创意，最终给出一个可落地的活动流程、物料和预算清单。'],
  ['book-open-text','深度写作','写一篇 800 字左右的随笔，主题是“为什么我们越来越难完整地读完一本书”。用具体的日常场景开篇，加入一个不同的观点，最后给出一个今晚就能做的小实验。']
];
const C=Duet;
let prefs=C.settings(),config=C.defaults(),sessions=[],conn={},topic='',current=null,view='talk',modalKind='',working=null;
let manualText='',demoSpeed=1,saveFailed=false;
const name=(s,id)=>esc(C.agentName(s,id));
function showHistory(){
  let query=$('#filter').value.trim().toLowerCase();
  let items=sessions.filter(x=>(x.title+' '+x.topic).toLowerCase().includes(query));
  let lastGroup='';
  $('#history').innerHTML=items.map(s=>{
    const today=new Date().setHours(0,0,0,0);
    const label=s.updated>=today?'今天':s.updated>=today-86400000?'昨天':'更早';
    let group=label!==lastGroup?`<div class="group">${label}</div>`:'';lastGroup=label;
    let title=(s.mode==='demo'?'演示 · ':C.pending(s)?'待确认 · ':'')+s.title;
    return group+`<div class="session ${s.id===current?.id?'active':''}"><button data-do="session" data-id="${s.id}" title="${esc(title)}">${I(s.mode==='demo'?'circle-play':s.result?'file-text':'messages-square',16)}<span>${esc(title)}</span></button>${ib('more','ellipsis','讨论选项',s.id)}</div>`;
  }).join('')||`<div class="empty">${I(query?'search':'messages-square',25)}<div>${query?'没有匹配的讨论':'还没有讨论记录'}</div>${query?'':'<small>首次讨论后将在这里显示</small>'}</div>`;
}
function isReady(p){
  return p==='cli'?conn.cli:p==='manual'||!!conn.keys?.[p];
}
function connText(p){
  return p==='cli'?(conn.cli?'已检测':'未检测'):p==='manual'?'手动接力':
    ({saved:'已加密',memory:'本次有效',env:'环境变量'})[conn.keys?.[p]]||'待配置';
}
function side(){
  const sourceIds=[...new Set((current?.mode==='demo'?config:(current||config)).team.map(m=>m.provider))];
  const row=p=>`<span class="connectrow">${av(p,'tiny')}${C.sources[p].name}<span class="flex"></span><span class="label ${isReady(p)?'ok':''}">${connText(p)}</span></span>`;
  $('#connections').innerHTML=`<button class="conbox" data-do="settings"><span class="contop">模型设置 ${I('settings',16)}</span>${sourceIds.slice(0,4).map(row).join('')}${sourceIds.length>4?'<span class="moreProviders">还有 '+(sourceIds.length-4)+' 个连接</span>':''}</button>`;
  showHistory();
}
function header(){
  let s=current;
  let toggle=ib('panel','panel-left','展开侧栏');
  $('#header').innerHTML=`<div class="opener">${toggle}</div>`+(s?
    `<div class="sTitle" title="${esc(s.title)}">${esc(s.title)}</div>${ib('rename','pen-line','修改标题',s.id,15)}<span class="flex"></span>
     <div class="saveLabel ${saveFailed?'warn':''}">${I(saveFailed?'triangle-alert':'circle-check',15)}${saveFailed?'保存失败':'本机自动保存'}</div>
     ${btn('export','导出','download','outline small')}`:
    `<span class="headline">群聊工作台</span><span class="flex"></span>${btn('settings','模型设置','settings-2','ghost small mobile-settings')}${btn('demo','体验演示','circle-play','outline small')}`);
}
function home(){
  threadObserver?.disconnect();threadObserver=null;
  current=null;view='talk';manualText='';side();header();
  $('#page').innerHTML=`<div class="home">
  <section class="start">
    <canvas id="art" aria-hidden="true"></canvas>
    <h1>今天想创作什么？</h1>
    <div id="pair"></div>
    <div class="composer">
      <div id="draftDocs"></div>
      <textarea id="topic" maxlength="12000" placeholder="写下你的想法、目标和要求，让群里的 AI 一起完成…" aria-label="创作需求" spellcheck="false">${esc(topic)}</textarea>
      <div class="composeActions">
        <button type="button" class="btn importMain" data-do="importFiles" title="导入文档或项目压缩包（ZIP、7z、RAR、TAR、TGZ）">${I('paperclip',17)}<span>导入文件</span></button><button type="button" class="btn importMain folderAction" data-do="importFolder" title="选择网站或应用源码目录">${I('folder-code',17)}<span>项目文件夹</span></button><div id="roundMenu"></div>${btn('roles','群聊设置','users-round','ghost tune')}
        <span class="flex"></span><span id="count"></span>
        <button class="btn primary startBtn" data-do="start" title="开始讨论 (Ctrl + Enter)">开始讨论 ${I('arrow-right',18)}</button>
      </div>
    </div>
    <div class="samples">${samples.map(([ic,t],i)=>btn('sample',t,ic,'chip',i)).join('')}</div>
    <div id="modeHint"></div>
  </section></div>`;
  homeDetails();
}
function stepper(id,num,label){
  return `<div class="steps"><button type="button" data-do="minus" data-id="${id}" aria-label="减少${label}">${I('minus',14)}</button><input id="${id}" type="number" min="1" step="1" inputmode="numeric" value="${num}" aria-label="${label}"><span>轮</span><button type="button" data-do="plus" data-id="${id}" aria-label="增加${label}">${I('plus',14)}</button></div>`;
}
function availability(){
  const missing=config.team.filter(m=>!isReady(m.provider));
  const n=config.team.length,k=config.rounds;
  const hint=$('#modeHint');if(!hint)return;
  const api=config.team.filter(m=>m.provider!=='manual').length;
  hint.innerHTML=missing.length?
    `${I('plug',14)} 请连接 ${[...new Set(missing.map(m=>C.sources[m.provider].name))].join('、')} ${btn('settings','去设置','','text',missing[0].provider)}`:
    `${I('messages-square',15)} ${n} 位 AI · ${n*k} 次发言${api<n?'（含 '+((n-api)*k)+' 次手动接力）':''} · 等你确认后由 ${name(config,config.editor)} 定稿`;
}
function homeDetails(){
  if(!$('#topic'))return;
  paintDuet($('#art'),config.team.length);renderDraftFiles();
  const chip=m=>`<button type="button" class="miniRole" data-do="roles" data-id="${m.id}" title="${esc(m.name)} · ${C.sources[m.provider].label} · ${esc(m.role)}">${av(m.provider,'mini')}<b>${esc(m.name)}</b><span>${esc(m.role)}</span></button>`;
  $('#pair').innerHTML=config.team.slice(0,4).map(chip).join('')+
     (config.team.length>4?btn('roles','另 '+(config.team.length-4)+' 位','','ghost small'):'')+btn('addMember','添加 AI','plus','addAi');
  $('#roundMenu').innerHTML=stepper('rounds',config.rounds,'讨论轮数');
  $('#count').textContent=topic.length>100?topic.length+' / 12000':'';
  availability();
}
function statusText(s){
  if(s.result)return '已完成';
  if(C.pending(s))return '待确认';
  if(s.error)return '需要处理';
  if(s.stopAfter)return '即将暂停';
  if(s.status==='paused')return '已暂停';
  if(s.status==='pausing')return '本次发言后暂停';
  if(s.status==='waiting')return '等待粘贴';
  return C.next(s)?.final?'定稿中':'讨论中';
}
function message(s,m,pos,live=false){
  const id=m.who,actor=C.find(s,id),provider=m.provider||actor?.provider||'me';
  let timing=live?'正在回复':m.time?time(m.time):'';
  if(m.batches?.length)timing+=' · '+m.batches.map(b=>b.index+'/'+b.total+' 批').join('，');
  return `<article ${live?'id="generating"':''} class="msg ${id==='me'?'me':C.sources[provider]?.tone||''}">
   ${av(provider)}<section>
    <div class="by"><b>${esc(m.by||C.agentName(s,id))}</b><span class="roleLabel">${id==='me'?'群消息':esc(m.role||actor?.role||'群成员')}</span><small>${timing}</small>
      ${live?'':ib('copyMsg','copy','复制发言',pos,15)}</div>
    <div class="prose" ${live?'id="partial"':''}>${live?'<span class="loading"><i></i><i></i><i></i></span>':markup(m.text)}</div>
   </section>
  </article>`;
}
