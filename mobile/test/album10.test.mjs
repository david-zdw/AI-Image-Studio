import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,work} from './support/studioMounted.mjs';

const {act}=renderer;
const styleOf=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
const layout=(width,height)=>({nativeEvent:{layout:{width,height}}});
const photo=(id,prompt)=>({...work,id,prompt,media:{...work.media,thumb:`file:///studio/${id}.jpg`}});

async function mount(t,props){
  const {rn,emitKeyboard}=makeRN({});
  const original=rn.FlatList,offsets=[];
  rn.FlatList=React.forwardRef((props,ref)=>{
    React.useImperativeHandle(ref,()=>({scrollToOffset:args=>offsets.push(args)}));
    return React.createElement(original,props);
  });
  const Results=loadSource(rn,'ui/Results.js').default;
  let root;await act(async()=>{root=renderer.create(React.createElement(Results,props));});
  t.after(()=>act(async()=>root.unmount()));
  const nodes=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const get=id=>{const hits=nodes(id);assert.equal(hits.length,1,id);return hits[0];};
  const emit=(id,name,value)=>act(async()=>get(id).props[name](value));
  return {root,get,nodes,emit,offsets,update:next=>act(async()=>root.update(React.createElement(Results,next))),keyboard:event=>act(async()=>emitKeyboard(event))};
}

test('相册只有本机图片，首张和末张同尺寸，提示词只在无障碍名称和点击后可用',async t=>{
  const first=photo('first','山谷'),last=photo('last','湖面'),clicked=[];
  const v=await mount(t,{history:[first,{id:'missing',prompt:'没有媒体'},{id:'remote',media:{uri:'https://example.invalid/remote.jpg'}},{id:'wrong-type',media:{uri:'file:///video.mp4',mime:'video/mp4'}},last],onView:item=>clicked.push(item)});
  assert.equal(v.get('results-works-scroll').props.numColumns,3);
  assert.deepEqual(styleOf(v.get('results-work-first').props.style),styleOf(v.get('results-work-last').props.style));
  assert.equal(v.get('results-search-count').props.children,2);
  const texts=v.root.root.findAll(n=>n.type==='Text').map(n=>n.props.children);
  assert.ok(!texts.some(text=>/山谷|湖面|作品历史|最新作品/.test(String(text))));
  assert.match(v.get('results-work-first').props.accessibilityLabel,/山谷/);
  assert.equal(v.get('results-work-first').findByType('Image').props.accessible,false);
  for(const id of ['missing','remote','wrong-type'])assert.equal(v.nodes(`results-work-${id}`).length,0);
  await v.emit('results-work-last','onPress');assert.deepEqual(clicked,[last]);
  await v.emit('results-page','onLayout',layout(640,560));
  assert.equal(v.get('results-works-scroll').props.numColumns,5);
});

test('悬浮搜索数量位于内部右端，跟随键盘，预留最后一行滚动空间且保留任务',async t=>{
  const history=[photo('a','山谷'),photo('b','湖面')],bottomInset=68;
  const v=await mount(t,{history,bottomInset,queued:[{id:'q',state:'queued',meta:{prompt:'真正任务'}}]});
  await v.emit('results-page','onLayout',layout(330,560));
  const float=()=>v.get('results-search-float'),scroll=()=>v.get('results-works-scroll').props;
  const bottom=()=>styleOf(float().props.style).bottom,padding=()=>styleOf(scroll().contentContainerStyle).paddingBottom;
  assert.equal(bottom(),76);
  assert.equal(float().findAll(n=>n.type==='Text').at(-1).props.testID,'results-search-count');
  await v.emit('results-search-float','onLayout',layout(298,60));
  assert.equal(padding(),144);
  assert.equal(scroll().scrollIndicatorInsets.bottom,padding());
  assert.equal(scroll().keyboardShouldPersistTaps,'handled');
  await v.keyboard('keyboardDidShow');assert.equal(bottom(),8);assert.equal(padding(),76);
  await v.emit('results-page','onLayout',layout(330,175));
  await v.emit('results-task-scroll','onLayout',layout(298,59));
  assert.equal(styleOf(scroll().contentContainerStyle).paddingTop,67);
  await v.emit('results-search','onChangeText','不存在');
  assert.ok(v.get('results-empty'));assert.ok(v.get('results-task-strip'));
  assert.equal(v.get('results-search-count').props.children,0);
  assert.deepEqual(v.offsets,[{offset:0,animated:false}]);
  await v.emit('results-search-clear','onPress');
  await v.emit('results-search','onChangeText','湖面');
  assert.equal(v.get('results-search-count').props.children,1);assert.ok(v.get('results-work-b'));
  assert.equal(v.nodes('results-work-a').length,0);
  await v.keyboard('keyboardDidHide');assert.equal(bottom(),76);assert.equal(padding(),144);
});

test('点开作品附上实时且与网格同顺序的已筛选相册；背景清空不会保留旧数据',async t=>{
  const make=(id,prompt)=>({...photo(id,prompt),media:{...work.media,file:`${id}-original.jpg`,uri:`file:///studio/${id}-original.jpg`,thumb:`file:///studio/${id}-thumb.jpg`}});
  const a=make('a','山谷 A'),b=make('b','湖面 B'),c=make('c','山谷 C'),duplicate=make('a','山谷重复');
  const invalid={...make('invalid','山谷无效'),media:{uri:'https://example.invalid/remote.jpg'}},opened=[];
  const onView=(item,album)=>opened.push({item,album});
  const v=await mount(t,{history:[a,invalid,b,c,duplicate],onView});
  await v.emit('results-search','onChangeText','山谷');await v.emit('results-work-c','onPress');
  const [{item,album}]=opened,ids=()=>album.getSnapshot().map(entry=>entry.item.id);
  assert.equal(item,c);assert.deepEqual(ids(),['a','c']);
  let signals=0;const unsubscribe=album.subscribe(()=>signals++);t.after(unsubscribe);
  await v.update({history:[c,b,a],active:false,onView});
  assert.deepEqual(ids(),['c','a'],'inactive grid continues publishing its filtered sequence');
  const c2={...c,prompt:'山谷 C 已刷新'};
  await v.update({history:[c2,b,a],active:false,onView});
  assert.equal(album.getSnapshot()[0].item,c2);
  const thumb=v.get('results-work-c').findByType('Image');
  await act(async()=>thumb.props.onError());
  assert.equal(album.getSnapshot()[0].uri,c.media.uri);
  assert.equal(album.getSnapshot()[0].thumb,undefined,'a broken thumbnail is not loaded again in the viewer');
  const original=v.get('results-work-c').findByType('Image');
  await act(async()=>original.props.onError());assert.deepEqual(ids(),['a']);
  await v.update({history:[],active:false,onView});
  assert.deepEqual(ids(),[]);assert.equal(signals,5);
});
