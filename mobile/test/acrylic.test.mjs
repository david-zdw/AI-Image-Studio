import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const props = {variant:'dock',tone:'daiqing',dark:true,radius:32,style:{top:2}};
const mount = (rn, input = props) => {
  const Acrylic = loadSource(rn,'ui/Acrylic.js').default;
  const tree = renderer.create(React.createElement(Acrylic,input));
  try { return tree.toJSON(); } finally { tree.unmount(); }
};
const checkDecorative = layer => {
  assert.equal(layer.props.pointerEvents,'none');
  assert.equal(layer.props.accessible,false);
  assert.equal(layer.props.accessibilityElementsHidden,true);
  assert.equal(layer.props.importantForAccessibility,'no-hide-descendants');
};
const body = (layer) => layer.props.style[1].backgroundColor;
const withBridge = (rn) => {
  rn.UIManager = {getViewManagerConfig(name){assert.equal(name,'StudioAcrylicView');return {};}};
  rn.requireNativeComponent = name => name;
};

test('Fallback uses scoped neutral surfaces without old textures', () => {
  const {rn} = makeRN({});
  const layer = mount(rn);
  checkDecorative(layer);
  assert.equal(layer.type,'View');
  assert.deepEqual(layer.props.style[0],[rn.StyleSheet.absoluteFillObject,props.style]);
  assert.equal(body(layer),'#253037f7');
  for (const [variant,day,night] of [
    ['ambient','#f0f4fd','#1c1f28'], ['panel','#ffffffb8','#ffffff0f'], ['button','#ffffffa8','#ffffff12'],
    ['dock','#fbfcfff5','#292e39f7'], ['sheet','#f6f9fe','#232832'], ['primary','#4b67b4','#97b1f0'],
    ['thumb','#dee8ff','#2e3c5f'],
  ]) for (const dark of [false,true]) {
    const mist = mount(rn,{variant,dark});
    assert.equal(body(mist),dark?night:day,variant);
    assert.equal(mist.children?.length ?? 0, variant==='ambient' ? 0 : 1);
  }
  assert.equal(body(mount(rn,{variant:'ambient',tone:'sand'})),'#f8f3ed');
});

test('Fallback retains an independent full perimeter for night cards and capsule ends', () => {
  const {rn} = makeRN({});
  for (const pixel of [1,2/3,1/3]) {
    rn.StyleSheet.hairlineWidth=pixel;
    for (const tone of ['mist','slate','sand']) for (const [variant,radius] of [['panel',14],['panel',20],['panel',28],['button',999],['dock',999],['sheet',24]]) {
      const layer=mount(rn,{variant,radius,tone,dark:true});
      const ring=layer.children[0];
      checkDecorative(ring);
      const s=ring.props.style;
      for (const side of ['top','bottom','left','right']) assert.equal(s[side],pixel);
      assert.equal(s.borderRadius,radius-pixel);
      assert.equal(s.borderWidth,Math.max(.5,pixel));
      assert.equal(s.borderColor,variant==='panel'?'#ffffff1e':variant==='dock'?'#ffffff17':'#ffffff14');
      assert.equal(s.backgroundColor,undefined);
      assert.equal(layer.props.style[1].overflow,undefined);
    }
  }
});

test('Android forwards the registered material props and maps persistent aliases', () => {
  const {rn} = makeRN({});
  withBridge(rn);
  const layer = mount(rn);
  checkDecorative(layer);
  assert.equal(layer.type,'StudioAcrylicView');
  assert.deepEqual(layer.props.style,[rn.StyleSheet.absoluteFillObject,props.style]);
  for (const key of ['variant','tone','dark','radius']) assert.equal(layer.props[key],props[key]);
  for (const [input,output] of [['mist','mist'],['slate','daiqing'],['sand','amber'],['daiqing','daiqing'],['amber','amber'],['__proto__','mist']]) {
    assert.equal(mount(rn,{...props,tone:input}).props.tone,output);
  }
  assert.equal(layer.children,null);
});

test('A panel face can sit behind a cover and a transparent decorative edge in front', () => {
  const {rn} = makeRN({});
  const input = {variant:'panel',dark:true,radius:14};
  const face = mount(rn,{...input,layer:'face'}), edge = mount(rn,{...input,layer:'edge'});
  assert.equal(body(face),'#ffffff0f');
  assert.equal(face.children,null);
  assert.equal(body(edge),undefined);
  checkDecorative(edge);
  assert.equal(edge.children[0].props.style.borderColor,'#ffffff1e');
  assert.equal(mount(rn,{...input,layer:'unknown'}).children.length,1);
  withBridge(rn);
  assert.equal(mount(rn,{...input,layer:'edge'}).props.layer,'edge');
  assert.equal(mount(rn,{...input,layer:'face'}).props.layer,'face');
  assert.equal(mount(rn,{...input,variant:'button',layer:'face'}).props.layer,undefined);
});

test('Loaded CaseGrid covers are between the panel face and the foreground rim', () => {
  const {rn} = makeRN({});
  withBridge(rn);
  const {CaseGrid}=loadSource(rn,'library/CaseGrid.js');
  let ready, tree;
  const cover=(_item,{onReady})=>{ready=onReady;return React.createElement('Image',{testID:'material-cover'});};
  renderer.act(()=>{tree=renderer.create(React.createElement(CaseGrid,{items:[{id:'sample',title:'Cover',prompt:'sample'}],renderImage:cover,onOpen:()=>{}}));});
  try {
    const layers=()=>tree.root.findAll(n=>n.type==='StudioAcrylicView' || n.type==='Image' && n.props.testID==='material-cover')
      .map(n=>n.type==='Image'?'cover':n.props.layer ?? 'whole');
    assert.deepEqual(layers(),['whole','cover']);
    renderer.act(()=>ready(true));
    assert.deepEqual(layers(),['face','cover','edge']);
    checkDecorative(tree.root.findAllByType('StudioAcrylicView').at(-1));
  } finally { renderer.act(()=>tree.unmount()); }
});

test('Shadow stays a separate 32dp outset leaf, with no fallback fill or zero-depth work', () => {
  const {rn} = makeRN({});
  const margin = loadSource(rn,'ui/Acrylic.js').ACRYLIC_SHADOW_OUTSET;
  assert.equal(margin,32);
  const input = {...props,dark:false,variant:'shadow',shadowDepth:5,style:{top:-margin,left:-margin,bottom:-margin,right:-margin}};
  const fallback = mount(rn,input);
  checkDecorative(fallback);
  assert.deepEqual(fallback.props.style,[rn.StyleSheet.absoluteFillObject,input.style]);
  const stroke = fallback.children[0].props.style;
  assert.equal(stroke.top,margin-1);
  assert.equal(stroke.borderWidth,1);
  assert.equal(stroke.borderColor,'#0019280f');
  assert.equal(stroke.opacity,1);
  assert.equal(stroke.backgroundColor,undefined);
  assert.equal(mount(rn,{...input,shadowDepth:0}).children,null);
  withBridge(rn);
  assert.equal(mount(rn,input).props.shadowDepth,1);
  assert.equal(mount(rn,{...input,shadowDepth:-.5}).props.shadowDepth,0);
  assert.equal(mount(rn,{...input,variant:'thumb'}).props.shadowDepth,undefined);
});

test('Contact shadows share a transparent fallback; only the dock variant halves the drawing bounds', () => {
  const {rn}=makeRN({});
  const {ACRYLIC_CONTACT_OUTSET:normal,ACRYLIC_COMPACT_CONTACT_OUTSET:compact}=loadSource(rn,'ui/Acrylic.js');
  assert.equal(normal,8); assert.equal(compact,normal/2);
  for (const variant of ['contactShadow','compactContactShadow']) assert.equal(mount(rn,{...props,variant}),null);
  withBridge(rn);
  for (const [variant,margin] of [['contactShadow',normal],['compactContactShadow',compact]]) {
    const style={top:-margin,left:-margin,bottom:-margin,right:-margin};
    const layer=mount(rn,{...props,variant,style,shadowDepth:.46});
    checkDecorative(layer);
    assert.equal(layer.type,'StudioAcrylicView'); assert.equal(layer.props.variant,variant);
    assert.equal(layer.props.shadowDepth,.46); assert.equal(layer.props.radius,props.radius);
    assert.deepEqual(layer.props.style,[rn.StyleSheet.absoluteFillObject,style]);
  }
});

test('Directional lift is opt-in on compact shadows only and adds no fallback surface', () => {
  const {rn}=makeRN({});
  assert.equal(mount(rn,{...props,variant:'compactContactShadow',lifted:true}),null);
  withBridge(rn);
  for(const variant of ['dock','panel','shadow','contactShadow','compactContactShadow']){
    const input={...props,variant};
    assert.equal(mount(rn,input).props.lifted,undefined);
    assert.equal(mount(rn,{...input,lifted:true}).props.lifted,variant==='compactContactShadow'?true:undefined);
  }
});

test('Unregistered manager is never required and invalid metrics/tokens fall back safely', () => {
  const {rn} = makeRN({});
  rn.UIManager = {getViewManagerConfig:()=>null};
  rn.requireNativeComponent = () => assert.fail('unregistered manager required');
  const layer = mount(rn,{...props,variant:'invalid',radius:NaN,tone:'__proto__'});
  assert.equal(layer.props.style[1].borderRadius,0);
  assert.equal(body(layer),'#ffffff0f');
});
