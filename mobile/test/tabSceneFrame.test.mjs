import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;

async function mount(t,initial){
  const {rn}=makeRN({}),animations=[];
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  for(const kind of ['spring','timing'])rn.Animated[kind]=(value,config)=>{
    let entry;
    return {start(){entry={kind,value,from:value.value,stopped:false,...config};animations.push(entry);},stop(){entry.stopped=true;}};
  };
  const [{default:Frame},{Ink}]=loadSource(rn,['ui/SceneFrame.js','ui/kit.js']);
  const app=({active=true,serial=0,direction=1,reduced=false})=>h(Ink,{settings:{reduceMotion:reduced}},
    h(Frame,{active,serial,direction},h('Text',null,'内容')));
  let tree;
  await act(async()=>{tree=renderer.create(app(initial));});
  t.after(()=>act(async()=>tree.unmount()));
  return {animations,update:props=>act(async()=>tree.update(app(props))),
    container:()=>tree.root.findByType('View').props,
    motion:()=>tree.root.findByType('AnimatedView').props.style[1]};
}

test('peer workspace enters with Go’s 8dp rise and 300ms fade; hidden pages cannot receive touch' ,async t=>{
  const v=await mount(t,{});
  assert.equal(v.animations.length,0,'initial destination does not animate');
  await v.update({serial:1,direction:1});
  assert.equal(v.animations.length,2);
  const [slide,fade]=v.animations;
  assert.equal(slide.kind,'timing');assert.equal(slide.from,8);assert.equal(slide.toValue,0);assert.equal(slide.duration,300);
  assert.equal(fade.kind,'timing');assert.equal(fade.from,0);assert.equal(fade.toValue,1);assert.equal(fade.duration,300);
  for(const a of v.animations){assert.equal(a.useNativeDriver,true);assert.equal(a.isInteraction,false);}
  assert.equal(v.motion().transform[0].translateY,slide.value);assert.equal(v.motion().opacity,fade.value);
  await v.update({active:false,serial:2,direction:-1});
  assert.equal(slide.stopped,true);assert.equal(fade.stopped,true);
  assert.equal(v.container().style.display,'none');assert.equal(v.container().pointerEvents,'none');
  assert.equal(v.container().importantForAccessibility,'no-hide-descendants');assert.equal(v.container().accessibilityElementsHidden,true);
  assert.equal(v.motion(),undefined);assert.equal(v.animations.length,2);
  await v.update({active:true,serial:3,direction:-1});
  assert.equal(v.animations[2].from,8);assert.equal(v.container().pointerEvents,'auto');
  assert.equal(v.container().accessibilityElementsHidden,false);
});

test('reduced motion stops an in-flight scene entry and makes subsequent entries immediate',async t=>{
  const v=await mount(t,{});
  await v.update({serial:1});assert.equal(v.animations.length,2);
  await v.update({serial:1,reduced:true});assert.ok(v.animations.every(a=>a.stopped));
  assert.equal(v.motion(),undefined);
  await v.update({serial:2,direction:-1,reduced:true});assert.equal(v.animations.length,2);
  await v.update({serial:2,direction:-1,reduced:false});assert.equal(v.animations.length,2);
  assert.equal(v.motion().transform[0].translateY.value,0);assert.equal(v.motion().opacity.value,1);
});
