'use strict';
function itemOptions(id,rename=false){
  dialogId=id;
  let s=sessions.find(x=>x.id===id);if(!s)return;
  modal('讨论选项',`<label for="title">讨论标题</label><input id="title" value="${esc(s.title)}" maxlength="60">`,
    btn('delete','删除记录','trash-2','ghost red')+'<span class="flex"></span>'+btn('renameDone','保存','','primary'),'compact');
  $('#title').focus();$('#title').select();
}
function details(){groupInfo();}
function updateCount(el){
  if(el.id==='rounds'){
    try{inputRounds();later();}
    catch(e){$('#modeHint').textContent=e.message;}
  }
  if(el.id==='moreRounds'){
    try{current.plusRounds=C.positive(el.value);later();}catch{}
    decisionNote();
  }
  if(el.id==='teamRounds')teamInput(el);
}
async function act(el){
  const a=el.dataset.do,id=el.dataset.id;
  let s=current;
  if(importBusy&&a!=='stopImport')return;
  if(picker){
    if(a==='close')exitProject();else projectAction(a,id);
    return;
  }
  switch(a){
    case 'batchRounds':{
      const n=C.materials(availableFiles()).remaining;
      const el=$(current?'#moreRounds':'#rounds');
      if(!el||!n)return;
      el.value=Math.ceil(n/(current||config).team.length);
      updateCount(el);save();el.focus();el.select();toast('已填入轮数，尚未发起请求。');break;
    }
    case 'importFiles':await importFiles();break;
    case 'importFolder':await importFiles(null,true);break;
    case 'stopImport':el.disabled=true;el.textContent='正在取消…';await call('cancelImport');break;
    case 'discardFile':removeFile(id);break;
    case 'forgetFile':removeFile(id,true);break;
    case 'viewFile':await previewFile(id);break;
    case 'summarize':
      if(!topic.trim()){topic=starter(draftFiles);$('#topic').value=topic;later();}
      else toast('你已有创作需求，保留原文。可以直接开始讨论。');
      $('#topic').focus();break;
    case 'pickRange':case 'toggleFile':case 'entireFile':case 'highlight':modifyFile(a);break;
    case 'new':navigate();break;
    case 'panel':$('#desk').classList.toggle(innerWidth<=880?'opened':'collapsed');break;
    case 'search':{
      let node=$('#find');node.hidden=!node.hidden;
      if(node.hidden){$('#filter').value='';showHistory();}else $('#filter').focus();break;
    }
    case 'session':navigate(id);break;
    case 'more':case 'rename':itemOptions(id);break;
    case 'renameDone':{
      let name=$('#title').value.trim();if(!name)return toast('标题不能为空。');
      sessions.find(x=>x.id===dialogId).title=name;closeModal();save();showHistory();header();break;
    }
    case 'delete':
      if(s?.id===dialogId&&(working||s.status==='running'))return toast('请先暂停讨论，再删除记录。');
      modal('删除这条讨论？','<p>讨论记录和成稿都会从本机移除，已导出的文件会保留。</p>',btn('close','取消','','outline')+btn('confirmDelete','删除','','danger'),'compact');break;
    case 'confirmDelete':
      sessions=sessions.filter(x=>x.id!==dialogId);closeModal();
      if(s?.id===dialogId)home();else showHistory();save();break;
    case 'sample':topic=samples[+id][2];$('#topic').value=topic;$('#topic').focus();homeDetails();later();break;
    case 'roles':inputRounds();editTeam(id);break;
    case 'addMember':inputRounds();editTeam('',true);break;
    case 'details':groupInfo();break;
    case 'minus':case 'plus':{
      const field=$('#'+id),n=Number(field.value)||0;
      field.value=Math.max(1,Math.floor(n)+(a==='plus'?1:-1));updateCount(field);break;
    }
    case 'pickMember':case 'upMember':case 'downMember':case 'applyTeam':case 'removeMember':case 'addAnother':
      teamAction(a,id);break;
    case 'settings':{
      if(working?.turn.final) return toast('请在定稿完成后更换模型，或先中止定稿。');
      if(s&&!s.result&&(s.status==='running'||s.status==='waiting'))pause();
      settingsDialog(id);break;
    }
    case 'saveSettings':await storeSettings();break;
    case 'eraseKey':{
      const field=$('#key-'+id);
      field.value='';field.dataset.drop='yes';field.placeholder='保存后清除手动填写的密钥';el.hidden=true;
      field.closest('.modelForm').dataset.changed='yes';$('#remember-'+id).checked=false;
      $('#state-'+id).textContent='';break;
    }
    case 'url':await call('visit',{dest:id});break;
    case 'test':await testConnection(id);break;
    case 'jump':$('#thread').scrollTop=$('#thread').scrollHeight;showLatestControl();break;
    case 'older':{
      const offset=$('#thread').scrollHeight;shown+=60;talk(false);
      $('#thread').scrollTop+=$('#thread').scrollHeight-offset;break;
    }
    case 'stopManual':C.stop(s);s.pasteDraft='';manualText='';save();talk();break;
    case 'approve':case 'extend':case 'asPlanned':choose(a);break;
    case 'guide':guide();break;
    case 'licenses':modal('第三方软件声明','<pre class="license">'+esc(await call('notice'))+'</pre>',btn('guide','返回','','outline'),'guide');break;
    case 'close':closeModal();break;
    case 'demo':start(true);break;
    case 'start':start(false);break;
    case 'speed':demoSpeed=demoSpeed===1?2:demoSpeed===2?4:1;el.textContent=demoSpeed+'× 演示';break;
    case 'pause':pause();break;
    case 'resume':resume();break;
    case 'abort':abortTurn();break;
    case 'early':early();break;
    case 'note':submitDraft();break;
    case 'copyMsg':await clipboard(s.messages[+id].text);break;
    case 'copyResult':await clipboard(C.dump(s,true));break;
    case 'copyTopic':await clipboard(s.topic);break;
    case 'copyPrompt':case 'relay':{
      let req=C.build(s,prefs);await clipboard(req.instructions+'\n\n'+req.input,'提示词已复制，请粘贴到豆包。');
      if(a==='relay')await call('visit',{dest:'doubao'});break;
    }
    case 'submitManual':sendManual();break;
    case 'result':if(s.result){view='result';talk();}break;
    case 'log':view='talk';talk(false);$('#thread').scrollTop=0;break;
    case 'export':exportDialog();break;
    case 'download':await download($('#part').value,$('#format').value);break;
    case 'saveFinal':await download('final','md');break;
    case 'revise':
      if(draftFiles.length||topic.trim())return toast('首页还有未发送的资料或需求，请先处理首页草稿。');
      topic=('请在下面的成稿基础上继续优化。\n\n原始需求\n'+s.topic+'\n\n成稿\n'+s.result).slice(0,12000);
      if(topic.length>=12000)toast('已取前 12000 个字符，请精简后继续。',true);
      navigate();$('#topic').setSelectionRange(0,0);break;
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button[data-do]');
  if(el&&!el.disabled)act(el).catch(e=>toast(e.message,true));
});
$('#modal').addEventListener('cancel',e=>{e.preventDefault();if(picker){exitProject();return;}if(importBusy){call("cancelImport").catch(()=>{});return;}closeModal();});
document.addEventListener('input',e=>{
  let el=e.target;
  if(el.id==='sourceSearch'){drawTree();return;}
  if(el.id==='topic'){
    topic=el.value;$('#count').textContent=topic.length>100?topic.length+' / 12000':'';later();
  }else if(el.id==='filter')showHistory();
  else if(el.id==='note'&&current){
    current.draft=el.value;el.style.height='auto';el.style.height=Math.min(el.scrollHeight,94)+'px';later();
    decisionNote();
  }else if(el.id==='paste'){manualText=el.value;current.pasteDraft=manualText;later();}
  else if(['rounds','teamRounds','moreRounds'].includes(el.id))updateCount(el);
  else if(el.closest('.modelForm')){
    const form=el.closest('.modelForm');
    form.dataset.changed='yes';
    if(!el.id.startsWith('remember-'))$('#state-'+form.dataset.p).textContent='';
  }
  else if(modalKind==='teamDialog'&&el.tagName!=='SELECT')teamInput(el);
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(picker){pickChange(el);return;}
  if(el.id==='channel')switchSource();
  if(el.id==='memberProvider'||el.id==='teamEditor')teamInput(el);
  if(el.id==='finalEditor'){current.editor=el.value;save();}
  if(el.id==='mention'&&el.value){
    const note=$('#note'),member=C.find(current,el.value);
    note.setRangeText('@'+member.name+' ',note.selectionStart,note.selectionEnd,'end');
    note.focus();note.dispatchEvent(new Event('input',{bubbles:true}));el.value='';
  }
});
document.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return;
  if($('#modal').open){
    if(e.key==='Enter'&&e.target.id==='title')$('[data-do="renameDone"]').click();
    return;
  }
  if(e.key==='Escape')$('#desk').classList.remove('opened');
  if(e.ctrlKey&&e.key.toLowerCase()==='n'){e.preventDefault();navigate();return;}
  if(e.key==='Enter'&&e.ctrlKey&&!current){e.preventDefault();$('[data-do="start"]')?.click();return;}
  if(e.key==='Enter'&&e.target.id==='note'&&!e.shiftKey){e.preventDefault();submitDraft();}
});
boot();
