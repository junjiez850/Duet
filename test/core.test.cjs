const C=require('../app/core.js'),test=require('node:test'),a=require('node:assert/strict');
function start(m=3,n=2,demo=false){
  const cfg=C.defaults();cfg.rounds=n;
  for(let i=2;i<m;i++)cfg.team.push(C.member(i%2?'cli':'deepseek',cfg.team));
  return C.create('写一篇短文',cfg,C.settings(),demo);
}
const speak=s=>C.commit(s,C.next(s),'群发言'+s.cursor);
function untilStop(s){
  let count=0;
  while(C.next(s)){speak(s);a.ok(++count<1000);}
  return count;
}
test('each member speaks exactly once per round; there is no final without approval',()=>{
  for(const size of [2,3,4,9])for(const rounds of [1,2,7,12]){
    const s=start(size,rounds);
    for(let x=0;x<rounds*size;x++){
      const t=C.next(s);a.equal(t.who,s.team[x%size].id);a.equal(t.round,Math.floor(x/size)+1);a.equal(t.final,false);
      if(x)a.ok(C.build(s).input.includes('群发言'+(x-1)));
      speak(s);
    }
    a.ok(C.pending(s));a.equal(C.next(s),null);a.throws(()=>C.build(s));a.equal(s.result,'');
    const editor=s.team.at(-1);
    C.confirm(s,editor.id);a.equal(C.next(s).who,editor.id);a.ok(C.next(s).final);
    a.throws(()=>C.confirm(s,editor.id));
    C.commit(s,C.next(s),'成稿');a.equal(s.result,'成稿');a.equal(C.next(s),null);
    a.throws(()=>C.extend(s,3));
  }
});
test('a request carries the whole group, current persona, model, and user direction',()=>{
  let s=start(3);s.team[2].model='override';
  const first=C.next(s);C.intervene(s,'读者是新人');C.commit(s,first,'开始',0);speak(s);
  const args=C.build(s),input=JSON.parse(args.input);
  a.equal(input.群成员.length,3);a.equal(args.provider,'deepseek');a.equal(args.model,'override');
  a.equal(input.你的昵称,s.team[2].name);a.equal(input.先前发言.length,2);
  a.equal(input.用户补充[0],'读者是新人');a.equal(s.messages[1].who,'me');
});
test('early request waits for in-flight turn and may continue the original plan',()=>{
  let s=start(4,2);C.early(s,true);a.ok(!C.pending(s));speak(s);a.ok(C.pending(s));a.equal(C.next(s),null);
  C.asPlanned(s);a.equal(C.next(s).who,'b');a.equal(untilStop(s),7);
});
test('extend X after early or full stop always means X new complete rounds',()=>{
  let s=start(4,9);speak(s);speak(s);C.early(s);
  for(let n of [2,1,7]){
    C.extend(s,n);a.equal(C.next(s).who,'a');a.equal(untilStop(s),n*4);a.ok(C.pending(s));
  }
  a.equal(s.cursor,42);
});
test('restart, failed final and cancellation each require a fresh authorization',()=>{
  let s=start();untilStop(s);C.confirm(s,'a');
  const old=C.next(s);a.ok(old.final);
  const loaded=C.restore(JSON.parse(JSON.stringify(s)));a.ok(C.pending(loaded));a.equal(C.next(loaded),null);
  C.stop(s,'中断');a.ok(C.pending(s));a.throws(()=>C.commit(s,old,'过期回复'));C.extend(s,1);
  a.equal(untilStop(s),3);a.ok(C.pending(s));
});
test('group edits cannot double-book a member who already spoke, old attributions survive',()=>{
  let s=start(3,2);speak(s);speak(s);
  const plus=C.member('kimi',s.team),revised=[s.team[1],plus,{...s.team[0],name:'新昵称'}];
  C.changeTeam(s,revised,plus.id);a.equal(C.next(s).who,plus.id);a.equal(untilStop(s),4);
  a.ok(C.dump(s).includes('第 1 轮 · Codex'));a.ok(C.dump(s).includes('第 2 轮 · 新昵称'));
  const more=C.member('qwen',s.team);C.changeTeam(s,[...s.team,more],more.id);a.ok(C.pending(s));
  C.extend(s,1);a.equal(untilStop(s),4);C.confirm(s,more.id);a.equal(C.next(s).provider,'qwen');
});
test('manual relay and a user-approved manual final',()=>{
  let opts=C.defaults('cli','manual');opts.rounds=1;
  let s=C.create('内容',opts,{...C.settings(),arkKey:'never-include'});
  speak(s);a.equal(C.next(s).provider,'manual');speak(s);
  a.equal(C.next(s),null);C.confirm(s,'b');a.equal(C.next(s).provider,'manual');
  a.ok(!JSON.stringify(s).includes('never-include'));a.ok(!C.dump(s).includes('never-include'));
});
test('legacy discussions enter review instead of automatic final on migration',()=>{
  const s=C.restore({source:'cli',rounds:1,editor:'a',status:'running',roles:{a:'作者'},jobs:{},messages:[
    {who:'a',text:'A',round:1},{who:'b',text:'B',round:1}],cursor:2});
  a.ok(C.pending(s));a.equal(s.team[0].role,'作者');C.extend(s,1);a.equal(untilStop(s),2);
});
test('demo stays local through extra rounds and final',()=>{
  const s=start(3,1,true);untilStop(s);C.extend(s,3);
  while(C.next(s)){a.equal(C.next(s).provider,'demo');a.throws(()=>C.build(s));C.commit(s,C.next(s),C.scripted(s));}
  a.ok(C.pending(s));C.confirm(s,'b');C.commit(s,C.next(s),C.scripted(s));a.match(C.dump(s,true),/预设演示/);
});
test('reject empty, fractional, negative, duplicate and invalid input',()=>{
  for(const x of ['','0','1.5','-2','1e3','NaN','Infinity','hello'])a.throws(()=>C.positive(x));
  a.equal(C.positive('16'),16);a.throws(()=>C.create(''));
  let s=start();a.throws(()=>C.confirm(s,'a'));a.throws(()=>C.checkTeam([s.team[0]],'a'));
  s.team[1].name=s.team[0].name;a.throws(()=>C.checkTeam(s.team,'a'));
  a.throws(()=>C.checkModel('apikey-fake'));a.throws(()=>C.checkModel('sk-test'));
});
