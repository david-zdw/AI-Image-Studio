import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;
const flat=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
const touch=(x=34,y=18)=>({nativeEvent:{locationX:x,locationY:y}});
const metrics={nativeEvent:{layout:{width:160,height:48}}};

async function mount(t, settings={}) {
  const {rn}=makeRN({});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  const system=new Set();
  rn.AccessibilityInfo.addEventListener=(name,fn)=>{assert.equal(name,'reduceMotionChanged');system.add(fn);return {remove:()=>system.delete(fn)};};
  let pressed=false,business=0,tree;
  rn.Pressable=({children,...props})=>h('Pressable',props,typeof children==='function'?children({pressed}):children);
  rn.Animated.Value.prototype.interpolate=function(config){return config;};
  const calls=[],active=new Map(),set=rn.Animated.Value.prototype.setValue;
  const stop=value=>{const old=active.get(value);active.delete(value);old?.done?.({finished:false});};
  rn.Animated.Value.prototype.setValue=function(value){stop(this);set.call(this,value);};
  rn.Animated.Value.prototype.stopAnimation=function(){stop(this);};
  for(const type of ['timing','spring'])rn.Animated[type]=(value,config)=>({start(done){
    stop(value);const call={type,value,done,...config};calls.push(call);active.set(value,call);
  },stop:()=>stop(value)});
  const [{Ink,Action,Frost},press,{goTheme}]=loadSource(rn,['ui/kit.js','ui/goPress.js','ui/goTheme.js']);
  const scene=(options,disabled=false)=>h(Ink,{settings:{appearance:'light',...options}},
    h(Action,{text:'Generate',kind:'primary',testID:'primary',disabled,onPress:()=>business++}),
    h(Action,{text:'Other',testID:'secondary'}),h(Action,{text:'Inspiration',kind:'plain',testID:'plain'}));
  await act(async()=>{tree=renderer.create(scene(settings));});
  t.after(()=>act(async()=>tree.unmount()));
  const target=(id='primary')=>tree.root.findAll(n=>n.type==='Pressable'&&n.props.testID===id)[0];
  const halo=()=>target().findAll(n=>n.type==='AnimatedView'&&n.props.testID==='go-ink-glow')[0];
  const input=(name,...args)=>act(async()=>target().props[name](...args));
  const finish=call=>act(async()=>{assert.equal(active.get(call.value),call);active.delete(call.value);set.call(call.value,call.toValue);call.done?.({finished:true});});
  return {tree,target,halo,input,finish,calls,Frost,press,goTheme,business:()=>business,
    update:(options,disabled=false,held=false)=>act(async()=>{pressed=held;tree.update(scene(options,disabled));}),
    reduce:value=>act(async()=>{for(const fn of system)fn(value);})};
}
const nativeFlags=calls=>assert.ok(calls.every(c=>c.useNativeDriver&&c.isInteraction===false));
const timings=calls=>calls.filter(c=>c.type==='timing').map(c=>[c.toValue,c.duration]);

test('Acrylic press reveal follows the measured touch; confirmation waits for visible feedback, cancellation does not',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const a=await mount(t),tick=ms=>act(async()=>t.mock.timers.tick(ms));
  await a.input('onLayout',metrics);
  await a.input('onPressIn',touch());
  const reach=a.press.reachAt(34,18,160,48),s=a.halo().props.style;
  assert.deepEqual([s.left,s.top,s.width,s.height],[34-reach,18-reach,reach*2,reach*2]);
  assert.deepEqual(s.transform[0].scale.outputRange,[.35,1]);
  assert.deepEqual(s.opacity.inputRange,[0,1]);
  assert.equal(a.halo().parent.props.pointerEvents,'none');
  assert.equal(a.halo().parent.props.importantForAccessibility,'no-hide-descendants');
  assert.equal(flat(a.halo().parent.props.style).overflow,'hidden');
  const {enter,grow,minHold,confirm,cancel}=a.press.PRESS;
  assert.deepEqual(timings(a.calls),[[1,grow],[1,enter]]);
  assert.ok(enter<minHold && minHold<grow && cancel<confirm);
  assert.equal(a.calls.at(-1).toValue,.97);
  await a.input('onPressIn',touch(70,22));
  assert.equal(a.calls.length,3,'duplicate press-in does not restart the gesture');
  await tick(15);
  await act(async()=>{a.target().props.onPressOut();a.target().props.onPress();});
  assert.equal(a.business(),1);
  await tick(minHold-16);
  assert.equal(a.calls.length,3,'no return spring or fade before the minimum visible hold');
  await tick(1);
  assert.equal(a.calls.at(-2).toValue,1);
  assert.equal(a.calls.at(-2).overshootClamping,false,'confirmed fluid release can overshoot');
  assert.deepEqual(timings(a.calls).at(-1),[0,a.press.PRESS.confirm]);
  await a.finish(a.calls.at(-1));
  assert.equal(a.halo(),undefined);
  await a.input('onPressIn',touch());
  await a.input('onPressOut');
  assert.deepEqual(timings(a.calls).at(-1),[0,a.press.PRESS.cancel]);
  assert.equal(a.calls.at(-2).overshootClamping,true,'cancel returns without rebound');
  assert.equal(a.business(),1,'a cancelled gesture cannot invoke the action');
  nativeFlags(a.calls);
});

test('held confirmation releases immediately; a new gesture supersedes a pending short-tap release',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const a=await mount(t),tick=ms=>act(async()=>t.mock.timers.tick(ms));
  await a.input('onLayout',metrics);
  await a.input('onPressIn',touch());
  await tick(20);
  await act(async()=>{a.target().props.onPress();a.target().props.onPressOut();});
  await tick(10);
  await a.input('onPressIn',touch(112,30));
  const count=a.calls.length;
  await tick(a.press.PRESS.minHold-30);
  assert.equal(a.calls.length,count,'the previous minimum-hold timer cannot start a spring or fade over a new press');
  await tick(400);
  await a.finish(a.calls.at(-3));
  await a.finish(a.calls.at(-2));
  await act(async()=>{a.target().props.onPressOut();a.target().props.onPress();});
  assert.equal(a.calls.length,count+2,'release of a held tap needs no additional wait');
  const [spring,fade]=a.calls.slice(-2);
  assert.deepEqual([spring.toValue,spring.overshootClamping],[1,false]);
  assert.ok(spring.damping/(2*Math.sqrt(spring.mass*spring.stiffness))<1,'spring ratio is underdamped');
  assert.deepEqual([fade.toValue,fade.duration],[0,a.press.PRESS.confirm]);
  await a.finish(fade);
  assert.equal(a.halo(),undefined);
  assert.equal(a.business(),2);
});

test('normal, fluid and reduced motion retain one button material and cancel stale animation',async t=>{
  const a=await mount(t,{fluidMotion:false});
  const face=(id)=>flat(a.target(id).findByType('AnimatedView').props.style);
  const fills=()=>a.tree.root.findAll(n=>typeof n.type==='string').map(n=>flat(n.props.style).backgroundColor).filter(Boolean);
  assert.deepEqual(a.tree.root.findAllByType(a.Frost).map(n=>[n.props.variant,n.props.radius]),[['primary',999],['button',999]]);
  for(const [id,height] of [['primary',48],['secondary',44],['plain',44]]){
    assert.equal(flat(a.target(id).props.style).minHeight,height);
    assert.equal(face(id).minHeight,height);
    assert.equal(face(id).elevation,undefined);
  }
  await a.input('onPressIn',touch());
  assert.equal(a.halo(),undefined);
  await a.input('onPressOut');
  assert.deepEqual(a.calls.map(c=>[c.type,c.toValue,c.overshootClamping]),[['spring',.97,true],['spring',1,true]]);
  await a.update({fluidMotion:true});
  await a.input('onPressIn',touch());
  await a.input('onPressOut');
  const oldFade=a.calls.at(-1);
  await a.input('onPressIn',touch(60,23));
  await act(async()=>oldFade.done({finished:true}));
  assert.ok(a.halo(),'old native completion cannot remove the newer glow');
  await a.reduce(true);
  assert.equal(a.halo(),undefined);
  assert.equal(face('primary').transform[0].scale,1);
  const count=a.calls.length,rest=fills();
  await a.update({},false,true);
  assert.deepEqual(fills(),rest,'pressed state does not introduce an opaque fill');
  assert.equal(a.target().findAll(n=>n.type==='View'&&flat(n.props.style).borderColor==='#4b67b466'&&flat(n.props.style).borderWidth===1).length,1);
  assert.equal(face('plain').minHeight,44);
  await act(async()=>{a.target().props.onPressIn(touch());a.target().props.onPress();a.target().props.onPressOut();});
  assert.equal(a.calls.length,count);
  assert.equal(a.business(),1,'reduced motion does not disable the business action');
  await a.reduce(false);
  await a.update({},true);
  await act(async()=>{a.target().props.onPressIn(touch());a.target().props.onPress();a.target().props.onPressOut();});
  assert.equal(a.target().props.accessibilityState.disabled,true);
  assert.equal(a.calls.length,count);
  assert.equal(a.business(),1);
});

const rgb=hex=>hex.match(/[0-9a-f]{2}/gi).map(c=>parseInt(c,16));
const mix=(a,b,t)=>a.map((c,i)=>Math.round(c*(1-t)+b[i]*t));
const lum=rgb=>rgb.reduce((s,c,i)=>{const v=c/255;return s+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);},0);
const contrast=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};

test('all six primary appearances retain readable ink over the touch mask and static sheen',async t=>{
  const a=await mount(t);
  const keys=['mist','slate','sand'];
  const {reachAt,PRESS}=a.press;
  assert.equal(reachAt(1,1,160,48),reachAt(80,24,160,48),'sizing is independent of contact position');
  assert.ok(reachAt(1,1,160,48)>reachAt(1,1,80,48),'wider targets spread the light');
  assert.ok(reachAt(1,1,160,48)>reachAt(1,1,160,24),'taller targets spread the light');
  assert.equal(reachAt(0,0,900,48),PRESS.reach,'very wide targets cap the local effect');
  for(let tone=0;tone<keys.length;tone++)for(const dark of [false,true]){
    const palette=keys[tone],appearance=dark?'dark':'light';
    await a.update({palette,appearance});
    await a.input('onLayout',metrics);
    await a.input('onPressIn',touch());
    const image=a.halo().findByType('Image'),s=a.halo().props.style,p=a.goTheme(palette,dark);
    const ink=flat(a.target().findByType('Text').props.style).color;
    assert.equal(ink,p.primaryInk);
    assert.equal(flat(image.props.style).tintColor,ink);
    assert.equal(image.props.source,'asset:go-glow.png');
    assert.deepEqual(s.opacity.outputRange,[0,dark?.115:.030]);
    const body=rgb(p.accent),peak=rgb(dark?'#ffffff':['#abc3fc','#a2cae5','#dcbe9d'][tone]),label=rgb(ink);
    for(const staticStrength of [0,dark?.09:.06]){
      const lit=mix(mix(body,peak,staticStrength),label,s.opacity.outputRange[1]);
      assert.ok(contrast(label,lit)>=4.5,`${palette} ${appearance} contrast ${contrast(label,lit)}`);
    }
    await a.input('onPressOut');
    await a.finish(a.calls.at(-1));
    assert.equal(a.halo(),undefined);
  }
  await a.input('onPressIn',{nativeEvent:{}});
  assert.equal(a.halo(),undefined,'keyboard/AT events with no pointer do not invent a glow');
  await act(async()=>{a.target().props.onPressOut();a.target().props.onPress();});
  assert.equal(a.business(),1);
});

test('Go theme uses native tier RGB and alpha without changing the three persisted keys',()=>{
  const {rn}=makeRN({});
  const {goTheme}=loadSource(rn,'ui/goTheme.js');
  for(const [key,tone,sheet,night,smoke] of [['mist','mist','#f6f9fe','#232832','#292e39'],
    ['slate','daiqing','#f5fafd','#202930','#253037'],['sand','amber','#fbf8f5','#2d2720','#332d25']]){
    const d=goTheme(key,false),n=goTheme(key,true);
    assert.equal(d.tone,tone);assert.equal(n.tone,tone);
    assert.deepEqual([d.sheet,n.sheet,d.acrylicSheet,n.acrylicSheet],[sheet,night,sheet+'d1',night+'db']);
    assert.deepEqual([d.acrylicDock,n.acrylicDock],['#ffffffb3',smoke+'b8']);
    assert.deepEqual([d.acrylicPanel,n.acrylicPanel,d.acrylicButton,n.acrylicButton],['#ffffff9e','#ffffff0d','#ffffff8c','#ffffff0f']);
  }
  assert.deepEqual(goTheme('unknown'),goTheme('mist'));
});
