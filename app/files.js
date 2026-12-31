'use strict';
const summaryPrompt='请阅读已导入的参考文件，整理一份清晰的中文摘要，列出关键事实、数据、分歧和待核实的问题。涉及具体信息时标明文件名和所在页或表格。';
const availableFiles=()=>current?(current.files||=[]):draftFiles;
let focusFile='',dropDepth=0;
const amount=n=>Number(n).toLocaleString('zh-CN');
function fileType(f){
  if(f.project)return '<span class="docMark project">'+I(f.project.kind==='文件夹'?'folder-code':'file-archive',18)+'</span>';
  const ext=f.name.split('.').pop().toLowerCase();
  const c=ext==='pdf'?'pdf':ext==='docx'?'word':['xlsx','csv','tsv'].includes(ext)?'sheet':ext==='pptx'?'slides':/图片/.test(f.detail)?'photo':'plain';
  const icon=({pdf:'file-text',word:'file-text',sheet:'table-2',slides:'presentation',photo:'image',plain:'file'})[c];
  return `<span class="docMark ${c}">${I(icon,18)}</span>`;
}
function fileTags(files,editable){
  const m=C.materials(files);
  return m.rows.map(({f,take,requested,batches,index})=>{
    const flag=f.missing?'快照缺失':!f.enabled?'未引用':batches?.length>1?'第 '+(index+1)+'/'+batches.length+' 批':take<requested||f.truncated?'节选':f.project?f.project.parts.filter(p=>p.on).length+' 个文件':take!==f.text.length?'选区':f.detail.includes('OCR')?'OCR':'';
    return `<div class="docChip ${!f.enabled?'disabled':''}">
     <button type="button" class="chipBody" data-do="viewFile" data-id="${f.id}" title="预览 ${esc(f.name)}">
     ${fileType(f)}<span class="docCap"><b>${esc(f.name)}</b><small>${flag?flag+' · ':''}${amount(take)} 字符</small></span></button>
     ${editable?ib('discardFile','x','移除 '+esc(f.name),f.id,14):''}</div>`;
  }).join('');
}
function showBatchProgress(files,review=false){
  const m=C.materials(files);
  if(!m.batched.length)return '';
  const team=review?current.team:config.team;
  const turns=Math.ceil(m.remaining/team.length);
  const bar=m.batched.map(r=>`<div class="batchState"><b title="${esc(r.f.name)}">${esc(r.f.name)}</b><span>已引用 ${r.seen.length} / ${r.batches.length} 批</span>
    <div class="batchMeter"><i style="width:${r.seen.length*100/r.batches.length}%"></i></div></div>`).join('');
  return `<div class="batchStrip">${bar}
    <div class="batchSuggestion">${turns?'每次发言引用一批，覆盖剩余源码需 '+turns+' 轮。':'全部批次均已引用，继续时会循环。'}
      ${turns?btn('batchRounds','填入 '+turns+' 轮','','text'):''}</div></div>`;
}
function renderDraftFiles(){
  if(!$('#draftDocs'))return;
  const m=C.materials(draftFiles),isProject=starter(draftFiles)===projectPrompt;
  $('#draftDocs').innerHTML=draftFiles.length?`<div class="docTop">
    <button type="button" data-do="viewFile" class="docTotal">${I('files',14)} ${draftFiles.length} 份资料 · ${m.batched.length?'本次 ':''}${amount(m.total)} 字符 ${I('chevron-right',13)}</button>
    ${m.partial?'<span class="clipFlag">部分节选</span>':''}<span class="flex"></span>
    ${btn('summarize',isProject?'生成开发提示词':'生成摘要提示词','wand-sparkles','text')}
    </div><div class="docChips">${fileTags(draftFiles,true)}</div>
    ${showBatchProgress(draftFiles)}
    <p class="docTip">${m.count?'开始后，群成员将收到引用的文字。点击文件可预览和选择段落。':'当前文件已全部停用。'}</p>`:'';
  $('#topic').placeholder=m.count?(isProject?'写下开发需求，留空则分析项目结构与改进方向…':'说明如何使用这些资料，留空则自动整理摘要…'):'写下需求，或拖入文档、项目文件夹、源码压缩包…';
  $('.composer').classList.toggle('hasDocs',draftFiles.length>0);
}
function fileSummary(s){
  const m=C.materials(s.files);
  return `<button type="button" class="docCounter" data-do="viewFile" title="管理参考文件">${I('paperclip',14)} 资料 ${m.count}/${s.files.length}${m.batched.length?' · 分批':m.partial?' · 节选':''}</button>`;
}
function conversationFiles(s){
  if(!s.files?.length)return '';
  return `<div class="docChips inChat">${fileTags(s.files,false)}</div>`;
}
function isReadOnly(){
  return !!(current&&(current.result||current.mode==='demo'||C.next(current)?.final));
}
function haltBeforeChange(){
  if(isReadOnly())return false;
  const s=current;
  if(s?.status==='running'&&!s.stopAfter||s?.status==='waiting')pause();
  return true;
}
function refreshFiles(){
  save();
  if(!current)renderDraftFiles();else talk(false);
}
function removeFile(id,inside=false){
  if(!haltBeforeChange())return;
  const list=availableFiles(),i=list.findIndex(x=>x.id===id);if(i<0)return;
  list.splice(i,1);refreshFiles();
  if(inside){if(list.length)previewFile(list[Math.min(i,list.length-1)].id);else closeModal();}
  toast('已从讨论资料中移除，原文件未改动。');
}
function previewFile(id){
  const list=availableFiles();
  if(!list.length)return;
  const m=C.materials(list),row=m.rows.find(r=>r.f.id===id)||m.rows[0];
  const {f,start,take,requested}=row;
  if(f.project)return reopenProject(f);
  focusFile=f.id;
  const limited=take<requested&&f.enabled;
  const readonly=isReadOnly();
  let summary=!f.enabled?'未引用此文件':('引用第 '+amount(start+1)+' 至 '+amount(start+take)+' 个字符，共 '+amount(f.text.length)+' 个字符');
  const picker=m.rows.map(({f:doc,take:used})=>`<button type="button" class="docRow ${doc.id===f.id?'active':''}" data-do="viewFile" data-id="${doc.id}" title="${esc(doc.name)}">
    ${fileType(doc)}<span class="docCap"><b>${esc(doc.name)}</b><small>${!doc.enabled?'未引用':amount(used)+' 字符'}${doc.truncated||doc.warning?' · 请核对':''}</small></span></button>`).join('');
  modal('参考文件',`<div class="library">
    <div class="libraryLeft"><strong>${list.length} 份资料</strong><div class="docList">${picker}</div>${readonly?'':btn('importFiles','导入文件','plus','addAi')}</div>
    <div class="filePreview"><div class="previewHead">${fileType(f)}<span class="docCap"><b>${esc(f.name)}</b><small>${esc(f.detail)} · ${sizeLabel(f.size)}</small></span>${readonly?'':ib('forgetFile','trash-2','移除文件',f.id)}</div>
      ${f.warning||limited?`<div class="fileWarning">${esc(f.warning)} ${limited?'引用额度不足，当前仅发送节选。可停用其他文件，或选择更短的段落。':''}</div>`:''}
      <div class="previewTools"><span id="clipStats">${summary}</span>${take?btn('highlight','查看引用','','text'):''}</div>
      <textarea id="extracted" aria-label="提取的文字" readonly spellcheck="false">${esc(f.text)}</textarea>
      ${readonly?'':`<div class="previewTools"><span class="fine" id="selectionInfo">拖选上方文字可指定引用范围</span><span class="flex"></span>${btn('pickRange','仅引用选区','','text')}${btn('entireFile','恢复全文','','text')}</div>`}
    </div>
  </div>
  <p class="docPrivacy">本次共引用 ${amount(m.total)} / ${amount(C.fileBudget)} 字符。${readonly?'此处仅供查看。':'超出限额时优先保留短文件，其余平分。调整立即保存，不改变已发送的内容。'}</p>`,
  (readonly?'':btn('toggleFile',f.enabled?'停用此文件':'启用此文件',f.enabled?'eye-off':'eye','outline'))+'<span class="flex"></span>'+btn('close','完成','check','primary'),'fileDialog');
  const editor=$('#extracted');
  editor.onselect=()=>{
    const info=$('#selectionInfo'),n=editor.selectionEnd-editor.selectionStart;
    if(info)info.textContent=n?'已选 '+amount(n)+' 字符':'拖选上方文字可指定引用范围';
  };
  $('.docRow.active').scrollIntoView({block:'nearest',inline:'nearest'});
}
function sizeLabel(n){return n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';}
function modifyFile(a){
  const row=C.materials(availableFiles()).rows.find(r=>r.f.id===focusFile);if(!row)return;
  const {f,start,take}=row,box=$('#extracted');
  if(a==='highlight'){
    box.focus();box.setSelectionRange(start,start+take);
    const mirror=document.createElement('div');
    mirror.className='measureExcerpt';mirror.style.width=box.clientWidth+'px';mirror.textContent=f.text.slice(0,start)+'\u200b';
    box.before(mirror);box.scrollTop=Math.max(0,mirror.clientHeight-70);mirror.remove();return;
  }
  if(a==='pickRange'){
    let from=box.selectionStart,to=box.selectionEnd;
    if(!f.text.slice(from,to).trim())return toast('请先在预览中拖选一段文字。');
    if(!haltBeforeChange())return;
    if(from&&/[\uDC00-\uDFFF]/.test(f.text[from]))from--;
    if(/[\uD800-\uDBFF]/.test(f.text[to-1]))to++;
    f.start=from;f.end=Math.min(to,f.text.length);f.enabled=true;
  }else{
    if(!haltBeforeChange())return;
    if(a==='toggleFile')f.enabled=!f.enabled;
    if(a==='entireFile'){f.enabled=true;f.start=0;f.end=f.text.length;}
  }
  refreshFiles();previewFile(f.id);
  if(a==='pickRange')modifyFile('highlight');
}
async function importFiles(objects=null,folder=false){
  if(importBusy)return;
  if(isReadOnly())return toast('请新建真实讨论或中止定稿后再导入。');
  if(availableFiles().length>=12)return toast('已有 12 份资料，请先移除部分文件。');
  if(!haltBeforeChange())return;
  importBusy=true;
  modal('导入文件',`<div class="importStatus">${I('file-text',25)}<b id="reading">${objects?'正在读取本机文件…':folder?'请选择项目文件夹':'请选择文档或源码压缩包，可按住 Ctrl 多选'}</b>
    <p>支持 ZIP、7z、RAR、TAR、TAR.GZ 和 TGZ，压缩包最大 128 MB。普通资料每份最多 25 MB。每场讨论最多 12 份。</p>
    <p>文件在本机处理。发起下一次模型请求时，才会发送引用的文字和文件名。</p></div>`,btn('stopImport','取消导入','','outline'),'compact');
  $('#modal .dlgHead button').hidden=true;
  let batch;
  try{
    batch=await call(objects?'dropFiles':folder?'openFolder':'openFiles',{},d=>{if($('#reading'))$('#reading').textContent=d;},objects);
  }catch(e){closeModal();toast(e.message,true);return;}
  finally{importBusy=false;}
  closeModal();
  if(batch.cancelled){toast('已取消导入，本批文件未加入。');return;}
  if(!batch.files?.length)return;
  let list=availableFiles(),problems=[],added=[],warning=false;
  for(const entry of batch.files){
    if(entry.error){problems.push(entry.name+' · '+entry.error);continue;}
    if(list.length>=12){problems.push(entry.name+' · 已有 12 份资料。');continue;}
    let doc;
    try{doc=entry.project?await candidates(entry):C.makeFile(entry);if(!doc)continue;}catch(e){problems.push(entry.name+' · '+e.message);continue;}
    if(list.some(x=>x.name===doc.name&&x.text===doc.text&&JSON.stringify(x.project)===JSON.stringify(doc.project))){
      problems.push(doc.name+' · 相同文件已在资料中，未重复添加。');continue;
    }
    if(list.some(x=>x.name===doc.name)){
      const full=doc.name;let n=2;
      while(list.some(x=>x.name===doc.name)){
        let dot=full.lastIndexOf('.');if(dot<=0)dot=full.length;
        doc.name=full.slice(0,dot)+' ('+(n++)+')'+full.slice(dot);
      }
    }
    if(doc.warning)warning=true;
    list.push(doc);added.push(doc);
  }
  if(added.length)refreshFiles();
  const used=C.materials(list);
  if(!added.length&&!problems.length)return;
  const label=current?'下一次回复与定稿会参考已启用的资料。':starter(list)===projectPrompt?'请写下开发需求，或直接开始分析项目。':'请填写创作需求，或直接开始生成摘要。';
  if(problems.length||used.partial||warning){
    modal('已导入 '+added.length+' 份资料',
    (added.length?`<p class="intro">${label}</p>`:'')+
    (used.partial?'<div class="fileWarning">内容较长，本次只引用部分文字。可以在预览中更改范围。</div>':'')+
    added.filter(x=>x.warning).map(x=>`<div class="fileWarning">${esc(x.name)} · ${esc(x.warning)}</div>`).join('')+
    problems.map(p=>`<p class="issue">${I('circle-alert',15)}<span>${esc(p)}</span></p>`).join(''),
    (list.length?btn('viewFile','预览资料','file-text','outline',added[0]?.id||''):'')+btn('close','完成','check','primary'),'compact');
  }else toast('已导入 '+added.length+' 份资料。'+label,true);
}
function hasFiles(e){return Array.from(e.dataTransfer?.types||[]).includes('Files');}
function hideDrop(){dropDepth=0;$('#dropMask').hidden=true;}
function dropAllowed(){return !importBusy&&!isReadOnly()&&(!$('#modal').open||modalKind==='fileDialog');}
document.addEventListener('dragenter',e=>{
  if(!hasFiles(e))return;
  e.preventDefault();dropDepth++;
  if(!dropAllowed())return;
  const mask=$('#dropMask');mask.hidden=false;
  mask.innerHTML=`<div>${I('paperclip',32)}<b>松开鼠标，导入资料</b><small>源码压缩包、项目文件夹、PDF、Office、图片与文本</small></div>`;
});
document.addEventListener('dragleave',e=>{if(--dropDepth<=0)hideDrop();});
document.addEventListener('dragover',e=>{if(hasFiles(e)){e.preventDefault();e.dataTransfer.dropEffect=dropAllowed()?'copy':'none';}});
document.addEventListener('drop',e=>{
  e.preventDefault();hideDrop();
  if(!dropAllowed())return;
  const objects=Array.from(e.dataTransfer?.files||[]);
  if(objects.length)importFiles(objects).catch(err=>toast(err.message,true));
});
window.addEventListener('blur',hideDrop);
