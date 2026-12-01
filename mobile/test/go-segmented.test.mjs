import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;
const flat=s=>Object.assign({},...[s].flat(Infinity).filter(Boolean));
const touch=(n=1)=>({nativeEvent:{pageX:22,locationX:17,locationY:19,touches:Array.from({length:n},()=>({}))}});
const g=(dx,dy=0,n=1)=>({dx,dy,numberActiveTouches:n});
const segments=[{value:'a',label:'跟随系统',testID:'a',accent:'#456789'},{value:'b',label:'浅色',testID:'b'}, {value:'c',label:'深色',testID:'c'}];

async function mount(t,{dock=false,approve=false,deferred=false,...initial}={}){
  const requests=[],animations=[],samples=[],ticks=[],reselects=[],key=new Map();
  const {rn}=makeRN({selectionClick:()=>ticks.push(1)});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  rn.Keyboard.addListener=(name,handler)=>{key.set(name,handler);return {remove:()=>key.delete(name)};};
  rn.Animated.Value.prototype.stopAnimation=function(fn){if(fn){if(deferred)samples.push(fn);else fn(this.value);}};
  rn.Animated.Value.prototype.interpolate=function(config){return {config,source:this};};
  for(const type of ['timing','spring'])rn.Animated[type]=(value,config)=>({start:done=>{
    animations.push({type,value,from:value.value,...config});
    if(!deferred){value.setValue(config.toValue);done?.({finished:true});}
  },stop(){}});
  const [{default:GoSegmented},{default:TabBar},{Ink}]=loadSource(rn,['ui/GoSegmented.js','ui/TabBar.js','ui/kit.js']);
  let props={enabled:true,fluid:true,reduceMotion:false,...initial};
  const Scene=({options})=>{
    const [selected,setSelected]=React.useState(dock?'settings':'a');
    const request=value=>{requests.push(value);if(approve)setSelected(value);};
    return h(Ink,{settings:{reduceMotion:options.reduceMotion}},dock
      ?h(TabBar,{active:selected,onSelect:request,floating:true,hasTask:true})
      :h(GoSegmented,{segments,selected,onChanged:options.enabled?request:null,onReselect:v=>reselects.push(v),
        testID:'seg',fluid:options.fluid,expand:options.expand}));
  };
  let tree;
  await act(async()=>{tree=renderer.create(h(Scene,{options:props}));});
  t.after(()=>act(async()=>tree.unmount()));
  const host=id=>tree.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id)[0];
  const pan=()=>host(dock?'tab-track-row':'seg-row').props;
  const thumb=()=>host(dock?'tab-thumb':'seg-thumb');
  const raw=()=>flat(thumb().props.style).transform[0].translateX;
  return {requests,animations,samples,ticks,reselects,tree,host,pan,thumb,raw,
    pos:()=>typeof raw()==='number'?raw():raw().value,
    layout:(width=300)=>act(async()=>pan().onLayout({nativeEvent:{layout:{width}}})),
    change:delta=>act(async()=>{props={...props,...delta};tree.update(h(Scene,{options:props}));}),
    keyboard:name=>act(async()=>key.get(name)()),
    tap:(id,event)=>act(async()=>host(id).props.onPress(event)),
    start:dx=>act(async()=>{const p=pan();assert.equal(p.onStartShouldSetPanResponderCapture(touch()),false);
      assert.equal(p.onMoveShouldSetPanResponderCapture(touch(),g(dx,1)),true);p.onPanResponderGrant(touch());}),
    move:(dx,n=1)=>act(async()=>pan().onPanResponderMove(touch(n),g(dx,0,n))),
    end:()=>act(async()=>pan().onPanResponderRelease(touch(),{vx:900})),
  };
}

test('measured centered geometry, single-line labels, radio semantics and tap reselect',async t=>{
  const v=await mount(t,{approve:true,expand:false});
  assert.equal(flat(v.thumb().props.style).width,`${100/3}%`);
  assert.equal(v.host('seg').props.accessibilityRole,'radiogroup');
  assert.equal(flat(v.host('seg').props.style).padding,3);
  assert.equal(flat(v.host('seg-row').props.style).height,42);
  assert.equal(v.host('a').props.accessibilityLabel,'跟随系统');
  assert.equal(v.host('a').props.accessibilityRole,'radio');
  assert.equal(v.host('a').findByType('Text').props.numberOfLines,1);
  await v.layout();
  assert.equal(flat(v.thumb().props.style).width,100);
  await v.tap('a'); await v.tap('b'); await v.tap('b');
  assert.deepEqual(v.requests,['b']);assert.deepEqual(v.reselects,['a','b']);assert.equal(v.ticks.length,1);
  assert.equal(v.host('a').props.accessibilityState.checked,false);
  assert.equal(v.host('b').props.accessibilityState.checked,true);assert.equal(v.pos(),100);
});

test('drag follows from first delta, ticks each crossed slot and never commits rejected requests',async t=>{
  const v=await mount(t);await v.layout();
  await v.start(12);assert.equal(v.pos(),12);
  await v.move(140);assert.equal(v.pos(),152);assert.equal(v.ticks.length,2);
  assert.equal(v.host('a').props.accessibilityState.checked,true,'preview must not change the committed accessibility state');
  assert.equal(flat(v.host('c').findByType('Text').props.style).fontWeight,'600');
  await v.move(125);assert.equal(v.ticks.length,3);
  await v.end();assert.equal(v.ticks.length,3);assert.equal(v.pos(),0);assert.deepEqual(v.requests,['b']);
  assert.equal(v.animations.at(-1).from,137);assert.equal(v.animations.at(-1).useNativeDriver,true);
  await v.tap('b',touch());assert.deepEqual(v.requests,['b'],'a drag must not also fire the touch press');
  await v.tap('b');assert.deepEqual(v.requests,['b','b'],'an explicit accessibility press remains available');
});

test('vertical intent locks, diagonal ambiguity, cancel, multitouch and reduced motion',async t=>{
  const v=await mount(t,{reduceMotion:true});await v.layout();const p=v.pan();
  assert.equal(p.onStartShouldSetPanResponderCapture(touch()),false);
  assert.equal(p.onMoveShouldSetPanResponderCapture(touch(),g(7,7)),false);
  assert.equal(p.onMoveShouldSetPanResponderCapture(touch(),g(4,15)),false);
  assert.equal(p.onMoveShouldSetPanResponderCapture(touch(),g(75,5)),false);
  await v.tap('b',touch());assert.deepEqual(v.requests,[]);
  await v.start(11);await v.move(100);assert.equal(v.pos(),111);
  await v.move(100,2);await v.end();assert.equal(v.pos(),0);assert.deepEqual(v.requests,[]);
  await v.start(12);await v.move(36);await v.end();assert.equal(v.pos(),0);assert.deepEqual(v.requests,[]);
  await v.start(12);await v.move(41);await v.end();assert.equal(v.pos(),0);assert.deepEqual(v.requests,['b']);
  assert.equal(v.ticks.length,1);assert.deepEqual(v.animations,[]);
});

test('standard settle uses 240ms, disabled control and same-slot drag are inert',async t=>{
  const v=await mount(t,{fluid:false});await v.layout();
  await v.start(10);await v.move(30);await v.end();
  assert.deepEqual(v.reselects,[]);assert.deepEqual(v.requests,[]);assert.equal(v.pos(),0);
  assert.deepEqual(v.animations.map(a=>[a.type,a.duration,a.from,a.toValue]),[['timing',240,40,0]]);
  await v.change({enabled:false});
  assert.equal(v.host('b').props.accessibilityState.disabled,true);
  await v.tap('b');assert.deepEqual(v.requests,[]);assert.deepEqual(v.ticks,[]);
  assert.equal(v.pan().onMoveShouldSetPanResponderCapture(touch(),g(100)),false);
});

test('new touch interrupts a still-moving thumb without jumps or stale callbacks',async t=>{
  const v=await mount(t,{approve:true,deferred:true});await v.layout();
  await v.tap('c');assert.equal(v.animations.at(-1).toValue,200);
  await v.start(-12);await v.move(-36);await v.end();
  assert.deepEqual(v.requests,['c']);assert.equal(v.samples.length,1);
  await act(async()=>v.samples.shift()(105));
  assert.deepEqual(v.requests,['c','b']);assert.equal(v.animations.at(-1).from,57);
  assert.equal(v.animations.at(-1).toValue,100);
  await v.start(13);assert.equal(v.samples.length,1);
  await v.layout(240);
  await act(async()=>v.samples.shift()(63));assert.equal(v.pos(),80);
});

test('touch glow uses the local origin and native timings, with a static reduced-motion path',async t=>{
  const v=await mount(t);await v.layout();
  const image=()=>v.host('a').findAll(n=>n.type==='Image'&&n.props.source==='asset:go-glow.png')[0];
  await act(async()=>v.host('a').props.onPressIn(touch()));
  const s=image().parent.props.style;
  assert.equal(s.left+s.width/2,17);assert.equal(s.top+s.height/2,19);
  assert.equal(image().parent.parent.props.accessibilityElementsHidden,true);
  const [fadeIn,spread,press]=v.animations;
  assert.deepEqual([fadeIn,spread,press].map(a=>[a.type,a.toValue]),[['timing',1],['timing',1],['spring',.97]]);
  assert.ok(fadeIn.duration>0 && fadeIn.duration<spread.duration,'light appears before the spread settles');
  await act(async()=>v.host('a').props.onPressIn({nativeEvent:{locationX:74,locationY:22}}));
  assert.equal(image().parent.props.style.width,s.width,'moving the origin does not change stamp size');
  assert.equal(image().parent.props.style.left+s.width/2,74);
  assert.ok(v.animations.every(a=>a.useNativeDriver&&!a.isInteraction));
  await v.change({reduceMotion:true});
  assert.equal(image(),undefined);
  await act(async()=>v.host('a').props.onPressIn(touch()));assert.equal(v.animations.length,6);
});

test('nested Sheet activation gates stale taps, drag release and selection feedback',async t=>{
  const calls=[], ticks=[];
  const {rn}=makeRN({selectionClick:()=>ticks.push(1)});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  // Keep the measured lower route mounted through its exit animation.
  rn.Animated.parallel=()=>({start(){},stop(){}});
  for(const key of ['subtract','multiply'])rn.Animated[key]=()=>({interpolate:()=>0});
  const [{default:Segmented},{GoSheetHost,GoSheet},{Ink}]=loadSource(rn,['ui/GoSegmented.js','ui/GoSheet.js','ui/kit.js']);
  const primitives={Body:rn.Text,Label:rn.Text,Action:rn.Pressable,Frost:rn.View};
  const sheet=(id,visible,children)=>h(GoSheet,{key:id,testID:id,title:id,visible,primitives,ink:{reduced:false}},children);
  const scene=(visible,cover)=>h(Ink,{settings:{}},h(GoSheetHost,null,sheet('lower',visible,
    h(Segmented,{segments,selected:'a',testID:'nested',onChanged:v=>calls.push(v),onReselect:v=>calls.push(`again:${v}`)})),cover&&sheet('upper',true)));
  let tree;
  await act(async()=>{tree=renderer.create(scene(true,false));});
  t.after(()=>act(async()=>tree.unmount()));
  const host=id=>tree.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id)[0];
  const priorChange=host('b').props.onPress, priorReselect=host('a').props.onPress;
  await act(async()=>host('lower').props.onLayout({nativeEvent:{layout:{height:200}}}));
  await act(async()=>host('nested-row').props.onLayout({nativeEvent:{layout:{width:300}}}));
  const pan=host('nested-row').props;
  await act(async()=>{pan.onStartShouldSetPanResponderCapture(touch());
    assert.equal(pan.onMoveShouldSetPanResponderCapture(touch(),g(25)),true);pan.onPanResponderGrant(touch());});
  await act(async()=>tree.update(scene(true,true)));
  await act(async()=>{priorChange();priorReselect();pan.onPanResponderMove(touch(),g(130));pan.onPanResponderRelease();});
  assert.deepEqual(calls,[]);assert.deepEqual(ticks,[]);
  await act(async()=>tree.update(scene(true,false)));
  await act(async()=>{priorChange();priorReselect();});
  assert.deepEqual(calls,[]);assert.deepEqual(ticks,[]);
  await act(async()=>{host('b').props.onPress();host('a').props.onPress();});
  assert.deepEqual(calls,['b','again:a']);assert.equal(ticks.length,1);
  const latest=host('c').props.onPress;
  await act(async()=>tree.update(scene(false,false)));
  assert.ok(host('nested'),'exit snapshot remains mounted');
  await act(async()=>{latest();host('a').props.onPress();});
  assert.deepEqual(calls,['b','again:a']);assert.equal(ticks.length,1);
});

test('dock keeps four tabs, floating inset and keyboard restore without a selection flash',async t=>{
  const v=await mount(t,{dock:true});
  const track=()=>v.host('tab-track');
  assert.equal(track().props.accessibilityRole,'tablist');
  assert.deepEqual(['home','results','inspiration','settings'].map(value=>v.host(`tab-${value}`).props.accessibilityRole),Array(4).fill('tab'));
  assert.equal(v.host('tab-settings').props.accessibilityState.selected,true);
  assert.ok(v.host('tab-task-marker'));
  assert.equal(flat(v.host('tab-frame').props.style).position,'absolute');
  const first=v.pos();
  assert.equal(first,3*flat(v.thumb().props.style).width);
  assert.equal(flat(v.thumb().props.style).backgroundColor,'#ffffff');
  await v.layout(280);assert.equal(v.pos(),210);
  await v.keyboard('keyboardDidShow');assert.equal(track(),undefined);
  await v.keyboard('keyboardDidHide');assert.equal(v.pos(),210);
});
