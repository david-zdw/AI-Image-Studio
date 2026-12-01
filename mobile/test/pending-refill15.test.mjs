import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,markedMedia,studio} from './support/studioMounted.mjs';

const row=(id,phase,prompt,extra={})=>({id,phase,active:false,canRetrieve:false,provider:'agnes',meta:{provider:'agnes',model:'previous-model',prompt},...extra});
const open=(u,id)=>u.press(`results-pending-${id}`);
const noRequest=u=>{
  assert.deepEqual(u.calls.enqueue,[]);
  assert.deepEqual(u.calls.post,[]);
  assert.deepEqual(u.calls.get,[]);
  assert.equal(u.calls.forget,0);
  assert.equal(u.id('generate-submit').length,0);
};
const value=(u,id)=>u.node(id).props.children;
const occurrences=(text,fragment)=>text.split(fragment).length-1;
const style=n=>Object.assign({},...[n.props.style].flat(Infinity).filter(Boolean));
const actionIds=['pending-refresh','pending-regenerate','pending-forget'];

async function verification(t,{width=393,fontScale=1,dark=false,pending=row('failed','failed','原始提示词'),canRetrieve=true}={}){
  const {rn}=makeRN({}),calls=[];
  rn.useWindowDimensions=()=>({width,height:650,scale:1,fontScale});
  rn.UIManager={getViewManagerConfig:name=>name==='StudioAcrylicView'?{}:null};
  rn.requireNativeComponent=name=>name;
  const [{PendingPanel},{Ink},{GenerateActionKey},{goTheme}]=loadSource(rn,['ui/Panels.js','ui/kit.js','ui/FloatingActionKey.js','ui/goTheme.js']);
  const h=React.createElement,{act}=renderer;
  let root;
  await act(async()=>{root=renderer.create(h(Ink,{settings:{palette:'slate',appearance:dark?'dark':'light',reduceMotion:true}},
    h(GenerateActionKey,{testID:'reference-generate',text:'生成图片',floating:false}),
    h(PendingPanel,{pending,canRetrieve,onRefresh:()=>calls.push('local'),onRefill:()=>calls.push('refill'),onForget:()=>calls.push('forget'),onRetrieve:()=>calls.push('claim')})));});
  t.after(()=>act(()=>root.unmount()));
  const all=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const one=id=>{const nodes=all(id);assert.equal(nodes.length,1,id);return nodes[0];};
  return {all,one,calls,tokens:goTheme('slate',dark),
    measure:measured=>act(()=>one('pending-actions').props.onLayout({nativeEvent:{layout:{width:measured}}})),
    press:id=>act(()=>{const button=one(id);if(!button.props.disabled)button.props.onPress();})};
}

for(const dark of [false,true])test(`核实操作栏等宽侧槽，复用${dark?'夜间':'日间'}雾青中键；三个键都有窄接触阴影`,async t=>{
  const v=await verification(t,{dark}),track=v.one('pending-actions'),actionRow=v.one('pending-action-row');
  const [left,middle,right]=actionIds.map(v.one),[refresh,generate,forget]=actionIds.map(id=>v.one(`${id}-face`));
  const label=n=>n.findByType('Text'),glyph=n=>n.findByType('Image');
  assert.equal(style(track).alignItems,'center');
  assert.equal(style(actionRow).flexDirection,'row');
  assert.equal(style(actionRow).justifyContent,'center');
  assert.deepEqual(actionRow.findAllByType('Pressable').map(n=>n.props.testID),actionIds);
  assert.deepEqual(style(left),style(right));
  const [leftWidth,middleWidth,rightWidth]=[left,middle,right].map(n=>style(n).width),{gap}=style(actionRow);
  assert.deepEqual([leftWidth,rightWidth],[48,48]);
  assert.equal(leftWidth+gap+middleWidth/2,(leftWidth+middleWidth+rightWidth+2*gap)/2);
  assert.ok(actionIds.map(v.one).every(n=>style(n).minHeight>=48&&style(n).minWidth>=48));
  assert.deepEqual([left,middle,right].map(n=>n.props.accessibilityLabel),['刷新本机任务状态','重新生成','放弃本机记录']);
  assert.match(middle.props.accessibilityHint,/不提交/);assert.match(right.props.accessibilityHint,/先确认/);
  for(const circle of [refresh,forget])assert.deepEqual([style(circle).width,style(circle).height,style(circle).borderRadius],[36,36,18]);
  assert.deepEqual([refresh,generate,forget].map(n=>glyph(n).props.source),['asset:reset.png','asset:spark.png','asset:trash.png']);
  const original=v.one('reference-generate-face');
  assert.equal(style(generate).backgroundColor,style(original).backgroundColor);
  assert.equal(style(generate).borderColor,style(original).borderColor);
  assert.deepEqual(style(glyph(generate)),style(glyph(original)));
  assert.equal(style(label(generate)).color,style(label(original)).color);
  assert.equal(style(forget).backgroundColor,v.tokens.red);
  assert.equal(refresh.findAllByType('Text').length,0);assert.equal(forget.findAllByType('Text').length,0);
  for(const face of [refresh,generate,forget]){
    const [shadow,...extra]=face.findAllByType('StudioAcrylicView');
    assert.equal(extra.length,0);
    assert.equal(shadow.props.variant,'compactContactShadow');
    assert.equal(shadow.props.shadowDepth,1);
    assert.equal(shadow.props.dark,dark);assert.equal(shadow.props.tone,'daiqing');
    assert.equal(shadow.props.pointerEvents,'none');assert.equal(shadow.props.accessible,false);
    for(const edge of ['left','right','top','bottom'])assert.equal(style(shadow)[edge],-4);
    assert.equal(style(face).transform,undefined);assert.equal(style(face).elevation,undefined);
  }
  for(let p=track.parent;p;p=p.parent)assert.notEqual(p.type,'ScrollView');
  for(const id of actionIds)await v.press(id);
  assert.deepEqual(v.calls,['local','refill','forget']);
});

test('窄屏大字让中键换行且图标上移；更窄时两侧键换排、不压缩触达',async t=>{
  const v=await verification(t,{width:236,fontScale:2.5});
  const middle=v.one('pending-regenerate'),label=middle.findByType('Text');
  assert.equal(label.props.numberOfLines,undefined);assert.equal(label.props.maxFontSizeMultiplier,undefined);
  assert.equal(style(v.one('pending-regenerate-face')).flexDirection,'column');
  // At the measured width Yoga has a full middle slot and two independent 48 dp side targets.
  const widths=actionIds.map(id=>style(v.one(id)).width);
  assert.ok(widths.reduce((sum,w)=>sum+w,0)+2*style(v.one('pending-action-row')).gap<=196);
  await v.measure(151);
  assert.equal(v.all('pending-action-row').length,0);
  const secondary=v.one('pending-secondary-row');
  assert.deepEqual(secondary.findAllByType('Pressable').map(n=>n.props.testID),[actionIds[0],actionIds[2]]);
  assert.equal(style(secondary).justifyContent,'center');
  assert.equal(style(secondary).flexWrap,'wrap');
  for(const id of actionIds)assert.ok(style(v.one(id)).minHeight>=48&&style(v.one(id)).width>=48);
  await v.measure(196);assert.equal(v.all('pending-action-row').length,1);
  await v.press('pending-regenerate');assert.deepEqual(v.calls,['refill']);
});

for(const [phase,label] of [['remote','仅续查此任务'],['download','仅取回原图'],['local','保存已有原图']]){
  test(`${phase} 保留原单动作，不制造刷新或重发按钮`,async t=>{
    const v=await verification(t,{pending:row(phase,phase,'原单提示词',{canRetrieve:true})});
    assert.equal(v.one('pending-retrieve').props.accessibilityLabel,label);
    assert.equal(v.all('pending-action-row').length,0);
    assert.equal(v.all('pending-refresh').length,0);assert.equal(v.all('pending-regenerate').length,0);
    await v.press('pending-retrieve');assert.deepEqual(v.calls,['claim']);
  });
}

test('活跃任务只有本机刷新；不可回填的终态保留本机刷新和放弃',async t=>{
  const live=await verification(t,{pending:row('running','remote','正在执行',{active:true,canRetrieve:true})});
  assert.deepEqual(live.one('pending-actions').findAllByType('Pressable').map(n=>n.props.testID),['pending-refresh']);
  await live.press('pending-refresh');assert.deepEqual(live.calls,['local']);
  const noPrompt=await verification(t,{pending:row('no-prompt','failed','')});
  assert.deepEqual(noPrompt.one('pending-actions').findAllByType('Pressable').map(n=>n.props.testID),['pending-refresh','pending-forget']);
});

test('重启后的抽屉区分旧记录、脱敏 HTTP、无回执和本机失败；长词前显示原因，操作留在滚动区外',async t=>{
  const full='开头\n'+'长句用于验证完整回填。'.repeat(1100)+'\n末尾 -prompt';
  const old=row('old','unknown','旧提示词',{error:'旧版记录中的超时文字'});
  const http=row('http','failed',full,{errorSource:'upstream_http',errorCode:'429',errorReason:'服务商额度已用完'});
  const missing=row('missing','unknown','未得到回执的提示词',{errorSource:'no_response',errorReason:'等待响应超时'});
  const local=row('local-error','failed','图片文字',{errorSource:'local',errorReason:'本机参考图已损坏'});
  const empty=row('empty','failed','',{errorSource:'local',errorReason:'未保存提示词'});
  const u=await studio(t,{jobs:[old,http,missing,local,empty],settings:{reduceMotion:true},viewport:{width:320,height:454,scale:1,fontScale:1}});
  await u.restart();
  await u.press('tab-results');await open(u,old.id);
  assert.equal(value(u,'pending-cause-source'),'本机记录');
  assert.equal(value(u,'pending-cause-reason'),old.error);
  assert.equal(u.id('pending-cause-code').length,0);
  await u.back();await open(u,http.id);
  assert.equal(value(u,'pending-cause-source'),'上游 HTTP 错误');
  assert.equal(value(u,'pending-cause-code'),'HTTP 429');
  assert.equal(value(u,'pending-cause-reason'),http.errorReason);
  assert.equal(u.node('pending-prompt').props.numberOfLines,3);
  const actions=u.node('pending-actions');
  const buttons=actions.findAll(n=>typeof n.type==='string'&&n.props.accessibilityRole==='button').map(n=>n.props.testID);
  assert.deepEqual(buttons,['pending-refresh','pending-regenerate','pending-forget']);
  for(let p=actions.parent;p;p=p.parent)assert.notEqual(p.type,'ScrollView');
  await u.press('pending-toggle-prompt');assert.equal(u.node('pending-prompt').props.numberOfLines,undefined);
  const localReads=u.calls.state;
  await u.press('pending-refresh');
  assert.equal(u.calls.state,localReads+1);
  assert.equal(value(u,'pending-cause-reason'),http.errorReason);
  noRequest(u);
  await u.press('pending-regenerate');
  assert.equal(u.node('home-prompt').props.value,full);
  assert.equal(u.journal.draft.prompt,full);
  noRequest(u);
  await u.restart();assert.equal(u.node('home-prompt').props.value,full);
  await u.press('tab-results');await open(u,missing.id);
  assert.equal(value(u,'pending-cause-source'),'未收到可用上游回执');
  assert.equal(value(u,'pending-cause-reason'),missing.errorReason);
  assert.equal(u.id('pending-cause-code').length,0);
  await u.back();await open(u,local.id);
  assert.equal(value(u,'pending-cause-source'),'本机失败');
  assert.equal(value(u,'pending-cause-reason'),local.errorReason);
  assert.equal(u.id('pending-regenerate').length,1);
  await u.back();await open(u,empty.id);
  assert.equal(u.id('pending-regenerate').length,0);
  assert.deepEqual(u.journal.jobs,[old,http,missing,local,empty]);
  noRequest(u);
});

test('有单号但不可续查时先提示核实原单，仅回填仍不取回或重发',async t=>{
  const stale=row('not-queryable','remote','有单号的完整提示词',{remoteId:'still-original'});
  const running=row('running','remote','仍在跑',{active:true,remoteId:'active-order'});
  const u=await studio(t,{jobs:[stale,running],settings:{reduceMotion:true}});
  await u.press('tab-results');await open(u,stale.id);
  const copy=u.node('pending-sheet').findAll(n=>n.type==='Text').map(n=>[n.props.children].flat().join(''));
  assert.ok(copy.some(text=>text.includes('请凭单号向服务商核对')));
  assert.equal(u.id('pending-refresh').length,1);
  assert.equal(u.id('pending-forget').length,1);
  await u.press('pending-regenerate');
  assert.equal(u.node('home-prompt').props.value,stale.meta.prompt);
  assert.deepEqual(u.journal.jobs,[stale,running]);noRequest(u);
});

test('取消保留未完成草稿；仅回填所选整段正式提示词，等人工再次确认才新发',async t=>{
  const header='@参考图1 的编号为局部修改位置（不要在成图中保留编号）：';
  const block=`${header}\n1. 蓝门\n2. 右侧窗户`;
  // Older clients appended the numbered block *after* the command; a retry of
  // the archived text must not add a second copy or reorder the original bytes.
  const paid=`第二个任务的正式提示词。\n摄影：广角，低机位。 -prompt -lora demo:0.3\n${block}`;
  const first=row('first','failed','第一笔完全不同的提示词');
  const second=row('second','unknown',paid,{meta:{provider:'agnes',model:'previous-model',prompt:paid,referenceCount:1}});
  const draft={prompt:'我的新稿，尚未提交',lens:{enabled:true},refs:[{file:markedMedia.file,isMarked:true,notes:['蓝门','右侧窗户']}]};
  const u=await studio(t,{jobs:[first,second],draft,key:true,settings:{reduceMotion:true},generate:async()=>({status:'unknown'})});
  await u.press('tab-results');await open(u,first.id);
  await u.press('pending-regenerate',{awaitHandler:false});
  assert.equal(value(u,'app-dialog-title'),'替换当前草稿的提示词？');
  await u.press('app-dialog-cancel');noRequest(u);
  await u.back();await u.press('tab-home');
  assert.equal(u.node('home-prompt').props.value,draft.prompt);
  await u.press('tab-results');await open(u,second.id);
  await u.press('pending-regenerate',{awaitHandler:false});
  await u.clickAlert('仅回填提示词');
  assert.equal(u.node('home-prompt').props.value,paid);
  assert.equal(u.journal.draft.prompt,paid);
  assert.equal(u.journal.draft.lens.enabled,true);
  assert.deepEqual(u.journal.draft.refs.map(x=>[x.file,x.notes]),[[markedMedia.file,draft.refs[0].notes]]);
  assert.deepEqual(u.calls.settings,[]);
  assert.deepEqual(u.journal.jobs,[first,second]);noRequest(u);
  await u.press('home-run');
  assert.equal(u.id('generate-submit').length,1);
  assert.deepEqual(u.calls.post,[]);assert.deepEqual(u.calls.enqueue,[]);
  await u.press('generate-submit');
  assert.equal(u.calls.post.length,1);assert.equal(u.calls.enqueue.length,1);
  assert.equal(u.calls.post[0].meta.prompt,paid);
  assert.equal(occurrences(u.calls.post[0].meta.prompt,header),1);
  assert.deepEqual(u.journal.jobs.slice(0,2),[first,second]);
  assert.equal(u.calls.forget,0);assert.deepEqual(u.calls.get,[]);
});

test('草稿末尾已有命令时，把完整标注加在命令前；回填后同一标注不重复',async t=>{
  const header='@参考图1 的编号为局部修改位置（不要在成图中保留编号）：';
  const prompt=`画一座拱门；这行提过标题但不是标注段落。\n${header}（举例） -prompt -lora demo:0.3`;
  const expected=prompt.replace(' -prompt',`\n${header}\n1. 蓝门 -prompt`);
  const u=await studio(t,{key:true,draft:{prompt,refs:[{file:markedMedia.file,isMarked:true,notes:['蓝门']}]},settings:{reduceMotion:true},generate:async()=>({status:'unknown'})});
  await u.press('home-run');await u.press('generate-submit');
  const first=u.calls.post[0];
  assert.equal(first.meta.prompt,expected);
  await open(u,first.ticket);
  await u.press('pending-regenerate');
  assert.equal(u.node('home-prompt').props.value,expected);
  assert.equal(u.calls.post.length,1);assert.equal(u.id('generate-submit').length,0);
  await u.press('home-run');await u.press('generate-submit');
  assert.equal(u.calls.post[1].meta.prompt,expected);
  assert.equal(occurrences(expected,'\n1. 蓝门'),1);
});
