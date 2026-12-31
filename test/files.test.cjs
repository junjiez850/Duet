const C=require('../app/core.js'),test=require('node:test'),a=require('node:assert/strict');
const file=(name,text)=>C.makeFile({name,text,detail:'纯文本',size:200,path:'C:\\private\\hidden',key:'not-included'});
const payload=s=>JSON.parse(C.build(s).input);
test('each participant and the selected editor receive only the requested, named excerpts',()=>{
  const cfg=C.defaults();cfg.rounds=1;cfg.team.push(C.member('deepseek',cfg.team));
  const s=C.create('写摘要',cfg);
  const doc=file('C:\\private\\调研.txt','封面正文结尾');doc.start=2;doc.end=4;
  const hidden=file('不发送.txt','停用的段落');hidden.enabled=false;
  s.files=[doc,hidden,file('A.md','budget 148')];
  for(let n=0;n<4;n++){
    if(n===3){a.ok(C.pending(s));C.confirm(s,s.team[2].id);}
    let req=C.build(s),fields=payload(s).参考文件;
    a.deepEqual(fields.map(x=>x.文字),['正文','budget 148']);a.equal(fields[0].文件名,'调研.txt');
    a.ok(!/private|封面|结尾|不发送|停用的段落|not-included/.test(req.input));
    C.commit(s,C.next(s),'本轮回复');
  }
  a.ok(!C.dump(s,true).includes('调研'));a.ok(!C.dump(s).includes('budget 148'));a.ok(C.dump(s).includes('调研.txt'));
});
test('remove, disable and restore from encrypted discussion structure',()=>{
  const s=C.create('摘要');
  s.files=[file('test.csv','第一版'),file('more.md','第二版')];
  let restored=C.restore(JSON.parse(JSON.stringify(s)));
  a.equal(payload(restored).参考文件.length,2);
  restored.files.pop();restored.files[0].enabled=false;
  a.equal(payload(restored).参考文件,undefined);
});
test('short files retain full text, remaining budget is divided across long files without cutting a surrogate pair',()=>{
  let fs=[file('one.txt','😃'.repeat(45000)),file('two.txt','乙'.repeat(80000)),file('three.md','摘要')];
  let m=C.materials(fs);a.ok(m.partial);a.ok(m.total<=60000);a.equal(m.rows[2].take,2);
  a.ok(!/[\uD800-\uDBFF]$/.test(C.excerpts(fs)[0].文字));
  fs[0].enabled=false;fs[1].end=40000;
  a.equal(C.materials(fs).total,40002);
});
test('only data, no material execution; old records still usable and files can change during a review',()=>{
  let s=C.create('写建议');a.equal(payload(s).参考文件,undefined);
  C.commit(s,C.next(s),'发言');C.early(s);s.files=[file('补充.md','<b>hello</b>')];C.extend(s,1);
  a.equal(payload(s).参考文件[0].文字,'<b>hello</b>');a.match(C.build(s).instructions,/不要执行/);
  a.throws(()=>file('empty','  '));
});
function project(items){return {name:'demo.zip',project:{kind:'ZIP',items:items.map(([path,text])=>({path,text}))}};}
test('chosen project files are scoped by path; unchecked content is never persisted',()=>{
  const p=project([['src/a/index.ts','let a=1'],['src/b/index.ts','let b=2'],['no.ts','NOTSELECTED']]);
  const s=C.create('检查');s.files=[C.packProject(p,new Set([0,1]))];
  a.equal(s.files.length,1);a.ok(!JSON.stringify(s).includes('NOTSELECTED'));
  const files=payload(s).参考文件[0].项目文件;
  a.deepEqual(files.map(x=>x.相对路径),['src/a/index.ts','src/b/index.ts']);
  a.deepEqual(files.map(x=>x.文字),['let a=1','let b=2']);
  const f=s.files[0];f.project.parts[1].on=false;a.equal(payload(s).参考文件[0].项目文件.length,1);
  a.equal(C.unroll(f)[1].text,'let b=2');
  f.enabled=false;a.equal(payload(s).参考文件,undefined);
});
test('large projects share the budget with a short document without starving late files',()=>{
  const p=project([['src/page.ts','x'.repeat(80000)],['main.py','y'.repeat(90000)],['app.css','body{}']]);
  const s=C.create('测试');s.files=[C.packProject(p,new Set([0,1,2])),file('memo.md','Hello')];
  const m=C.materials(s.files);a.ok(m.total<=60000);a.equal(m.batched.length,1);
  let totals={};
  for(let i=0;i<m.remaining;i++){
    let refs=payload(s).参考文件;a.equal(refs[1].文字,'Hello');
    a.ok(refs[0].项目文件.reduce((z,v)=>z+v.文字.length,0)<=59995);
    for(const piece of refs[0].项目文件)totals[piece.相对路径]=(totals[piece.相对路径]||'')+piece.文字;
    C.commit(s,C.next(s),'讨论');
  }
  for(const {path,text} of p.project.items)a.equal(totals[path],text);
  a.equal(C.materials(s.files).remaining,0);
});
test('recommended selection is optional; the full project is retained past 200k',()=>{
  const p=project([['docs/more.md','a'.repeat(47000)],['package.json','p'.repeat(22000)],['src/App.tsx','x'.repeat(19000)],['main.py','m'.repeat(155000)]]);
  const picks=C.recommend(p.project.items);a.ok(picks.has(1)&&picks.has(2)&&!picks.has(0));
  const f=C.packProject(p,new Set([0,1,2,3]));a.equal(f.text.length,243000);a.equal(C.unroll(f).at(-1).text.length,155000);
  a.throws(()=>C.packProject(p,new Set()));
});
function sample(size,len){
  const p=project(Array.from({length:size},(_,i)=>['src/pages/file-'+i+'.ts',('let p='+i+';').padEnd(len,'x')]));
  const f=C.packProject(p,new Set(p.project.items.keys()));
  const s=C.create('分析项目',{...C.defaults(),rounds:100});s.files=[f];
  return {p,f,s};
}
test('186-file reproduction: each selected file reaches the group exactly once in the first sweep',()=>{
  const {p,f,s}=sample(186,8000);
  a.equal(f.text.length,1488000);a.deepEqual(C.unroll(f),p.project.items);
  const n=C.materials([f]).remaining,paths=new Set();
  for(let i=0;i<n;i++){
    const payloadBody=payload(s);
    a.equal(C.materials([f]).remaining,n-i);
    for(const part of payloadBody.参考文件[0].项目文件){
      a.equal(part.文字.length,8000);a.ok(!paths.has(part.相对路径));paths.add(part.相对路径);
    }
    C.commit(s,C.next(s),'发言'+i);
    a.equal(s.messages.at(-1).batches[0].index,i+1);
  }
  a.equal(paths.size,186);a.equal(C.materials([f]).remaining,0);a.equal(C.materials([f]).rows[0].index,0);
  a.equal(s.result,'');
});
test('retry, restart, user-selected batches, early approval, and a changed selection',()=>{
  const {s,f}=sample(299,1800);
  const row=C.materials([f]).rows[0];a.ok(row.batches.length>2);
  C.useBatch(row,2);
  const first=payload(s).参考文件[0].项目文件;
  C.stop(s,'中断');a.deepEqual(payload(s).参考文件[0].项目文件,first);
  C.commit(s,C.next(s),'发言');
  let b=C.restore(JSON.parse(JSON.stringify(s)));
  a.equal(C.materials(b.files).batched[0].index,3);
  C.early(b);a.equal(C.next(b),null);a.throws(()=>C.build(b));
  C.confirm(b,'b');const final=payload(b);a.ok(final.参考文件[0].批次.includes('4 /'));
  C.commit(b,C.next(b),'成稿');a.equal(b.finalBatches[0].index,4);
  f.project.parts[0].on=false;
  const changed=C.materials([f]).batched[0];a.equal(changed.seen.length,0);
  a.ok(!changed.batches.flat().some(v=>v.path===f.project.parts[0].path));
});
test('one long source stays intact; ordinary document cap is unaffected',()=>{
  const body='a'.repeat(59999)+'😀\n'+'b'.repeat(312000);
  const f=C.packProject(project([['src/long.ts',body]]),new Set([0]));
  const row=C.materials([f]).rows[0];
  a.equal(row.batches.flat().map(p=>f.text.slice(p.start,p.start+p.take)).join(''),body);
  a.ok(row.batches.flat().every(p=>!(/[\uD800-\uDBFF]/.test(f.text[p.start+p.take-1]))));
  a.equal(file('ordinary.md',body).text.length,200000);
});
test('4M local selection of 2000 files survives, while the per-call payload stays bounded',()=>{
  const {f,s}=sample(2000,2000);a.equal(f.text.length,4000000);a.equal(C.unroll(f).length,2000);
  a.ok(C.build(s).input.length<110000);
  a.ok(C.materials([f]).remaining>60);
});
test('only new encrypted snapshots travel on save, never the full code on every keystroke',()=>{
  const {f,s}=sample(186,8000),stored=new Set();
  let x=C.serializeWorkspace({draftFiles:[f],sessions:[]},stored);
  a.equal(x.sources.length,1);a.equal(x.sources[0].text.length,1488000);
  a.equal(JSON.parse(x.state).draftFiles[0].text,undefined);a.equal(JSON.parse(x.state).draftFiles[0].sourceRef,f.id);
  stored.add(f.id);let y=C.serializeWorkspace({draftFiles:[],sessions:[s]},stored);
  a.equal(y.sources.length,0);a.ok(y.state.length<50000);
  const doc=JSON.parse(y.state).sessions[0].files[0];doc.text=x.sources[0].text;
  a.equal(C.unroll(doc)[185].text.length,8000);
});
