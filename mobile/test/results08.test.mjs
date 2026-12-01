import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,work} from './support/studioMounted.mjs';

const {act}=renderer;
const styleOf=s=>Object.assign({},...[s].flat(Infinity).filter(Boolean));
const nativeEvent=nativeEvent=>({nativeEvent});
const queued=(id,extra={})=>({id,state:'queued',meta:{prompt:`独立提示 ${id}`,provider:'agnes',model:work.model},...extra});
async function mount(t,options={}) {
  const {rn}=makeRN({});
  rn.useWindowDimensions=()=>({width:320,height:560,fontScale:1.75,scale:1});
  const [{default:Results},{Ink}]=loadSource(rn,['ui/Results.js','ui/kit.js']);
  const {appearance='light',...props}=options;
  const render=()=>React.createElement(Ink,{settings:{appearance}},React.createElement(Results,props));
  let view;
  await act(async()=>{view=renderer.create(render());});
  t.after(()=>act(async()=>view.unmount()));
  const hosts=fn=>view.root.findAll(n=>typeof n.type==='string'&&fn(n));
  const all=id=>hosts(n=>n.props.testID===id);
  const get=id=>{const nodes=all(id);assert.equal(nodes.length,1,`Expected one ${id}`);return nodes[0];};
  const has=id=>all(id).length>0;
  return {get,has,hosts,text:()=>JSON.stringify(view.toJSON()),async update(next){Object.assign(props,next);await act(async()=>view.update(render()));},
    async press(id){await act(async()=>{await get(id).props.onPress();});},
    async emit(id,fn,...args){await act(async()=>get(id).props[fn](...args));}};
}

test('闲置页面不显示任务、标题徽章或大空态图标',async t=>{
  let home=0;const v=await mount(t,{onHome:()=>++home});
  assert.equal(v.has('results-task-strip'),false);
  assert.equal(v.has('results-task-state'),false);
  assert.doesNotMatch(v.text(),/暂无待处理任务|"children":\["结果"\]|asset:image.png/);
  await v.press('results-home');assert.equal(home,1);
});

test('活动任务与回执合并；真实队列按顺序；结束即移除且历史可查看',async t=>{
  const view=[];
  const receipt={id:'same',phase:'download',meta:{model:work.model,prompt:'取回提示'}};
  const v=await mount(t,{stage:'generating',activeMeta:{id:'same',prompt:'出图提示'},pending:receipt,queued:[queued('same'),queued('a'),queued('b')],onView:item=>view.push(item)});
  assert.equal(v.get('results-task-state').props.children,'正在生成');
  assert.deepEqual(v.hosts(n=>n.type==='View'&&/^results-queued-/.test(n.props.testID||'')).map(n=>n.props.testID),['results-queued-a','results-queued-b']);
  assert.equal(v.has('results-pending'),false);
  assert.equal(v.hosts(n=>n.type==='ActivityIndicator').length,0);
  await v.update({stage:'',activeMeta:null,pending:null,queued:[],history:[work]});
  assert.equal(v.has('results-task-strip'),false);
  await v.press(`results-work-${work.id}`);
  assert.equal(view[0],work);
});

test('未提交任务逐笔确认；无效项只能取消，且同一行防并发',async t=>{
  let release;const promise=new Promise(r=>release=r),calls=[];
  const receipt={phase:'request',meta:{prompt:'回执提示'}};
  const v=await mount(t,{pending:receipt,queued:[queued('bad',{state:'paused',invalid:true,reason:'参考图缺失。'}),queued('ok',{state:'paused'})],onPending:()=>calls.push('inspect'),onResumeQueued:id=>calls.push('resume:'+id),onCancelQueued:id=>{calls.push(id);return promise;}});
  assert.equal(v.get('results-task-state').props.children,'任务待核实');
  assert.equal(v.get('results-queued-state-bad').props.children,'无法派发 · 未提交');
  assert.equal(v.has('results-resume-bad'),false);
  await v.press('results-pending');
  await v.press('results-detail-queued-bad');
  assert.match(v.text(),/参考图缺失/);
  await v.update({pending:null});
  assert.equal(v.has('results-resume-bad'),false);
  const {onPress}=v.get('results-cancel-queued-bad').props;
  let first;await act(async()=>{first=onPress();void onPress();});
  assert.equal(v.get('results-cancel-queued-bad').props.disabled,true);
  await act(async()=>{release();await first;});
  await v.press('results-resume-ok');
  assert.deepEqual(calls,['inspect','bad','resume:ok']);
});

test('预认领失败恢复同一等待单，只保留一行及其取消恢复操作',async t=>{
  const calls=[];
  const v=await mount(t,{activeMeta:{id:'ticket'},failure:{id:'ticket',message:'本机记录暂时不可用。'},queued:[queued('ticket',{state:'paused'})],onResumeQueued:id=>calls.push('resume:'+id),onCancelQueued:id=>calls.push(id)});
  assert.equal(v.has('results-task'),false);
  assert.equal(v.get('results-queued-state-ticket').props.children,'暂停派发 · 未提交');
  await v.press('results-detail-queued-ticket');
  assert.match(v.text(),/本机记录暂时不可用/);
  await v.press('results-cancel-queued-ticket');
  await v.press('results-resume-ticket');
  assert.deepEqual(calls,['ticket','resume:ticket']);
});

test('活动和可恢复任务同时显示，恢复操作携带明确任务 ID',async t=>{
  const seen=[];
  const jobs=[
    {id:'active',phase:'generating',active:true,meta:{prompt:'进行中'}},
    {id:'download',phase:'download',active:false,canRetrieve:true,meta:{prompt:'取回原图'}},
    {id:'remote',phase:'remote',active:false,canRetrieve:true,meta:{prompt:'续查已提交'}},
  ];
  const v=await mount(t,{jobs,queued:[queued('active')],onPending:id=>seen.push(id)});
  assert.equal(v.has('results-queued-active'),false);
  assert.equal(v.has('results-pending-active'),false);
  assert.equal(v.get('results-job-state-active').props.children,'正在生成');
  await v.press('results-pending-remote');
  await v.press('results-pending-download');
  assert.deepEqual(seen,['remote','download']);
});

test('并发真实任务同时逐行悬浮；逆序入册只移除相同原 ID，旧快照不让它复现',async t=>{
  const calls=[];
  const jobs=['first','second'].map(id=>({id,phase:'generating',active:true,meta:{prompt:`作品 ${id}`}}));
  const first={...work,id:'first'},second={...work,id:'second',media:{...work.media,thumb:'file:///studio/second-thumb.jpg'}};
  const v=await mount(t,{jobs,queued:[queued('second')],onView:item=>calls.push(item)});
  const deck=v.get('results-task-scroll');
  assert.deepEqual(deck.findAll(n=>n.type==='View'&&/^results-job-(first|second)$/.test(n.props.testID||'')).map(n=>n.props.testID),['results-job-first','results-job-second']);
  assert.equal(v.has('results-queued-second'),false);
  assert.equal(v.has('results-empty'),true);
  assert.equal(v.get('results-search-count').props.children,0);
  await v.press('results-detail-job-first');
  await v.update({history:[second]});
  assert.equal(v.has('results-job-second'),false);
  assert.equal(v.has('results-queued-second'),false);
  assert.ok(v.get('results-job-first'));
  assert.ok(v.get('results-expanded-job-first'),'另一笔的展开状态保留');
  await v.press('results-work-second');assert.deepEqual(calls,[second]);
  await v.update({jobs:[],queued:[],history:[first,second]});
  assert.equal(v.has('results-task-strip'),false);
  assert.equal(v.get('results-search-count').props.children,2);
  assert.ok(v.get('results-work-first'));assert.ok(v.get('results-work-second'));
});

for(const [appearance,top] of [['light','#ebf1fe'],['dark','#1d222c']]){
  test(`${appearance}：横屏大字可滚动，单张渐隐蒙版覆盖网格且不截获触控`,async t=>{
    let viewed=0;
    const v=await mount(t,{appearance,history:[work],onView:()=>++viewed,queued:Array.from({length:9},(_,i)=>queued(i))});
    await v.emit('results-page','onLayout',nativeEvent({layout:{width:620,height:170}}));
    const taskScroll=v.get('results-task-scroll');
    assert.equal(styleOf(taskScroll.props.style).maxHeight,59);
    assert.equal(taskScroll.props.nestedScrollEnabled,true);
    assert.equal(taskScroll.props.pointerEvents,'auto','溢出列表保留原生滑动区域');
    assert.equal(v.hosts(n=>n.type==='View'&&/^results-queued-/.test(n.props.testID||'')).length,9);
    await v.emit('results-task-scroll','onLayout',nativeEvent({layout:{height:59}}));
    await v.emit('results-task-scroll','onContentSizeChange',620,59);
    assert.equal(v.get('results-task-scroll').props.scrollEnabled,false);
    assert.equal(v.get('results-task-scroll').props.pointerEvents,'box-none','无需滚动时空白区域透传给网格');
    await v.emit('results-task-scroll','onContentSizeChange',620,525);
    assert.equal(v.get('results-task-scroll').props.scrollEnabled,true);
    assert.equal(styleOf(v.get('results-works-scroll').props.contentContainerStyle).paddingTop,67);
    assert.equal(v.get('results-task-strip').props.pointerEvents,'box-none');
    const layer=()=>v.get('results-task-feather');
    const opacity=()=>styleOf(layer().findByType('AnimatedView').props.style).opacity;
    assert.equal(layer().props.pointerEvents,'none');
    assert.equal(opacity(),.72);
    await v.emit('results-works-scroll','onScroll',nativeEvent({contentOffset:{y:12}}));
    assert.equal(opacity(),1);
    assert.equal(styleOf(layer().props.style).height,99);
    const image=layer().findByType('Image');
    assert.equal(image.props.source,'asset:ResultFeather.png');
    assert.equal(image.props.resizeMode,'stretch');
    assert.equal(image.props.accessible,false);
    assert.equal(styleOf(image.props.style).height,40);
    assert.equal(styleOf(image.props.style).tintColor,top);
    assert.equal(styleOf(v.get('results-task-veil').props.style).backgroundColor,top);
    await v.press(`results-work-${work.id}`);assert.equal(viewed,1);
    await v.emit('results-works-scroll','onScroll',nativeEvent({contentOffset:{y:0}}));
    assert.equal(opacity(),.72);
    await v.update({history:[]});
    assert.equal(v.has('results-task-feather'),false,'空册不画遮罩或伪结果');
    assert.ok(v.get('results-empty'));
  });
}

test('缩略图失效时尝试原图；原图也失效则不留下假作品',async t=>{
  const v=await mount(t,{history:[work],onView:()=>{}});
  const image=uri=>v.hosts(n=>n.type==='Image'&&n.props.source?.uri===uri)[0];
  await act(async()=>image(work.media.thumb).props.onError());
  assert.ok(image(work.media.uri));
  assert.equal(v.get('results-search-count').props.children,1);
  await act(async()=>image(work.media.uri).props.onError());
  assert.match(v.text(),/没有可读取的作品/);
  assert.equal(v.has(`results-work-${work.id}`),false);
  assert.equal(v.get('results-search-count').props.children,0);
  await v.emit('results-search','onChangeText','独一无二不匹配');
  assert.match(v.text(),/没有匹配的作品/);
  assert.equal(v.has('results-latest'),false);
  assert.equal(v.has('results-task-strip'),false);
});
