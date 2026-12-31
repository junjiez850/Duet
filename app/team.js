'use strict';
let teamDraft=null,selectedMember='',editingSession=false;
const option=(v,title,sel)=>`<option value="${esc(v)}" ${v===sel?'selected':''}>${esc(title)}</option>`;
const sourceOptions=sel=>Object.entries(C.sources).map(([id,p])=>option(id,p.label+' · '+connText(id),sel)).join('');
const editorOptions=s=>s.team.map(m=>option(m.id,m.name,s.editor)).join('');
function editTeam(id='',add=false){
  const s=current;
  if(s?.result||s?.status==='waiting'||working||s?.status==='running')return details();
  const src=s||config;
  editingSession=!!s;
  teamDraft=structuredClone({team:src.team,rounds:src.rounds,editor:src.editor});
  selectedMember=C.find(teamDraft,id)?.id||teamDraft.team[0].id;
  if(add)return newMember();
  roster();
}
function newMember(){
  const list=teamDraft.team;
  const p=Object.keys(C.sources).find(id=>id!=='manual'&&isReady(id)&&!list.some(m=>m.provider===id))||
    (isReady('cli')?'cli':list.find(m=>isReady(m.provider))?.provider||'deepseek');
  const m=C.member(p,list);
  list.push(m);selectedMember=m.id;roster();
  $('#nickname').focus();$('#nickname').select();
}
function roster(){
  const d=teamDraft,rows=d.team,who=selectedMember,m=C.find(d,who),idx=rows.indexOf(m);
  const locked=editingSession;
  modal('群聊设置',`<div class="rosterGrid">
    <section class="people"><div class="peopleHead">发言顺序 <span>${rows.length} 位</span></div>
      <div class="peopleList">${rows.map((p,n)=>`<button class="person ${p.id===who?'chosen':''}" data-do="pickMember" data-id="${p.id}">
        <span class="ordinal">${n+1}</span>${av(p.provider,'mini')}<span class="whoInfo"><b>${esc(p.name||'未命名')}</b><small>${esc(p.role||'填写角色')}</small></span>
        ${p.id===d.editor?I('pen-line',14):''}</button>`).join('')}</div>
      ${btn('addAnother','添加 AI','plus','addAi')}
    </section>
    <section class="editPerson">
      <div class="personTools"><span id="memberIcon">${av(m.provider,'mini')}</span><b>第 ${idx+1} 位成员</b><span class="flex"></span>
      ${idx?ib('upMember','arrow-up','提前发言'):''}${idx<rows.length-1?ib('downMember','arrow-down','推后发言'):''}
      ${rows.length>2?ib('removeMember','trash-2','移除成员'):''}</div>
      <div class="twoCols">
        <label>昵称<input id="nickname" value="${esc(m.name)}" maxlength="24" autocomplete="off" placeholder="在群里显示的名字"></label>
        <label>角色<input id="role" value="${esc(m.role)}" maxlength="24" placeholder="如文案编辑"></label>
      </div>
      <label>AI 服务<select id="memberProvider">${sourceOptions(m.provider)}</select></label>
      <label id="memberModelLine">成员专用模型 ID <small>可选</small><input id="memberModel" value="${esc(m.model)}" maxlength="160" spellcheck="false" autocomplete="off"></label>
      <div id="memberHint" class="fine"></div>
      <label>职责<textarea id="duties" maxlength="1500" rows="3" placeholder="这位 AI 在群聊中应该关注什么？">${esc(m.job)}</textarea></label>
    </section>
  </div>
  <div class="teamSummary">
    ${locked?'':`<div><label>每人发言轮数</label>${stepper('teamRounds',d.rounds,'群聊轮数')}</div>`}
    <label>默认定稿人<select id="teamEditor">${editorOptions(d)}</select></label>
  </div>
  <div id="teamCost" class="fine"></div>
  <div class="invalid" id="teamError" role="alert"></div>`,
  btn('close','取消','','outline')+btn('applyTeam','保存群聊设置','check','primary'),'teamDialog');
  updateMemberHint();teamCost();
  $('.person.chosen').scrollIntoView({block:'nearest'});
  if(innerWidth<640)$('.dlgBody').scrollTop=0;
}
function updateMemberHint(){
  const p=$('#memberProvider').value,isApi=!!C.sources[p].model;
  $('#memberModelLine').hidden=!isApi;
  $('#memberModel').placeholder='留空沿用 '+(prefs[p]||'平台默认模型');
  $('#memberIcon').innerHTML=av(p,'mini');
  const hint=$('#memberHint');
  hint.textContent=current?.mode==='demo'?'本次演示使用预设文本，不发送真实请求。':
    !isReady(p)?'请先保存群聊设置，再到「模型设置」连接此服务。':
    p==='manual'?'每次发言需手动粘贴豆包的回复。':
    p==='cli'?'使用本机已登录的 Codex，每位成员独立生成。':'复用所选服务的密钥，可为不同成员指定不同模型。';
}
function teamCost(){
  if(!teamDraft||!$('#teamCost'))return;
  $('#teamCost').textContent=editingSession?
    '已完成的发言会保留。已发言的成员本轮不重复发言。继续时，新加入的服务将收到需求与先前发言。':
    '每轮按列表顺序各发言一次，预计 '+(teamDraft.rounds*teamDraft.team.length)+' 次。定稿前会等你确认。';
}
function teamInput(el){
  const d=teamDraft,m=C.find(d,selectedMember);
  if(el.id==='teamRounds'){
    try{d.rounds=C.positive(el.value);teamCost();}catch{}
  }
  if(el.id==='nickname'||el.id==='role'){
    m[el.id==='role'?'role':'name']=el.value;
    $('.person.chosen b').textContent=m.name||'未命名';
    $('.person.chosen small').textContent=m.role||'填写角色';
    $('#teamEditor').innerHTML=editorOptions(d);
  }
  if(el.id==='duties')m.job=el.value;
  if(el.id==='memberModel')m.model=el.value;
  if(el.id==='memberProvider'&&el.value!==m.provider){
    const oldName=C.sources[m.provider].name;
    if(!m.name||m.name===oldName||m.name.startsWith(oldName+' ')){
      m.name=C.unique(C.sources[el.value].name,d.team.filter(x=>x!==m));
    }
    m.provider=el.value;m.model='';roster();
  }
  if(el.id==='teamEditor'&&d.editor!==el.value){d.editor=el.value;roster();}
}
function teamAction(a,id){
  const d=teamDraft,i=d.team.findIndex(m=>m.id===selectedMember);
  if(!editingSession){
    try {d.rounds=C.positive($('#teamRounds').value);}
    catch(err){$('#teamError').textContent=err.message;$('#teamRounds').focus();return;}
  }
  if(a==='applyTeam'){
    try{
      const team=C.checkTeam(d.team,d.editor);
      if(editingSession){
        C.changeTeam(current,team,d.editor);manualText='';current.pasteDraft='';current.plusRounds=1;
        closeModal();save();talk(false);
      }else{
        config={...d,team};closeModal();save();side();homeDetails();
      }
      teamDraft=null;
    }catch(err){$('#teamError').textContent=err.message;}
    return;
  }
  if(a==='addAnother')return newMember();
  if(a==='pickMember')selectedMember=id;
  if(a==='removeMember'&&d.team.length>2){
    d.team.splice(i,1);if(d.editor===selectedMember)d.editor=d.team[0].id;
    selectedMember=d.team[Math.max(0,i-1)].id;
  }
  if(a==='upMember'||a==='downMember'){
    const j=i+(a==='upMember'?-1:1);
    if(j>=0&&j<d.team.length)[d.team[i],d.team[j]]=[d.team[j],d.team[i]];
  }
  roster();
}
function groupInfo(){
  const s=current;
  if(!s)return;
  if(!s.result&&!working&&['paused','review'].includes(s.status))return editTeam();
  const person=(m,i)=>`<div class="memberLine"><span class="ordinal">${i+1}</span>${av(m.provider,'mini')}
    <div><b>${esc(m.name)}</b> · ${esc(m.role)} ${s.editor===m.id?'<span class="roleLabel">定稿</span>':''}
    <small>${C.sources[m.provider].label} ${esc(m.model||'')}</small><p>${esc(m.job)}</p></div></div>`;
  modal('本次群聊',`<p class="intro">${s.team.length} 位 AI · 已发言 ${s.cursor} 次 · ${s.result?'已完成':'计划 '+s.rounds+' 轮'}</p>
    ${s.team.map(person).join('')}${s.result?'':'<p class="fine">暂停后可以调整群成员。定稿前可重新选择定稿人。</p>'}`,btn('close','知道了','','primary'),'compact');
}
