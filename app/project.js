'use strict';
const projectPrompt='请以开发者的视角分析已选源码，说明应用的主要功能、技术栈、启动入口与文件之间的关系。按优先级提出可以落地的改进，标明相关相对路径和具体修改位置。未提供的文件请说明需要补充什么。';
function starter(files){
  return files.some(f=>f.enabled&&f.project)?projectPrompt:summaryPrompt;
}
let picker=null;
function sourceIcon(path){
  const suffix=path.split('.').pop().toLowerCase();
  const kind=/^(tsx?|jsx?|mjs|cjs)$/.test(suffix)?'js':/^(css|less|sass|scss|html|vue|svelte|astro|wxml)$/.test(suffix)?'view':
    /^(json|yml|yaml|jsonc|toml|xml|gradle|ini)$/.test(suffix)?'config':
    /^(md|txt|rst)$/.test(suffix)?'doc':'code';
  return `<span class="codeGlyph ${kind}">${I(kind==='doc'?'file-text':kind==='config'?'file-json':'file-code',15)}</span>`;
}
function codeTree(items){
  let root={folders:new Map(),leaves:[],indexes:[]},groups=[];
  items.forEach((m,i)=>{
    let parent=root;
    const bits=m.path.split('/'),leaf=bits.pop();
    for(const name of bits){
      if(!parent.folders.has(name)){
        const g={name,id:groups.length,folders:new Map(),leaves:[],indexes:[]};
        groups.push(g);parent.folders.set(name,g);
      }
      parent=parent.folders.get(name);parent.indexes.push(i);
    }
    parent.leaves.push({leaf,i});
  });
  return {root,groups};
}
function candidates(entry,doc=null,inside=false){
  const src=entry.project,items=src.items;
  const selected=doc?new Set(doc.project.parts.map((p,i)=>p.on?i:-1).filter(i=>i>=0)):C.recommend(items);
  const active=selected.size?[...selected][0]:0;
  const p=picker={entry,items,selected,active,collapsed:new Set(),...codeTree(items),doc,inside,readonly:isReadOnly(),excerpt:false,resolve:null};
  const totalSkip=['sensitive','binary','oversize','unreadable','links','ignored'].reduce((n,key)=>n+(src[key]||0),0);
  const alert=src.capped?'项目较大，仅显示扫描限额内的源码。建议导入更小的子目录。':'';
  const help=doc?'当前为已导入快照。重新选择其他文件时，请重新导入项目。':
    `已跳过 ${amount(totalSkip)} 项，其中可能敏感的文件或目录 ${amount(src.sensitive||0)} 项。请核查源码，尤其是密钥和个人数据。`;
  const bottom=p.readonly?btn('close','关闭','','outline'):
    (doc?btn('projectRemove','移除项目','trash-2','ghost red')+btn('projectToggle',doc.enabled?'停用':'启用','','outline'):btn('close','取消','','outline'))+
     '<span class="flex"></span>'+btn('projectApply',doc?'保存选择':'确认导入','check','primary');
  modal(doc?'项目源码':'选择项目文件',`
    <div class="packageHead"><span class="packIcon">${I(src.kind==='文件夹'?'folder-code':'file-archive',21)}</span>
    <div><b>${esc(entry.name)}</b><span>${esc(src.kind)} · ${amount(items.length)} 份源码</span></div>
    <span class="flex"></span>${p.readonly?'':`<div class="bulkSelect">${btn('projectRecommend','推荐选择','sparkles','outline small')+btn('projectAll','全选','','ghost small')+btn('projectNone','清空','','ghost small')}</div>`}</div>
    <div class="projectLayout">
      <section class="sourceTree"><div class="treeSearch">${I('search',15)}<input type="search" id="sourceSearch" placeholder="搜索文件名或路径" aria-label="搜索项目文件"></div>
        <div id="projectTree"></div>
      </section>
      <section class="sourceViewer">
        <div class="pathLine"><span id="codeSymbol"></span><b id="sourcePath"></b></div>
        <div class="viewOptions"><span id="sourceCount"></span><span class="flex"></span>${btn('projectExcerpt','查看实际引用','','text')}</div>
        <pre id="sourceView" tabindex="0" aria-label="源码预览"></pre>
      </section>
    </div>
    <div class="projectUsage"><div><b id="chosenCount"></b><span id="chosenBudget"></span></div><div class="usageBar"><i id="usageFill"></i></div></div>
    <div id="batchPlan" hidden></div>
    <div class="caution">${I('info',14)}<span>${alert} ${help}</span></div>
    <div id="pickerIssue" class="invalid" role="alert"></div>`,
    bottom,'projectDialog');
  drawTree();refreshPicked();
  $('#projectTree .now')?.scrollIntoView({block:'nearest'});
  return new Promise(resolve=>p.resolve=resolve);
}
function filteredProject(){
  const query=$('#sourceSearch').value.trim().toLowerCase();
  return {query,includes:i=>!query||picker.items[i].path.toLowerCase().includes(query)};
}
function drawTree(){
  const {groups,root,collapsed,selected,active,items,readonly}=picker,match=$('#sourceSearch').value.trim().toLowerCase();
  const yes=filteredProject().includes;
  const bulk=$('[data-do="projectAll"]');
  if(bulk){
    bulk.textContent=match?'选中结果':'全选';
    $('[data-do="projectNone"]').textContent=match?'清除结果':'清空';
    $('[data-do="projectRecommend"]').disabled=!!match;
  }
  const checkbox=(key,i,name,checked)=>`<input type="checkbox" aria-label="勾选${esc(name)}" data-${key}="${i}" ${checked?'checked':''} ${readonly?'disabled':''}>`;
  let html=[];
  function draw(parent,depth){
    const pad='padding-left:'+Math.min(7,depth)*14+'px';
    for(const f of parent.folders.values()){
      if(!f.indexes.some(yes))continue;
      const open=!!match||!collapsed.has(f.id);
      html.push(`<div class="treeNode folderNode" style="${pad}">
       ${checkbox('dir',f.id,'目录 '+f.name,false)}
       <button type="button" data-do="projectFolder" data-id="${f.id}" aria-expanded="${open}" title="${esc(f.name)}">
       ${I(open?'chevron-down':'chevron-right',13)}${I(open?'folder-open':'folder',15)}<span>${esc(f.name)}</span></button></div>`);
      if(open)draw(f,depth+1);
    }
    for(const {leaf,i} of parent.leaves){
      if(!yes(i))continue;
      html.push(`<div class="treeNode ${i===active?'now':''}" style="${pad}">
       ${checkbox('leaf',i,items[i].path,selected.has(i))}
       <button type="button" data-do="projectView" data-id="${i}" title="${esc(items[i].path)}">${sourceIcon(leaf)}<span>${esc(leaf)}</span></button></div>`);
    }
  }
  draw(root,0);
  $('#projectTree').innerHTML=html.join('')||'<div class="treeEmpty">没有匹配的文件</div>';
  syncProjectChecks();
}
function syncProjectChecks(){
  const {groups,selected}=picker,filter=filteredProject();
  for(const el of $('#projectTree').querySelectorAll('[data-leaf]'))el.checked=selected.has(+el.dataset.leaf);
  for(const el of $('#projectTree').querySelectorAll('[data-dir]')){
    const all=groups[+el.dataset.dir].indexes.filter(filter.includes);
    let picked=0;for(const idx of all)if(selected.has(idx))picked++;
    el.checked=picked===all.length;el.indeterminate=picked>0&&picked<all.length;
  }
}
function pendingProject(){
  const p=picker;
  if(!p.doc)return C.packProject(p.entry,p.selected);
  const f=p.doc;
  if(!p.selected.size)throw new Error('至少保留一份源码，或点「停用」暂停引用这个项目。');
  return {...f,project:{...f.project,parts:f.project.parts.map((v,i)=>({...v,on:p.selected.has(i)}))}};
}
function refreshPicked(){
  const p=picker,total=Array.from(p.selected).reduce((n,i)=>n+p.items[i].text.length,0);
  const plan=$('#batchPlan');plan.hidden=true;plan.innerHTML='';
  const issue=$('#pickerIssue'),apply=$('[data-do="projectApply"]');
  $('#chosenCount').textContent='已选 '+amount(p.selected.size)+' / '+amount(p.items.length)+' 个文件';
  $('#chosenBudget').textContent=amount(total)+' 字符';
  p.receipt=null;p.preferred=null;issue.textContent='';if(apply)apply.disabled=false;
  try{
    const snapshot=pendingProject();
    const all=availableFiles().filter(f=>f!==p.doc);
    all.push(snapshot);p.receipt=C.materials(all).rows.at(-1);
    const take=p.receipt.take;
    $('#chosenBudget').textContent=amount(total)+' 字符 · 本项目实际引用 '+amount(take);
    if(!snapshot.enabled)issue.textContent='项目已停用，不会随请求发出。';
    else if(p.receipt.batches?.length>1){
      const r=p.receipt;
      const caption=p.doc?'已在本机保存选中的源码':'选中源码将完整保存在本机';
      const options=r.batches.map((batch,i)=>option(String(i),'第 '+(i+1)+' 批 · '+batch.length+' 个文件'+(r.seen.includes(i)?' · 已用':''),String(r.index))).join('');
      plan.innerHTML=`<div class="batchHead">${I('layers',16)}<b>自动分为 ${r.batches.length} 批</b><span>已引用 ${r.seen.length} 批</span><span class="flex"></span><label>${p.readonly?'查看':'下次引用'}<select id="nextBatch" aria-label="下次引用批次">${options}</select></label></div>
      <div class="batchHelp">${caption}。每次发言引用一批，完成后自动换批，不增加调用次数。</div>`;
      plan.hidden=false;
      $('#chosenBudget').textContent='共 '+amount(total)+' 字符 · 每批最多 '+amount(r.capacity);
    }
  }catch(e){if(apply)apply.disabled=true;issue.textContent=e.message;}
  $('#usageFill').style.width=(total?100*p.selected.size/p.items.length:0)+'%';
  $('#usageFill').classList.toggle('reduced',!!issue.textContent);
  syncProjectChecks();drawSource();
}
function drawSource(){
  const p=picker,file=p.items[p.active];
  const r=p.receipt,batches=r?.batches||[],cur=p.preferred??r?.index;
  const part=batches[cur]?.find(v=>v.path===file.path);
  const belonging=batches.flatMap((b,i)=>b.some(v=>v.path===file.path)?[i+1]:[]);
  const where=belonging.length&&batches.length>1?' · 第 '+belonging[0]+(belonging.length>1?'–'+belonging.at(-1):'')+' 批':'';
  $('#codeSymbol').innerHTML=sourceIcon(file.path);
  $('#sourcePath').textContent=file.path;
  $('#sourcePath').title=file.path;
  $('#sourceCount').textContent=amount(file.text.length)+' 字符'+where+' · '+(part?.take?'本批引用 '+amount(part.take):where?'不在本批':'未引用');
  $('[data-do="projectExcerpt"]').textContent=p.excerpt?'查看原文':'查看实际引用';
  const box=$('#sourceView');
  const content=p.excerpt?(part?.take?file.text.slice(part.offset,part.offset+part.take):where?'该文件'+where+'，请在下方切换到对应批次。':'本文件没有被引用。'):file.text;
  if(box.textContent!==content){box.textContent=content;box.scrollTop=0;box.scrollLeft=0;}
}
function exitProject(value=null){
  const p=picker;picker=null;
  closeModal();p?.resolve?.(value);
}
async function reopenProject(f){
  if(f.missing){toast('本机缺少这份快照，请移除附件后重新导入。',true);return;}
  if(!isReadOnly())haltBeforeChange();
  const result=await candidates({name:f.name,size:f.size,project:{kind:f.project.kind,items:C.unroll(f)}},f,true);
  if(!result)return;
  if(result==='remove'){removeFile(f.id);return;}
  Object.assign(f,result);refreshFiles();
  toast(f.enabled?'项目引用已更新。':'已停用此项目。');
}
function pickChange(el){
  const p=picker;if(!p)return;
  if(el.id==='nextBatch'){
    p.preferred=Number(el.value);
    const path=p.receipt.batches[p.preferred][0].path;
    if(!p.receipt.batches[p.preferred].some(v=>v.path===p.items[p.active].path)){
      p.active=p.items.findIndex(x=>x.path===path);
      $('#sourceSearch').value='';p.collapsed.clear();drawTree();
      $('#projectTree .now')?.scrollIntoView({block:'nearest'});
    }
    drawSource();return;
  }
  if(p.readonly)return;
  if(el.dataset.leaf===undefined&&el.dataset.dir===undefined)return;
  const ids=el.dataset.leaf!==undefined?[+el.dataset.leaf]:p.groups[+el.dataset.dir].indexes.filter(filteredProject().includes);
  for(const i of ids)el.checked?p.selected.add(i):p.selected.delete(i);
  if(el.dataset.leaf!==undefined){p.active=+el.dataset.leaf;markActive();}
  refreshPicked();
}
function markActive(){
  const el=$('#projectTree');
  el.querySelector('.now')?.classList.remove('now');
  el.querySelector('[data-leaf="'+picker.active+'"]')?.parentElement.classList.add('now');
}
function projectAction(a,id){
  const p=picker;if(!p)return;
  if(a==='projectView'){p.active=+id;markActive();drawSource();return;}
  if(a==='projectFolder'){
    if($('#sourceSearch').value.trim())$('#sourceSearch').value='';
    if(p.collapsed.has(+id))p.collapsed.delete(+id);else p.collapsed.add(+id);
    drawTree();return;
  }
  if(a==='projectExcerpt'){p.excerpt=!p.excerpt;drawSource();return;}
  if(p.readonly)return;
  if(a==='projectRecommend')p.selected=C.recommend(p.items);
  if(a==='projectAll'||a==='projectNone'){
    const filter=filteredProject();
    p.items.forEach((_,i)=>{if(filter.includes(i)){if(a==='projectAll')p.selected.add(i);else p.selected.delete(i);}});
  }
  if(a==='projectApply'){
    const doc=pendingProject();
    if(p.preferred!=null&&p.receipt)C.useBatch({...p.receipt,f:doc},p.preferred);
    return exitProject(doc);
  }
  if(a==='projectRemove')return exitProject('remove');
  if(a==='projectToggle')return exitProject({...p.doc,enabled:!p.doc.enabled});
  refreshPicked();
}
