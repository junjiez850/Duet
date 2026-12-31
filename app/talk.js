'use strict';
let shown=60,threadObserver=null;
function showLatestControl(){
  const jump=$('#jump');if(jump)jump.hidden=view!=='talk'||atEnd();
}
function decision(s){
  const last=C.lastRound(s);
  return `<section class="decision" aria-label="定稿前确认">
    <div class="decisionHead">
      <span class="decisionTitle">${I('flag',16)} ${s.gate==='early'?'已提前停下':'第 '+last+' 轮已结束'}，要定稿吗？</span>
      <span class="flex"></span>
      ${s.gate==='early'?btn('asPlanned','按原计划继续','','text'):''}
    </div>
    ${showBatchProgress(s.files||[],true)}
    <div class="decisionLine">
      <div class="makeFinal">
        <label>定稿人<select id="finalEditor">${editorOptions(s)}</select></label>
        ${btn('approve','确认定稿','check','primary')}
      </div>
      <span class="or">或</span>
      <div class="makeMore">${stepper('moreRounds',s.plusRounds||1,'追加轮数')}${btn('extend','继续对话','messages-square','outline')}</div>
    </div>
    <div class="decisionNote" id="decisionNote"></div>
  </section>`;
}
function decisionNote(){
  if(!$('#decisionNote'))return;
  let el=$('#decisionNote');
  try{
    const x=C.positive($('#moreRounds').value);
    el.textContent='继续对话将新开 '+x+' 轮，共 '+x*current.team.length+' 次发言。'+(current.draft?.trim()?'下方文字会一并提交。':'确认定稿只调用定稿人一次。');
    el.classList.remove('invalid');
  }catch(e){el.textContent=e.message;el.classList.add('invalid');}
}
function talk(scroll=true) {
  const s=current;if(!s)return;
  side();header();
  let t=C.next(s), live=working?.session===s.id?working:null,review=C.pending(s),done=!!s.result;
  const was=$('#thread'),y=was?.scrollTop||0;
  const active=document.activeElement?.id;
  const p=document.activeElement?.selectionStart,q=document.activeElement?.selectionEnd;
  const items=s.messages.slice();let out='',last=0;
  if(live&&!live.turn.final)items.splice(live.index,0,{...live.turn,provider:C.find(s,live.turn.who).provider,busy:true});
  const offset=Math.max(0,items.length-shown);
  if(offset)out+=`<div class="loadOld">${btn('older','查看更早的 '+Math.min(offset,60)+' 条消息','arrow-up','outline small')}</div>`;
  for(const m of items.slice(offset)){
    if(m.who!=='me'&&last!==m.round){
      last=m.round;out+=`<div class="divider"><span>第 ${last} 轮</span></div>`;
    }
    out+=message(s,m,s.messages.indexOf(m),m.busy);
  }
  const demo=s.mode==='demo';
  if(done&&view==='talk')out+=`<div class="allDone">${I('circle-check')}讨论结束 ${btn('result','查看最终稿','file-text','text')}</div>`;
  if(t?.final&&live)out+=`<div class="divider"><span>整理最终稿</span></div>`+message(s,{...live.turn,provider:C.find(s,s.editor).provider},-1,true);
  if(s.error)out+=`<div class="errorbox">${I('circle-alert')}<span>${esc(s.error)}</span>${btn('settings','模型设置','','text',C.find(s,t?.who||s.editor)?.provider||'')}</div>`;
  if(t?.provider==='manual'&&s.status==='waiting'){
    out+=`<div class="bridge">
    <h3>${av('manual','tiny')} 等待 ${name(s,t.who)} ${t.final?'定稿':'回复'}</h3>
    <p>复制这一轮的需求与群聊内容，粘贴到豆包网页的新对话。拿到回复后粘贴到下方。</p>
    ${btn('relay','复制提示词并打开豆包','external-link','outline small')} ${btn('copyPrompt','仅复制','','text')}
    <textarea id="paste" rows="4" maxlength="24000" placeholder="粘贴豆包的完整回复…" aria-label="豆包回复">${esc(manualText)}</textarea>
    <div class="actions">${btn('submitManual',t.final?'保存成稿':'加入讨论','check','primary')}</div>
    </div>`;
  }
  const finalContent=done?
    `<article class="finalpaper"><div class="finalInfo">${av(C.find(s,s.editor).provider,'tiny')} ${name(s,s.editor)} 定稿<span>·</span>${time(s.finished)}<span class="flex"></span>${btn('copyResult','复制','copy','ghost small')}</div><div class="prose">${markup(s.result)}</div></article>`:'';
  const user=`<div class="request"><div class="requesttop">${I('notebook-pen',15)}创作需求<span class="flex"></span>${ib('copyTopic','copy','复制需求','',14)}</div><div class="usercopy">${esc(s.topic)}</div>${conversationFiles(s)}</div>`;
  const wait=live&&(s.status==='pausing'||s.stopAfter),paused=s.status==='paused';
  const actions=t?.final?btn(live?'abort':'stopManual','中止定稿','square','outline small'):
    (paused?btn('resume',s.error?'重试':'继续讨论',s.error?'rotate-ccw':'play','primary small'):
      wait?btn('resume',s.stopAfter?'取消提前定稿':'取消暂停','play','outline small'):btn('pause','暂停','pause','outline small'))+
    (live?ib('abort','square','中止当前回复并暂停','',15):'')+
    (!s.stopAfter&&(live||s.cursor>0)?btn('early','提前定稿','flag','outline small earlyBtn'):'');
  const selectTo=`<div class="mention">${I('at-sign',16)}<select id="mention" aria-label="提及群成员"><option value="">提醒群成员</option>${s.team.map(m=>option(m.id,m.name,'')).join('')}</select></div>`;
  const controls=done?
  `<div class="donebar">${btn('revise','基于成稿再创作','square-pen','outline')}${btn('saveFinal','导出最终稿','download','primary')}</div>`:
  `<div class="controls ${review?'confirmBox':''}">
    ${review?decision(s):`<div class="runrow">${actions}<span class="flex"></span>${demo?btn('speed',demoSpeed+'× 演示','','ghost small'):
      live?`<span class="timer">${I('clock-3',14)}<span id="elapsed"></span></span>`:''}</div>`}
    ${t?.final?`<div class="hint">${name(s,t.who)} 正在定稿。如需补充要求，可先中止定稿。</div>`:
    `<div class="interject">${demo?'':ib('importFiles','paperclip','导入文件或压缩包','',18)+ib('importFolder','folder-code','项目文件夹','',18)}${selectTo}<textarea placeholder="${demo?'发送演示批注，预设台词不变…':'发到群聊，所有 AI 都能看到…'}" id="note" maxlength="2400" rows="1" aria-label="群消息">${esc(s.draft)}</textarea>
      <button type="button" class="send" data-do="note" title="发送群消息 (Enter)" aria-label="发送群消息">${I('arrow-up',18)}</button>
    </div>`}
  </div>`;
  const mode=demo?'离线演示':s.mode==='manual'?'含网页接力':'自动群聊';
  const indicator=review?C.lastRound(s):Math.min(s.round,s.rounds);
  const stage=done?'已完成':t?.final?'最终稿':'第 '+indicator+' / '+s.rounds+' 轮';
  const desc=review||done?s.cursor+' 次发言':t?name(s,t.who)+(t.final?' 定稿':' 发言'):'等待中';
  const ratio=Math.min(1,((s.round-1)+(s.team.length-C.remaining(s).length)/s.team.length)/s.rounds);
  $('#page').innerHTML=`<div class="talk">
    <div class="topline">
      <div class="talkWidth">
       <button data-do="log" class="tab ${view==='talk'?'sel':''}">群聊记录</button>
       <button data-do="result" class="tab ${view==='result'?'sel':''}" ${!done?'disabled title="确认定稿后可查看"':''}>最终稿</button>
       <span class="flex"></span>${s.files?.length?fileSummary(s):''}<span class="mode ${s.mode}">${mode}</span>
       <button class="membersBtn" data-do="details" title="查看成员和分工"><span class="stack">${s.team.slice(0,4).map(m=>av(m.provider,'tiny')).join('')}</span>群成员 (${s.team.length}) ${I('chevron-right',14)}</button>
      </div>
    </div>
    <div id="thread" tabindex="0"><div class="threadbody talkWidth">${view==='result'?finalContent:user+out}</div></div>
    <div class="bottom talkWidth">
      <button type="button" class="btn outline small" id="jump" data-do="jump" hidden>${I('arrow-down',14)} 回到最新</button>
    ${done?'':`<div class="progressrow"><div class="runstate ${s.error?'err':s.status}" role="status">${statusText(s)}</div><span>${stage}</span><div class="meter"><div style="width:${ratio*100}%"></div></div><span class="speaker">${desc}</span></div>`}
    ${controls}</div>
  </div>`;
  showDelta();tick();decisionNote();
  let target=$('#thread');
  if(view==='result')target.scrollTop=scroll?0:y;
  else target.scrollTop=scroll?target.scrollHeight:y;
  threadObserver?.disconnect();
  let sticky=view==='talk'&&atEnd();
  target.addEventListener('scroll',()=>{sticky=view==='talk'&&atEnd();showLatestControl();},{passive:true});
  threadObserver=new ResizeObserver(()=>{
    if(sticky&&view==='talk')target.scrollTop=target.scrollHeight;
    showLatestControl();
  });
  threadObserver.observe(target);
  showLatestControl();
  if(active==='note'||active==='paste'){
    let el=$('#'+active);
    if(el){el.focus({preventScroll:true});el.setSelectionRange(p,q);}
  }
}
function tick(){
  if($('#elapsed')&&working)$('#elapsed').textContent=Math.floor((Date.now()-working.start)/1000)+' 秒';
}
function atEnd(){
  let n=$('#thread');return !n||n.scrollHeight-n.clientHeight-n.scrollTop<85;
}
function showDelta(){
  const area=$('#partial');
  if(!area||!working?.text)return;
  let scroll=atEnd();
  area.classList.add('typing');area.textContent=working.text;
  if(scroll)$('#thread').scrollTop=$('#thread').scrollHeight;
  showLatestControl();
}
setInterval(tick,1000);
