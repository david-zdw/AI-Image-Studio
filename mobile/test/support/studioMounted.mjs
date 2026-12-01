import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import renderer from 'react-test-renderer';
import {transformSync} from '@babel/core';

const require = createRequire(import.meta.url);
const src = fileURLToPath(new URL('../../src/', import.meta.url));
const babel = ['@babel/plugin-transform-react-jsx', '@babel/plugin-transform-modules-commonjs'].map(x => require.resolve(x));
const compiled = new Map();
const h = React.createElement;
const {act} = renderer;
const noop = () => {};
const subscription = () => ({remove: noop});
const json = JSON.stringify;
const clone = value => structuredClone(value);

const media = n => {
  const id=`0000000${n}-0000-4000-8000-000000000001`;
  return {file:`${id}.jpg`,uri:`file:///studio/${id}.jpg`,thumb:`file:///studio/${id}-thumb.jpg`,width:800,height:400,bytes:4200,mime:'image/jpeg'};
};
export const sample=media(1), libraryMedia=media(2), markedMedia=media(3);
export const work={id:'original-work',provider:'agnes',model:'agnes-image-2.5-flash',prompt:'原始作品描述',at:1730000000000,media:media(4)};

export function deferred() {
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}

export function fakeNative({pending = null, jobs = [], history = [], settings = {}, draft = null, key = false, keyLookup, generate, retrieve, ack, beforeAdmission, waiting=[]} = {}) {
  const journal = clone({settings, history, pending, jobs, draft, waiting}); let nextTicket=0;
  const calls = {enqueue:[], ack:[], post:[], get:[], retrieve:0, settings:[], draft:[], sample:0, annotations:[], keys:[], connections:[], models:[], state:0, forget:0};
  const keys = new Map(), inFlight = new Map();
  const images = new Map([sample,libraryMedia,markedMedia,...history.map(it=>it.media)].map(m=>[m.file,m]));
  const scope = (id, base) => `${id}:${new URL(base).origin}`;
  const keep = item => {images.set(item.media.file,item.media); journal.history = [item, ...journal.history.filter(it=>it.id!==item.id)];};
  const jobFor = id => journal.jobs.find(job=>job.id===id);
  const drop = id => {journal.jobs=journal.jobs.filter(job=>job.id!==id);};
  const active = job => ['queued','generating','retrieving'].includes(job?.phase);
  let foreground=true;
  async function admitTicket(plan,meta,ticket){
    const entry=journal.waiting.find(e=>e.ticket===ticket);
    assert.ok(entry&&!entry.invalid&&!jobFor(ticket),'submit a valid native ticket once');
    assert.ok(generate,'Unexpected native generation at the simulated POST boundary');
    journal.waiting=journal.waiting.filter(e=>e!==entry);
    const job={id:ticket,phase:'generating',meta,provider:meta.provider,startedAt:Date.now(),canRetrieve:false};
    journal.jobs.push(job);calls.post.push({ticket,plan,meta});
    const completion=(async()=>{
      try {
        const result=await generate(plan,meta,ticket);
        if(result.status==='ready'){keep(result.item);drop(ticket);}
        else if(result.status==='download')Object.assign(job,{phase:'download',canRetrieve:true});
        else if(result.status==='unknown')Object.assign(job,{phase:'unknown',canRetrieve:false});
        else throw Error(`Unsupported simulated network result ${result.status}`);
      }catch(error){Object.assign(job,{phase:error?.status>=400&&error.status<500&&error.status!==408?'failed':'unknown',error:error.message,canRetrieve:false});}
      finally{inFlight.delete(ticket);}
    })();
    inFlight.set(ticket,completion);
    const receipt={id:ticket,phase:'generating'};
    await ack?.(receipt);calls.ack.push(receipt);return receipt;
  }
  const native = {
    async state(){calls.state++; const {settings,history,pending,jobs} = journal; return json({settings,history,pending,jobs});},
    setForeground(value){foreground=value;},
    async saveConnection(id,raw,secret,confirmedOrigin){
      const settings=typeof raw==='string'?JSON.parse(raw):raw;
      const profile=settings.providers?.[id]??settings.profile??settings;
      const dest=scope(id,profile.baseUrl);
      if(secret){keys.set(dest,true);calls.keys.push({dest,present:true});}
      calls.connections.push({id,dest,present:!!secret,confirmedOrigin});
      journal.settings=clone(settings);calls.settings.push(clone(settings));
      return json(settings);
    },
    async loadDraft(){const d=journal.draft;return json(d ? {...d,refs:(d.refs||[]).map(slot=>({...images.get(slot.file),...slot}))} : d);},
    async saveDraft(data){journal.draft=JSON.parse(data); calls.draft.push(clone(journal.draft));},
    async saveSettings(data){journal.settings=JSON.parse(data); calls.settings.push(clone(journal.settings));},
    async keyStatus(id,base){return keyLookup ? keyLookup(id,base) : keys.get(scope(id,base)) ?? key;},
    async saveKey(id,base,secret){const dest=scope(id,base); keys.set(dest,!!secret); calls.keys.push({dest,present:!!secret});},
    async models(data){calls.models.push(JSON.parse(data)); return json(['fixture-model']);},
    async pick(){return json([libraryMedia]);},
    async sample(){calls.sample++; return json(sample);},
    async annotate(file, points){calls.annotations.push({file, points:JSON.parse(points)}); return json(markedMedia);},
    async loadWaiting(){return json(journal.waiting);},
    async enqueue(raw){
      const {plan,...snapshot}=JSON.parse(raw);assert.ok(plan.url);
      if(journal.waiting.length>=8)throw Error('最多可等待 8 笔任务');
      let ticket;
      do ticket=`fixture-ticket-${++nextTicket}`;while(jobFor(ticket)||journal.waiting.some(e=>e.ticket===ticket));
      const entry={ticket,createdAt:Date.now(),snapshot};
      journal.waiting.push(entry);calls.enqueue.push(clone(entry));return json(entry);
    },
    async cancelWaiting(ticket){const i=journal.waiting.findIndex(e=>e.ticket===ticket);if(i<0)return false;journal.waiting.splice(i,1);return true;},
    async submitConfirmed(raw){
      assert.equal(foreground,true,'only an explicit foreground tap can submit');
      const {plan,input,id,refs,parentId}=JSON.parse(raw),{ticket}=JSON.parse(await native.enqueue(raw));
      // This pause is inside the native owner, not a JS continuation permission.
      await beforeAdmission?.(ticket);
      const options=Object.fromEntries(['model','size','ratio','quality','complexity','outputFormat','frameCount','frameDurationMs'].filter(k=>input[k]!==undefined).map(k=>[k,input[k]]));
      const meta={provider:id,prompt:input.prompt.trim(),model:plan.model,ratio:plan.ratio,size:plan.size,quality:plan.quality,referenceCount:refs.length,parentId,options};
      return json({ticket,receipt:await admitTicket(plan,meta,ticket)});
    },
    async generateQueued(data,details,ticket){
      assert.equal(foreground,true,'JS must not initiate a POST while backgrounded');
      return json(await admitTicket(JSON.parse(data),JSON.parse(details),ticket));
    },
    async retrieveJob(id){
      const job=jobFor(id);
      assert.equal(job?.phase,'download');assert.equal(job.canRetrieve,true);
      assert.ok(retrieve,'Unexpected native retrieval at the simulated GET boundary');
      calls.get.push(id);calls.retrieve++;
      job.phase='retrieving';
      try{const item=await retrieve(calls.retrieve,id);keep(item);drop(id);return json(item);}
      catch(error){Object.assign(job,{phase:'download',error:error.message});throw error;}
    },
    async forgetJob(id){
      const job=jobFor(id);
      if(!job||active(job))return false;
      calls.forget++;drop(id);return true;
    },
    async generate(data, details){
      const plan=JSON.parse(data), meta=JSON.parse(details);
      calls.post.push({plan,meta});
      assert.ok(generate,'Unexpected native generation at the simulated POST boundary');
      journal.pending={phase:'unknown',meta};
      let result;
      try{result=await generate(plan,meta);}
      catch(error){
        // Mirrors StudioHttp clearing rejected HTTP responses except timeout.
        if(error?.status>=400&&error.status<500&&error.status!==408)journal.pending=null;
        throw error;
      }
      if(result.status==='download') journal.pending={phase:'download',meta,requestMs:543};
      if(result.status==='ready') keep(result.item);
      return json(result);
    },
    async retrieve(){
      calls.retrieve++;
      assert.equal(journal.pending?.phase,'download');
      const it=await retrieve(calls.retrieve); keep(it);journal.pending=null;return json(it);
    },
    async forgetPending(){calls.forget++;journal.pending=null;},
    async remove(id){journal.history=journal.history.filter(it=>it.id!==id);},
    async removeWorks(raw){const ids=new Set(JSON.parse(raw));const removed=journal.history.filter(it=>ids.has(it.id)).map(it=>it.id);journal.history=journal.history.filter(it=>!ids.has(it.id));return json(removed);},
    async exportImage(){return false;},
    async copyImage(){return true;},
    async shareImage(){return true;},
    async copyText(){return true;},
  };
  return {native,journal,calls};
}

export function makeRN(native) {
  const alerts=[], toasts=[], lifecycle=new Set(), backHandlers=new Set(), keyboardHandlers=new Map();
  const rn=Object.fromEntries(['View','Text','TextInput','ScrollView','Image','KeyboardAvoidingView','StatusBar','ActivityIndicator','Switch'].map(name=>[name,name]));
  const listen=(list,fn)=>{list.add(fn);return {remove:()=>list.delete(fn)};};
  const animation=(value,config)=>({start:()=>value.setValue(config.toValue),stop:noop});
  const renderSlot=slot=>typeof slot==='function'?h(slot):slot;
  class Value {
    constructor(value){this.value=value;}
    setValue(value){this.value=value;}
    stopAnimation(){}
    interpolate(){return this.value;}
  }
  let keyboardVisible=false;
  const emitKeyboard=(name,event={})=>{keyboardVisible=name.endsWith('Show');for(const fn of keyboardHandlers.get(name)||[])fn(event);};
  Object.assign(rn, {
    Alert:{alert:(title,message,buttons,options)=>alerts.push({title,message,buttons,options})},
    AppState:{currentState:'active',addEventListener:(name,fn)=>{assert.equal(name,'change');return listen(lifecycle,fn);}},
    BackHandler:{addEventListener:(name,fn)=>{assert.equal(name,'hardwareBackPress');return listen(backHandlers,fn);}},
    Keyboard:{dismiss:()=>{if(keyboardVisible)emitKeyboard('keyboardDidHide');},isVisible:()=>keyboardVisible,addListener:(name,fn)=>{
      if(!keyboardHandlers.has(name))keyboardHandlers.set(name,new Set());
      return listen(keyboardHandlers.get(name),fn);
    }}, Platform:{OS:'android',Version:34}, ToastAndroid:{LONG:1,show:text=>toasts.push(text)},
    AccessibilityInfo:{addEventListener:subscription,isReduceMotionEnabled:async()=>true},
    Animated:{Value,View:'AnimatedView',timing:animation,spring:animation},
    Easing:{out:fn=>fn,cubic:noop}, StyleSheet:{absoluteFillObject:{position:'absolute',top:0,left:0,right:0,bottom:0},hairlineWidth:1,create:x=>x},
    useWindowDimensions:()=>({width:330,height:550,fontScale:1.4,scale:1}),useColorScheme:()=> 'light',
    PanResponder:{create:panHandlers=>({panHandlers})}, NativeModules:{Studio:native},
    Pressable:({children,...props})=>h('Pressable',props,typeof children==='function'?children({pressed:false}):children),
    Modal:({children,...props})=>props.visible?h('Modal',props,children):null,
    FlatList:React.forwardRef(({data,renderItem,keyExtractor,ListEmptyComponent,ListHeaderComponent,ListFooterComponent,...props},ref)=>{
      React.useImperativeHandle(ref,()=>({scrollToOffset:noop}));
      return h('FlatList',props,renderSlot(ListHeaderComponent),
        data.length?data.map((item,index)=>h(React.Fragment,{key:keyExtractor(item,index)},renderItem({item,index}))):renderSlot(ListEmptyComponent),
        renderSlot(ListFooterComponent));
    }),
  });
  return {rn,alerts,toasts,emitKeyboard,emitAppState:state=>{rn.AppState.currentState=state;native.setForeground?.(state==='active');for(const fn of lifecycle) fn(state);},
    emitBack:()=>[...backHandlers].reverse().some(fn=>fn()===true)};
}

export function loadSource(rn, relative) {
  const modules=new Map();
  function load(file) {
    if (!extname(file)) file+='.js';
    if (/\.(png|jpe?g|webp)$/.test(file)) {
      assert.ok(existsSync(file), `Missing static image ${file}`);
      return `asset:${file.split(sep).pop()}`;
    }
    assert.ok(file.startsWith(src.endsWith(sep)?src:src+sep), `Outside mobile/src: ${file}`);
    if (modules.has(file)) return modules.get(file).exports;
    if (extname(file)==='.json') {
      const data=JSON.parse(readFileSync(file,'utf8'));
      modules.set(file,{exports:data});
      return data;
    }
    if (!compiled.has(file)) {
      const {code}=transformSync(readFileSync(file,'utf8'),{filename:file,babelrc:false,configFile:false,plugins:babel});
      compiled.set(file,compileFunction(code,['module','exports','require'],{filename:file}));
    }
    const module={exports:{}};
    modules.set(file,module);
    compiled.get(file)(module,module.exports,id=>{
      if(id==='react') return React;
      if(id==='react-native') return rn;
      if(id.startsWith('.')) return load(resolve(dirname(file),id));
      throw Error(`Unexpected module ${id} in ${file}`);
    });
    return module.exports;
  }
  // A real entry graph shares its context providers across all three roots.
  return Array.isArray(relative) ? relative.map(id=>load(resolve(src,id))) : load(resolve(src,relative));
}

// Catalog UI is outside this harness; only its real contract with Studio is driven.
function LibraryPanel({initialTab,onClose,onPrompt,onReference}) {
  return h('Modal',{visible:true,testID:`fixture-library-${initialTab}`,onRequestClose:onClose},
    h('Pressable',{testID:'fixture-library-prompt',onPress:async()=>{if(await onPrompt('词库追加：蓝色山脊',{ratio:'1:1'})!==false)onClose();}}),
    h('Pressable',{testID:'fixture-library-reference',onPress:async()=>{if(await onReference(libraryMedia)!==false)onClose();}}),
    h('Pressable',{testID:'fixture-library-close',onPress:onClose}));
}

export const inspirationPrompt='灵感替换：细雨落在玻璃上';
function InspirationPage({active,bottomInset,onPrompt,onOpenLibrary}) {
  const [preview,setPreview]=React.useState(false);
  return h('InspirationFixture',{testID:'fixture-inspiration-page',active,bottomInset},
    h('Pressable',{testID:'fixture-inspiration-case',onPress:()=>setPreview(true)}),
    preview&&h('Modal',{visible:true,onRequestClose:()=>setPreview(false),testID:'fixture-inspiration-detail'},
      h('Pressable',{testID:'fixture-inspiration-adopt',onPress:()=>{setPreview(false);return onPrompt(inspirationPrompt);}})),
    h('Pressable',{testID:'fixture-inspiration-library',onPress:()=>onOpenLibrary('prompts')}));
}

function visible(node){
  const styleHidden=style=>Array.isArray(style)?style.some(styleHidden):style?.display==='none';
  for(let p=node;p;p=p.parent){
    if(typeof p.type!=='string')continue;
    if(styleHidden(p.props.style)||p.props.accessibilityElementsHidden)return false;
    // React Native Modals render above the underlying native view, even when
    // test-renderer models them as descendants of an accessibility-hidden scene.
    if(p.type==='Modal')return p.props.visible!==false;
  }
  return true;
}

export async function studio(t, options) {
  const {native,journal,calls}=fakeNative(options);
  const {rn,alerts,toasts,emitKeyboard,emitAppState,emitBack}=makeRN(native);
  if(options?.viewport)rn.useWindowDimensions=()=>options.viewport;
  if(options?.screen)rn.Dimensions={get:kind=>kind==='screen'?options.screen:rn.useWindowDimensions()};
  // Android's inset observer reports actual window visibility independently of TextInput focus.
  let imeVisible=false,imeListener;
  if(options?.nativeIme){
    rn.DeviceEventEmitter={addListener(name,listener){
      assert.equal(name,'studioImeVisibility');imeListener=listener;
      return {remove:()=>{imeListener=undefined;}};
    }};
    const publishIme=()=>imeListener?.(imeVisible);
    rn.NativeModules.StudioImeWindow={observeWindow:publishIme,refreshWindow:publishIme,stopWindow:noop};
    const dismiss=rn.Keyboard.dismiss;
    rn.Keyboard.dismiss=()=>{imeVisible=false;dismiss();publishIme();};
  }
  const actual=!!options?.resources;
  if(actual){rn.NativeModules.StudioResources=options.resources;rn.RefreshControl='RefreshControl';}
  const [Studio,Picker,Discover]=actual
    ?loadSource(rn,['ui/Studio.js','library/LibraryPanel.js','library/InspirationPage.js']).map(module=>module.default)
    :[loadSource(rn,'ui/Studio.js').default,LibraryPanel,InspirationPage];
  let root=null;
  async function mount(){await act(async()=>{root=renderer.create(h(Studio,{LibraryPanel:Picker,InspirationPage:Discover}),options?.createNodeMock?{createNodeMock:options.createNodeMock}:undefined);});}
  async function unmount(){if(root){await act(async()=>{root.unmount();});root=null;}}
  t.after(unmount);
  await mount();
  const all = (predicate,{includeHidden=false}={}) => root.root.findAll(n=>typeof n.type==='string'&&(includeHidden||visible(n))&&predicate(n));
  const id = name => all(n=>n.props.testID===name);
  const one = (nodes, label) => {assert.equal(nodes.length,1,label);return nodes[0];};
  const node = name => one(id(name),`Expected one ${name}`);
  const press = async (name,{awaitHandler=true}={}) => {const p=node(name).props;assert.ok(!p.disabled,`${name} is disabled`);await act(async()=>{const result=p.onPress();if(awaitHandler)await result;});};
  const change = async (name,value) => {const p=node(name).props;assert.notEqual(p.editable,false,`${name} is read-only`);await act(async()=>{p.onChangeText(value);});};
  // Exercise the real topmost themed confirmation, not the Android Alert mock.
  // A native dialog appearing now is a regression, not a fallback for a failed lookup.
  const dialogs=()=>{
    assert.equal(alerts.length,0,'no unthemed native Alert should be presented');
    const title=id('app-dialog-title')[0];if(!title)return [];
    const buttons=['app-dialog-cancel','app-dialog-confirm'].flatMap(key=>id(key)).map(n=>({text:n.props.accessibilityLabel,onPress:n.props.onPress}));
    return [{title:title.props.children,message:id('app-dialog-message')[0]?.props.children,buttons}];
  };
  const clickAlert=async label=>{
    const entry=dialogs()[0],button=entry?.buttons.find(x=>x.text===label);
    assert.ok(button?.onPress,`Missing dialog choice ${label} in ${entry?.title}`);
    await act(async()=>{await button.onPress();});
  };
  return {journal,calls,get alerts(){return dialogs();},toasts,all,id,node,press,change,clickAlert,
    async image(width=800,height=400){
      const modal=all(n=>n.type==='Modal').at(-1);assert.ok(modal,'viewer modal');
      const image=one(modal.findAll(n=>n.type==='Image'&&n.props.onLoad),'Expected one measurable viewer image');
      const frame=one(modal.findAll(n=>typeof n.type==='string'&&n.props.testID==='viewer-image-frame'&&n.props.onLayout),'Expected the measuring frame, not a button layout');
      await act(async()=>{frame.props.onLayout({nativeEvent:{layout:{width:320,height:300}}});image.props.onLoad({nativeEvent:{source:{width,height}}});});
    },
    async back(){
      const modal=all(n=>n.type==='Modal').at(-1);
      if(modal){await act(async()=>{modal.props.onRequestClose();});return true;}
      let handled;await act(async()=>{handled=emitBack();});return handled;
    },
    async keyboard(name,event){await act(async()=>{emitKeyboard(name,event);});},
    async ime(visible){
      assert.ok(imeListener,'enable the Android IME window observer for this mount');
      await act(async()=>{imeVisible=visible;imeListener(visible);});
    },
    async appState(state){await act(async()=>{emitAppState(state);});},
    async restart(){await unmount();emitAppState('active');await mount();},
    act,
  };
}
