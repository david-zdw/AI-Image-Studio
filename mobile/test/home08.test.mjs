import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,sample,work} from './support/studioMounted.mjs';

const {act}=renderer,h=React.createElement;
const styleOf=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
async function mount(t,options={}) {
  const {rn,emitKeyboard}=makeRN({}),seen=[],selection=[];
  let viewport={width:393,height:826,fontScale:1,scale:1,...options.viewport};
  const screen=options.screen||{width:393,height:826};
  rn.useWindowDimensions=()=>viewport;rn.Dimensions={get:()=>screen};
  let nativeIme,imeSamples=0;
  if(options.androidVersion){
    rn.Platform.Version=options.androidVersion;
    rn.DeviceEventEmitter={addListener:(name,fn)=>{assert.equal(name,'studioImeVisibility');nativeIme=fn;return {remove:()=>{nativeIme=undefined;}};}};
    rn.NativeModules.StudioImeWindow={observeWindow(){imeSamples++;nativeIme(false);},refreshWindow(){imeSamples++;},stopWindow(){}};
  }
  const nativeDismiss=rn.Keyboard.dismiss;rn.Keyboard.dismiss=()=>{seen.push('dismiss');nativeDismiss();};
  const [{default:Home},{GoSheetHost}]=loadSource(rn,['ui/Home.js','ui/GoSheet.js']);
  let root,focused=false;
  const s={refs:[],profile:{model:work.model,ratio:'1:1',size:'1K'},provider:'agnes',prompt:'',
    stage:'',pending:null,ready:true,booting:false,lens:{label:'默认'},mode:{outputFormat:'png'},cap:{maxRefs:3,models:[work.model],ratios:['1:1'],sizes:['1K']},
    onTask:()=>seen.push('task'),onNewDraft:()=>seen.push('draft'),...options.s};
  s.setPrompt=value=>{s.prompt=value;render();};
  const props={overlay:null,onMain:()=>seen.push('prepare'),open:name=>seen.push(name),onOpen:name=>seen.push(name)};
  const element=()=>h(GoSheetHost,{reducedMotion:true},h(Home,{...props,s:{...s}})),render=()=>root.update(element());
  await act(async()=>{root=renderer.create(element(),{createNodeMock:n=>n.props.testID==='home-prompt'?{isFocused:()=>focused,setSelection:(...args)=>selection.push(args)}:{}});});
  t.after(()=>act(async()=>root.unmount()));
  const all=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const get=id=>{assert.equal(all(id).length,1,`expected one ${id}`);return all(id)[0];};
  const press=id=>act(async()=>{assert.equal(!!get(id).props.disabled,false);await get(id).props.onPress();});
  const event=(id,name,arg)=>act(async()=>{get(id).props[name](arg);});
  const input='home-prompt';
  return {all,get,press,event,s,seen,selection,style:()=>styleOf(get(input).props.style),
    async focus(){focused=true;await event(input,'onFocus');},async blur(){focused=false;await event(input,'onBlur');},
    async keyboard(name){await act(async()=>emitKeyboard(name));},
    async nativeKeyboard(visible){await act(async()=>nativeIme(visible));},get imeSamples(){return imeSamples;},
    async update(patch){Object.assign(props,patch);await act(async()=>render());},
    async geometry(next){viewport={...viewport,...next};await act(async()=>render());},
    async setSelection(start,end=start){await event(input,'onSelectionChange',{nativeEvent:{selection:{start,end}}});},
    async write(value){await event(input,'onChangeText',value);},
  };
}

test('Home expands idle writing, constrains visible IME, and preserves the native editor/caret across Back',async t=>{
  const prompt=['开头','第二行','第三行','第四行','第五行'].join('\n');
  const v=await mount(t,{s:{prompt}}),input=v.get('home-prompt');
  assert.equal(v.style().height,344);
  assert.equal(v.get('home-prompt-opening').findByType('Text').props.numberOfLines,14);
  await v.event('home-prompt','onContentSizeChange',{nativeEvent:{contentSize:{height:500}}});
  assert.equal(v.style().height,416);
  assert.equal(v.get('home-prompt-opening').findByType('Text').props.numberOfLines,17);
  await v.focus();assert.equal(v.style().height,416);await v.setSelection(3,7);
  await v.keyboard('keyboardDidShow');assert.equal(v.style().height,152);
  await v.geometry({height:327});assert.equal(v.style().height,104);
  assert.ok(v.get('home-options'));assert.ok(v.get('home-lens'));assert.ok(v.get('home-run'));
  await v.keyboard('keyboardDidHide');await v.geometry({height:826});assert.equal(v.style().height,416);
  assert.equal(v.get('home-prompt'),input);assert.equal(input.props.selection,undefined);assert.deepEqual(v.selection,[]);
  await v.event('home-prompt','onPressIn');assert.equal(v.style().height,416);
  await v.keyboard('keyboardDidShow');assert.equal(v.style().height,152);
  await v.press('home-editor-outside');assert.equal(v.seen.at(-1),'dismiss');assert.equal(v.style().height,416);
  await v.blur();assert.equal(v.style().height,416);assert.equal(v.s.prompt,prompt);
  await v.focus();await v.write(prompt+'!'); // Physical typing on a focused input does not imply IME visibility.
  assert.equal(v.all('home-editor-outside').length,0);assert.equal(v.style().height,416);
  assert.equal(v.s.prompt,prompt+'!');assert.equal(v.get('home-prompt'),input);assert.deepEqual(v.selection,[]);
});

test('channel content preserves pending and failed writes, then closes only after a durable model choice',async t=>{
  const {rn}=makeRN({}),{ChannelPage}=loadSource(rn,'ui/HomeSides.js');
  const model=work.model,profile={model},cap={models:[model]};
  let root,reject,succeed,pending,closed=0;
  const props={s:{provider:'agnes',profile,cap},onDone:()=>{closed++;},onChoose:()=>new Promise((_,no)=>{reject=no;})};
  const element=()=>h(ChannelPage,props);
  await act(async()=>{root=renderer.create(element());});t.after(()=>act(()=>root.unmount()));
  const get=id=>root.root.find(n=>typeof n.type==='string'&&n.props.testID===id),choice=`home-channel-model-${model}`;
  const press=id=>act(()=>{pending=get(id).props.onPress();});
  await press(choice);
  assert.equal(closed,0);assert.equal(get('home-channel-provider-openai').props.disabled,true);
  await act(async()=>{reject(Error('设置未保存'));await pending;});
  assert.equal(closed,0);assert.equal(get('home-channel-provider-openai').props.disabled,false);
  assert.ok(root.root.find(n=>n.type==='Text'&&n.children.join('').includes('设置未保存')));
  props.onChoose=()=>new Promise(yes=>{succeed=yes;});await act(()=>root.update(element()));
  await press(choice);assert.equal(closed,0);
  await act(async()=>{succeed();await pending;});assert.equal(closed,1);
});

test('typed @ and dedicated key use real draft refs, preserve suffix and set the native caret once',async t=>{
  const v=await mount(t,{s:{prompt:'雨声远山',refs:[sample]}});
  await v.focus();await v.setSelection(2);await v.write('雨声@远山');
  assert.ok(v.get('home-mention-suggestions'));await v.setSelection(3);
  await v.press('home-mention-ref-1');assert.equal(v.s.prompt,'雨声 @参考图1 远山');
  assert.deepEqual(v.selection,[[9,9]]);assert.equal(v.all('home-mention-suggestions').length,0);
  await v.setSelection(0,2);await v.press('home-mention');await v.press('home-mention-ref-1');
  assert.equal(v.s.prompt,'@参考图1 @参考图1 远山');assert.deepEqual(v.selection.at(-1),[5,5]);
});

test('Android 10 native window IME reports actual visibility without JS keyboard callbacks and restores the focused editor',async t=>{
  const v=await mount(t,{androidVersion:29});
  const input=v.get('home-prompt');await v.focus();
  assert.equal(v.imeSamples,1);assert.equal(v.style().height,344);
  await v.geometry({height:401});await v.nativeKeyboard(true);assert.equal(v.style().height,104);
  assert.ok(v.get('home-editor-outside'));
  await v.nativeKeyboard(false);await v.geometry({height:826});assert.equal(v.style().height,344);
  assert.equal(v.all('home-editor-outside').length,0);assert.equal(v.get('home-prompt'),input);assert.deepEqual(v.selection,[]);
});

test('options, lens and empty @ stay reachable at large type; pending taps reach controller',async t=>{
  const v=await mount(t,{viewport:{width:850,height:369,fontScale:1.75},screen:{width:850,height:393},s:{pending:{phase:'download'}}});
  assert.equal(v.style().height,92);assert.equal(v.all('home-parameter-rail').length,0);
  const siblings=v.get('home-composer').children.map(n=>n.props?.testID);
  assert.deepEqual(siblings.slice(-2),['home-writing-pane','home-dock-row']);
  assert.equal(v.get('home-options').props.accessibilityLabel,'出图参数，1:1 · 1K');
  await v.press('home-options');assert.equal(v.seen.at(-1),'options');
  await v.press('home-lens');assert.equal(v.seen.at(-1),'lens');
  await v.press('home-mention');await v.press('home-mention-add-ref');assert.equal(v.seen.at(-1),'add-ref');
  await v.press('home-run');assert.equal(v.seen.at(-1),'prepare');
  await v.press('home-task');assert.equal(v.seen.at(-1),'task');
  await v.press('home-new-draft');assert.equal(v.seen.at(-1),'draft');
});
