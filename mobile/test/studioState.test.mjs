import test from 'node:test';
import assert from 'node:assert/strict';
import {applyLensText, baseLens, lensInfo} from '../src/ui/camera.js';
import {emptyDraft, packDraft, restoreDraft, withoutRef, appendText, createDraftWriter} from '../src/ui/draft.js';
import {appendRefs, baseMode, buildInput, capabilities, cleanSettings, endpointParts, frameBox, mergeMarked, pointAt, summarizeError} from '../src/ui/model.js';
import {canClaim,describeJob,journalJobs,liveJob,sameJobs} from '../src/ui/jobs.js';
import {fileGenerationPlan} from '../src/core/filePlan.js';
const media=(n,bytes=301)=>{const file='00000000-0000-4000-8000-'+String(n).padStart(12,'0')+'.png';return {file,bytes,mime:'image/png',width:200,height:100,uri:'file:///test/'+file,thumb:'file:///test/thumb/'+file};};
const one=media(1),two=media(2),three=media(3),profile=cleanSettings().providers.agnes;
const input=(prompt,refs=[])=>buildInput({prompt,refs,profile,mode:baseMode});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};

test('first launch has no sample, no implicit reference and a text-only draft',()=>{
  const raw=emptyDraft();assert.deepEqual(raw.refs,[]);assert.throws(()=>input(raw.prompt),/画面/);
  const plan=fileGenerationPlan('agnes',profile,input('山色'),raw.refs);
  assert.equal(plan.referenceCount,0);assert.equal(plan.body.extra_body?.image,undefined);
});
test('model capabilities do not leak between profiles or reinterpret explicit references',()=>{
  const all=cleanSettings({provider:'openai',apiKey:'not-stored',providers:{agnes:{privateField:'fake'},openai:{model:'dall-e-3'}},modes:{openai:{outputFormat:'gif',frameCount:300}}});
  assert.equal(all.apiKey,undefined);assert.equal(all.providers.agnes.privateField,undefined);
  const cap=capabilities('openai',all.providers.openai,all.modes.openai);assert.equal(cap.maxRefs,0);assert.equal(cap.mode.frameCount,9);
  assert.equal(appendRefs([],[one],cap.maxRefs).added,0);const unsupported=buildInput({prompt:'有一棵树',profile:all.providers.openai,mode:cap.mode,refs:[one]});assert.throws(()=>fileGenerationPlan('openai',all.providers.openai,unsupported,[one]),/不支持参考图/);
});
test('missing references on restart are removed from the back before renumbering',()=>{
  const r=restoreDraft({refs:[null,one,null,two],prompt:'@参考图1 @参考图2 @参考图3 @参考图4',parentId:'gone',focusId:'valid'},[{id:'valid'}]);
  assert.equal(r.missing,2);assert.deepEqual(r.draft.refs,[one,two]);assert.equal(r.draft.parentId,'');assert.equal(r.draft.focusId,'valid');
  assert.equal(r.draft.prompt,'（已移除的参考图） @参考图1 （已移除的参考图） @参考图2');
  const next=withoutRef(r.draft,0);assert.deepEqual(next.refs,[two]);assert.match(next.prompt,/@参考图1$/);assert.throws(()=>input('@参考图2',next.refs),/不存在/);
});
test('annotated derivatives keep the manual original and safely update their own slot',()=>{
  const a=mergeMarked([one],two,one.file,[{text:'雾淡一些'}],2);
  assert.deepEqual(a.refs.map(r=>r.file),[one.file,two.file]);
  const b=mergeMarked(a.refs,three,one.file,[{text:'变成远山'},{text:'保留树木'}],2);
  assert.deepEqual(b.refs.map(r=>r.file),[one.file,three.file]);assert.deepEqual(b.media.notes,['变成远山','保留树木']);
  assert.throws(()=>mergeMarked([one],two,one.file,[{text:'光'}],1),/手工参考/);
  const q=input('',b.refs);assert.match(q.prompt,/@参考图2 的编号/);assert.match(q.prompt,/1\. 变成远山\n2\. 保留树木/);
});
test('manual/duplicate/oversize/unsupported references are accounted for without silent substitution',()=>{
  const big=12*1024*1024, current=[media(1,big),media(2,big),media(3,big),media(4,big)];
  const r=appendRefs(current,[one,{...two,file:'gif',mime:'image/gif'},media(5)],16);
  assert.equal(r.added,0);assert.deepEqual(r.refs,current);assert.match(r.message,/已在草稿/);assert.match(r.message,/静态图片/);assert.match(r.message,/48 MB/);
});
test('camera cues are editable, placed once, and never resurrected during preflight',()=>{
  const a=lensInfo({...baseLens,enabled:true,focal:35}),b=lensInfo({...a,focal:85,aperture:1.8});
  const start=applyLensText('薄暮远山',baseLens,a);assert.ok(start.endsWith(a.line));
  const changed=applyLensText(start+'\n保留颗粒',a,b);assert.equal(changed,'薄暮远山\n保留颗粒\n'+b.line);
  assert.equal(input(changed).prompt,changed);assert.equal(input('只要我自己写的镜头').prompt,'只要我自己写的镜头');
  const handwritten=start.replace(a.line,'摄影机靠近一点');assert.equal(applyLensText(handwritten,a,baseLens),handwritten);
});
test('normalized marking is relative to contained image, not letterbox or screen',()=>{
  const box=frameBox(100,200,400,200);assert.deepEqual(box,{w:100,h:50,x:0,y:75});assert.equal(pointAt(50,74,box),null);
  assert.deepEqual(pointAt(25,100,box),{x:.25,y:.5,text:''});assert.equal(pointAt(1,1,frameBox(0,4,3,2)),null);
});
test('draft wire format allows only local IDs and editing metadata',()=>{
  const d={...emptyDraft(),prompt:'保留 @参考图1',refs:[{...one,key:'ignored',signedUrl:'ignored'}, {...two,isMarked:true,originFile:one.file,notes:['移一点']}],lens:{enabled:true,unexpected:'ignored'},parentId:'p'};
  const payload=packDraft(d);assert.deepEqual(payload.refs,[{file:one.file},{file:two.file,isMarked:true,originFile:one.file,notes:['移一点']}]);
  const serialized=JSON.stringify(payload);for(const field of ['signedUrl','ignored','thumb','uri','file:///','key'])assert.ok(!serialized.includes(field));
  assert.throws(()=>appendText({...d,prompt:'a'.repeat(12000)},'尾注'),/12000/);assert.equal(appendText(d,' 薄云 ').prompt,d.prompt+'\n薄云');
});
test('debounce, immediate save and background flush serialize drafts across a slow disk',async()=>{
  const hold=deferred(),seen=[],w=createDraftWriter(async row=>{seen.push(row.prompt);if(row.prompt==='1')await hold.promise;},()=>{},30000);
  w.change({...emptyDraft(),prompt:'0'});w.change({...emptyDraft(),prompt:'1'},true);await new Promise(r=>setImmediate(r));
  w.change({...emptyDraft(),prompt:'2'});const final=w.flush();assert.deepEqual(seen,['1']);hold.resolve();await final;await w.flush();assert.deepEqual(seen,['1','2']);
});
test('failed draft write does not suppress a later successful flush',async()=>{
  let attempts=0,issues=0;const w=createDraftWriter(async()=>{if(++attempts===1)throw Error('磁盘忙');},()=>issues++);
  await assert.rejects(w.change(emptyDraft(),true),/磁盘忙/);await w.flush();assert.equal(attempts,2);assert.equal(issues,1);
});
test('concurrent receipts remain distinct and an atomic gallery delivery retires only its ticket',()=>{
  const a={id:'a',phase:'generating',active:true},b={id:'b',phase:'remote',active:true};
  assert.deepEqual(journalJobs({history:[{id:'done'}],pending:a,jobs:[a,a,{id:'done'},b]}),[a,b]);
  assert.deepEqual(journalJobs({history:[{id:'b'}],jobs:[a,b]}),[a]);
  assert.equal(liveJob(a),true);assert.equal(canClaim(b),false);
});
test('unknown, failed and active receipts cannot trigger a recovery even with stale capability flags',()=>{
  for(const phase of ['unknown','failed','generating','queued'])assert.equal(canClaim({phase,active:false,canRetrieve:true}),false);
  for(const phase of ['remote','downloading','local']){
    assert.equal(canClaim({phase,active:true,canRetrieve:true}),false);assert.equal(canClaim({phase,active:false,canRetrieve:true}),true);
  }
  assert.match(describeJob({phase:'unknown',active:false,error:'https://example.invalid/private'}).detail,/不会自动重发/);
});
test('long generation and trusted status explain background delivery without offering another order',()=>{
  const sync=describeJob({phase:'generating',active:true}),async=describeJob({phase:'remote',active:true});
  assert.match(sync.detail,/后台/);assert.match(sync.detail,/不必再点生成/);assert.equal(sync.primary,undefined);
  assert.match(async.detail,/间隔查询原单/);assert.match(async.detail,/自动下载并保存/);assert.equal(async.primary,undefined);
});
test('polling ignores identical journal views but detects completion and claim capability changes',()=>{
  const a={id:'a',phase:'remote',active:true,canRetrieve:false};assert.ok(sameJobs([a],[{...a}]));
  for(const patch of [{id:'b'},{active:false},{phase:'local'},{error:'稍后再试'},{canRetrieve:true}])assert.equal(sameJobs([a],[{...a,...patch}]),false);
  assert.equal(sameJobs([a],[]),false);
});
test('base URL and errors cannot carry credentials through the UI',()=>{
  for(const baseUrl of ['http://api.openai.com','https://' + ['fixture-user','fixture-value'].join(':') + '@bad.invalid','https://bad.invalid?k=abc','https://api.example.com'])assert.throws(()=>endpointParts('agnes',{baseUrl,endpointPath:'/v1/images'}));
  assert.equal(summarizeError(Error('bad https://bad.invalid/image?token=private'),'安全提示'),'安全提示');assert.match(summarizeError(Error('余额不足')), /余额不足/);
});
