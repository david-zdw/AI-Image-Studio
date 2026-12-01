import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,work,studio} from './support/studioMounted.mjs';

const {act}=renderer,h=React.createElement;
const aPhoto=(id,prompt)=>({...work,id,prompt,media:{...work.media,file:`${id}.jpg`,uri:`file:///art/${id}.jpg`,thumb:`file:///thumb/${id}.jpg`}});
const label=node=>[node.props.children].flat().join('');
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

async function gallery(t,initial){
  const nativeCalls={share:[],copy:[]},native={
    async shareImage(file){nativeCalls.share.push(file);return true;},
    async copyText(text){nativeCalls.copy.push(text);return true;},
  };
  const {rn,alerts,emitBack}=makeRN(native);
  const [results,sheets,theme,bridge]=loadSource(rn,['ui/Results.js','ui/GoSheet.js','ui/kit.js','bridge/studio.js']);
  const Results=results.default,backRef=React.createRef();
  let props={resultsBackRef:backRef,onShareWork:bridge.shareImage,onCopyPrompt:bridge.copyText,...initial},root;
  const scene=()=>h(theme.Ink,null,h(sheets.GoSheetHost,null,h(Results,props)));
  await act(async()=>{root=renderer.create(scene());});
  t.after(()=>act(async()=>root.unmount()));
  const nodes=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const get=id=>{const found=nodes(id);assert.equal(found.length,1,id);return found[0];};
  const allText=()=>root.root.findAll(n=>n.type==='Text').map(label).join('\n');
  const fire=(id,event='onPress',value)=>act(async()=>{get(id).props[event](value);});
  const long=id=>fire(`results-work-${id}`,'onLongPress');
  const checked=id=>get(`results-work-${id}`).props.accessibilityState.checked;
  return {get,nodes,allText,fire,long,checked,nativeCalls,alerts,
    count:()=>label(get('results-selection-count')),
    async update(next){props={...props,...next};await act(async()=>{root.update(scene());});},
    async back(){let handled;await act(async()=>{handled=emitBack()||backRef.current();});return handled;},
  };
}

test('作品长按预选且直达菜单，关闭可续选，取消与返回不删除，普通点击仍打开图片',async t=>{
  const a=aPhoto('a','同一册：山'),b=aPhoto('b','同一册：湖'),c=aPhoto('c','另一册');
  const viewed=[],removed=[];
  const v=await gallery(t,{history:[a,b,c],onView:item=>viewed.push(item),onDeleteWorks:ids=>removed.push(ids)});
  await v.fire('results-work-c');assert.deepEqual(viewed,[c]);
  await v.fire('results-search','onChangeText','同一册');
  await v.long('a');
  assert.ok(v.get('results-work-menu'));
  for(const option of ['delete','share','copy-prompt','multiselect']) assert.equal(v.get(`results-menu-${option}`).props.disabled,false);
  assert.equal(v.count(),'已选 1 张');assert.equal(v.checked('a'),true);
  assert.match(v.allText(),/关闭后可勾选更多/);
  assert.equal(await v.back(),true);assert.equal(v.nodes('results-work-menu').length,0);
  await v.fire('results-work-b');assert.equal(v.count(),'已选 2 张');assert.equal(v.checked('b'),true);
  assert.equal(v.nodes('results-work-c').length,0);assert.deepEqual(viewed,[c]);
  await v.fire('results-selection-delete');assert.equal(label(v.get('app-dialog-title')),'删除所选 2 张作品？');
  await v.fire('app-dialog-cancel');assert.deepEqual(removed,[]);assert.equal(v.count(),'已选 2 张');
  await v.fire('results-selection-cancel');assert.equal(v.nodes('results-selection-bar').length,0);
  assert.equal(v.get('results-search').props.value,'同一册');
  assert.equal(await v.back(),false);
  await v.long('a');await v.fire('results-menu-multiselect');assert.equal(v.count(),'已选 1 张');
  assert.equal(await v.back(),true);assert.equal(v.nodes('results-selection-bar').length,0);
  assert.equal(v.alerts.length,0);
});

test('单删不带走其他勾选；批删冻结打开确认时的 ID，处理刷新、重复确认和失败',async t=>{
  const a=aPhoto('a','a'),b=aPhoto('b','b'),c=aPhoto('c','c'),fresh=aPhoto('fresh','刷新新图');
  const removed=[],pending=deferred();let fail=false;
  const v=await gallery(t,{history:[a,b,c],onDeleteWorks:ids=>{assert.ok(Object.isFrozen(ids));removed.push(ids);if(fail)return pending.promise;}});
  await v.long('a');await v.fire('results-menu-multiselect');await v.fire('results-work-b');await v.long('b');
  await v.fire('results-menu-delete');assert.equal(label(v.get('app-dialog-title')),'删除这张作品？');
  assert.match(label(v.get('app-dialog-message')),/其他作品、任务及已另存到系统相册的原件不受影响/);
  await v.fire('app-dialog-confirm');assert.deepEqual(removed,[['b']]);assert.equal(v.count(),'已选 1 张');assert.equal(v.checked('a'),true);
  await v.fire('results-work-c');fail=true;
  await v.fire('results-selection-delete');assert.equal(label(v.get('app-dialog-title')),'删除所选 2 张作品？');
  // Updating the journal drops a prior row and inserts a different row while the themed dialog is open.
  await v.update({history:[fresh,c,b]});assert.equal(v.checked('fresh'),false);
  const confirm=v.get('app-dialog-confirm').props.onPress;
  await act(async()=>{confirm();confirm();});assert.deepEqual(removed,[['b'],['a','c']]);
  assert.equal(v.get('results-selection-delete').props.disabled,true);
  assert.equal(await v.back(),true);
  await act(async()=>pending.reject(new Error('磁盘写入失败')));
  assert.match(v.allText(),/磁盘写入失败/);assert.equal(v.checked('c'),true);assert.equal(v.get('results-selection-delete').props.disabled,false);
  fail=false;await v.fire('results-selection-delete');assert.equal(await v.back(),true);
  assert.equal(v.nodes('app-dialog-title').length,0);assert.deepEqual(removed,[['b'],['a','c']]);
  await v.fire('results-selection-delete');await v.fire('app-dialog-confirm');assert.deepEqual(removed,[['b'],['a','c'],['c']]);
  assert.equal(v.get('results-search-count').props.children,3);
});

test('真实 JS bridge 收到完整提示词和原图文件名，损坏与缺失内容不给出虚假动作',async t=>{
  const a=aPhoto('a','  雾 青\n换行  '),empty=aPhoto('empty','  '),thumbOnly=aPhoto('thumbOnly','提示词可用');
  thumbOnly.media.uri='file:///original/gone.jpg';thumbOnly.media.file='../gone.jpg';
  const v=await gallery(t,{history:[a,empty,thumbOnly,null,5,{id:'remote',media:{uri:'https://invalid.example/a.jpg'}},{id:'broken',media:{mime:'text/plain',uri:'file:///file.txt'}}],onDeleteWorks:()=>assert.fail('share/copy cannot delete')});
  await v.long('a');const share=v.get('results-menu-share').props.onPress;
  await act(async()=>{share();share();});assert.deepEqual(v.nativeCalls.share,[a.media.file]);assert.match(v.allText(),/已打开系统分享/);
  await v.long('a');await v.fire('results-menu-copy-prompt');assert.deepEqual(v.nativeCalls.copy,[a.prompt]);assert.match(v.allText(),/已复制提示词/);
  await v.long('empty');assert.equal(v.get('results-menu-copy-prompt').props.disabled,true);
  assert.match(v.allText(),/没有可复制的提示词/);assert.equal(await v.back(),true);assert.equal(await v.back(),true);
  await v.long('thumbOnly');assert.equal(v.get('results-menu-share').props.disabled,true);
  assert.equal(v.get('results-menu-copy-prompt').props.disabled,false);assert.match(v.allText(),/没有可分享的原图/);
  assert.deepEqual(v.nativeCalls,{share:[a.media.file],copy:[a.prompt]});
  assert.equal(v.nodes('results-work-remote').length,0);assert.equal(v.nodes('results-work-broken').length,0);
});

test('Studio 挂载：返回键逐层关闭，确认后刷新和重新进入不复活作品或改动任务',async t=>{
  const a=aPhoto('a','第一张'),b=aPhoto('b','第二张'),c=aPhoto('c','应保留');
  const waiting=[{ticket:'queued-safe',snapshot:{provider:'agnes',model:'agnes-image-2.5-flash',prompt:'其他任务'},status:'queued'}];
  const v=await studio(t,{history:[a,b,c],waiting});
  const before=structuredClone(v.journal.waiting);
  await v.press('tab-results');
  await v.act(async()=>v.node('results-work-a').props.onLongPress());
  assert.equal(await v.back(),true);assert.equal(v.id('results-work-menu').length,0);assert.equal(v.id('results-selection-count').length,1);
  await v.press('results-work-b');await v.press('results-selection-delete');
  assert.equal(await v.back(),true);assert.equal(v.alerts.length,0);assert.equal(v.journal.history.length,3);
  await v.press('results-selection-delete');await v.clickAlert('删除');
  assert.deepEqual(v.journal.history.map(it=>it.id),['c']);assert.deepEqual(v.journal.waiting,before);
  assert.equal(v.id('results-work-a').length,0);assert.equal(v.id('results-work-b').length,0);assert.equal(v.id('results-work-c').length,1);
  await v.appState('background');await v.appState('active');
  assert.equal(v.id('results-work-c').length,1);assert.equal(v.id('results-work-a').length,0);
  await v.restart();await v.press('tab-results');
  assert.equal(v.id('results-work-c').length,1);assert.equal(v.id('results-work-b').length,0);
  assert.deepEqual(v.journal.waiting,before);
});
