import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import renderer from 'react-test-renderer';
import {makeRN,loadSource} from './support/studioMounted.mjs';

const h=React.createElement;
const {act}=renderer;
const style = value => Object.assign({},...([value].flat(Infinity).filter(Boolean)));

function fixture(t,options={}) {
  const {rn,emitBack}=makeRN({});
  const clock=[];
  const viewport={width:393,height:800};
  rn.useWindowDimensions=()=>options.viewport||viewport;
  rn.Platform.OS=options.os||'android';
  class Value {
    constructor(value){this.value=value;}
    setValue(v){this.value=v;}
    stopAnimation(){}
    interpolate({inputRange,outputRange,extrapolate}) {
      return {get value(){return evaluate(this.node.value,inputRange,outputRange,extrapolate);},node:this};
    }
  }
  const calc=(op,a,b)=>({get value(){return op(read(a),read(b));},interpolate:Value.prototype.interpolate});
  const interpolateValue=v=>Math.max(0,Math.min(1,v));
  function evaluate(v,input,output,mode){
    const n=input.length-1;
    let segment=0;
    while (segment<n-1 && v>input[segment+1]) ++segment;
    let x=(v-input[segment])/(input[segment+1]-input[segment]);
    if(mode==='clamp')x=interpolateValue(x);
    return output[segment]+x*(output[segment+1]-output[segment]);
  }
  const schedule=kind=>(value,config)=>({kind,value,config,
    start(){value.setValue(config.toValue);},stop(){}});
  const parallel=parts=>({start(done){const event={parts,step(t){for(const part of parts){const {config,value,from}=part;value.setValue(from+(config.toValue-from)*(config.easing?.(t)??t));}},finish(){this.step(1);done?.({finished:true});},fireLate(){done?.({finished:true});}};
    for(const p of parts)p.from=p.value.value;clock.push(event);this.event=event;},stop(){if(this.event)this.event.stopped=true;}});
  Object.assign(rn.Animated,{Value,timing:schedule('timing'),spring:schedule('spring'),parallel,
    subtract:(a,b)=>calc((x,y)=>x-y,a,b),add:(a,b)=>calc((x,y)=>x+y,a,b),multiply:(a,b)=>calc((x,y)=>x*y,a,b)});
  const source=loadSource(rn,'ui/GoSheet.js');
  const {GoSheet,GoSheetHost,useGoSheetActionGuard}=source;
  const ink={ink:'#18221a',muted:'#536755',sheet:'#f5fff1',line:'#789878',veil:'#14251a55'};
  const FakeAction=({onPress,...props})=>{const active=useGoSheetActionGuard();return h('Pressable',{...props,onPress:()=>active()&&onPress()});};
  const primitives={Action:FakeAction,Body:rn.Text,Label:rn.Text,Frost:()=>h('Frost'),titleStyle:{fontSize:22}};
  const made=[];
  let root;
  function tree(entries,props={}) {
    return h(GoSheetHost,props,h('View',{testID:'test-scene'}),...entries.map(({key,onClose,onPay,...extra})=>h(GoSheet,{
      ...extra,title:key,key,testID:key,ink:{...ink,reduced:!!props.reducedMotion},primitives,
      footer:onPay?h(FakeAction,{testID:`pay-${key}`,onPress:onPay}):null,
      onClose:()=>{made.push(key);onClose?.();},
    },h('Text',{},key))));
  }
  const update=(entries,props)=>act(()=>{if(root)root.update(tree(entries,props));else root=renderer.create(tree(entries,props));});
  const all=id=>root.root.findAll(node=>typeof node.type==='string'&&node.props.testID===id);
  const one=id=>{const nodes=all(id);assert.equal(nodes.length,1,id);return nodes[0];};
  const measure=(id,height=300)=>act(()=>one(id).props.onLayout({nativeEvent:{layout:{height}}}));
  const hidden=id=>{for(let n=one(id);n;n=n.parent)if(typeof n.type==='string'&&n.props.accessibilityElementsHidden)return true;return false;};
  const press=id=>act(()=>one(id).props.onPress?.());
  const back=()=>{let r;act(()=>{r=emitBack();});return r;};
  const motion=id=>style(one(id).props.style).transform;
  const offset=id=>read(motion(id)[0].translateY);
  const last=()=>clock.at(-1);
  t.after(()=>act(()=>root?.unmount()));
  return {source,clock,last,update,all,one,measure,hidden,press,back,motion,offset,made};
}
const read = x => typeof x==='number'?x:x.value;

test('Android sheet uses measured rise and fall without moving the scene',t=>{
  const f=fixture(t);
  const {sheetRise,sheetDescend}=f.source;
  assert.equal(sheetRise(0),0); assert.equal(sheetDescend(1),1);
  assert.ok(sheetRise(.25)>.70);
  assert.ok(sheetDescend(.25)<.08);
  assert.ok(sheetDescend(.75)>.35 && sheetDescend(.75)<.50);
  f.update([{key:'one'}],{fluidMotion:true});
  assert.equal(f.clock.length,0,'no entrance until real height is measured');
  f.measure('one');
  const enter=f.last();
  assert.equal(enter.parts[0].config.duration,380);
  assert.equal(enter.parts[0].config.useNativeDriver,true);
  assert.equal(f.offset('one'),300);
  assert.equal(f.motion('go-sheet-underlay'),undefined);
  assert.equal(f.hidden('test-scene'),true);
  assert.equal(f.one('go-sheet-underlay').props.pointerEvents,'none');
  act(()=>enter.step(.25));assert.ok(f.offset('one')<90);
  act(()=>enter.finish());assert.equal(f.offset('one'),0);
  const panel=style(f.one('one').props.style);
  assert.equal(panel.maxWidth,640); assert.equal(panel.maxHeight,450);
  assert.equal(panel.borderTopLeftRadius,28);
  f.update([]);
  const exit=f.last();
  assert.equal(exit.parts[0].config.duration,260);
  assert.equal(f.one('one').props.pointerEvents,'none');
  assert.equal(f.hidden('one'),true);
  assert.equal(f.hidden('test-scene'),false);
  assert.equal(f.one('go-sheet-host-overlay').props.pointerEvents,'none');
  assert.equal(f.back(),true,'finishing a close must not also navigate');
  act(()=>exit.step(.25));assert.ok(f.offset('one')<24);
  act(()=>exit.finish());assert.equal(f.all('one').length,0);
  assert.equal(f.back(),false);
});

test('replacement supersedes old exit and covered cards cannot spend or handle back',t=>{
  const f=fixture(t);let spends=0;
  const old={key:'confirm',onPay:()=>spends++};
  const next={key:'ref',onClose:()=>f.update([old])};
  f.update([old]);f.measure('confirm');act(()=>f.last().finish());
  const oldPay=f.one('pay-confirm').props.onPress;
  const oldClose=f.one('sheet-close').props.onPress;
  const oldBackdrop=f.one('go-sheet-backdrop').props.onPress;
  f.update([old,next]);f.measure('ref');act(()=>f.last().finish());
  assert.equal(f.hidden('confirm'),true);
  assert.equal(f.hidden('ref'),false);
  act(()=>{oldPay();oldClose();oldBackdrop();});
  assert.equal(spends,0);assert.deepEqual(f.made,[]);
  assert.equal(f.back(),true);assert.deepEqual(f.made,['ref']);
  const retired=f.last();
  assert.equal(f.hidden('ref'),true);assert.equal(f.hidden('confirm'),false);
  act(()=>{oldPay();oldClose();oldBackdrop();});
  assert.equal(spends,0);assert.deepEqual(f.made,['ref'],'previous activation remains stale after reveal');
  f.press('pay-confirm');assert.equal(spends,1,'the revealed card has live handlers');
  spends=0;
  f.update([{key:'next-confirm'}]);f.measure('next-confirm');
  assert.equal(f.hidden('confirm'),true);
  act(()=>{oldPay();oldClose();retired.finish();retired.fireLate();});
  assert.equal(spends,0);assert.equal(f.all('ref').length,0);
  assert.equal(f.hidden('next-confirm'),false);
  assert.deepEqual(f.made,['ref']);
});

test('busy owner vetoes backdrop, Back and fling; drag settles back and scroll wins below top',t=>{
  const f=fixture(t);const card={key:'busy'};
  f.update([card]);f.measure('busy');act(()=>f.last().finish());
  assert.equal(f.back(),true);f.press('sheet-close');f.press('go-sheet-backdrop');
  assert.deepEqual(f.made,['busy','busy','busy']);
  assert.equal(f.clock.length,1,'veto never starts an exit');
  const handlers=f.one('busy').findAll(n=>n.type==='View'&&n.props.onPanResponderMove)[0].props;
  const list=f.one('busy').findByType('ScrollView');
  const g={dx:0,dy:175,vy:0};
  act(()=>list.props.onScroll({nativeEvent:{contentOffset:{y:25}}}));
  assert.equal(handlers.onMoveShouldSetPanResponderCapture(null,g),false);
  act(()=>list.props.onScroll({nativeEvent:{contentOffset:{y:0}}}));
  assert.equal(handlers.onMoveShouldSetPanResponderCapture(null,{dx:100,dy:15}),false);
  assert.equal(handlers.onMoveShouldSetPanResponderCapture(null,g),true);
  act(()=>{handlers.onPanResponderGrant();handlers.onPanResponderMove(null,g);});
  assert.ok(Math.abs(f.offset('busy')-175)<.001);
  const raf=globalThis.requestAnimationFrame,caf=globalThis.cancelAnimationFrame;
  let queued;
  globalThis.requestAnimationFrame=cb=>{queued=cb;return 7;};
  globalThis.cancelAnimationFrame=id=>{assert.equal(id,7);queued=null;};
  try {
    act(()=>handlers.onPanResponderRelease(null,g));
    assert.deepEqual(f.made,['busy','busy','busy','busy']);
    act(()=>queued());assert.equal(f.last().parts[0].kind,'spring');
    act(()=>f.last().finish());assert.equal(f.offset('busy'),0);
    act(()=>{handlers.onPanResponderGrant();handlers.onPanResponderMove(null,{dx:0,dy:21,vy:0});handlers.onPanResponderTerminate(null,{vy:.8});});
    assert.equal(f.made.length,4,'responder termination is not a dismissal');
    act(()=>f.last().finish());assert.equal(f.offset('busy'),0);
    act(()=>{handlers.onPanResponderGrant();handlers.onPanResponderMove(null,{dx:0,dy:21,vy:0});handlers.onPanResponderRelease(null,{vy:.8});});
    assert.equal(f.made.length,5,'700dp/s threshold is in physical time');
    act(()=>queued());act(()=>f.last().finish());
  } finally {globalThis.requestAnimationFrame=raf;globalThis.cancelAnimationFrame=caf;}
  assert.ok(!f.hidden('busy'));
});

test('reduced motion is immediate on open, controlled close and change while exiting; stretch is button-only',t=>{
  const f=fixture(t,{viewport:{width:800,height:460}});
  const card={key:'fixed',stretch:true};
  f.update([card],{reducedMotion:true});
  assert.equal(f.clock.length,0);assert.equal(f.offset('fixed'),0);
  assert.equal(style(f.one('fixed').props.style).height,460*.86);
  assert.equal(f.one('fixed').findAll(n=>n.props.onPanResponderMove).length,0);
  f.press('go-sheet-backdrop');assert.deepEqual(f.made,[]);
  f.press('sheet-close');assert.deepEqual(f.made,['fixed']);
  f.update([{...card,visible:false}],{reducedMotion:true});assert.equal(f.all('fixed').length,0);
  const normal={key:'short'};
  f.update([normal]);f.measure('short');assert.equal(style(f.one('short').props.style).maxHeight,460);
  act(()=>f.last().finish());f.update([]);assert.equal(f.all('short').length,1);
  const late=f.last();f.update([],{reducedMotion:true});assert.equal(f.all('short').length,0);
  act(()=>late.fireLate());assert.equal(f.all('short').length,0);
});

test('a controlled sheet can reopen under the same testID while its previous exit is in flight',t=>{
  const f=fixture(t);let spends=0;
  const card={key:'confirm',onPay:()=>spends++};
  f.update([{...card,visible:false}]);assert.equal(f.all('confirm').length,0);
  f.update([card]);f.measure('confirm');act(()=>f.last().finish());
  const oldPress=f.one('pay-confirm').props.onPress;
  f.update([{...card,visible:false}]);const closing=f.last();
  f.update([card]);assert.equal(f.all('confirm').length,2);
  const live=f.all('confirm').find(n=>n.props.pointerEvents==='auto');
  act(()=>live.props.onLayout({nativeEvent:{layout:{height:300}}}));
  const entering=f.last();
  act(()=>{oldPress();closing.finish();closing.fireLate();});
  assert.equal(spends,0);assert.equal(f.all('confirm').length,1);assert.equal(f.hidden('confirm'),false);
  act(()=>entering.finish());assert.equal(f.offset('confirm'),0);
  f.press('pay-confirm');assert.equal(spends,1);
});

test('Android replacement composites one scrim and preserves underlay state and shielding',t=>{
  const f=fixture(t);
  const scrim=()=>{
    const shades=f.one('go-sheet-host-overlay').findAll(n=>n.type==='AnimatedView'&&style(n.props.style).backgroundColor==='#14251a52');
    assert.equal(shades.length,1);
    return read(style(shades[0].props.style).opacity);
  };
  f.update([{key:'one'}]);f.measure('one');
  act(()=>f.last().finish());
  assert.equal(scrim(),1);
  const scene=f.one('test-scene');
  f.update([{key:'two'}]);const exiting=f.last();f.measure('two');const entering=f.last();
  act(()=>{exiting.parts[1].value.setValue(.5);entering.parts[1].value.setValue(.5);});
  assert.equal(scrim(),.75,'partial coverage merges into one bounded opacity');
  act(()=>{entering.finish();exiting.finish();});
  assert.equal(scrim(),1);
  assert.equal(f.one('test-scene'),scene);
  assert.equal(f.motion('go-sheet-underlay'),undefined);
  assert.equal(f.hidden('test-scene'),true);
});

test('underlay recedes only for small iOS fluid windows and recedes with the sheet',t=>{
  const f=fixture(t,{os:'ios'});
  f.update([{key:'one'}],{fluidMotion:true,topInset:45});f.measure('one');
  act(()=>f.last().finish());
  const motion=f.motion('go-sheet-underlay');
  assert.equal(read(motion[1].scale),.94);
  assert.equal(read(motion[0].translateY),45-800*(1-.94)/2);
  f.update([{key:'one'}],{fluidMotion:false});
  assert.equal(f.motion('go-sheet-underlay'),undefined);
  f.update([{key:'one'}],{fluidMotion:true,reducedMotion:true});
  assert.equal(f.motion('go-sheet-underlay'),undefined);
});
