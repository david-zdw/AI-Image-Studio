import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,work} from './support/studioMounted.mjs';

const {act}=renderer,h=React.createElement;
const model=loadSource(makeRN({}).rn,'ui/promptCommands.js');
const pick=(name,weight)=>({name,weight});

test('appends explicit commands once to the full text, retaining every manual byte',()=>{
  const {appendPromptCommands}=model;
  const text='  原文\n第二行 -手写 正文  ';
  const chosen={prompt:true,styles:[pick('天魔',30),pick('MJ',60),pick('未勾选格式:1',80)]};
  const next=appendPromptCommands(text,chosen);
  assert.deepEqual(next,{text:`${text}-prompt -lora 天魔:0.3 MJ:0.6`,suffix:'-prompt -lora 天魔:0.3 MJ:0.6'});
  assert.deepEqual(appendPromptCommands(next.text,chosen),{text:next.text,suffix:''});
  assert.equal(appendPromptCommands(next.text,{prompt:true,styles:[pick('天魔',50),pick('MJ',60)]}).text,`${text}-prompt -lora 天魔:0.5 MJ:0.6`);
  assert.equal(appendPromptCommands('',{prompt:true,styles:[pick('天魔',30)]}).text,'-prompt -lora 天魔:0.3');
  assert.equal(appendPromptCommands('',{styles:[pick('天魔',100),pick('雨',0)]}).text,'-lora 天魔:1 雨:0');
  assert.equal(appendPromptCommands('正文',{styles:[]}).text,'正文');
  assert.equal(appendPromptCommands('正文 -lora 天魔:.30 MJ:1.00 -prompt ',{prompt:true,styles:[pick('天魔',30),pick('MJ',100)]}).suffix,'');
});

test('changing a trailing style replaces its weight, merges new choices and preserves unrelated manual contents',()=>{
  const {appendPromptCommands}=model;
  const raw='  前文 -lora 天魔:0.1 属于正文\n -prompt  -lora 天魔:0.3  手写:.40\n  ';
  const selection={prompt:true,styles:[pick('天魔',50),pick('MJ',60)]};
  const merged='  前文 -lora 天魔:0.1 属于正文\n -prompt  -lora 天魔:0.5  手写:.40 MJ:0.6\n  ';
  assert.equal(appendPromptCommands(raw,selection).text,merged);
  assert.equal(appendPromptCommands(merged,selection).text,merged);
  const duplicated='原文 -lora 天魔:0.1  云:0.4 -lora 天魔:0.3 -lora 雨:0.2 天魔:0.4';
  assert.equal(appendPromptCommands(duplicated,{styles:[pick('天魔',50)]}).text,'原文 -lora  云:0.4 -lora 雨:0.2 天魔:0.5');
});

test('lens and annotation helper inserts before an intact tail, not command mentions or malformed suffixes',()=>{
  const {splitPromptCommandTail,appendBeforePromptCommands}=model;
  const body='  雨中的街道。',suffix='\n  -prompt -lora 天魔:0.3 MJ:0.6 ';
  assert.deepEqual(splitPromptCommandTail(body+suffix),{body,suffix});
  assert.equal(appendBeforePromptCommands(body+suffix,'镜头、标注'),`${body} 镜头、标注${suffix}`);
  assert.deepEqual(splitPromptCommandTail(' -prompt '),{body:'',suffix:' -prompt '});
  assert.equal(appendBeforePromptCommands('-prompt -lora 天魔:0.3','镜头'),'镜头 -prompt -lora 天魔:0.3');
  for(const text of ['正文里面有 -prompt 只是说明','正文「-prompt」','正文 -prompt。','正文 "-lora 天魔:0.3"','正文 -prompt -lora 天魔:2','正文 -lora','正文 -lora 天魔:0.3。','正文 --prompt','正文 -lorax 天魔:0.3','正文 -lora -bad:0.2']){
    assert.deepEqual(splitPromptCommandTail(text),{body:text,suffix:''},text);
    assert.equal(appendBeforePromptCommands(text,'追加'),`${text} 追加`,text);
  }
  assert.equal(appendBeforePromptCommands(body+suffix,''),body+suffix);
});

test('weights clamp to real pointer positions and style names cannot add extra tokens',()=>{
  const {normalizeCommandStyles,normalizeStyleName,weightAt}=model;
  assert.deepEqual([weightAt(0,118),weightAt(9,118),weightAt(39,118),weightAt(109,118),weightAt(119,118)],[0,0,30,100,100]);
  assert.equal(weightAt(15,18),null);
  assert.equal(normalizeStyleName('  天魔  '),'天魔');
  for(const invalid of ['','a b','-lora','a:0.5','天魔。','a'.repeat(33)])assert.equal(normalizeStyleName(invalid),'',invalid);
  assert.deepEqual(normalizeCommandStyles([pick('天魔',200),pick('天魔',60),pick('宫崎駿',-20),pick('不:合法',55)]),[pick('天魔',100),pick('宫崎駿',0)]);
});

async function mount(t,initial='原文 -人手写',{width=206,height=365,fontScale=2,seed=[]}={}){
  let stored=JSON.stringify(seed),fail=false,writeGate=null,writes=0,prompt=initial,updates=[],generated=0,root=null;
  const {rn,emitBack,emitKeyboard}=makeRN({});
  rn.useWindowDimensions=()=>({width,height,fontScale,scale:1});
  rn.NativeModules.StudioResources={
    async loadPromptCommandStyles(){return stored;},
    async savePromptCommandStyles(next){++writes;if(writeGate)await writeGate;if(fail)throw Error('write failed');stored=next;return 'true';},
  };
  const [{default:Home},{GoSheetHost},{Ink}]=loadSource(rn,['ui/Home.js','ui/GoSheet.js','ui/kit.js']);
  const settings={fluidMotion:false,reduceMotion:true},base={provider:'agnes',profile:{model:work.model,ratio:'1:1',size:'1K'},cap:{maxRefs:3,models:[work.model]},
    mode:{outputFormat:'png'},lens:{label:'默认'},refs:[],ready:true,setPrompt:text=>{updates.push(text);prompt=text;root.update(element());}};
  const element=()=>h(GoSheetHost,{reducedMotion:true},h(Ink,{settings},h(Home,{s:{...base,prompt},open:()=>{},onOpen:()=>{},onMain:()=>{++generated;}})));
  const make=async()=>{await act(async()=>{root=renderer.create(element());});};
  const one=id=>{const nodes=all(id);assert.equal(nodes.length,1,id);return nodes[0];};
  const all=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const invoke=async(id,key,...args)=>{await act(async()=>one(id).props[key](...args));};
  const press=async id=>{assert.notEqual(one(id).props.disabled,true,id);await invoke(id,'onPress');};
  await make();t.after(()=>act(()=>root.unmount()));
  return {one,all,press,invoke,updates,back:()=>act(()=>assert.equal(emitBack(),true)),keyboard:name=>act(()=>emitKeyboard(name)),
    setFailure:v=>{fail=v;},holdWrites:()=>{let resolve;writeGate=new Promise(r=>{resolve=r;});return()=>{writeGate=null;resolve();};},
    state:()=>({stored,writes,prompt,generated}),reopen:async()=>{await act(()=>root.unmount());await make();}};
}

const pointer=(x,y,base=100)=>({nativeEvent:{locationX:x,pageX:base+x,pageY:y,touches:[{}]}});
const layout=width=>({nativeEvent:{layout:{width}}});
const adjust=name=>({nativeEvent:{actionName:name}});

test('narrow reduced-motion Home mounts bottom sheet; saves styles, adjusts real position, and only appends selected commands',async t=>{
  const v=await mount(t);
  const open=async()=>{await v.press('home-commands');assert.ok(v.one('home-command-sheet'));};
  const add=async name=>{await v.press('command-new-style');await v.invoke('command-style-name','onChangeText',name);await v.press('command-save-style');};
  await open();
  const sheetStyle=Object.assign({},...v.one('home-command-sheet').props.style.filter(Boolean));
  assert.equal(sheetStyle.height,365);
  assert.equal(sheetStyle.backgroundColor,'#eef5f4');
  assert.ok(sheetStyle.transform.some(transform=>'translateY' in transform));
  assert.equal(v.one('home-commands').props.accessibilityState.expanded,true);
  assert.equal(v.one('go-sheet-underlay').props.importantForAccessibility,'no-hide-descendants');
  assert.equal(v.one('command-apply').props.disabled,true);
  await v.press('command-toggle-prompt');
  assert.equal(v.one('command-toggle-prompt').props.accessibilityState.checked,true);
  await add('天魔');await add('MJ');
  assert.equal(v.one('command-toggle-style-天魔').props.accessibilityState.checked,false);
  assert.deepEqual(JSON.parse(v.state().stored),[pick('天魔',30),pick('MJ',30)]);
  assert.deepEqual(v.updates,[],'saving a name must not edit the prompt');
  await v.press('command-toggle-style-天魔');await v.press('command-toggle-style-MJ');
  const slider='command-slider-style-MJ';
  assert.equal(v.one(slider).props.accessibilityRole,'adjustable');
  assert.equal(v.one(slider).props.accessibilityValue.text,'0.3');
  await v.invoke(slider,'onLayout',layout(118));
  await v.invoke(slider,'onTouchStart',pointer(39,55));
  assert.equal(v.one(slider).props.onMoveShouldSetResponder(pointer(40,77)),false,'vertical swipes remain scroll gestures');
  await v.invoke(slider,'onTouchEnd',pointer(40,77));
  assert.equal(v.one(slider).props.accessibilityValue.text,'0.3');
  await v.invoke(slider,'onTouchStart',pointer(39,55));
  assert.equal(v.one(slider).props.onMoveShouldSetResponder(pointer(69,56)),true);
  await v.invoke(slider,'onResponderGrant',pointer(69,56));
  await v.invoke(slider,'onResponderMove',pointer(109,57));
  assert.equal(v.one(slider).props.accessibilityValue.text,'1');
  await v.invoke(slider,'onResponderRelease',pointer(69,56));
  assert.equal(v.one(slider).props.accessibilityValue.text,'0.6');
  await v.invoke(slider,'onAccessibilityAction',adjust('increment'));
  assert.equal(v.one(slider).props.accessibilityValue.text,'0.65');
  await v.invoke(slider,'onAccessibilityAction',adjust('decrement'));
  assert.equal(v.one(slider).props.accessibilityValue.text,'0.6');
  await v.press('command-apply');
  assert.equal(v.all('home-command-sheet').length,0);
  assert.deepEqual(v.updates,['原文 -人手写 -prompt -lora 天魔:0.3 MJ:0.6']);
  assert.equal(v.one('home-prompt').props.value,v.updates[0]);
  assert.equal(v.state().generated,0);
  await v.reopen();await open();
  assert.ok(v.one('command-toggle-style-天魔'));assert.ok(v.one('command-toggle-style-MJ'));
  await v.press('command-toggle-prompt');await v.press('command-toggle-style-天魔');await v.press('command-apply');
  assert.equal(v.updates.length,1,'unchanged flags and names do not update the draft again');
});

test('Home keeps full pre-existing over-limit text visible without raising its allowed length',async t=>{
  const raw='雨'.repeat(12001),v=await mount(t,raw);
  assert.equal(v.one('home-prompt').props.value,raw);
  assert.equal(v.one('home-prompt').props.maxLength,raw.length);
  await v.press('home-commands');await v.press('command-toggle-prompt');await v.press('command-apply');
  assert.ok(v.one('command-apply-error'));assert.deepEqual(v.updates,[]);
});

test('cancel, Back, persistence failure, and over-limit apply never write the draft or launch Generate',async t=>{
  const v=await mount(t,'雨'.repeat(12000));
  await v.press('home-commands');await v.press('command-toggle-prompt');await v.press('command-apply');
  assert.ok(v.one('command-apply-error'));assert.deepEqual(v.updates,[]);
  await v.press('command-new-style');
  await v.invoke('command-style-name','onChangeText','天:魔');await v.press('command-save-style');
  assert.ok(v.one('command-style-error'));assert.equal(v.state().writes,0);
  v.setFailure(true);await v.invoke('command-style-name','onChangeText','天魔');await v.press('command-save-style');
  assert.ok(v.one('command-style-error'));assert.equal(v.state().writes,1);assert.equal(v.state().stored,'[]');
  await v.press('command-discard-style');assert.equal(v.all('command-style-manager').length,0);
  await v.press('command-cancel');assert.equal(v.all('home-command-sheet').length,0);
  await v.press('home-commands');assert.equal(v.one('command-toggle-prompt').props.accessibilityState.checked,false);
  assert.equal(v.all('command-toggle-style-天魔').length,0);
  await v.keyboard('keyboardDidShow');await v.keyboard('keyboardDidHide');await v.back();
  assert.equal(v.all('home-command-sheet').length,0);
  assert.deepEqual(v.updates,[]);assert.equal(v.state().prompt.length,12000);assert.equal(v.state().generated,0);
});

const flattenStyle=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));

test('narrow large-font LoRA rows keep the full accessible name and isolate the same-row strength slider',async t=>{
  const name='山水'.repeat(16),v=await mount(t,undefined,{seed:[pick(name,30)]});
  await v.press('home-commands');
  const row=v.one(`command-style-row-${name}`),toggle=v.one(`command-toggle-style-${name}`),slider=v.one(`command-slider-style-${name}`);
  assert.equal(flattenStyle(row.props.style).flexDirection,'row');
  assert.equal(flattenStyle(row.props.style).flexWrap,'nowrap');
  assert.equal(flattenStyle(row.props.style).alignItems,'center');
  assert.equal(row.children.length,2);
  assert.ok(row.children[0].findAll(node=>node===toggle).length,'checkbox is in the left child');
  assert.ok(row.children[1].findAll(node=>node===slider).length,'slider is in the right sibling, not inside the checkbox');
  assert.equal(toggle.props.accessibilityLabel,name);
  const label=toggle.findAll(node=>node.type==='Text'&&node.props.children===name)[0];
  assert.equal(label.props.numberOfLines,1);
  assert.equal(label.props.ellipsizeMode,'tail');
  assert.equal(slider.props.accessibilityLabel,`${name} 强度`);
  assert.equal(flattenStyle(slider.parent.props.style).flexDirection,'row');
  assert.equal(flattenStyle(slider.parent.props.style).flexWrap,'nowrap');
  const reading=slider.parent.children.find(node=>node.type==='Text');
  assert.equal(reading.props.numberOfLines,1);
  await v.invoke(slider.props.testID,'onLayout',layout(88));
  await v.invoke(slider.props.testID,'onTouchStart',pointer(76,52));
  await v.invoke(slider.props.testID,'onTouchEnd',pointer(76,52));
  assert.equal(slider.props.accessibilityValue.text,'0.96');
  assert.equal(toggle.props.accessibilityState.checked,false);
  assert.equal(v.one('command-apply').props.disabled,true);
});

test('plus can delete at capacity, persists only confirmed changes and clears the deleted choice',async t=>{
  const seed=[pick('天魔',30),...Array.from({length:23},(_,i)=>pick(`风格${i}`,40))];
  const prompt='原文含「天魔」字样，普通 -lora 天魔:0.1 描述 -lora 天魔:0.3';
  const v=await mount(t,prompt,{seed});
  await v.press('home-commands');
  await v.press('command-toggle-style-天魔');
  await v.invoke('command-slider-style-天魔','onAccessibilityAction',adjust('increment'));
  await v.press('command-new-style');
  assert.ok(v.one('command-style-manager'));
  assert.equal(v.all('command-style-name').length,0,'adding is blocked at capacity, not management');
  await v.press('command-delete-style-天魔');
  assert.equal([v.one('command-delete-name').props.children].flat().join(''),'「天魔」');
  const style=id=>Object.assign({},...[v.one(id).props.style].flat(Infinity).filter(Boolean));
  for(const id of ['command-delete-cancel','command-delete-confirm']){
    assert.ok(style(id).minHeight>=48);assert.equal(style(`${id}-face`).borderRadius,999);
  }
  assert.equal(style('command-delete-confirm-face').backgroundColor,'#a54743','shares the light destructive role with task confirmation');
  assert.notEqual(style('command-delete-cancel-face').backgroundColor,style('command-delete-confirm-face').backgroundColor);
  assert.equal(v.state().writes,0);
  await v.press('command-delete-cancel');
  assert.equal(v.all('command-style-delete-confirmation').length,0);
  assert.equal(v.state().writes,0);
  assert.equal(v.one('command-toggle-style-天魔').props.accessibilityState.checked,true);
  await v.press('command-delete-style-天魔');
  await v.press('command-delete-confirm');
  assert.equal(v.all('command-style-delete-confirmation').length,0);
  assert.ok(v.one('command-style-name'));
  assert.equal(v.one('command-style-name').props.autoFocus,undefined,'management does not open the keyboard automatically');
  assert.deepEqual(JSON.parse(v.state().stored),seed.slice(1));
  assert.equal(v.all('command-toggle-style-天魔').length,0);
  assert.equal(v.one('command-apply').props.disabled,true);
  assert.deepEqual(v.updates,[]);
  assert.equal(v.state().prompt,prompt);
  await v.invoke('command-style-name','onChangeText','天魔');await v.press('command-save-style');
  assert.equal(v.one('command-toggle-style-天魔').props.accessibilityState.checked,false);
  assert.equal(v.one('command-slider-style-天魔').props.accessibilityValue.text,'0.3');
  await v.invoke('command-toggle-style-天魔','onLongPress');await v.press('command-delete-confirm');
  await v.reopen();await v.press('home-commands');
  assert.equal(v.all('command-toggle-style-天魔').length,0);
  assert.ok(v.one('command-toggle-style-风格22'));
  assert.equal(v.state().generated,0);
});

test('long-press never selects a LoRA; Back cancels and failed deletes stay retryable with one write at a time',async t=>{
  const v=await mount(t,undefined,{seed:[pick('天魔',30)]});
  await v.press('home-commands');
  await v.invoke('command-toggle-style-天魔','onLongPress');
  assert.ok(v.one('command-style-delete-confirmation'));
  assert.equal(v.one('command-toggle-style-天魔').props.accessibilityState.checked,false);
  await v.back();
  assert.equal(v.all('command-style-delete-confirmation').length,0);
  assert.equal(v.state().writes,0);
  await v.invoke('command-toggle-style-天魔','onAccessibilityAction',adjust('longpress'));
  v.setFailure(true);
  await v.press('command-delete-confirm');
  assert.ok(v.one('command-delete-error'));
  assert.equal(v.state().writes,1);
  assert.deepEqual(JSON.parse(v.state().stored),[pick('天魔',30)]);
  v.setFailure(false);
  const release=v.holdWrites(),confirm=v.one('command-delete-confirm').props.onPress;
  let pending;
  await act(async()=>{pending=confirm();confirm();});
  assert.equal(v.state().writes,2);
  assert.equal(v.one('command-delete-confirm').props.disabled,true);
  assert.equal(v.one('command-delete-cancel').props.disabled,true);
  await v.back();assert.ok(v.one('command-style-delete-confirmation'));
  await act(async()=>{release();await pending;});
  assert.equal(v.all('command-style-delete-confirmation').length,0);
  assert.equal(v.all('command-toggle-style-天魔').length,0);
  assert.deepEqual(JSON.parse(v.state().stored),[]);
  assert.deepEqual(v.updates,[]);
});
