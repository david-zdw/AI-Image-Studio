import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import renderer from 'react-test-renderer';
import {libraryMedia,makeRN,loadSource,studio} from './support/studioMounted.mjs';
import {STORYBOARD_PROMPTS} from '../src/library/storyboard.js';

// Same Babel/React host approach as studioMounted, but mounts the real library.
// This is a JS regression test, not Android rendering or a device test.
const {act}=renderer,h=React.createElement;
function mountLibrary(t,readPublic){
  const calls=[],published=[];
  const packs=[{key:'gallery:fixture',id:'fixture',kind:'gallery',label:'本机图库',count:1}];
  const fakeNative={
    async getSfw(){return true;},async listPacks(){return JSON.stringify(packs);},
    async openPack(key){calls.push(['openPack',key]);return JSON.stringify([{id:'side',title:'侧面',angle:'侧面',thumb:'images/ref.webp',full:'images/ref.webp'}]);},
    async thumbnail(){return JSON.stringify({uri:libraryMedia.thumb});},
    async addReference(){return JSON.stringify(libraryMedia);},
    async pickPack(){calls.push(['pickPack']);throw Object.assign(new Error('cancel'),{code:'cancelled'});},
    async readCatalog(url){if(readPublic){calls.push(['readCatalog',url]);return JSON.stringify({body:readPublic(url),cached:true});}calls.push(['readCatalog']);throw new Error('offline');},
  };
  const {rn}=makeRN({});
  rn.NativeModules.StudioResources=fakeNative;
  const Library=loadSource(rn,'library/LibraryPanel.js').default;
  let root;
  function assertHostText(tree){
    if(Array.isArray(tree)){tree.forEach(assertHostText);return;}
    if(!tree||!tree.type)return;
    for(const child of tree.children||[]) {
      if(typeof child==='string'||typeof child==='number')assert.equal(tree.type,'Text',`Naked ${JSON.stringify(child)} under ${tree.type}`);
      else assertHostText(child);
    }
  }
  const id=name=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===name);
  const one=(items,label)=>{assert.equal(items.length,1,`Expected one ${label}`);return items[0];};
  async function step(f){await act(async()=>{await f();});assertHostText(root.toJSON());}
  function App(){
    const [visible,setVisible]=React.useState(true);
    return h(Library,{visible,onClose:()=>setVisible(false),onPrompt:(...args)=>{published.push(args);},onReference:x=>{published.push([x]);}});
  }
  t.after(async()=>{await act(async()=>root?.unmount());});
  return {calls,published,id,
    async start(){await step(()=>{root=renderer.create(h(App));});},
    async press(name){await step(()=>one(id(name),name).props.onPress());},
    async back(){await step(()=>root.root.findByType('Modal').props.onRequestClose());},
    async search(value){await step(()=>one(id('library-search'),'library-search').props.onChangeText(value));},
    text(value){return root.root.findAll(n=>n.type==='Text'&&JSON.stringify(n.children).includes(value)).length;},
  };
}

test('real offline storyboard: detail and explicit ratio return a draft-only selection',async t=>{
  const u=mountLibrary(t);await u.start();await u.press('source-storyboard');
  await u.press('resource-panorama.cylindrical');await u.press('library-template-ratio-2:1');await u.press('library-use-prompt');
  assert.deepEqual(u.published,[[STORYBOARD_PROMPTS.find(row=>row.id==='panorama.cylindrical').prompt,{ratio:'2:1'}]]);
  assert.equal(u.id('library-close').length,0);assert.deepEqual(u.calls,[]);
});

test('original style samples: search and back from detail then dismiss without a draft change',async t=>{
  const u=mountLibrary(t);await u.start();assert.ok(u.text('随附原创示例'));await u.press('source-comfy');
  assert.ok(u.text('雾青风格与情绪示例'));assert.ok(u.text('第三方原包按需获取'));assert.equal(u.text('黑鹤'),0);
  const [first]=JSON.parse(readFileSync(new URL('../src/library/comfy-text.json',import.meta.url),'utf8')).filter(row=>row[5]==='base');
  await u.search('无匹配 fixture 12345');assert.ok(u.text('没有符合条件的条目'));
  await u.search(first[1]);await u.press('resource-'+first[0]);assert.ok(u.text('完整提示词'));
  await u.back();assert.equal(u.id('library-search').length,1);
  await u.back();assert.equal(u.id('source-comfy').length,1);
  await u.back();assert.equal(u.id('library-close').length,0);assert.deepEqual(u.published,[]);assert.deepEqual(u.calls,[]);
});

test('host text is valid on offer, cancelled import, offline error and local gallery detail',async t=>{
  const u=mountLibrary(t);await u.start();
  await u.press('pack-offer-comfyui');await u.back();
  await u.press('library-import');await u.press('pick-resource-pack');await u.back();
  await u.press('source-canghe');assert.ok(u.text('offline'));await u.back();
  await u.press('library-tab-references');await u.press('pack-fixture');await u.press('browse-installed');await u.press('resource-side');
  await u.press('library-use-reference');assert.deepEqual(u.published,[[libraryMedia]]);
  assert.deepEqual(u.calls,[['pickPack'],['readCatalog'],['openPack','gallery:fixture']]);
});

test('墨图仅请求所选专题；中文分类可查找并在详情显示',async t=>{
  const base='https://motuart.com/prompts/';
  const fixture={
    [base+'cinematic']:'<a href="/prompts/cinematic/7"><h2>光影示例</h2></a>',
    [base+'ink-style']:'<a href="/prompts/ink-style/8"><h2>江面示例</h2></a><a href="/prompts/poster/9"><h2>无关专题</h2></a>',
    [base+'ink-style/8']:'<h1>江面示例</h1><h2>完整提示词</h2><pre>测试文字</pre>',
  };
  const u=mountLibrary(t,url=>{assert.ok(fixture[url],url);return fixture[url];});await u.start();
  await u.press('source-motuart');assert.ok(u.text('当前专题：摄影 · 电影'));
  await u.press('motu-choose-partition');assert.ok(u.text('共 14 个公开专题'));
  await u.press('library-option-partition-ink-style');assert.ok(u.text('当前专题：中式 · 水墨'));
  await u.search('中式 水墨');assert.equal(u.id('resource-ink-style-8').length,1);
  assert.equal(u.id('resource-poster-9').length,0);
  await u.press('resource-ink-style-8');assert.ok(u.text('中式 · 水墨'));assert.equal(u.text('ink-style'),0);
  assert.deepEqual(u.calls,[['readCatalog',base+'cinematic'],['readCatalog',base+'ink-style'],['readCatalog',base+'ink-style/8']]);
  await u.back();assert.equal(u.id('resource-ink-style-8').length,1);
});

const flatten=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
const host=node=>{let p=node.parent;while(p&&typeof p.type!=='string')p=p.parent;return p;};
const nativeChildren=node=>node.children.flatMap(child=>typeof child==='string'?[]:typeof child.type==='string'?[child]:nativeChildren(child));
const pinned={position:'absolute',top:0,bottom:0,left:0,right:0};
const vertical=(s,key,edges)=>
  (s[key+edges[0]]??s[key+'Vertical']??s[key]??0)+(s[key+edges[1]]??s[key+'Vertical']??s[key]??0);

// The renderer has no native hit testing, Yoga or font measurement. Use a lower
// bound from the mounted tree (even zero-height text) rather than fake contentSize
// / scroll events that would also pass against an unbounded ScrollView.
function minimumStack(node,rows,override){
  const s=override??flatten(node.props.style);
  if(s.position==='absolute'||s.display==='none')return {height:0,placements:[]};
  const isRow=s.flexDirection==='row';
  let childrenHeight=0,count=0;
  const top=s.paddingTop??s.paddingVertical??s.padding??0;
  const placements=[];
  for(const child of nativeChildren(node)){
    const style=flatten(child.props.style);
    if(style.position==='absolute'||style.display==='none')continue;
    const m=minimumStack(child,rows,style);
    const y=top+(isRow?0:childrenHeight+(count>0?(s.rowGap??s.gap??0):0));
    placements.push(...m.placements.map(([id,a,b])=>[id,y+a,y+b]));
    childrenHeight=isRow?Math.max(childrenHeight,m.height):y-top+m.height;
    count++;
  }
  const height=Math.max(s.minHeight||0,s.height??(childrenHeight+vertical(s,'padding',['Top','Bottom'])))
    +vertical(s,'margin',['Top','Bottom'])+(s.borderTopWidth??s.borderWidth??0)+(s.borderBottomWidth??s.borderWidth??0);
  if(rows.includes(node.props.testID))placements.push([node.props.testID,0,height]);
  return {height,placements};
}

function proveShelfLayout(u,height){
  const modal=u.node('library-modal'),window=u.node('library-window'),viewport=u.node('library-viewport'),shelf=u.node('library-shelf-scroll');
  assert.equal(modal.type,'Modal');assert.equal(host(window),modal);
  assert.deepEqual(flatten(window.props.style),pinned);
  assert.equal(host(shelf),viewport);assert.equal(shelf.type,'ScrollView');
  assert.deepEqual(flatten(viewport.props.style),{flex:1,minHeight:0});
  assert.deepEqual(flatten(shelf.props.style),pinned);
  assert.equal(shelf.props.keyboardShouldPersistTaps,'always','the input-free shelf does not capture a stale IME tap');
  assert.notEqual(shelf.props.scrollEnabled,false);
  assert.notEqual(shelf.props.horizontal,true);
  for(let p=viewport;p!==modal;p=host(p)){
    assert.ok(p,'shelf is inside the native Modal, not the Home drawer');
    assert.equal(p.props.pointerEvents==='none'||p.props.pointerEvents==='box-only',false);
    for(const event of ['onMoveShouldSetResponderCapture','onMoveShouldSetPanResponderCapture','onStartShouldSetResponderCapture','onTouchStart'])assert.equal(p.props[event],undefined);
  }
  assert.equal(modal.findAll(n=>n.type==='ScrollView'||n.type==='FlatList').length,1,'one native scroll owner on first open');
  const header=host(viewport).children.filter(n=>n!==viewport);
  const viewportLimit=height-header.reduce((sum,n)=>sum+minimumStack(n,[]).height,0);
  const ids=['source-storyboard','source-comfy','source-navxd','source-canghe','library-import','pack-offer-comfyui','pack-offer-handraw'];
  const {height:contentMin,placements}=minimumStack(shelf,ids,flatten(shelf.props.contentContainerStyle));
  assert.ok(contentMin-viewportLimit>=180,`offline minimum ${contentMin}, viewport maximum ${viewportLimit}`);
  const byID=id=>placements.find(([key])=>key===id);
  const [,start,end]=byID('source-navxd');
  assert.ok(end<=viewportLimit,'an ordinary list row is a valid first-drag origin');
  const offset=Math.min(contentMin-viewportLimit,Math.floor((start+end)/2)-36);
  const [,late]=byID('pack-offer-comfyui');
  assert.ok(late>=viewportLimit,'the optional pack begins below the fold at offset 0');
  assert.ok(offset>=180&&late<viewportLimit+offset,'a first upstroke in the shelf can bring in an item that starts off-screen');
  return `viewport ≤${viewportLimit}dp, offline content ≥${contentMin}dp; first drag on NavXD (row at ${start}–${end}dp), modeled offset 0→${offset}dp exposes ComfyUI resource pack (starts at ${late}dp)`;
}

for(const entry of ['tab','home-book'])test(`real Studio / ${entry}: first short-window shelf can scroll, filter and return`,async t=>{
  const calls=[];
  const resources={
    async readInspirationFavorites(){return '[]';},async readInspirationSources(){return '["storyboard","comfy"]';},
    async getSfw(){calls.push('sfw');return true;},async listPacks(){calls.push('packs');return '[]';},
    async readCatalog(){calls.push('catalog');throw new Error('offline fixture');},
    async openPack(){calls.push('openPack');throw new Error('no packs installed in this fixture');},
  };
  const viewport={width:330,height:550,fontScale:1,scale:1};
  const u=await studio(t,{resources,viewport});
  await u.press(entry==='tab'?'tab-inspiration':'home-inspiration');
  const inspiration=u.node('inspiration-grid');
  await u.press('inspiration-open-prompts');
  assert.equal(u.node('library-tab-prompts').props.accessibilityState.selected,true);
  const first=proveShelfLayout(u,viewport.height); // Before any shelf/tab/subpage state or Back.
  t.diagnostic(first);

  await u.press('source-storyboard');assert.equal(u.id('library-shelf-scroll').length,0);
  await u.press('library-filters');await u.press('dimension-section');
  await u.change('library-filter-search','全景');
  const matching=u.all(n=>n.type==='Text'&&n.children.join('')==='全景');
  assert.equal(matching.length,1);
  let option=matching[0];while(option.type!=='Pressable')option=host(option);
  await u.act(async()=>option.props.onPress());
  const grid=u.node('resource-grid'),items=grid.findAll(n=>n.type==='Pressable'&&n.props.testID?.startsWith('resource-'));
  assert.ok(items.length>1&&items.every(n=>n.props.testID.startsWith('resource-panorama.')));
  assert.equal(grid.type,'FlatList');assert.equal(flatten(grid.props.style).flex,1);
  await u.press('resource-panorama.cylindrical');assert.equal(u.id('resource-grid').length,0);
  assert.equal(u.node('library-detail-content').type,'ScrollView');
  assert.equal(await u.back(),true);assert.equal(u.node('resource-grid'),grid,'filtered list resumes on detail Back');
  assert.equal(await u.back(),true);proveShelfLayout(u,viewport.height);
  assert.equal(await u.back(),true);assert.equal(u.id('library-modal').length,0);
  assert.equal(u.node('inspiration-grid'),inspiration,'return to the same entry');
  if(entry==='home-book'){
    assert.ok(u.node('home-inspiration-sheet').props.accessibilityViewIsModal);
    assert.equal(await u.back(),true);assert.equal(u.id('home-inspiration-sheet').length,0);assert.ok(u.node('home-scroll'));
  }else assert.equal(u.node('tab-inspiration').props.accessibilityState.selected,true);
  assert.deepEqual(calls,['packs','sfw']);
});
