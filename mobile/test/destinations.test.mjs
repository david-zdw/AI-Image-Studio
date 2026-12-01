import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,work} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;
const styleOf=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
async function mount(t,file,props,native={},exportName='default',geometry={}) {
  const {rn,alerts,emitKeyboard}=makeRN(native);
  rn.useWindowDimensions=()=>({width:320,height:550,fontScale:1.75,scale:1,...geometry});
  if(geometry.screen)rn.Dimensions={get:()=>geometry.screen};
  const motion=[];
  for(const fn of ['timing','spring']) {
    const original=rn.Animated[fn];
    rn.Animated[fn]=(...args)=>{motion.push(fn);return original(...args);};
  }
  const Component=loadSource(rn,file)[exportName];
  const current={...props};
  let root;
  await act(async()=>{root=renderer.create(h(Component,current),{createNodeMock:()=>({scrollTo(){}})});});
  t.after(()=>act(async()=>root.unmount()));
  const hosts=fn=>root.root.findAll(n=>typeof n.type==='string'&&fn(n));
  const all=id=>hosts(n=>n.props.testID===id);
  const get=id=>{const hits=all(id);assert.equal(hits.length,1,`exactly one ${id}`);return hits[0];};
  return {alerts,hosts,all,get,motion,rendered:()=>JSON.stringify(root.toJSON()),
    async keyboard(name){await act(async()=>emitKeyboard(name));},
    status:()=>get('results-task-state').props.children,
    async update(patch){Object.assign(current,patch);await act(async()=>root.update(h(Component,current)));},
    async press(id){const p=get(id).props;assert.equal(!!p.disabled,false);await act(async()=>{
      p.onPressIn?.({nativeEvent:{locationX:10,locationY:14}});p.onPressOut?.();await p.onPress();
    });},
    async enter(id,value){const p=get(id).props;assert.notEqual(p.editable,false);await act(async()=>p.onChangeText(value));},
    async choose(label){const choice=alerts.at(-1)?.buttons.find(item=>item.text===label);assert.ok(choice?.onPress);await act(async()=>{await choice.onPress();});}
  };
}

test('首页静息、聚焦和附件共用一个原生编辑框',async t=>{
  const seen=[];
  const s={refs:[],profile:{model:work.model,ratio:'1:1',size:'1K'},provider:'agnes',prompt:'',setPrompt:value=>seen.push(value),stage:'',pending:null,ready:true,booting:false,lens:{label:'默认'},mode:{outputFormat:'png'},cap:{maxRefs:3,ratios:['1:1']}};
  const v=await mount(t,'ui/Home.js',{s,open:value=>seen.push(value),openLibrary:value=>seen.push(value),onMain:()=>seen.push('prepare')},{},'default',{width:390,height:800,fontScale:1});
  const input=v.get('home-prompt'),shell=()=>styleOf(v.get('home-writing-pane').props.style);
  assert.equal(shell().borderRadius,28);
  assert.equal(v.all('home-parameter-rail').length,0);
  assert.equal(v.all('home-references').length,0);
  await v.press('home-add-ref');await v.press('home-options');await v.press('home-run');
  assert.deepEqual(seen,['add-ref','options','prepare']);
  const originalHeight=styleOf(input.props.style).height;
  await act(async()=>input.props.onFocus());
  assert.equal(v.get('home-prompt'),input);
  assert.equal(shell().borderRadius,28,'focus alone leaves the idle layout intact');
  assert.ok(originalHeight>=176,'idle portrait reserves at least seven writing lines plus its inset');
  assert.equal(styleOf(input.props.style).height,originalHeight,'focus alone does not resize the idle field');
  await v.keyboard('keyboardDidShow');assert.equal(shell().borderRadius,20);
  assert.equal(styleOf(input.props.style).height,104,'the same field retains four lines above the IME');
  await v.enter('home-prompt','夜间街巷');
  await v.update({s:{...s,prompt:'夜间街巷',refs:[{file:'reference.jpg'}]}});
  await act(async()=>input.props.onContentSizeChange({nativeEvent:{contentSize:{height:112}}}));
  assert.equal(styleOf(input.props.style).height,112);
  await v.keyboard('keyboardDidHide');
  await act(async()=>input.props.onBlur());
  assert.equal(v.get('home-prompt'),input);
  assert.equal(input.props.value,'夜间街巷');
  assert.equal(v.all('home-references').length,1);
  assert.equal(v.all('home-character-count').length,1);
  assert.equal(shell().borderRadius,28);
  await v.press('home-references');
  assert.deepEqual(seen.slice(3),['夜间街巷','refs']);
});

test('首页短横屏把编辑放在首屏，实际竖屏的 IME 不触发横屏工具条',async t=>{
  const seen=[];
  const s={refs:[{file:'reference.jpg'}],profile:{model:work.model,ratio:'1:1',size:'1K'},provider:'agnes',prompt:'保留这份真实草稿'.repeat(5),setPrompt:()=>{},stage:'',pending:null,ready:true,booting:false,lens:{label:'默认'},mode:{outputFormat:'png'},cap:{maxRefs:3,ratios:['1:1']},onNewDraft:()=>{}};
  const geometry={width:393,height:315,fontScale:1,screen:{width:393,height:826}};
  const v=await mount(t,'ui/Home.js',{s,open:value=>seen.push(value),openLibrary:value=>seen.push(value),onMain:()=>seen.push('prepare')},{},'default',geometry);
  const input=v.get('home-prompt');
  assert.equal(v.all('home-landscape-tools').length,0,'the keyboard must not masquerade as landscape');
  assert.match(v.rendered(),/继续这份草稿/);
  await act(async()=>input.props.onFocus());
  Object.assign(geometry,{width:850,height:369,screen:{width:850,height:393}});
  await v.update({});
  assert.equal(v.get('home-prompt'),input);
  assert.equal(input.props.value,s.prompt);
  await act(async()=>input.props.onBlur());
  assert.equal(v.get('home-prompt'),input);
  assert.equal(v.all('home-landscape-tools').length,0,'there is only one composer in either orientation');
  const scroller=v.get('home-scroll');
  assert.deepEqual(scroller.children.filter(n=>typeof n.type==='string').map(n=>n.props.testID),['home-welcome','home-composer']);
  assert.equal(styleOf(v.get('home-welcome').props.style).minHeight,56);
  for(const id of ['home-options','home-lens','home-add-ref','home-run']) {
    const style=styleOf(v.get(id).props.style);
    assert.ok((style.height??style.minHeight)>=44,`${id} must retain a usable touch target`);
  }
  await act(async()=>{input.props.onFocus();input.props.onContentSizeChange({nativeEvent:{contentSize:{height:140}}});});
  await v.keyboard('keyboardDidShow');
  assert.ok(styleOf(input.props.style).height<=80,'landscape editor keeps a bounded working area above the visible IME');
  assert.equal(input.props.scrollEnabled,true);
  for(const id of ['home-options','home-lens','home-add-ref','home-run'])await v.press(id);
  assert.deepEqual(seen,['options','lens','add-ref','prepare']);
});

const receipt={phase:'download',requestMs:1020,meta:{provider:'agnes',model:work.model,prompt:'待取回画面'}};
test('结果是全页；真实收据、运行中、失败与空状态互不混淆',async t=>{
  let pending=0,home=0,refresh=0;
  const v=await mount(t,'ui/Results.js',{stage:'generating',pending:receipt,activeMeta:{model:work.model,prompt:'雾中画面'},onPending:()=>pending++,onHome:()=>home++,onRefresh:()=>refresh++});
  assert.ok(v.get('results-page'));
  assert.equal(v.hosts(n=>n.type==='Modal').length,0);
  assert.equal(v.status(),'正在生成');
  assert.match(v.rendered(),/雾中画面/);
  assert.equal(v.all('results-pending').length,0);
  assert.equal(v.all('results-refresh').length,0);
  await v.update({stage:'retrieving'});assert.equal(v.status(),'正在取回原图');
  await v.update({stage:'',failure:{message:'网络中断'}});assert.equal(v.status(),'原图待取回');
  await v.press('results-pending');assert.equal(pending,1);assert.equal(refresh,0);
  await v.update({pending:{phase:'unknown'}});assert.equal(v.status(),'任务待核实');
  await v.press('results-refresh');assert.equal(refresh,1);assert.equal(pending,1);
  await v.press('results-pending');assert.equal(pending,2,'核实收据不等于重新提交或取回');
  await v.update({pending:null});assert.equal(v.status(),'本次任务未完成');
  await v.press('results-detail-failure');assert.match(v.rendered(),/网络中断/);
  assert.equal(v.all('results-pending').length,0);
  await v.update({ready:false});assert.equal(v.all('results-home').length,0);
  await v.press('results-refresh');assert.equal(refresh,2);
  await v.update({ready:true,failure:null});
  assert.equal(v.all('results-task').length,0);assert.equal(v.all('results-task-strip').length,0);
  await v.press('results-home');assert.equal(home,1);
});

test('结果区分队列和已提交任务，暂停项仅可显式恢复',async t=>{
  const events=[],meta={provider:'agnes',model:work.model,prompt:'不代表已提交的草稿'};
  const queued=[{id:'first',state:'paused',meta},{id:'second',meta},{id:'invalid',meta,invalid:true,reason:'配置已变更'}];
  const v=await mount(t,'ui/Results.js',{queued,stage:'generating',onCancelQueued:id=>events.push(['cancel',id]),onResumeQueued:id=>events.push(['resume',id])});
  const strip=v.get('results-task-strip'),queueIds=['first','second','invalid'];
  assert.deepEqual(strip.findAll(n=>typeof n.type==='string'&&/^results-queued-(?:first|second|invalid)$/.test(n.props.testID||'')).map(n=>n.props.testID),queueIds.map(id=>`results-queued-${id}`));
  for (const [id,label] of [['first','暂停派发'],['second','排队中'],['invalid','无法派发']]) {
    assert.match(String(v.get(`results-queued-state-${id}`).props.children),new RegExp(`${label}.*未提交`));
  }
  assert.equal(v.all('results-resume-first').length,1,'暂停派发与活动任务独立');
  assert.equal(v.all('results-resume-second').length,0);
  assert.equal(v.all('results-resume-invalid').length,0);
  await v.update({stage:'',pending:receipt});assert.equal(v.all('results-resume-first').length,1);
  await v.update({pending:null});assert.equal(v.all('results-task').length,0,'仅队列不伪装为已提交任务');
  assert.deepEqual(events,[],'单纯查看或更新结果页不派发');
  await v.press('results-resume-first');assert.deepEqual(events,[['resume','first']]);
  await v.press('results-cancel-queued-second');assert.deepEqual(events,[['resume','first'],['cancel','second']]);
});

test('结果搜索保留真实本机缩略图和参数，只把原条目交给查看回调',async t=>{
  const item={...work,ratio:'2:1',parentId:'prior'};
  const seen=[];
  const v=await mount(t,'ui/Results.js',{history:[item],onView:work=>seen.push(work)});
  const row=v.get('results-work-original-work');
  assert.match(row.props.accessibilityLabel,/作品.*原始作品描述/);
  assert.equal(v.all('results-latest').length,0,'all works use the same tile');
  assert.equal(v.all('results-empty').length,0);
  const [thumbnail]=v.hosts(n=>n.type==='Image'&&n.props.source?.uri===item.media.thumb&&n.props.resizeMode==='cover');
  assert.ok(thumbnail);
  assert.equal(v.get('results-search-count').props.children,1);
  await v.press('results-work-original-work');assert.equal(seen[0],item,'the full dimensions, ratio and parent remain available to the viewer');
  await v.enter('results-search','not found');assert.equal(v.all('results-work-original-work').length,0);
  assert.equal(v.get('results-search-count').props.children,0);
  assert.match(v.rendered(),/没有匹配的作品/);assert.equal(v.all('results-home').length,0);
  await v.enter('results-search','AGNES');assert.ok(v.get('results-work-original-work'));
  assert.equal(v.get('results-search-count').props.children,1);
  const [remounted]=v.hosts(n=>n.type==='Image'&&n.props.source?.uri===item.media.thumb);
  await act(async()=>remounted.props.onError());
  assert.equal(v.hosts(n=>n.type==='Image'&&n.props.source?.uri===item.media.uri).length,1,'a broken thumbnail falls back to the original local URI');
});

test('相册统一平铺，窄屏大字仍保留悬浮搜索和底栏留白',async t=>{
  const items=[work,{...work,id:'older-1'},{...work,id:'older-2'},{...work,id:'older-3'}];
  for(const [width,fontScale,columns] of [[390,1,3],[320,1,3],[420,1.75,4]]){
    const v=await mount(t,'ui/Results.js',{history:items,bottomInset:83,onView:()=>{}},{},'default',{width,fontScale});
    const list=v.get('results-works-scroll'),search=v.get('results-search-float');
    assert.equal(list.props.numColumns,columns);assert.equal(v.get('results-search-count').props.children,items.length);
    const sizes=items.map(item=>{
      const tile=v.get(`results-work-${item.id}`),size=styleOf(tile.props.style);
      assert.equal(tile.findAll(n=>n.type==='Image'&&n.props.source?.uri===item.media.thumb).length,1);
      assert.equal(size.height,size.width);return size.width;
    });
    assert.equal(new Set(sizes).size,1);assert.ok(sizes[0]*columns<width);
    assert.equal(v.all('results-latest').length,0);
    assert.equal(styleOf(search.props.style).bottom,91);
    assert.ok(styleOf(list.props.contentContainerStyle).paddingBottom>=styleOf(search.props.style).bottom+48);
  }
});

function setupSettings() {
  const keys=new Map(),changes=[],profiles=[],reports=[],keyWrites=[];
  let notices=0,closed=0;
  const scope=(id,url)=>`${id}|${new URL(url).origin}`;
  const native={async keyStatus(id,url){return keys.has(scope(id,url));},async saveKey(id,url,value){keyWrites.push({scope:scope(id,url),value});if(value)keys.set(scope(id,url),true);else keys.delete(scope(id,url));}};
  const settings=loadSource(makeRN(native).rn,'ui/model.js').cleanSettings();
  return {native,settings,keyWrites,reports,changes,profiles,closed:()=>closed,notices:()=>notices,props:{page:true,settings,initialProvider:settings.provider,
    onProfile:async(id,cfg,key,confirmedOrigin)=>{profiles.push({id,cfg,confirmedOrigin});if(key)await native.saveKey(id,cfg.baseUrl,key);},onDisplay:async value=>changes.push(value),onDirty:(dirty,busy)=>reports.push([dirty,busy]),onKeyChanged:()=>notices++,onClose:()=>closed++}};
}

test('窄屏大字下分组使用整块圆角材质，行可长高',async t=>{
  const f=setupSettings();
  const p=await mount(t,'ui/SettingsPanel.js',f.props,f.native,'default',{width:320,fontScale:1.75});
  for(const node of [p.get('settings-channel'),p.get('settings-appearance')]) {
    const style=styleOf(node.props.style);
    assert.equal(style.borderRadius,20,'Go grouped surfaces use 20dp corners');
    assert.equal(style.backgroundColor,undefined);
    assert.equal(style.elevation,undefined);
    assert.equal(style.padding,undefined);
    const [frost]=node.children;
    const [frame]=frost.findAll(n=>typeof n.type==='string'&&n.props.pointerEvents==='none'&&n.props.importantForAccessibility==='no-hide-descendants'&&styleOf(n.props.style).position==='absolute',{deep:false});
    const edge=styleOf(frame.props.style);
    assert.deepEqual([edge.top,edge.right,edge.bottom,edge.left],[0,0,0,0]);
    assert.equal(edge.borderRadius,style.borderRadius);
  }
  for(const id of ['settings-profile-section']) {
    const row=styleOf(p.get(id).children[0].props.style);
    assert.equal(row.backgroundColor,undefined);
    assert.equal(row.paddingHorizontal,16);
    assert.equal(row.minHeight,52);
    assert.equal(row.height,undefined);
  }
  for(const id of ['settings-pref-palette','settings-pref-appearance','settings-pref-motion']){
    const row=styleOf(p.get(id).props.style);
    assert.equal(row.minHeight,56);
    assert.equal(row.height,undefined);
  }
});

test('内嵌设置首屏不展开长表单，配色、日夜、动效分别即时保存',async t=>{
  const f=setupSettings(),v=await mount(t,'ui/SettingsPanel.js',f.props,f.native);
  assert.ok(v.get('settings-page'));assert.equal(v.hosts(n=>n.type==='Modal').length,0);
  assert.equal(v.all('settings-key-section').length,0);
  assert.equal(v.get('settings-profile-section').props.accessibilityState.expanded,false);
  assert.equal(v.all('settings-model').length,0);assert.equal(v.all('settings-key').length,0);
  assert.equal(v.get('palette-mist').props.accessibilityState.checked,true);
  await v.press('palette-slate');assert.deepEqual(f.changes,[{palette:'slate'}]);
  assert.match(v.rendered(),/配色已保存：黛青/);
  await v.update({settings:{...f.settings,palette:'slate'}});
  const mist=v.get('palette-mist'),slate=v.get('palette-slate');
  assert.equal(mist.props.accessibilityState.checked,false);
  assert.equal(slate.props.accessibilityState.checked,true);
  assert.equal(v.get('settings-palette-segments').props.accessibilityRole,'radiogroup');
  const thumb=v.get('settings-palette-segments-thumb'),surface=styleOf(thumb.props.style);
  assert.ok(typeof surface.start==='string'&&surface.start.endsWith('%')&&Math.abs(parseFloat(surface.start)-100/3)<.001,'one shared thumb is positioned on the selected choice before layout');
  assert.equal(surface.borderBottomWidth,undefined);
  for(const [node,swatch] of [[mist,'#4B67B4'],[slate,'#236185'],[v.get('palette-sand'),'#8D6636']]){
    assert.equal(styleOf(node.props.style).backgroundColor,undefined);
    assert.ok(node.findAll(n=>typeof n.type==='string'&&styleOf(n.props.style).backgroundColor===swatch).length>0);
  }
  await v.press('palette-sand');assert.match(v.rendered(),/配色已保存：琥珀/);
  await v.update({settings:{...f.settings,palette:'sand'}});
  assert.equal(v.get('palette-sand').props.accessibilityState.checked,true);
  await v.press('appearance-dark');await v.press('motion-on');
  assert.deepEqual(f.changes,[{palette:'slate'},{palette:'sand'},{appearance:'dark'},{reduceMotion:true}]);
  const wheel=()=>v.get('settings-wheel-sound').props;
  assert.equal(wheel().value,true,'missing/legacy preference defaults on');
  await act(async()=>wheel().onValueChange(false));
  assert.deepEqual(f.changes.at(-1),{wheelSoundEnabled:false});
  await v.update({settings:{...f.settings,...f.changes.at(-1),reduceMotion:true}});
  assert.equal(wheel().value,false,'saved opt-out is shown and independent of motion');
  await act(async()=>wheel().onValueChange(true));
  assert.deepEqual(f.changes.at(-1),{wheelSoundEnabled:true});
});

test('从设置定位到凭据区：Key 只经原生地址作用域保存且不回显',async t=>{
  const f=setupSettings(),v=await mount(t,'ui/SettingsPanel.js',{...f.props,focusKey:true},f.native);
  const key='fake-key-for-mounted-test';
  assert.equal(v.get('settings-profile-section').props.accessibilityState.expanded,true);
  assert.equal(v.get('settings-key').props.secureTextEntry,true);
  await v.enter('settings-key',key);assert.deepEqual(f.reports.at(-1),[true,false]);
  await v.press('settings-save-return');assert.ok(!JSON.stringify(v.alerts).includes(key));

  assert.deepEqual(f.keyWrites,[{scope:`${f.settings.provider}|${new URL(f.settings.providers[f.settings.provider].baseUrl).origin}`,value:key}]);
  assert.equal(v.get('settings-key').props.value,'');assert.ok(!v.rendered().includes(key));
  assert.equal(f.notices(),1);assert.equal(f.closed(),1);assert.equal(f.profiles.length,1);assert.ok(!JSON.stringify(f.profiles).includes(key));assert.deepEqual(f.changes,[]);
  assert.ok(f.reports.some(([dirty,busy])=>dirty&&busy));assert.deepEqual(f.reports.at(-1),[false,false]);
});

test('连接和 Key 统一保存；改地址清空待提交 Key',async t=>{
  const f=setupSettings(),v=await mount(t,'ui/SettingsPanel.js',f.props,f.native);
  await v.press('settings-profile-section');await v.enter('settings-key','discard-on-address-edit');
  await v.enter('settings-base-url','https://example.invalid/gateway');
  assert.equal(v.get('settings-key').props.value,'');assert.deepEqual(f.reports.at(-1),[true,false]);
  await v.enter('settings-model','fixture-model');await v.press('settings-save-return');
  assert.equal(f.profiles[0].cfg.baseUrl,'https://example.invalid/gateway');assert.equal(f.profiles[0].cfg.model,'fixture-model');
  assert.deepEqual(f.keyWrites,[]);assert.equal(f.closed(),1);assert.deepEqual(f.reports.at(-1),[false,false]);
});

test('减少动效时，两页按钮响应按压而不启动计时或弹簧',async t=>{
  let home=0;
  const r=await mount(t,'ui/Results.js',{onHome:()=>home++});
  await r.press('results-home');assert.equal(home,1);assert.deepEqual(r.motion,[]);
  const f=setupSettings();
  const p=await mount(t,'ui/SettingsPanel.js',f.props,f.native);
  await p.press('settings-profile-section');
  await p.press('settings-save');assert.equal(f.profiles.length,1);assert.deepEqual(p.motion,[]);
});

test('作品详情可以选中文字、通过原生操作复制、回到原图预览',async t=>{
  const text=[],continued=[];
  const v=await mount(t,'ui/Viewer.js',{media:work.media,item:work,onEdit:item=>continued.push(item)}, {copyText:async value=>text.push(value)});
  assert.equal(v.all('viewer-copy-prompt').length,0);
  await v.press('viewer-info');
  assert.equal(v.hosts(n=>n.props.selectable&&n.props.children===work.prompt).length,1);
  assert.match(v.rendered(),/图片详情/);
  await v.press('viewer-copy-prompt');assert.deepEqual(text,[work.prompt]);
  await v.press('viewer-info');assert.equal(v.all('viewer-copy-prompt').length,0);
  const [original]=v.hosts(n=>n.type==='Image'&&n.props.onLoad);
  await act(async()=>original.props.onLoad({nativeEvent:{source:{width:work.media.width,height:work.media.height}}}));
  await v.press('viewer-continue');assert.deepEqual(continued,[work]);
});

test('大字可横向访问全部真实画幅；草稿选择只在显式应用后提交一次',async t=>{
  const ratios=['1:1','3:4','4:3','9:16','16:9','3:2','2:3','21:9'],calls=[];
  const props={which:'options',s:{provider:'agnes',profile:{ratio:'16:9',model:work.model},
    cap:{models:[],ratios,sizes:[],formats:[],qualities:[],complexities:[]},mode:{}},
    onMode:(_opts,_quality,patch)=>calls.push(patch),onClose:()=>calls.push('close')};
  const p=await mount(t,'ui/Panels.js',props,{},'ParamPanel');
  const selected=p.get('ratio-16:9');
  assert.equal(selected.props.accessibilityRole,'radio');assert.equal(selected.props.accessibilityState.checked,true);
  assert.equal(p.get('output-aspect-rail').props.accessibilityRole,'radiogroup');
  assert.equal(p.get('output-aspect-rail').props.horizontal,true);
  for(const ratio of ratios)assert.equal(p.all(`ratio-${ratio}`).length,1,ratio);
  await p.press('ratio-3:2');
  assert.equal(p.get('ratio-3:2').props.accessibilityState.checked,true);
  assert.equal(p.get('ratio-16:9').props.accessibilityState.checked,false);
  assert.deepEqual(calls,[]);
  const apply=p.get('output-apply').props.onPress;
  await act(async()=>{apply();apply();});
  assert.deepEqual(calls,[{ratio:'3:2'},'close']);
});

test('镜头面板在无参考时即可取景，忽略传入的私人图片，应用仍只写文字',async t=>{
  const applied=[];
  const p=await mount(t,'ui/Panels.js',{onClose(){},onApply:opt=>applied.push(opt)}, {},'LensPanel');
  const sample=()=>p.get('lens-preview-slot').findAll(n=>typeof n.type==='string'&&n.props.source).map(n=>n.props.source);
  const initial=sample();assert.ok(initial.length>0,'lens example has its own offline image');
  await p.update({source:work.media});
  assert.deepEqual(sample(),initial,'an old caller cannot turn the sample into a private photo viewer');
  assert.doesNotMatch(JSON.stringify(sample()),/file:|content:|https?:/);
  assert.equal(p.all('lens-source-preview').length,0);
  await p.press('lens-focal-85');await p.press('lens-apply');
  assert.match(applied[0].line,/85 mm/);
  assert.equal(applied[0].enabled,true);
});
