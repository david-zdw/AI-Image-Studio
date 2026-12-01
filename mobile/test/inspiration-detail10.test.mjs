import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {makeRN,loadSource} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;
const photo='https://assets.upma.cn/website-assets/image-prompts/fixture.webp';
const prompt='离线测试纸灯的完整提示词';
const upma='<script>self.__next_f.push('+JSON.stringify([1,JSON.stringify({cases:[{id:'paper',title:'纸灯样本',category:'摄影',image:photo,prompt}]})])+')</script>';
const flat=s=>Array.isArray(s)?Object.assign({},...s.map(flat)):s||{};

async function mount(t,{discovery=true,drawer=false,width=393,height=800,fontScale=1}={}){
  const {rn}=makeRN({});rn.useWindowDimensions=()=>({width,height,fontScale});rn.RefreshControl='RefreshControl';
  const calls=[],published=[],opened=[],pack='gallery:fixture';
  let saved=[];
  rn.NativeModules.StudioResources={
    async readInspirationSources(){return '["storyboard","upma"]';},
    async readInspirationFavorites(){return JSON.stringify(saved);},
    async writeInspirationFavorites(json){saved=JSON.parse(json);return 'true';},
    async readCachedInspirationCatalog(){return '{}';},
    async readCatalog(){return JSON.stringify({body:upma,cached:true});},
    async thumbnail(key,path){calls.push(['thumb',key,path]);return {uri:'file:///cache/thumb.jpg'};},
    async cachedInspirationThumbnail(path){calls.push(['cachedThumb',path]);return {uri:'file:///cache/thumb.jpg'};},
    async previewLarge(key,path){calls.push(['large',key,path]);return {uri:'file:///cache/large.jpg'};},
    async listPacks(){return [{id:'fixture',key:pack,kind:'gallery',label:'离线测试图库',count:2}];},
    async getSfw(){return true;},
    async openPack(){return [
      {id:'front',title:'样本',group:'fixture-group',code:'fixture',angle:'正面',thumb:'front-thumb.jpg',full:'front-full.jpg'},
      {id:'side',title:'样本',group:'fixture-group',code:'fixture',angle:'侧面',thumb:'side-thumb.jpg',full:'side-full.jpg'},
    ];},
    async addReference(key,path){calls.push(['reference',key,path]);return {file:'fixture',uri:'file:///private/ref.jpg'};},
  };
  const [{default:Page},{default:Library},{Ink},{GoSheetHost}]=loadSource(rn,['library/InspirationPage.js','library/LibraryPanel.js','ui/kit.js','ui/GoSheet.js']);
  const onPrompt=(...args)=>{published.push(args);return false;};
  const onReference=(...args)=>{published.push(args);return false;};
  let root;
  await act(async()=>{root=renderer.create(h(Ink,{settings:{reduceMotion:true}},discovery?h(GoSheetHost,{reducedMotion:true},h(Page,{onPrompt,onOpenLibrary:tab=>opened.push(tab),presentation:drawer?'drawer':undefined})):h(Library,{visible:true,initialTab:'references',onPrompt,onReference})));});
  t.after(()=>act(async()=>root.unmount()));
  const hosts=fn=>root.root.findAll(n=>typeof n.type==='string'&&fn(n));
  const nodes=id=>hosts(n=>n.props.testID===id),node=id=>{const found=nodes(id);assert.equal(found.length,1,id);return found[0];};
  const press=id=>act(async()=>node(id).props.onPress());
  const back=()=>act(async()=>hosts(n=>n.type==='Modal').at(-1).props.onRequestClose());
  const cards=prefix=>hosts(n=>n.type==='Pressable'&&n.props.testID?.startsWith(prefix));
  return {hosts,nodes,node,press,back,cards,calls,published,opened};
}

async function pinch(u){
  const frame=u.node('zoom-photo-frame');
  const image=frame.findByType('Image');
  const gesture=(x,y)=>({nativeEvent:{touches:[{identifier:1,pageX:x,pageY:125,locationX:x,locationY:125},{identifier:2,pageX:y,pageY:125,locationX:y,locationY:125}]}});
  await act(async()=>{frame.props.onLayout({nativeEvent:{layout:{width:300,height:250}}});image.props.onLoad({nativeEvent:{source:{width:1200,height:900}}});});
  await act(async()=>{const touch=u.node('zoom-photo-touch');touch.props.onResponderGrant(gesture(100,200));touch.props.onResponderMove(gesture(50,250));});
  assert.equal(u.node('zoom-photo-touch').props.accessibilityValue.text,'200%');
}

test('发现真图在提示词之前；仅点图才读取大图，缩放和关闭不改详情或列表',async t=>{
  const u=await mount(t),list=u.node('inspiration-grid');
  const card=u.cards('inspiration-case-').find(n=>n.props.accessibilityLabel.startsWith('纸灯样本'));
  assert.ok(card);
  await u.press(card.props.testID);
  const detail=u.node('inspiration-detail');
  const order=detail.findAll(n=>typeof n.type==='string'&&['inspiration-detail-photos','inspiration-detail-prompt'].includes(n.props.testID));
  assert.deepEqual(order.map(n=>n.props.testID),['inspiration-detail-photos','inspiration-detail-prompt']);
  assert.equal(flat(detail.props.style).height,720);assert.equal(u.calls.filter(c=>c[0]==='large').length,0);
  await u.press('inspiration-detail-photos-0');assert.deepEqual(u.calls.filter(c=>c[0]==='large'),[['large','',photo]]);await pinch(u);
  await u.back();assert.equal(u.nodes('inspiration-photo-viewer').length,0);assert.equal(u.node('inspiration-detail'),detail);
  await u.press('inspiration-detail-favorite');assert.equal(u.node('inspiration-detail-favorite').props.accessibilityState.checked,true);
  await u.press('inspiration-detail-cancel');assert.equal(u.node('inspiration-grid'),list);assert.deepEqual(u.published,[]);
  await u.press(card.props.testID);await u.press('inspiration-detail-apply');assert.deepEqual(u.published,[[prompt]]);
});

test('首页抽屉的收藏案例也可看大图；短屏和大字使用完整可用高度',async t=>{
  const u=await mount(t,{height:420,fontScale:1.6,drawer:true});
  const cardID=u.cards('inspiration-case-').find(n=>n.props.accessibilityLabel.startsWith('纸灯样本')).props.testID;
  await u.press(cardID);await u.press('inspiration-detail-favorite');await u.press('inspiration-detail-cancel');
  await u.press('inspiration-favorites');
  await u.press(cardID);
  assert.equal(flat(u.node('inspiration-detail').props.style).height,420);
  assert.equal(u.node('inspiration-detail-apply').props.disabled,false);
  await u.press('inspiration-detail-photos-0');await u.press('inspiration-photo-viewer-close');
  assert.equal(u.node('inspiration-detail-favorite').props.accessibilityState.checked,true);
  await u.press('inspiration-detail-cancel');assert.deepEqual(u.published,[]);
});

test('首页抽屉不重复标题，搜索、库设置和收藏同排，全部入口保留',async t=>{
  const u=await mount(t,{drawer:true}),toolbar=u.node('inspiration-drawer-toolbar');
  assert.equal(flat(toolbar.props.style).flexDirection,'row');
  assert.equal(u.hosts(n=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.children.join('')==='灵感发现').length,0);
  for(const id of ['inspiration-search','inspiration-recommendations','inspiration-favorites'])assert.equal(toolbar.findAll(n=>typeof n.type==='string'&&n.props.testID===id).length,1);
  assert.equal(u.node('inspiration-search').props.placeholder,'搜索灵感');
  await act(async()=>u.node('inspiration-search').props.onChangeText('纸灯'));
  assert.equal(u.node('inspiration-search').props.value,'纸灯');
  await u.press('inspiration-search-clear');
  await u.press('inspiration-recommendations');assert.ok(u.node('inspiration-recommendation-sheet'));
  await u.press('sheet-close');
  await u.press('inspiration-favorites');
  assert.equal(u.node('inspiration-favorites').props.accessibilityState.selected,true);
  assert.equal(u.node('inspiration-search').props.placeholder,'搜索收藏');
  assert.ok(u.hosts(n=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.children.join('')==='已收藏案例').length);
  await u.press('inspiration-favorites');
  await u.press('inspiration-open-prompts');await u.press('inspiration-open-references');
  assert.deepEqual(u.opened,['prompts','references']);
});

test('窄屏和大字抽屉让搜索独占一行；完整发现页保留原页头',async t=>{
  for(const dimensions of [{width:320},{fontScale:1.6}]){
    const u=await mount(t,{...dimensions,drawer:true});
    assert.notEqual(flat(u.node('inspiration-drawer-toolbar').props.style).flexDirection,'row');
    assert.ok(u.node('inspiration-search'));assert.ok(u.node('inspiration-recommendations'));assert.ok(u.node('inspiration-favorites'));
  }
  const full=await mount(t);
  assert.equal(full.nodes('inspiration-drawer-toolbar').length,0);
  assert.equal(full.hosts(n=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.children.join('')==='灵感发现').length,1);
  assert.equal(full.node('inspiration-search').props.placeholder,'搜索画面、风格或提示词');
});

test('无图条目直接显示真实提示词，不构造图库或读取图片',async t=>{
  const u=await mount(t);
  await u.press(u.cards('inspiration-case-storyboard:')[0].props.testID);
  const detail=u.node('inspiration-detail');assert.ok(u.node('inspiration-detail-prompt'));
  assert.equal(u.nodes('inspiration-detail-photos').length,0);
  assert.equal(detail.findAll(n=>n.type==='Text'&&n.children.join('').includes('原创示意')).length,0);
  assert.equal(u.calls.filter(c=>c[0]==='large').length,0);
});

test('资源库任一角度可打开原图；返回保持选择及列表；只有显式添加才导入',async t=>{
  const u=await mount(t,{discovery:false});await u.press('pack-fixture');await u.press('browse-installed');
  const list=u.node('library-list-state'),card=u.cards('resource-').find(n=>n.props.accessibilityLabel==='样本');assert.ok(card);
  await u.press(card.props.testID);const detail=u.node('library-detail-content');
  assert.equal(u.nodes('library-detail-photos-0').length,1);assert.equal(u.nodes('library-detail-photos-1').length,1);
  await u.press('library-detail-photos-1');assert.deepEqual(u.calls.filter(c=>c[0]==='large'),[['large','gallery:fixture','side-full.jpg']]);await pinch(u);
  await u.back();assert.equal(u.node('library-detail-content'),detail);assert.equal(u.node('resource-angle-0').props.accessibilityState.selected,true);
  await u.back();assert.equal(u.node('library-list-state'),list);assert.deepEqual(u.published,[]);
  await u.press(card.props.testID);await u.press('resource-angle-1');await u.press('library-use-reference');
  assert.deepEqual(u.calls.filter(c=>c[0]==='reference'),[['reference','gallery:fixture','side-full.jpg']]);assert.equal(u.published.length,1);
});
