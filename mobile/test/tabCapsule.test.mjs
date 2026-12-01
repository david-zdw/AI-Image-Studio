import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;
const flatten=s=>Object.assign({},...[s].flat(Infinity).filter(Boolean));
const event=()=>({nativeEvent:{pageX:240,touches:[{}]}});
const gesture=(dx,dy=0,numberActiveTouches=1)=>({dx,dy,numberActiveTouches});
const ids=['home','results','inspiration','settings'];

async function mount(t,{active='results',reduced=false,approve=false,width=320,fontScale=1.75,deferred=false,dirtyGuard=false,nativeFrost=false,floating=false}={}){
  const {rn,alerts}=makeRN({});
  const requests=[],animations=[],samples=[],commits=[],keyboard=new Map();
  rn.useWindowDimensions=()=>({width,fontScale,height:640});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  rn.Keyboard.addListener=(name,fn)=>{keyboard.set(name,fn);return {remove:()=>keyboard.delete(name)};};
  if(nativeFrost){rn.requireNativeComponent=name=>name;rn.UIManager={getViewManagerConfig:()=>true};}
  rn.Animated.Value.prototype.stopAnimation=function(read){if(read){if(deferred)samples.push(read);else read(this.value);}};
  rn.Animated.Value.prototype.interpolate=function(config){return {config,source:this};};
  rn.Animated.spring=(value,config)=>({start:done=>{
    animations.push({value,from:value.value,...config});
    if(!deferred){value.setValue(config.toValue);done?.({finished:true});}
  },stop(){}});
  const [{default:Bar},{Ink},{useDestinations}]=loadSource(rn,['ui/TabBar.js','ui/kit.js','ui/useDestinations.js']);
  const Noop=()=>{};
  // This isolated dock test drives the navigation decision; the integrated
  // mounted suite separately mounts and presses the real themed dialog.
  const showDialog=opts=>new Promise(resolve=>alerts.push({...opts,decide:resolve}));
  const Scene=()=>{
    const [selected,setSelected]=React.useState(active);
    const routes=useDestinations(null,Noop,showDialog);
    React.useLayoutEffect(()=>{if(dirtyGuard){routes.jump(active);routes.onDirty(true,false);}},[]);
    return h(Ink,{settings:{reduceMotion:reduced}},h(Bar,{active:dirtyGuard?routes.page:selected,hasTask:true,floating,onSelect:key=>{
      requests.push(key);if(dirtyGuard) routes.select(key);else if(approve)setSelected(key);
    }}));
  };
  const app=()=>h(React.Profiler,{id:'dock',onRender:(_,phase)=>commits.push(phase)},h(Scene));
  let tree;
  await act(async()=>{tree=renderer.create(app());});
  t.after(()=>act(async()=>tree.unmount()));
  const host=id=>tree.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id)[0];
  const track=()=>host('tab-track'), thumb=()=>host('tab-thumb');
  const pan=()=>host('tab-track-row').props;
  const thumbStyle=()=>flatten(thumb().props.style);
  const posValue=()=>thumbStyle().transform[0].translateX;
  return {host,track,thumb,thumbStyle,pan,requests,animations,samples,alerts,commits,
    approved:()=>ids.find(key=>host(`tab-${key}`).props.accessibilityState.selected),
    pos:()=>typeof posValue()==='number'?posValue():posValue().value, positional:()=>animations.filter(a=>a.value===posValue()),
    sample:raw=>act(async()=>{const next=samples.shift();assert.ok(next);next(raw);}),
    key:name=>act(async()=>keyboard.get(name)?.()),
    layout:width=>act(async()=>pan().onLayout({nativeEvent:{layout:{width}}})),
    resize:(w,scale=fontScale)=>act(async()=>{width=w;fontScale=scale;tree.update(app());}),
    start:dx=>act(async()=>{const p=pan();assert.equal(p.onStartShouldSetPanResponderCapture(event()),false);assert.equal(p.onMoveShouldSetPanResponderCapture(event(),gesture(dx,1)),true);p.onPanResponderGrant(event());}),
    move:(dx,touches=1)=>act(async()=>pan().onPanResponderMove(event(),gesture(dx,1,touches))),
    end:(vx=0)=>act(async()=>pan().onPanResponderRelease(event(),{vx})),
    press:(key,e)=>act(async()=>host('tab-'+key).props.onPress(e)),
    alert:index=>act(async()=>alerts.at(-1).decide(index===1))};
}

test('dock uses one thin thumb and no thumb frost; geometry snaps on layout, rotation and keyboard return',async t=>{
  const v=await mount(t,{active:'settings',fontScale:1,nativeFrost:true});
  assert.equal(v.pos(),211.5);
  assert.equal(flatten(v.track().props.style).borderRadius-v.thumbStyle().borderRadius,3);
  assert.equal(v.thumb().props.pointerEvents,'none');
  assert.equal(v.thumb().props.accessibilityElementsHidden,true);
  assert.deepEqual(v.track().findAll(n=>n.type==='StudioAcrylicView').map(n=>n.props.variant),['dock']);
  assert.equal(v.thumbStyle().backgroundColor,'#ffffff');
  assert.equal(flatten(v.host('tab-frame').props.style).position,undefined);
  for(const id of ids){
    const node=v.host('tab-'+id);
    assert.equal(node.props.accessibilityRole,'tab');
    assert.equal(node.props.accessibilityState.selected,id==='settings');
    assert.equal(flatten(node.findByType('Text').props.style).fontWeight,id==='settings'?'600':'500');
  }
  assert.ok(v.host('tab-task-marker'));
  await v.layout(284);assert.equal(v.thumbStyle().width,71);assert.equal(v.pos(),213);
  await v.resize(640,1.5);assert.equal(v.pos(),438);
  await v.key('keyboardDidShow');assert.equal(v.track(),undefined);
  await v.key('keyboardDidHide');assert.equal(v.pos(),438);
});

test('floating dock passes touches through outer margins and reserves its painted height',async t=>{
  const v=await mount(t,{floating:true,width:393,fontScale:1});
  const {dockClearance,dockRowWidth}=loadSource(makeRN({}).rn,'ui/tabPhysics.js');
  const frame=v.host('tab-frame'), style=flatten(frame.props.style);
  assert.equal(frame.props.pointerEvents,'box-none');assert.equal(frame.children[0].props.pointerEvents,'box-none');
  assert.deepEqual([style.position,style.left,style.right,style.bottom],['absolute',0,0,0]);
  for(const [width,scale] of [[393,1],[320,1.75],[200,3],[850,2]]){
    await v.resize(width,scale);await v.layout(dockRowWidth(width));
    const inset=flatten(v.host('tab-frame').children[0].props.style);
    const painted=flatten(v.track().props.style).borderRadius*2;
    assert.equal(dockClearance(width,scale),painted+inset.paddingTop+inset.paddingBottom);
  }
  await v.press('inspiration');assert.deepEqual(v.requests,['inspiration']);
});

test('track rejects vertical drag, retains first delta and cancels instantly in reduced motion',async t=>{
  const v=await mount(t,{active:'inspiration',reduced:true});const p=v.pan();
  assert.equal(p.onStartShouldSetPanResponderCapture(event()),false);
  for(const [x,y] of [[3,0],[8,8],[4,15],[25,4]])assert.equal(p.onMoveShouldSetPanResponderCapture(event(),gesture(x,y)),false);
  await v.start(-12);assert.equal(v.pos(),129);
  await v.move(-44);assert.equal(v.pos(),85);
  await act(async()=>p.onPanResponderTerminate(event()));
  assert.equal(v.pos(),141);assert.deepEqual(v.requests,[]);assert.deepEqual(v.animations,[]);
  await v.start(14);await v.move(300);assert.equal(v.pos(),211.5);
  await v.move(300,2);await v.end();assert.equal(v.pos(),141);assert.deepEqual(v.requests,[]);
});

test('dirty settings rejects drag until discard, without optimistic selection or duplicate requests',async t=>{
  const v=await mount(t,{active:'settings',dirtyGuard:true});
  await v.start(-15);await v.move(-142);assert.equal(v.pos(),54.5);
  await v.end();assert.deepEqual(v.requests,['results']);assert.equal(v.pos(),211.5);
  assert.equal(v.approved(),'settings');assert.equal(v.alerts.length,1);
  assert.deepEqual([v.positional().at(-1).from,v.positional().at(-1).toValue],[54.5,211.5]);
  await v.press('results',event());await v.press('results');assert.deepEqual(v.requests,['results']);
  await v.alert(0);assert.equal(v.approved(),'settings');
  await act(async()=>v.pan().onStartShouldSetPanResponderCapture(event()));
  await v.press('results',event());assert.deepEqual(v.requests,['results','results']);assert.equal(v.alerts.length,2);
  await v.alert(1);assert.equal(v.approved(),'results');assert.equal(v.pos(),70.5);
});

test('120 drag updates keep one native value and only rerender at a segment crossing',async t=>{
  const v=await mount(t,{active:'results',floating:true});
  await v.start(12);const commits=v.commits.length;
  for(let i=1;i<=120;i++){await v.move(i/2);assert.equal(v.pos(),82.5+i/2);}
  assert.equal(v.commits.length-commits,1);
  await v.end();
});

test('approved swipe uses the reference spring and selects the nearest slot, ignoring fling velocity',async t=>{
  const v=await mount(t,{active:'settings',approve:true});
  await v.start(-15);await v.move(-80);assert.equal(v.pos(),116.5);
  await v.end(-1000);assert.deepEqual(v.requests,['inspiration']);assert.equal(v.pos(),141);
  const [a]=v.positional();assert.equal(a.from,116.5);assert.equal(a.toValue,141);
  assert.equal(a.useNativeDriver,true);assert.equal(a.isInteraction,false);assert.equal(a.overshootClamping,false);
  assert.ok(Math.abs(a.damping/(2*Math.sqrt(a.stiffness*a.mass))-.85)<1e-12);
  assert.equal(v.approved(),'inspiration');
});

test('fast reselection and drag buffer the presentation sample and ignore stale callbacks',async t=>{
  const v=await mount(t,{active:'home',approve:true,deferred:true});
  await v.press('settings');assert.equal(v.positional().at(-1).toValue,211.5);
  await v.press('results');await v.press('inspiration');assert.equal(v.samples.length,2);
  await v.sample(80);assert.equal(v.positional().length,1);
  await v.sample(120);assert.equal(v.positional().at(-1).from,120);assert.equal(v.positional().at(-1).toValue,141);
  await v.start(-14);await v.move(-45);await v.end();
  assert.deepEqual(v.requests,['settings','results','inspiration']);
  await v.sample(128);assert.deepEqual(v.requests,['settings','results','inspiration','results']);
  assert.equal(v.positional().at(-1).from,69);assert.equal(v.positional().at(-1).toValue,70.5);
  await v.press('settings');assert.equal(v.samples.length,1);
  await v.resize(640);assert.equal(v.pos(),438);
  await v.sample(77);assert.equal(v.pos(),438);
});

test('nearest-slot boundaries and 48dp dock targets at representative widths',()=>{
  const {dockMetrics,dockRowWidth,nearestSegment,limitTravel}=loadSource(makeRN({}).rn,'ui/tabPhysics.js');
  for(const [width,scale] of [[200,3],[240,2],[320,1.9],[392,1.6],[1024,2]]){
    const m=dockMetrics(dockRowWidth(width),scale);
    assert.ok(m.step>=48);assert.ok(m.preferredHeight>=48);assert.ok(m.fontSize*2<=m.step-8);
    assert.ok(m.glyph+m.gap+m.lineHeight+2*m.paddingV<=m.preferredHeight);
  }
  assert.deepEqual([-100,0,35.24,35.25,140,176.25,500].map(x=>nearestSegment(x,70.5,4)),[0,0,0,1,2,3,3]);
  assert.deepEqual([-20,20,300].map(x=>limitTravel(x,211.5)),[0,20,211.5]);
});
