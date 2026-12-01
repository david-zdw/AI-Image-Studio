import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,studio} from './support/studioMounted.mjs';

const {act}=renderer,h=React.createElement;
const tap={nativeEvent:{pageX:140,locationX:20,touches:[{}]}};
const actionName='scrollToTop';
const bridge=()=>{
  let saved='[]';
  return {
    async readInspirationFavorites(){return saved;},
    async writeInspirationFavorites(value){saved=value;return 'true';},
    async readInspirationSources(){return '["storyboard","comfy"]';},
    async getSfw(){return true;},async listPacks(){return '[]';},
  };
};

async function mount(t,reduceMotion){
  const {rn}=makeRN({});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  rn.NativeModules.StudioResources=bridge();
  rn.RefreshControl='RefreshControl';
  const instances=[];
  const FlatList=rn.FlatList;
  rn.FlatList=React.forwardRef((props,ref)=>{
    const list=React.useRef(null);
    if(!list.current){
      const handle={offset:800,scrollCalls:[],scrollToOffset(args){this.scrollCalls.push(args);this.offset=args.offset;}};
      list.current=handle;
    }
    React.useImperativeHandle(ref,()=>list.current,[]);
    React.useLayoutEffect(()=>{instances.push(list.current);},[]);
    return h(FlatList,props);
  });
  const [{default:Page},{default:Bar},{Ink},{GoSheetHost}]=loadSource(rn,
    ['library/InspirationPage.js','ui/TabBar.js','ui/kit.js','ui/GoSheet.js']);
  const target={current:null};
  function App(){
    const [page,setPage]=React.useState('inspiration');
    const getInspirationTop=React.useCallback(()=>page==='inspiration'?target.current:null,[page]);
    return h(Ink,{settings:{reduceMotion}},h(GoSheetHost,{reducedMotion:true},
      h(Page,{active:page==='inspiration',scrollToTopRef:target}),
      h(Bar,{active:page,onSelect:setPage,getInspirationTop})));
  }
  let root;
  await act(async()=>{root=renderer.create(h(App));});
  t.after(()=>act(async()=>root.unmount()));
  const all=fn=>root.root.findAll(n=>typeof n.type==='string'&&fn(n));
  function node(id){const matches=all(n=>n.props.testID===id);assert.equal(matches.length,1,id);return matches[0];}
  const press=(id,event)=>act(async()=>node(id).props.onPress(event));
  const touch=()=>act(async()=>{
    node('tab-track-row').props.onStartShouldSetPanResponderCapture(tap);
    node('tab-inspiration').props.onPress(tap);
  });
  return {node,press,touch,instances,query:text=>act(async()=>node('inspiration-search').props.onChangeText(text)),
    cards:()=>all(n=>n.type==='Pressable'&&n.props.testID?.startsWith('inspiration-case-')).map(n=>n.props.testID),
    a11y:()=>act(async()=>node('tab-inspiration').props.onAccessibilityAction({nativeEvent:{actionName}})),
    back:()=>press('go-sheet-backdrop')};
}

function clock(t){
  // Only the clock is mocked; animation and React state still use the host harness.
  let now=1000;
  t.mock.method(Date,'now',()=>now);
  return ms=>{now+=ms;};
}

test('active Inspiration: a pair at 300 ms scrolls the same filtered list in place',async t=>{
  const advance=clock(t),u=await mount(t,false),list=u.instances[0];
  assert.equal(u.node('inspiration-grid').props.showsVerticalScrollIndicator,false);
  await u.press('inspiration-filters');await u.press('inspiration-source-storyboard');await u.query('镜头');
  const order=u.cards();assert.ok(order.length>0);
  await u.touch();assert.equal(list.offset,800);assert.deepEqual(list.scrollCalls,[]);
  advance(300);await u.touch();
  assert.equal(u.instances.length,1);assert.equal(u.instances[0],list);assert.equal(list.offset,0);
  assert.deepEqual(list.scrollCalls,[{offset:0,animated:true}]);
  assert.deepEqual(u.cards(),order);assert.equal(u.node('inspiration-search').props.value,'镜头');
  assert.equal(u.node('inspiration-source-storyboard').props.accessibilityState.selected,true);
  assert.equal(u.node('inspiration-filters').props.accessibilityState.expanded,true);
  list.offset=680;advance(10);await u.touch();advance(301);await u.touch();
  assert.equal(list.scrollCalls.length,1);assert.equal(list.offset,680);
});

test('favorites and reduced motion: explicit accessibility action scrolls only the current list',async t=>{
  const u=await mount(t,true),discovery=u.instances[0];
  const card=u.cards()[0];assert.ok(card);
  await u.press(card);await u.press('inspiration-detail-favorite');await u.back();await u.press('inspiration-favorites');
  const favorites=u.instances[1],order=u.cards();assert.deepEqual(order,[card]);
  assert.deepEqual(u.node('tab-inspiration').props.accessibilityActions,[{name:actionName,label:'返回灵感列表顶部'}]);
  await u.press('tab-inspiration');await u.press('tab-inspiration'); // non-pointer activation is not a double tap
  assert.deepEqual(favorites.scrollCalls,[]);
  await u.a11y();
  assert.deepEqual(discovery.scrollCalls,[]);assert.deepEqual(favorites.scrollCalls,[{offset:0,animated:false}]);
  assert.equal(u.instances.length,2);assert.deepEqual(u.cards(),order);
  assert.equal(u.node('inspiration-favorites').props.accessibilityState.selected,true);
});

test('drag, other tabs, and a modal interrupt a pending pair',async t=>{
  const advance=clock(t),u=await mount(t,true),list=u.instances[0];
  await u.touch();advance(10);
  await act(async()=>{
    const row=u.node('tab-track-row').props;
    row.onStartShouldSetPanResponderCapture(tap);
    assert.equal(row.onMoveShouldSetPanResponderCapture(tap,{dx:24,dy:0,numberActiveTouches:1}),true);
    row.onPanResponderGrant();row.onPanResponderRelease();
    u.node('tab-inspiration').props.onPress(tap); // stale physical press from the drag
  });
  await u.touch();assert.deepEqual(list.scrollCalls,[]);
  await u.press('inspiration-recommendations');
  // Force delivery through the old tab handler, even though the native Modal blocks touches.
  await u.a11y();await u.touch();await u.touch();assert.deepEqual(list.scrollCalls,[]);
  await u.back();await u.touch();assert.deepEqual(list.scrollCalls,[]);
  await u.press('tab-home',tap);await u.press('tab-home',tap);
  assert.equal(u.node('tab-inspiration').props.accessibilityActions,undefined);
  await u.touch();await u.touch();assert.deepEqual(list.scrollCalls,[]);
  await u.touch();assert.deepEqual(list.scrollCalls,[{offset:0,animated:false}]);
});

test('library search results and both filter lists hide the native indicator',async t=>{
  const {rn}=makeRN({});
  const [{ResultList,OptionList},{Ink}]=loadSource(rn,['library/LibraryViews.js','ui/kit.js']);
  const dims=[{id:'scene',label:'场景',options:[['','全部'],['studio','工作室']]}];
  const options={dims,values:{},query:'工作',setQuery(){},pick(){},pickDim(){},reset(){}};
  let root;
  await act(async()=>{root=renderer.create(h(Ink,null,
    h(ResultList,{items:[],source:'comfy',limit:1}),h(OptionList,options),h(OptionList,{...options,dim:'scene'})));});
  t.after(()=>act(async()=>root.unmount()));
  const lists=root.root.findAll(n=>n.type==='FlatList'||n.type==='ScrollView');
  assert.equal(lists.length,3);
  assert.ok(lists.every(n=>n.props.showsVerticalScrollIndicator===false));
});

test('Studio: home side and discovery hide their indicators, dirty settings still guard navigation',async t=>{
  const u=await studio(t,{resources:bridge()});
  const homeScroll=u.node('home-scroll');
  assert.notEqual(homeScroll.props.showsVerticalScrollIndicator,false);
  assert.equal(u.node('home-heading').props.accessibilityActions,undefined);
  await u.press('home-inspiration');
  assert.ok(u.node('home-inspiration-sheet').props.accessibilityViewIsModal);
  assert.equal(u.id('home-scroll').length,0,'the offscreen writer is excluded from accessibility');
  assert.equal(u.node('inspiration-grid').props.showsVerticalScrollIndicator,false);
  assert.equal(u.id('tab-inspiration').length,0,'the modal hides the entire underlying dock');
  assert.equal(await u.back(),true);
  assert.equal(u.node('home-scroll'),homeScroll);
  assert.equal(u.id('inspiration-grid').length,0,'the retained Home side cannot expose a second list');
  await u.press('tab-inspiration');
  assert.equal(u.node('inspiration-grid').props.showsVerticalScrollIndicator,false);
  assert.equal(u.node('tab-inspiration').props.accessibilityActions[0].name,actionName);
  await u.press('tab-settings');await u.press('settings-profile-section');await u.change('settings-base-url','https://discard.invalid');
  const select=u.node('tab-inspiration').props.onPress;
  await u.act(async()=>{select(tap);select(tap);});
  assert.equal(u.all(n=>n.props.testID==='tab-settings',{includeHidden:true})[0].props.accessibilityState.selected,true);
  assert.equal(u.id('tab-inspiration').length,0);
  assert.equal(u.alerts.length,1);await u.clickAlert('继续编辑');
  assert.equal(u.node('settings-base-url').props.value,'https://discard.invalid');
});
