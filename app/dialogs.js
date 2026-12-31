'use strict';
let testing='',dialogId='',verifyToken=0;
function modal(title,content,buttons='',type=''){
  if(testing){cancelRequest(testing);testing='';}
  let dlg=$('#modal');modalKind=type;verifyToken++;
  dlg.className=type;
  dlg.innerHTML=`<div class="dlgHead"><h2>${title}</h2>${ib('close','x','关闭')}</div><div class="dlgBody">${content}</div>${buttons?'<div class="dlgFoot">'+buttons+'</div>':''}`;
  if(!dlg.open)dlg.showModal();
  $('.dlgBody').scrollTop=0;
}
function closeModal(){
  let d=$('#modal');
  if(testing){cancelRequest(testing);testing='';}
  verifyToken++;modalKind='';d.close();d.innerHTML='';
}
const apiServices=Object.keys(C.sources).filter(k=>C.sources[k].model);
function settingsDialog(preferred=''){
  const team=(current?.mode==='demo'?config:current||config).team;
  const initial=preferred||team.find(m=>!isReady(m.provider))?.provider||team.find(m=>C.sources[m.provider].model)?.provider||team[0].provider;
  const form=(p)=>{
    const service=C.sources[p],src=conn.keys?.[p];
    const remembered=src==='saved',prior=remembered||src==='memory';
    const info=({saved:'本机已加密保存',memory:'本次运行已填写',env:'已读取环境变量'})[src];
    const fields=service.model?
    `<div class="field"><div class="keyline"><label for="key-${p}">API Key</label>${prior?btn('eraseKey','清除密钥','','text muted',p):''}<span class="flex"></span>${btn('url',(['ark','openai'].includes(p)?'获取密钥':'接入指南')+' '+I('external-link',12),'','text',service.link)}</div>
      <input type="password" autocomplete="off" spellcheck="false" id="key-${p}" maxlength="1024" placeholder="${info?info+'，留空沿用':'粘贴'+service.name+'服务的 API Key'}"></div>
      <div class="field"><div class="keyline"><label for="model-${p}">默认模型 ID${p==='ark'?' 或接入点 ID':''}</label>
      <span class="flex"></span>${p==='ark'?btn('url','查看模型 '+I('external-link',12),'','text','list'):''}</div>
      <input id="model-${p}" maxlength="160" value="${esc(prefs[p])}" spellcheck="false" autocomplete="off"></div>
      <div class="helpLine">${p==='ark'?'请填已开通的豆包文本模型 ID，可用 ep- 开头的接入点 ID。不要填 apikey- 开头的密钥名称。':
      p==='qwen'?'使用百炼北京地域的 API Key。模型 ID 以你的业务空间为准。':'请使用该服务已开通的文本模型 ID。'}</div>
      <label class="check"><input type="checkbox" id="remember-${p}" ${remembered?'checked':''}>用当前 Windows 账户加密记住此密钥</label>`:
      `<p class="helpLine">${p==='manual'?'轮到这位成员时，复制提示词到豆包网页，再粘贴回复。无需 API Key。':conn.cli?'已检测到本机 Codex，沿用现有登录和额度。':'尚未检测到本机 Codex，请先安装登录，或改用其他模型。'}</p>`;
    return `<section class="provider modelForm" data-p="${p}" ${initial===p?'':'hidden'}>
      <div class="pHead">${av(p,'mini')}<b>${service.label}</b><span class="flex"></span><span class="label ${isReady(p)?'ok':''}">${connText(p)}</span></div>
      ${fields}${p==='manual'?'':`<div class="testLine"><span id="state-${p}"></span>${btn('test','测试连接','zap','outline miniBtn',p)}</div>`}</section>`;
  };
  modal('模型设置',`<label class="sourceSelector">选择服务<select id="channel">${sourceOptions(initial)}</select></label>
    ${Object.keys(C.sources).map(form).join('')}
    <p class="fine">服务之间不共用密钥。测试连接会发送一条简短请求。实际群聊会把需求和讨论内容发送给参与的服务，并消耗相应额度。</p>
    <div class="invalid" id="prefError" role="alert"></div>`,
    btn('close','取消','','outline')+btn('saveSettings','保存设置','','primary'),'settings');
}
function switchSource(){
  for(const el of document.querySelectorAll('.modelForm'))el.hidden=el.dataset.p!==$('#channel').value;
  $('#prefError').textContent='';
}
async function testConnection(provider){
  const dest=$('#state-'+provider);
  if(testing||working){dest.textContent='请先等当前请求结束。';return;}
  const key=$('#key-'+provider),model=$('#model-'+provider)?.value.trim();
  if(key?.dataset.drop==='yes'&&!key.value.trim()){dest.textContent='请填入密钥后再测试。';return;}
  if(key){try{C.checkModel(model);}catch(e){dest.className='invalid';dest.textContent=e.message;return;}}
  dest.className='';dest.textContent='正在发送测试…';
  const ver=verifyToken,req=call('generate',{provider,key:key?.value.trim()||'',model,test:true});
  testing=req.id;
  const controls=$('#modal').querySelectorAll('input,select,.testLine button,[data-do="eraseKey"],[data-do="saveSettings"]');
  controls.forEach(el=>el.disabled=true);
  try{await req;dest.className='green';dest.textContent='测试通过，已收到回复';}
  catch(e){dest.className='invalid';dest.textContent=e.message;}
  finally{if(ver===verifyToken){controls.forEach(el=>el.disabled=false);testing='';}}
}
async function storeSettings(){
  if(testing)return;
  const err=$('#prefError'),submit=$('[data-do="saveSettings"]');submit.disabled=true;
  const changed=apiServices.filter(p=>$('.modelForm[data-p="'+p+'"]').dataset.changed==='yes');
  try{
    for(const p of changed){
      try{C.checkModel($('#model-'+p).value.trim());}
      catch(error){$('#channel').value=p;switchSource();throw error;}
    }
    for(const p of changed){
      const field=$('#key-'+p),key=field.value.trim();
      conn=await call('keys',{provider:p,key,remember:$('#remember-'+p).checked,drop:field.dataset.drop==='yes'&&!key});
      prefs[p]=$('#model-'+p).value.trim();
    }
    save();closeModal();side();homeDetails();
    toast('模型设置已保存。');
  }catch(e){err.textContent=e.message;submit.disabled=false;}
}
function exportDialog(){
  let s=current;
  modal('导出到本机',`<label class="selectline">内容<select id="part">
    ${s.result?'<option value="final">仅最终稿</option>':''}<option value="all" ${view==='talk'?'selected':''}>完整记录${s.result?'（含最终稿）':''}</option></select></label>
    <label class="selectline">格式<select id="format"><option value="md">Markdown (.md)</option><option value="txt">纯文本 (.txt)</option></select></label>
    <p class="fine">文件包含所选文字内容。只导出已完成的发言，不包含连接设置。</p>`,btn('close','取消','','outline')+btn('download','选择位置','download','primary'),'compact');
}
function guide(){
  modal('使用帮助',`<div class="how">
    <h3>组建群聊</h3>
    <p>在首页点「添加 AI」，为每位成员选择服务、昵称、角色和职责。可以用同一个模型扮演不同角色，也可以在「模型设置」里分别连接多个平台。成员专用模型留空时沿用服务的默认模型。</p>
    <p>「体验演示」按你的成员顺序和轮数播放预设台词，不会调用模型。插话将作为演示批注保留。</p>
    <h3>导入应用和网站项目</h3>
    <p>通过「导入文件」打开 ZIP、7z、RAR、TAR、TAR.GZ 或 TGZ，或点「项目文件夹」选择本机源码目录。可以直接拖入。按相对路径搜索，勾选文件或目录，检查「查看实际引用」后再确认。导入不会运行代码，也不会改动原项目。</p>
    <p>单个项目只占一份资料。可一次导入全部可选源码并保存在本机。所有资料每次合计最多引用 6 万字符，大项目在发言间自动分批。可指定下一批，或按剩余批数填写轮数。轮数只有你点击开始或继续后才生效。修改后需重新导入。常见密钥文件和构建产物会跳过，发送前请核对是否仍包含敏感内容。</p>
    <h3>导入参考文件</h3>
    <p>首页点击「导入文件」或直接拖入，群聊中点击回形针可继续添加。导入会暂停后续发言，已在生成的内容不会被打断。普通资料每份不超过 25 MB，项目压缩包每份不超过 128 MB，每场最多 12 份。可导入 PDF、DOCX、XLSX、PPTX、图片、文本与代码。图片和扫描页通过 Windows OCR 提取文字，不进行图片视觉分析。</p>
    <p>点击附件预览，拖选段落后点「仅引用选区」。普通文档每份最多提取 20 万字符，每次请求最多引用 6 万字符，超出时会显示节选提示。开始讨论、继续或定稿时会发送文件名和引用文字。仅导入时不发送。提取的文字随讨论在本机加密保存。移除不能撤回先前请求，也不删除原文件。</p>
    <h3>在讨论中插话</h3>
    <p>每轮所有 AI 按列表顺序各说一次。群消息按 Enter 发送，Shift + Enter 换行。用 @ 提醒指定成员，其他人也能看到这条消息。暂停会等待当前发言完成，中止按钮会放弃当前回复，已发起的请求仍可能计费。</p>
    <h3>什么时候定稿</h3>
    <p>每次到达计划轮数，或点击「提前定稿」，都会停下来等你选。可更换定稿人、补充要求、确认生成最终稿，或输入 X 再开 X 轮完整讨论。提前停下时也可以按原计划接着聊。暂停和等待确认时点击「群成员」可增减成员。</p>
    <h3>模型和本机记录</h3>
    <p>本机 Codex 使用已有登录并整段显示，API 逐段显示。豆包网页接力需要手动发送和粘贴。新加入的服务也会看到需求、近期发言和用户补充。请勿发送敏感资料。超长讨论保留最近约 6.4 万字符的模型发言作为上下文。</p>
    <p>群聊记录和勾选记住的密钥在 %LOCALAPPDATA%\\DuetDesk 用当前 Windows 账户分开加密。旧版记录会在首次使用时导入。导出的 Markdown 或文本为普通文件，请妥善保管。</p>
    ${btn('licenses','第三方软件声明','','text')}</div>`,btn('close','知道了','','primary'),'guide');
}
