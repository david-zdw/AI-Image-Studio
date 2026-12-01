import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;

test('touch halo PNG has a clear perimeter, a single center and monotonic radial falloff',()=>{
  const png=readFileSync(new URL('../src/ui/art/reveal.png',import.meta.url)),n=png.readUInt32BE(16),stride=4*n+1;
  assert.equal(n,65);assert.equal(png.readUInt32BE(20),n);
  assert.deepEqual([...png.subarray(24,29)],[8,6,0,0,0]);
  const body=[];
  for(let p=8;p<png.length;){const len=png.readUInt32BE(p);if(png.toString('ascii',p+4,p+8)==='IDAT')body.push(png.subarray(p+8,p+8+len));p+=12+len;}
  const rows=inflateSync(Buffer.concat(body));assert.equal(rows.length,n*stride);
  const alpha=(x,y)=>rows[y*stride+x*4+4];
  for(let y=0;y<n;y++){
    assert.equal(rows[y*stride],0);
    for(let x=0;x<n;x++){
      if(x<2||y<2||x>=n-2||y>=n-2)assert.equal(alpha(x,y),0);
      assert.equal(alpha(x,y),alpha(n-1-x,y));
      assert.equal(alpha(x,y),alpha(y,x));
    }
  }
  assert.equal(alpha(32,32),255);
  assert.ok(alpha(48,32)>alpha(54,32)&&alpha(54,32)>alpha(60,32));
  assert.ok(alpha(60,32)<3);
});

test('tab indicator snaps on first layout and keyboard return, but animates real tab changes',async t=>{
  const {rn}=makeRN({state:async()=>'{"settings":{},"history":[],"pending":null}',loadDraft:async()=>'null',keyStatus:async()=>false,saveDraft:async()=>{}});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  const keys=new Map();
  rn.Keyboard.addListener=(name,fn)=>{const handlers=keys.get(name)||new Set();keys.set(name,handlers);handlers.add(fn);return {remove:()=>handlers.delete(fn)};};
  const Studio=loadSource(rn,'ui/Studio.js').default;
  let tree;
  await act(async()=>{tree=renderer.create(h(Studio));});
  t.after(()=>act(async()=>tree.unmount()));
  const find=(predicate)=>tree.root.findAll(n=>typeof n.type==='string'&&predicate(n));
  const tab=(id)=>find(n=>n.props.testID==='tab-'+id)[0];
  const layoutChild=()=>find(n=>n.props.accessibilityRole==='tablist')[0].findAll(n=>n.type==='View'&&n.props.onLayout)[0];
  const pos=()=>{
    const selected=find(n=>n.props.testID==='tab-thumb');
    assert.equal(selected.length,1);return selected[0].props.style[1].transform[0].translateX;
  };
  const key=name=>act(async()=>{for(const fn of keys.get(name)||[])fn();});
  await act(async()=>tab('results').props.onPress());
  await act(async()=>layoutChild().props.onLayout({nativeEvent:{layout:{width:360}}}));
  assert.equal(pos(),90,'first visible frame should use the selected coordinate, not an Animated.Value starting at zero');
  await act(async()=>tab('settings').props.onPress());
  assert.equal(pos().value,270,'real page change should use an animated spring on the native value');
  await key('keyboardDidShow');assert.equal(tab('home'),undefined);
  await key('keyboardDidHide');assert.equal(pos(),270,'restored dock must not paint Home for one frame');
  await act(async()=>layoutChild().props.onLayout({nativeEvent:{layout:{width:320}}}));
  assert.equal(pos(),240,'new width should snap to the active tab');
});

test('fields keep a 56dp surface and native callbacks; sheet groups and chips retain semantics',async t=>{
  const {rn}=makeRN({});
  rn.useWindowDimensions=()=>({width:320,fontScale:2,height:550});
  const {Ink,Frost,Sheet,SheetGroup,Field,Choice,Chips,IconButton}=loadSource(rn,'ui/kit.js');
  let tree,focuses=0,blurs=0,closes=0,checked;
  const scene=(error,editable)=>h(Ink,{settings:{reduceMotion:true}},h(Sheet,{title:'Settings',testID:'sheet',onClose:()=>closes++},h(SheetGroup,{label:'Inputs'},
    h(Field,{label:'A label that can reflow rather than disappearing',testID:'field',error,editable,onFocus:()=>focuses++,onBlur:()=>blurs++}),
    h(Choice,{label:'Selected',selected:true,testID:'choice'}),h(Chips,{items:[['a','Sample']],selected:['a'],onPress:v=>{checked=v;},idPrefix:'chip'}),h(IconButton,{name:'close',label:'Icon',testID:'icon'}))));
  await act(async()=>{tree=renderer.create(scene(undefined,true));});
  t.after(()=>act(async()=>tree.unmount()));
  const flat=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
  const target=id=>tree.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id)[0];
  const field=()=>target('field');
  const outline=()=>{const host=field().parent;return host.find(n=>n.parent===host&&n.type==='View'&&flat(n.props.style).borderWidth===1);};
  assert.equal(flat(field().parent.props.style).minHeight,56);
  assert.equal(field().props.accessibilityLabel,'A label that can reflow rather than disappearing');
  await act(async()=>field().props.onFocus({}));
  assert.equal(flat(outline().props.style).borderColor,'#4b67b4');
  await act(async()=>field().props.onBlur({}));
  assert.deepEqual([focuses,blurs],[1,1]);
  assert.equal(flat(outline().props.style).borderColor,'transparent');
  await act(async()=>tree.update(scene('请输入有效值',false)));
  assert.equal(field().props.accessibilityState.disabled,true);
  assert.equal(flat(outline().props.style).borderColor,'#a54743');
  assert.equal(field().props.accessibilityHint,'请输入有效值');
  assert.ok(tree.root.findAll(n=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.props.children==='Inputs').length);
  await act(async()=>target('sheet-close').props.onPress());
  assert.equal(closes,1);
  assert.equal(flat(target('choice').findByType('AnimatedView').props.style).minHeight,52);
  assert.equal(target('choice').props.accessibilityState.selected,true);
  assert.equal(target('chip-a').props.accessibilityRole,'checkbox');
  assert.equal(target('chip-a').props.accessibilityState.checked,true);
  assert.equal(target('chip-a').findByType(Frost).props.variant,'thumb');
  assert.equal(flat(target('chip-a').findByType('Text').props.style).color,'#213262');
  await act(async()=>target('chip-a').props.onPress()); assert.equal(checked,'a');
  assert.equal(flat(target('icon').props.style).width,48);
  assert.equal(flat(target('icon').findByType('AnimatedView').props.style).height,40);
});

