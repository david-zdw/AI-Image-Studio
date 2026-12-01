import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import {studio, sample, libraryMedia, markedMedia, work, inspirationPrompt, deferred} from './support/studioMounted.mjs';

const test=(name,fn)=>nodeTest(name,{timeout:7000},fn);
const selected=(u,key)=>{
  const tabs=u.all(n=>n.props.testID===`tab-${key}`,{includeHidden:true});
  assert.equal(tabs.length,1);assert.equal(tabs[0].props.accessibilityState.selected,true);
};
const pickLibraryReference=async u=>{
  await u.press('home-add-ref');await u.press('ref-library');
  assert.equal(u.id('fixture-library-references').length,1);
  await u.press('fixture-library-reference');
  selected(u,'home');assert.equal(u.id('fixture-library-references').length,0);
};
const showWork=(u,id=work.id)=>u.press(`results-work-${id}`);
const assertHomePage=(u,active)=>{
  const writer=active==='create';
  assert.equal(u.id('home-prompt').length,writer?1:0,'the editor is accessible only without its overlay');
  for(const page of ['channel','inspiration'])assert.equal(u.id(`home-${page}-sheet`).length,page===active?1:0,page);
  if(!writer){assert.equal(u.id('tab-home').length,0);assert.equal(u.node('go-sheet-host-overlay').props.accessibilityViewIsModal,true);}
};
const openHomeSide=async(u,side)=>{
  await u.press(`home-${side}`);assertHomePage(u,side);
};
const openHomeLibrary=async(u,entry='inspiration-open-prompts')=>{
  await openHomeSide(u,'inspiration');
  await u.press(entry);
  assert.ok(u.id('library-close').length||u.id('fixture-library-prompts').length,'the side opener must mount its library');
};

// Real Studio/navigation/Home/Results/Panels/Viewer/Settings, bridge and request planning.
// Catalog entry points are contract fixtures; native rendering, storage and transport
// are simulated. No request leaves the process and no Android build is required.

test('first launch without a Key: four destinations and modal or hardware Back do not import or submit', async t => {
  const u=await studio(t);
  selected(u,'home');
  const tabs={home:'首页',results:'结果',inspiration:'灵感',settings:'设置'};
  for(const [key,label] of Object.entries(tabs))assert.equal(u.node(`tab-${key}`).props.accessibilityLabel,label);
  assert.equal(u.node('home-run').props.accessibilityLabel,'生成图片');
  for(const id of ['home-preview','home-history','home-settings'])assert.equal(u.id(id).length,0);
  assert.ok(!u.all(n=>n.type==='Image').some(n=>n.props.source==='asset:ridge.jpg'));
  await u.press('home-add-ref');
  assert.equal(u.id('ref-sample').length,1,'the example is an explicit, separate action');
  assert.equal(u.node('go-sheet-host-overlay').props.accessibilityViewIsModal,true);
  assert.equal(u.id('home-run').length,0,'the covered editor is inaccessible while the sheet is active');
  assert.equal(u.all(n=>n.type==='StatusBar',{includeHidden:true}).length,1,'the host keeps the same system chrome');
  assert.equal(await u.back(),true);
  selected(u,'home');assert.equal(u.id('ref-sample').length,0);
  await u.change('home-prompt','在四页切换中保留这段文字');
  await u.press('home-run');selected(u,'home');
  assert.equal(u.alerts.at(-1).title,'未提交生成');
  assert.match(u.alerts.at(-1).message,/设置/);
  await u.clickAlert('知道了');
  assert.equal(u.id('generate-confirm').length,0);
  assert.equal(u.node('home-prompt').props.value,'在四页切换中保留这段文字');
  await u.press('tab-settings');selected(u,'settings');
  assert.equal(u.id('settings-page').length,1);
  await u.press('settings-profile-section');
  assert.equal(u.node('settings-key').props.secureTextEntry,true);
  assert.equal(u.id('home-prompt').length,0);
  assert.equal(await u.back(),true);selected(u,'home');
  assert.equal(u.id('settings-page').length,0);
  await u.press('tab-results');selected(u,'results');
  assert.equal(u.id('results-empty').length,1);
  assert.equal(u.id(`results-work-${work.id}`).length,0);
  await u.press('tab-inspiration');selected(u,'inspiration');
  assert.equal(u.node('fixture-inspiration-page').props.active,true);
  assert.equal(await u.back(),true);selected(u,'home');
  assert.equal(u.id('fixture-inspiration-page').length,0);
  assert.equal(u.all(n=>n.props.testID==='fixture-inspiration-page',{includeHidden:true})[0].props.active,false,'cached scene is mounted but hidden');
  assert.equal(u.node('home-prompt').props.value,'在四页切换中保留这段文字');
  assert.equal(await u.back(),false,'home can return to Android');
  assert.equal(u.calls.sample,0);
  assert.equal(u.calls.post.length,0);
  assert.equal(u.calls.retrieve,0);
});

test('Home buttons directly open both sheets and preserve Back, reader isolation and persisted draft',async t=>{
  const u=await studio(t,{draft:{prompt:'侧页切换不改变草稿',refs:[{file:sample.file}]}});
  const before=structuredClone(u.journal.draft),writes=u.calls.draft.length;
  const prompt=u.node('home-prompt');
  assertHomePage(u,'create');
  assert.equal(u.node('home-heading').props.accessibilityActions,undefined);
  for(const id of ['home-pager','home-pager-track','home-side-actions'])assert.equal(u.all(n=>n.props.testID===id,{includeHidden:true}).length,0,id);
  for(const id of ['home-channel','home-inspiration'])assert.equal(u.node(id).props.accessibilityRole,'button');
  await openHomeSide(u,'channel');
  assert.ok(u.node('home-channel-list'));assert.equal(u.id('home-prompt').length,0);selected(u,'home');
  assert.equal(u.node('sheet-close').props.accessibilityLabel,'关闭面板');
  await u.press('sheet-close');assertHomePage(u,'create');
  assert.equal(u.node('home-prompt'),prompt,'the sheet retains the writer');
  await openHomeSide(u,'inspiration');selected(u,'home');assert.equal(u.node('fixture-inspiration-page').props.active,true);
  assert.equal(await u.back(),true);assertHomePage(u,'create');
  assert.equal(u.id('fixture-inspiration-page').length,0);
  await openHomeSide(u,'inspiration');selected(u,'home');
  await u.press('go-sheet-backdrop');selected(u,'home');assertHomePage(u,'create');
  assert.equal(u.node('home-prompt'),prompt,'backdrop dismissal reveals the same writer');
  await u.press('tab-results');selected(u,'results');
  assert.equal(u.id('home-pager').length,0);
  await u.press('tab-home');selected(u,'home');assertHomePage(u,'create');
  assert.equal(u.node('home-prompt').props.value,'侧页切换不改变草稿');
  assert.deepEqual(u.journal.draft,before);assert.equal(u.calls.draft.length,writes);
  assert.equal(u.calls.post.length,0);assert.equal(u.calls.settings.length,0);
});

test('new blank draft confirms before replacing local text and references without touching works or orders',async t=>{
  const u=await studio(t,{history:[work],draft:{prompt:'不能静默清空的旧稿',refs:[{file:sample.file}]}});
  const before=structuredClone(u.journal),writes=u.calls.draft.length;
  assert.equal(u.node('home-new-draft').props.accessibilityLabel,'新建草稿');
  await u.press('home-new-draft',{awaitHandler:false});
  assert.equal(u.alerts.at(-1).title,'新建空白草稿？');
  assert.deepEqual(u.journal,before,'opening confirmation cannot clear anything');
  await u.clickAlert('取消');
  assert.equal(u.node('home-prompt').props.value,'不能静默清空的旧稿');
  assert.deepEqual(u.journal,before);assert.equal(u.calls.draft.length,writes);
  await u.press('home-new-draft',{awaitHandler:false});await u.clickAlert('新建草稿');
  assertHomePage(u,'create');assert.equal(u.node('home-prompt').props.value,'');
  assert.equal(u.id('home-references').length,0);assert.deepEqual(u.journal.draft.refs,[]);
  assert.deepEqual({...u.journal,draft:before.draft},before,'clearing the draft does not touch other persisted state');
  assert.equal(u.calls.post.length,0);assert.equal(u.calls.enqueue.length,0);assert.equal(u.calls.retrieve,0);
});
test('writing layout pins Generate last on the right, beside Inspiration, above a symmetric three-part row',async t=>{
  const viewport={width:393,height:826,fontScale:1,scale:2};
  const u=await studio(t,{viewport,screen:{...viewport},nativeIme:true});
  const descendant=(outer,id)=>outer.findAll(n=>typeof n.type==='string'&&n.props.testID===id).length;
  const style=styles=>Object.assign({},...[styles].flat(Infinity).filter(Boolean));
  const composer=u.node('home-composer'),writer=u.node('home-writing-pane'),dock=u.node('home-dock-row'),scroll=u.node('home-scroll');
  const submit=u.node('home-submit-zone'),run=u.node('home-run');
  assert.deepEqual(composer.children.slice(-2),[writer,dock],'the output row is separate and is the last part of the composer');
  assert.equal(style(dock.props.style).flexDirection,'row');
  assert.deepEqual(dock.findAll(n=>typeof n.type==='string'&&n.props.accessibilityRole==='button').map(n=>n.props.testID),['home-channel','home-options','home-lens'],'channel and camera flank the parameter capsule');
  for(const id of ['home-channel','home-options','home-lens']){
    assert.equal(descendant(dock,id),1,id);assert.equal(descendant(writer,id),0,id);
  }
  const nav=u.node('tab-frame');
  assert.notEqual(style(nav.props.style).position,'absolute');
  assert.equal(descendant(u.node('home-page'),'tab-frame'),0,'the main navigation is outside the editor');
  const spacer=style(scroll.props.contentContainerStyle).paddingBottom;
  assert.ok(spacer>=0&&spacer<=8,'the bottom of the controls hugs the in-flow dock');
  assert.equal(style(scroll.props.contentContainerStyle).flexGrow,1);
  for(const id of ['provider','ratio','size','model','parameter-rail','more-options'])assert.equal(u.id('home-'+id).length,0,id);
  assert.equal(u.id('home-references').length,0,'no empty thumbnail row');
  assert.equal(descendant(writer,'home-add-ref'),1);
  assert.equal(descendant(writer,'home-run'),1,'submit stays in the writing pane');
  assert.equal(style(submit.props.style).alignItems,'center');
  assert.equal(style(submit.props.style).flexDirection,'row');
  const actions=u.node('home-submit-actions');
  assert.equal(style(actions.props.style).marginLeft,'auto');
  assert.deepEqual(actions.findAll(n=>typeof n.type==='string'&&n.props.accessibilityRole==='button').map(n=>n.props.testID),['home-commands','home-inspiration','home-run']);
  assert.equal(descendant(submit,'home-character-count'),0,'the counter cannot occupy the right end of the buttons');
  for(const id of ['home-new-draft','home-add-ref','home-mention','home-channel','home-commands','home-inspiration','home-run','home-options','home-lens']){
    const button=u.node(id),hit=style(button.props.style);
    assert.equal(button.props.accessibilityRole,'button',id);
    assert.ok((hit.width??hit.minWidth)>=44&&(hit.height??hit.minHeight)>=44,`${id} needs a 44dp touch target`);
    assert.ok(style(button.children[0].props.style).height<(hit.height??hit.minHeight),`${id} has a smaller visible face`);
  }
  await u.change('home-prompt','白纸和一束侧光');
  await u.act(async()=>u.node('home-prompt').props.onFocus());
  viewport.height=440;await u.ime(true);
  await u.change('home-prompt','白纸和两束侧光');
  assert.equal(u.id('tab-frame').length,0,'the navigation yields to the native keyboard');
  assert.equal(descendant(scroll,'home-run'),1,'Submit stays in the scrollable editor with the IME');
  assert.equal(u.node('home-run'),run);
  viewport.height=826;await u.ime(false);
  await u.act(async()=>u.node('home-prompt').props.onBlur());
  await pickLibraryReference(u);
  assert.equal(u.id('home-references').length,1);
  assert.equal(descendant(writer,'home-references'),1,'real attachments belong to the prompt, not a second card');
  for(const id of ['home-prompt','home-references','home-options','home-submit-zone'])assert.equal(descendant(composer,id),1,'one composer contains '+id);
  assert.equal(u.id('home-character-count').length,1,'counter stays available after import');
  assert.equal(u.calls.post.length,0);
});

test('only the two media pages float the dock, with matched clearance and no extra view imported',async t=>{
  const u=await studio(t,{viewport:{width:393,height:826,fontScale:1,scale:2}});
  const style=styles=>Object.assign({},...(Array.isArray(styles)?styles.flat(Infinity):[styles]).filter(Boolean));
  const frame=()=>style(u.node('tab-frame').props.style);
  assert.notEqual(frame().position,'absolute');
  await u.press('tab-results'); assert.equal(frame().position,'absolute');
  const pad=style(u.node('results-page').findByType('FlatList').props.contentContainerStyle).paddingBottom;
  await u.press('tab-inspiration'); assert.equal(frame().position,'absolute');
  const inset=u.node('fixture-inspiration-page').props.bottomInset;
  const rail=style(u.node('tab-track').props.style),row=style(u.node('tab-track-row').props.style);
  const frameInset=u.node('tab-frame').findAll(n=>n.type==='View'&&style(n.props.style).paddingBottom>0&&style(n.props.style).paddingTop>0)[0];
  assert.ok(frameInset,'floating rail is surrounded by accessible clearance');
  const margins=style(frameInset.props.style);
  assert.ok(row.height>=48);assert.equal(inset,2*rail.borderRadius+margins.paddingTop+margins.paddingBottom);
  assert.ok(pad>inset,'floating search and dock both reserve list clearance');
  await u.press('tab-settings'); assert.notEqual(frame().position,'absolute');
  await u.back(); assert.notEqual(frame().position,'absolute');
  assert.equal(u.calls.post.length,0); assert.equal(u.calls.retrieve,0); assert.equal(u.calls.sample,0);
});

test('parameter and lens choices plus catalog text/references only edit local draft',async t=>{
  const u=await studio(t,{key:true});
  await u.change('home-prompt','初始描述');
  await u.press('home-options');
  assert.equal(u.node('ratio-16:9').props.accessibilityState.selected,true);
  await u.press('ratio-3:2');await u.press('output-apply');
  assert.match(u.node('home-options').props.accessibilityLabel,/3:2/);
  await u.press('home-lens');
  await u.press('lens-body-sony');
  await u.press('lens-focal-35');
  await u.press('lens-apply');
  assert.match(u.node('home-prompt').props.value,/Sony Venice 2.*35 mm/);
  await u.press('home-lens');
  await u.press('lens-focal-85');
  await u.press('lens-apply');
  assert.match(u.node('home-prompt').props.value,/85 mm/);
  assert.doesNotMatch(u.node('home-prompt').props.value,/35 mm/);
  await openHomeLibrary(u,'fixture-inspiration-library');selected(u,'home');
  assert.equal(u.id('fixture-library-prompts').length,1);
  await u.press('fixture-library-prompt');selected(u,'home');
  assert.equal(u.id('fixture-library-prompts').length,0);
  assertHomePage(u,'create');
  assert.match(u.node('home-prompt').props.value,/^初始描述\n.*\n词库追加：蓝色山脊$/);
  assert.match(u.node('home-options').props.accessibilityLabel,/1:1/);
  await pickLibraryReference(u);
  await u.press('home-references');
  assert.equal(u.id('ref-view-1').length,1);
  assert.equal(u.node('ref-view-1').props.accessibilityRole,'button');await u.back();
  assert.doesNotMatch(u.node('home-prompt').props.value,/@参考图/);
  assert.deepEqual(u.journal.draft.refs,[{file:libraryMedia.file}]);
  assert.equal(u.calls.post.length,0);
});

test('common output rails stage the provider’s real options; Back drops changes, Apply writes once with no order',async t=>{
  const u=await studio(t), before=u.calls.settings.length;
  await u.press('home-options');
  assert.equal(u.id('output-sheet').length,1);
  for(const id of ['output-aspect-rail','output-size-rail']){
    const rail=u.node(id);assert.equal(rail.props.accessibilityRole,'radiogroup');
    assert.equal(rail.props.horizontal,true);
    const choices=rail.findAll(n=>typeof n.type==='string'&&n.props.accessibilityRole==='radio');
    assert.ok(choices.length>1);
    assert.equal(choices.filter(n=>n.props.accessibilityState.checked).length,1);
  }
  assert.equal(u.id('format-rail').length,0,'Agnes has no selectable output format');
  await u.press('ratio-1:1');await u.press('size-4K');
  assert.equal(u.node('size-4K').props.accessibilityState.checked,true);
  await u.back();assert.equal(u.calls.settings.length,before);assert.match(u.node('home-options').props.accessibilityLabel,/16:9/);
  await u.press('home-options');assert.equal(u.node('ratio-16:9').props.accessibilityState.checked,true);
  await u.press('ratio-1:1');await u.press('size-4K');
  const apply=u.node('output-apply').props.onPress;await u.act(async()=>{await Promise.all([apply(),apply()]);});
  assert.equal(u.calls.settings.length,before+1);assert.equal(u.journal.settings.providers.agnes.ratio,'1:1');assert.equal(u.journal.settings.providers.agnes.size,'4K');
  assert.match(u.node('home-options').props.accessibilityLabel,/4K/);assert.equal(u.calls.post.length,0);assert.equal(u.calls.retrieve,0);
});

test('real prompt picker appends on Home; separate real discovery previews, cancels, fills, and undoes',async t=>{
  const initial='保留这座灯塔和镜头', resourceReads=[];
  const resources={
    async listPacks(){resourceReads.push('packs');return '[]';},async getSfw(){return 'true';},
    async readInspirationFavorites(){resourceReads.push('hearts');return '[]';},
    async readInspirationSources(){resourceReads.push('sources');return '["storyboard","comfy"]';},
  };
  const u=await studio(t,{resources,draft:{prompt:initial,refs:[{file:sample.file}]}});
  const beforeLibrary=JSON.parse(JSON.stringify(u.journal.draft));
  await openHomeLibrary(u);selected(u,'home');
  let library=u.node('library-close');
  while(library&&library.type!=='Modal')library=library.parent;
  assert.equal(library?.props.visible,true,'the native library modal covers the side page');
  assert.deepEqual(resourceReads.filter(x=>x==='packs'),['packs']);
  await u.press('source-storyboard');await u.press('resource-panorama.cylindrical');
  assert.deepEqual(u.journal.draft,beforeLibrary,'browsing the library does not edit the draft');
  await u.press('library-use-prompt');selected(u,'home');
  assert.equal(u.id('library-close').length,0);
  assertHomePage(u,'create');
  const appended=u.node('home-prompt').props.value;
  assert.ok(appended.startsWith(initial+'\n'));assert.ok(appended.length>initial.length+40);
  await openHomeSide(u,'inspiration');selected(u,'home');
  assertHomePage(u,'inspiration');
  assert.deepEqual([...new Set(resourceReads)].sort(),['hearts','packs','sources']);
  await u.change('inspiration-search','雾站九格连续分镜');
  const card='inspiration-case-storyboard:mist-tram-grid';
  const before=JSON.parse(JSON.stringify(u.journal.draft));
  await u.press(card);assert.equal(u.id('tab-home').length,0,'detail hides the underlying dock from accessibility');assert.equal(u.id('inspiration-detail').length,1);
  assert.match(u.node('inspiration-detail-prompt').props.children,/3x3/);
  assert.deepEqual(u.journal.draft,before,'a card with a complete local prompt must still ask before filling');
  await u.press('inspiration-detail-cancel');selected(u,'home');assertHomePage(u,'inspiration');assert.equal(u.id('inspiration-detail').length,0);
  await u.press(card);assert.equal(await u.back(),true);selected(u,'home');assertHomePage(u,'inspiration');
  assert.deepEqual(u.journal.draft,before,'both Cancel and Android Back leave all draft fields untouched');
  await u.press(card);await u.press('inspiration-detail-apply');
  selected(u,'home');assertHomePage(u,'create');assert.match(u.node('home-prompt').props.value,/3x3/);
  assert.deepEqual(u.journal.draft.refs,[{file:sample.file}]);
  await u.press('home-undo-inspiration');assert.equal(u.node('home-prompt').props.value,appended);
  assert.equal(u.calls.post.length,0);assert.equal(u.calls.retrieve,0);
});

test('local key preflight coalesces taps and never reopens confirmation after leaving or editing',async t=>{
  let calls=0,finish;
  const u=await studio(t,{keyLookup:()=>{calls++;return new Promise(resolve=>{finish=resolve;});}});
  assert.equal(calls,0,'startup requires no credential lookup');
  await u.press('home-run');assert.equal(calls,0,'an empty draft does not read the vault');
  assert.ok(u.node('app-dialog'));await u.clickAlert('知道了');
  await u.change('home-prompt','先检查这份草稿');
  async function tapTwice(){const tap=u.node('home-run').props.onPress;await u.act(async()=>{void tap();void tap();});}
  await tapTwice();assert.equal(calls,1);
  await openHomeLibrary(u,'fixture-inspiration-library');await u.act(async()=>{finish(true);});
  assert.equal(u.id('fixture-library-prompts').length,1);assert.equal(u.id('generate-confirm').length,0);
  await u.press('fixture-library-close');
  assertHomePage(u,'inspiration');
  await u.press('sheet-close');assertHomePage(u,'create');
  await tapTwice();assert.equal(calls,2);await u.press('tab-results');await u.act(async()=>{finish(true);});
  selected(u,'results');assert.equal(u.id('generate-confirm').length,0);
  await u.press('tab-home');await tapTwice();assert.equal(calls,3);
  await u.change('home-prompt','检查时已经编辑了描述');await u.act(async()=>{finish(true);});
  assert.equal(u.id('generate-confirm').length,0);assert.equal(u.node('home-prompt').props.value,'检查时已经编辑了描述');
  await tapTwice();assert.equal(calls,4);await u.act(async()=>{finish(true);});
  assert.equal(u.id('generate-confirm').length,1);assert.equal(u.calls.post.length,0);assert.equal(u.calls.retrieve,0);
});

test('billing confirmation is the only generation boundary and stale double press submits once',async t=>{
  let finish;
  const response=new Promise(resolve=>{finish=resolve;});
  const u=await studio(t,{key:true,generate:()=>response});
  await u.change('home-prompt','仅发文字描述');
  await u.press('home-run');
  assert.equal(u.id('generate-confirm').length,1);
  assert.ok(u.all(n=>n.type==='Text'&&String(n.props.children).includes('服务商可能计费')).length);
  assert.equal(u.calls.post.length,0);
  const cancelled=u.node('generate-submit').props.onPress;
  await u.back();
  await u.act(async()=>{cancelled();});
  assert.equal(u.calls.post.length,0);
  await u.press('home-run');
  const submit=u.node('generate-submit').props.onPress;
  await u.act(async()=>{cancelled();});
  assert.equal(u.calls.post.length,0,'an old ticket cannot consume a newer open confirmation');
  await u.act(async()=>{submit();submit();});
  assert.equal(u.calls.post.length,1);
  selected(u,'results');
  assert.match(String(jobState(u,u.calls.post[0].ticket)),/正在生成/);
  const [{plan,meta}]=u.calls.post;
  assert.equal(meta.prompt,'仅发文字描述');
  assert.equal(meta.referenceCount,0);
  assert.equal(plan.referenceCount,0);
  assert.doesNotMatch(JSON.stringify(plan),/ridge|studioFile|AA==/);
  await u.press('tab-home');selected(u,'home');
  assert.notEqual(u.node('home-run').props.disabled,true,'a busy or pending task does not block preparing a distinct draft');
  await u.change('home-prompt','等待期间编辑的下一轮描述');
  await u.press('tab-inspiration');
  await u.act(async()=>{finish({status:'ready',item:work});});await u.appState('active');
  selected(u,'inspiration');
  assert.equal(u.id('results-page').length,0,'completion must not steal the active tab');
  await u.act(async()=>{submit();});
  assert.equal(u.calls.post.length,1,'a ticket cannot be replayed after completion');
  assert.equal(u.calls.retrieve,0);
  await u.press('tab-home');
  assert.equal(u.node('home-prompt').props.value,'等待期间编辑的下一轮描述');
  await u.press('tab-results');
  assert.equal(u.id(`results-work-${work.id}`).length,1);
});

const jobState=(u,id)=>u.node(`results-job-state-${id}`).props.children;
const openDraft=async(u,prompt)=>{
  if(!u.id('home-prompt').length)await u.press('tab-home');
  await u.change('home-prompt',prompt);await u.press('home-run');
};
const reenter=async u=>{await u.appState('background');await u.appState('active');};

test('two paid jobs overlap, complete out of order, and foreground restores both works without another POST',async t=>{
  const first=deferred(),second=deferred();
  const u=await studio(t,{key:true,generate:(_plan,meta)=>meta.prompt==='第一笔请求'?first.promise:second.promise});
  await openDraft(u,'第一笔请求');
  assert.equal(u.calls.enqueue.length,0,'opening confirmation does not persist an order');
  const confirm=u.node('generate-submit').props.onPress;
  await u.act(async()=>{void confirm();void confirm();});
  assert.equal(u.calls.enqueue.length,1);assert.equal(u.calls.ack.length,1);
  await u.press('tab-home');assert.equal(u.node('home-prompt').props.value,'','durable ACK, not image completion, clears the submitted draft');
  await openDraft(u,'第二笔请求');await u.press('generate-submit');
  const [a,b]=u.calls.post.map(x=>x.ticket);
  assert.ok(a&&b&&a!==b);assert.deepEqual(u.calls.post.map(x=>x.meta.prompt),['第一笔请求','第二笔请求']);
  assert.deepEqual(u.journal.jobs.map(x=>[x.id,x.phase]),[[a,'generating'],[b,'generating']]);
  selected(u,'results');assert.match(String(jobState(u,a)),/正在生成/);assert.match(String(jobState(u,b)),/正在生成/);
  await u.appState('background');
  await u.act(async()=>second.resolve({status:'ready',item:{...work,id:'second-work'}}));
  assert.deepEqual(u.journal.history.map(x=>x.id),['second-work']);
  assert.deepEqual(u.journal.jobs.map(x=>x.id),[a]);
  await u.appState('active');
  assert.ok(u.node('results-work-second-work'));assert.equal(u.id('results-work-original-work').length,0);
  assert.match(String(jobState(u,a)),/正在生成/);
  await u.appState('background');await u.act(async()=>first.resolve({status:'ready',item:work}));
  await u.appState('active');
  assert.ok(u.node('results-work-second-work'));assert.ok(u.node('results-work-original-work'));
  assert.equal(u.calls.post.length,2);assert.deepEqual(u.calls.get,[]);
});

test('foreground confirmation followed immediately by Home lets Android admit once without waiting for JS to resume',async t=>{
  const gate=deferred(),response=deferred();
  const u=await studio(t,{key:true,beforeAdmission:()=>gate.promise,generate:()=>response.promise});
  await openDraft(u,'确认后马上切到其他应用');const tap=u.node('generate-submit').props.onPress;
  await u.act(async()=>{void tap();void tap();});
  assert.equal(u.calls.enqueue.length,1);assert.equal(u.calls.post.length,0);
  await u.appState('background');await u.act(async()=>gate.resolve());
  assert.equal(u.calls.post.length,1);assert.equal(u.calls.ack.length,1);assert.equal(u.journal.waiting.length,0);
  await u.act(async()=>response.resolve({status:'ready',item:work}));
  await u.appState('active');await u.press('tab-home');assert.equal(u.node('home-prompt').props.value,'');
  await u.press('tab-results');assert.ok(u.node(`results-work-${work.id}`));
  await reenter(u);assert.equal(u.calls.post.length,1);
});

test('a mismatched admission receipt retains the draft and never initiates a replacement POST',async t=>{
  const response=deferred();const u=await studio(t,{key:true,ack:r=>{r.id='wrong-ticket';},generate:()=>response.promise});
  await openDraft(u,'必须保留这份描述');await u.press('generate-submit');
  assert.equal(u.calls.post.length,1);assert.match(u.alerts.at(-1).message,/匹配/);await u.clickAlert('知道了');
  await u.press('tab-home');assert.equal(u.node('home-prompt').props.value,'必须保留这份描述');
  await u.act(async()=>response.resolve({status:'ready',item:work}));await reenter(u);assert.equal(u.calls.post.length,1);
});

test('slow durable ACK does not clear text typed afterward; background confirmation is inert',async t=>{
  const ack=deferred(),network=deferred();
  const u=await studio(t,{key:true,ack:()=>ack.promise,generate:()=>network.promise});
  await openDraft(u,'后台不可提交');
  const stale=u.node('generate-submit').props.onPress;
  await u.appState('background');await u.act(async()=>{void stale();});
  assert.equal(u.calls.enqueue.length,0);assert.equal(u.calls.post.length,0);
  await u.appState('active');if(u.id('generate-confirm').length)await u.back();
  await openDraft(u,'这段文字正在等待接单');
  await u.press('generate-submit');
  assert.equal(u.calls.post.length,1);assert.equal(u.calls.ack.length,0);
  if(!u.id('home-prompt').length)await u.press('tab-home');
  assert.equal(u.node('home-prompt').props.value,'这段文字正在等待接单');
  await u.change('home-prompt','等待接单时写下的新文字');
  await u.act(async()=>ack.resolve());
  if(!u.id('home-prompt').length)await u.press('tab-home');
  assert.equal(u.node('home-prompt').props.value,'等待接单时写下的新文字');
  assert.equal(u.calls.ack.length,1);assert.equal(u.calls.post.length,1);
  await u.act(async()=>network.resolve({status:'ready',item:work}));
  await reenter(u);assert.equal(u.node('home-prompt').props.value,'等待接单时写下的新文字');
});

test('legacy waiting row stays unpaid on cold start and foreground; explicit confirmed resume dispatches it once',async t=>{
  const network=deferred();
  const ticket='legacy-ticket';
  const waiting=[{ticket,createdAt:1700000000000,snapshot:{id:'agnes',profile:{baseUrl:'https://agnes.studio',model:work.model},input:{prompt:'旧版本确认而未提交'},refs:[],parentId:''}}];
  const u=await studio(t,{key:true,waiting,generate:()=>network.promise});
  await u.press('tab-results');
  assert.equal(u.calls.post.length,0);assert.equal(u.journal.waiting.length,1);
  await reenter(u);assert.equal(u.calls.post.length,0);
  await u.press(`results-resume-${ticket}`,{awaitHandler:false});assert.match(u.alerts.at(-1).message,/计费/);
  await u.clickAlert('取消');assert.equal(u.calls.post.length,0);
  await u.press(`results-resume-${ticket}`,{awaitHandler:false});
  const approval=u.alerts.at(-1).buttons.find(x=>x.text!=='取消');assert.ok(approval?.onPress);
  await u.act(async()=>{void approval.onPress();void approval.onPress();});
  assert.deepEqual(u.calls.post.map(x=>x.ticket),[ticket]);assert.equal(u.journal.waiting.length,0);
  await u.act(async()=>network.resolve({status:'ready',item:work}));
  await reenter(u);assert.ok(u.node('results-work-original-work'));assert.equal(u.calls.post.length,1);
});

test('persisted download receipt is explicit and retrieve-only, even after a failed GET',async t=>{
  const generate=deferred();
  const u=await studio(t,{key:true,generate:()=>generate.promise,retrieve:async n=>{if(n===1)throw Error('fixture transient download failure');return work;}});
  await openDraft(u,'生成后保留待取回地址');await u.press('generate-submit');
  const [{ticket}]=u.calls.post;
  await u.appState('background');await u.act(async()=>generate.resolve({status:'download'}));
  await u.appState('active');assert.deepEqual(u.calls.get,[]);
  assert.match(String(jobState(u,ticket)),/待取回/);
  await u.restart();await u.press('tab-results');
  assert.equal(u.calls.retrieve,0,'JS restart only mirrors native state');
  await u.press(`results-pending-${ticket}`);await u.press('pending-retrieve');
  assert.deepEqual(u.calls.get,[ticket]);assert.equal(u.journal.jobs[0].phase,'download');
  assert.ok(u.node('app-dialog'));await u.clickAlert('知道了');
  if(!u.id('pending-retrieve').length)await u.press(`results-pending-${ticket}`);
  await u.press('pending-retrieve');
  assert.deepEqual(u.calls.get,[ticket,ticket]);assert.equal(u.calls.post.length,1);assert.deepEqual(u.journal.jobs,[]);
  assert.ok(u.node(`results-work-${work.id}`));
});

test('JS resume mirrors native recovery without claiming any receipt; explicit retrieval still acts on the original',async t=>{
  const row=(id,phase,flags)=>({id,phase,active:false,meta:{provider:'agnes',model:'test-model',prompt:id},...flags});
  const waiting=row('interrupted','download',{canRetrieve:true,autoBlocked:false,retryScheduled:true});
  const manual=row('needs-review','download',{canRetrieve:true,autoBlocked:true});
  const unknown=row('no-receipt','unknown',{canRetrieve:false});
  const u=await studio(t,{jobs:[manual,waiting,unknown],retrieve:async(_,id)=>({...work,id})});
  await u.press('tab-results');await reenter(u);await reenter(u);
  assert.deepEqual(u.calls.get,[]);assert.ok(u.node(`results-pending-${waiting.id}`));
  // Native can finish while no JS request is running; a foreground refresh observes it.
  await u.appState('background');
  u.journal.jobs=u.journal.jobs.filter(x=>x.id!==waiting.id);u.journal.history.push({...work,id:waiting.id});
  await u.appState('active');assert.ok(u.node(`results-work-${waiting.id}`));
  await u.press(`results-pending-${manual.id}`);await u.press('pending-retrieve');
  assert.deepEqual(u.calls.get,[manual.id]);assert.equal(u.calls.post.length,0);
  assert.ok(u.node(`results-work-${manual.id}`));assert.deepEqual(u.journal.jobs.map(x=>x.id),[unknown.id]);
});

test('rejection and ambiguous transport loss remain separate, neither is replayed by refresh or restart',async t=>{
  const denied=deferred(),lost=deferred();
  const u=await studio(t,{key:true,generate:(_p,m)=>m.prompt==='拒绝请求'?denied.promise:lost.promise});
  await openDraft(u,'拒绝请求');await u.press('generate-submit');
  await openDraft(u,'网络丢失时不确定计费');await u.press('generate-submit');
  const [failed,unknown]=u.calls.post.map(x=>x.ticket);
  await u.appState('background');
  await u.act(async()=>{denied.reject(Object.assign(Error('fixture HTTP 403'),{status:403}));lost.reject(Error('fixture wire lost'));});
  await u.appState('active');
  assert.deepEqual(u.journal.jobs.map(x=>[x.id,x.phase,x.canRetrieve]),[[failed,'failed',false],[unknown,'unknown',false]]);
  assert.match(String(jobState(u,failed)),/未完成|失败/);assert.equal(String(jobState(u,unknown)),'提交结果未知');
  await u.restart();await u.press('tab-results');await reenter(u);
  await u.press(`results-pending-${unknown}`);
  assert.equal(u.id('pending-retrieve').length,0);await u.press('pending-refresh');
  await u.press('pending-forget',{awaitHandler:false});await u.clickAlert('取消');
  assert.equal(u.calls.forget,0);assert.equal(u.calls.retrieve,0);assert.equal(u.calls.post.length,2);
});
test('an unchanged work ID republishes changed file and caption from the native journal',async t=>{
  const u=await studio(t,{history:[work]});await u.press('tab-results');
  await u.change('results-search','更新后的作品');assert.equal(u.id(`results-work-${work.id}`).length,0);
  await u.appState('background');u.journal.history[0]={...work,prompt:'更新后的作品',media:{...libraryMedia}};
  await u.appState('active');
  const tile=u.node(`results-work-${work.id}`);assert.match(tile.props.accessibilityLabel,/更新后的作品/);
  assert.ok(tile.findAll(n=>n.type==='Image').some(image=>image.props.source?.uri===libraryMedia.thumb));
  assert.equal(u.calls.post.length,0);
});

test('history viewer Back and continue restore the original reference and parent after restart',async t=>{
  const derived={...work,id:'continued-work',parentId:work.id};
  const u=await studio(t,{history:[work],key:true,generate:async()=>({status:'ready',item:derived})});
  await u.press('tab-results');
  await u.change('results-search','不存在的历史');
  assert.equal(u.id(`results-work-${work.id}`).length,0);
  await u.change('results-search','原始');
  await showWork(u);
  assert.equal(u.all(n=>n.type==='Modal')[0].props.transparent,true);
  assert.equal(u.all(n=>n.type==='StatusBar').length,1);
  await u.back();selected(u,'results');
  assert.equal(u.node('results-search').props.value,'原始');
  await showWork(u);
  await u.image();
  await u.press('viewer-continue');selected(u,'home');
  await u.change('home-prompt','保留原图，仅调整光线');
  await u.appState('background');
  assert.equal(u.journal.draft.parentId,work.id);
  assert.deepEqual(u.journal.draft.refs,[{file:work.media.file}]);
  await u.restart();
  assert.equal(u.node('home-prompt').props.value,'保留原图，仅调整光线');
  assert.equal(u.id('home-references').length,1);
  assert.ok(u.all(n=>n.type==='Image').some(n=>n.props.source?.uri===work.media.thumb));
  await u.press('home-run');
  assert.equal(u.calls.post.length,0);
  await u.press('generate-submit');
  const [{meta,plan}]=u.calls.post;
  assert.equal(meta.parentId,work.id);
  assert.equal(meta.referenceCount,1);
  assert.ok(JSON.stringify(plan).includes(work.media.file));
  await u.press('tab-home');
  await u.act(async()=>{void u.node('home-new-draft').props.onPress();});
  await u.clickAlert('新建草稿');
  assert.equal(u.node('home-prompt').props.value,'');
  assert.deepEqual(u.journal.draft.refs,[]);
  assert.equal(u.journal.draft.parentId,'');
  assert.equal(u.journal.history.length,2);
});

test('settings Back and tab changes guard unsaved fields; looks persist independently',async t=>{
  const u=await studio(t);
  await u.change('home-prompt','返回后保持首页草稿');
  await u.press('tab-settings');selected(u,'settings');
  await u.press('palette-sand');
  await u.press('appearance-dark');
  await u.press('motion-on');
  assert.equal(u.node('palette-sand').props.accessibilityState.checked,true);
  assert.equal(u.node('appearance-dark').props.accessibilityState.selected,true);
  assert.equal(u.node('motion-on').props.accessibilityState.selected,true);
  await u.press('settings-profile-section');
  const original=u.node('settings-base-url').props.value;
  await u.change('settings-base-url','https://discard.invalid');
  await u.press('tab-results');selected(u,'settings');
  assert.match(u.alerts.at(-1).title,/离开设置/);
  await u.clickAlert('继续编辑');selected(u,'settings');
  assert.equal(u.node('settings-base-url').props.value,'https://discard.invalid');
  assert.equal(await u.back(),true);selected(u,'settings');
  await u.clickAlert('舍弃并离开');selected(u,'home');
  assert.equal(u.node('home-prompt').props.value,'返回后保持首页草稿');
  await u.restart();
  await u.press('tab-settings');
  assert.equal(u.node('palette-sand').props.accessibilityState.checked,true);
  assert.equal(u.node('appearance-dark').props.accessibilityState.selected,true);
  assert.equal(u.node('motion-on').props.accessibilityState.selected,true);
  await u.press('settings-profile-section');
  assert.equal(u.node('settings-base-url').props.value,original);
  assert.equal(u.calls.keys.length,0);
  assert.equal(u.calls.post.length,0);
});

test('dragging the capsule cannot bypass a dirty Settings confirmation or write a credential',async t=>{
  const u=await studio(t);
  await u.change('home-prompt','查看底栏不会改动草稿');
  await u.press('tab-settings');await u.press('settings-profile-section');
  await u.change('settings-base-url','https://not-saved.invalid');
  const handlers=()=>{const track=u.node('tab-track');return [track,...track.findAll(n=>n.type==='View')].find(n=>typeof n.props.onMoveShouldSetPanResponderCapture==='function').props;};
  const event=ms=>({nativeEvent:{timestamp:ms,touches:[{}]}});
  await u.act(async()=>{
    const p=handlers();p.onStartShouldSetPanResponderCapture(event(0));
    assert.equal(p.onMoveShouldSetPanResponderCapture(event(20),{dx:-15,dy:1,numberActiveTouches:1}),true);
    p.onPanResponderGrant(event(20));
  });
  await u.act(async()=>{handlers().onPanResponderMove(event(130),{dx:-136,dy:2,numberActiveTouches:1});});
  selected(u,'settings');assert.equal(u.alerts.length,0,'drag preview does not change page');
  await u.act(async()=>{handlers().onPanResponderRelease(event(280),{vx:0,numberActiveTouches:0});});
  assert.match(u.alerts.at(-1).title,/离开设置/);selected(u,'settings');
  await u.clickAlert('继续编辑');assert.equal(u.node('settings-base-url').props.value,'https://not-saved.invalid');
  assert.equal(u.calls.keys.length,0);assert.equal(u.calls.post.length,0);
  assert.equal(await u.back(),true);await u.clickAlert('舍弃并离开');selected(u,'home');
  assert.equal(u.node('home-prompt').props.value,'查看底栏不会改动草稿');
});

test('inspiration replaces only prompt, restores after restart, and later edits clear undo',async t=>{
  const u=await studio(t,{key:true});
  const old='旧描述与 @参考图1';
  await u.change('home-prompt',old);
  await pickLibraryReference(u);
  await u.press('tab-inspiration');
  await u.press('fixture-inspiration-case');selected(u,'inspiration');
  assert.equal(u.id('fixture-inspiration-detail').length,1);
  assert.equal(u.journal.draft.prompt,old);
  assert.equal(await u.back(),true);selected(u,'inspiration');
  assert.equal(u.journal.draft.prompt,old,'dismissing a case leaves the draft alone');
  await u.press('fixture-inspiration-case');selected(u,'inspiration');
  await u.press('fixture-inspiration-adopt');selected(u,'home');
  assert.equal(u.node('home-prompt').props.value,inspirationPrompt);
  assert.equal(u.id('home-undo-inspiration').length,1);
  assert.equal(u.journal.draft.undoPrompt,old);
  assert.deepEqual(u.journal.draft.refs,[{file:libraryMedia.file}]);
  await u.restart();selected(u,'home');
  assert.equal(u.node('home-prompt').props.value,inspirationPrompt);
  await u.press('home-undo-inspiration');
  assert.equal(u.node('home-prompt').props.value,old);
  assert.equal(u.id('home-undo-inspiration').length,0);
  await u.press('tab-inspiration');
  await u.press('fixture-inspiration-case');
  await u.press('fixture-inspiration-adopt');selected(u,'home');
  await u.change('home-prompt','采用后又手动改过');
  assert.equal(u.id('home-undo-inspiration').length,0);
  await u.appState('background');
  await u.restart();
  assert.equal(u.node('home-prompt').props.value,'采用后又手动改过');
  assert.equal(u.id('home-undo-inspiration').length,0);
  assert.deepEqual(u.journal.draft.refs,[{file:libraryMedia.file}]);
  assert.equal(u.calls.sample,0);
  assert.equal(u.calls.post.length,0);
});

test('tall phones give usable height to writing; opening the IME does not move the caret or collapse the editor',async t=>{
  const viewport={width:393,height:826,fontScale:1,scale:2};
  const screen={...viewport};
  const u=await studio(t,{viewport,screen,nativeIme:true});
  const field=u.node('home-prompt');
  const box=()=>Object.assign({},...field.props.style.flat(Infinity)).height;
  const rest=box();assert.ok(rest>=7*24,'empty tall portrait reserves seven writing lines');
  assert.equal(field.props.multiline,true);
  await u.act(async()=>field.props.onFocus());
  await u.change('home-prompt','落日透过云海');
  await u.act(async()=>field.props.onContentSizeChange({nativeEvent:{contentSize:{height:226}}}));
  const measuredRest=Math.max(rest,226);
  assert.equal(box(),measuredRest,'physical focus without a visible IME preserves the resting space');
  assert.equal(u.id('tab-frame').length,1);
  await u.keyboard('keyboardDidShow',{endCoordinates:{height:350,width:393,screenY:476,screenX:0}});
  assert.equal(box(),measuredRest,'a keyboard event alone cannot override the Android inset snapshot');
  viewport.height=476;await u.ime(true);
  const initial=box();assert.ok(initial>=112&&initial<226);assert.equal(field.props.scrollEnabled,true);
  assert.equal(u.id('tab-frame').length,0);
  await u.change('home-prompt','落日透过云海，保持光标');
  assert.equal(u.node('home-prompt'),field);assert.equal(box(),initial,'IME does not collapse a long paragraph or reset the caret');
  assert.equal(u.node('home-prompt').props.selection,undefined);
  viewport.height=826;await u.ime(false);
  assert.equal(u.node('home-prompt'),field);
  assert.equal(box(),measuredRest,'hiding the IME restores space for the measured draft');
  assert.ok(box()>initial&&box()>=rest);assert.equal(u.id('tab-frame').length,1);
  await u.act(async()=>field.props.onPressIn());assert.equal(box(),measuredRest,'pressing the still-focused field waits for actual IME visibility');
  viewport.height=476;await u.ime(true);assert.equal(box(),initial);
  Object.assign(screen,{width:760,height:393});Object.assign(viewport,{width:760,height:335});
  await u.change('home-prompt','落日透过云海，远处有一盏灯。');
  assert.ok(box()<initial&&box()>=48,'rotation recomputes the usable ceiling');assert.equal(u.node('home-prompt'),field);
  assert.equal(u.node('home-prompt').props.value,'落日透过云海，远处有一盏灯。');
  assert.equal(u.calls.post.length,0);
});

test('a restored multiline prompt previews its opening until native editing begins',async t=>{
  const prompt=['这里是开头',...Array.from({length:60},(_,i)=>`第 ${i+1} 行长描述`),'这里是结尾'].join('\n');
  const u=await studio(t,{draft:{prompt}});
  const opening=(text=prompt)=>u.all(n=>n.props.testID==='home-prompt-opening'&&n.props.accessibilityElementsHidden&&n.props.pointerEvents==='none'&&n.findAll(x=>x.type==='Text'&&x.props.numberOfLines>=1&&x.props.children===text.slice(0,1600)).length===1,{includeHidden:true});
  assert.equal(opening().length,1);
  const initial=u.node('home-prompt');
  assert.equal(initial.props.value,prompt);
  assert.equal(initial.props.selection,undefined);
  await u.act(async()=>{initial.props.onFocus();});
  assert.equal(opening().length,0);
  assert.equal(u.node('home-prompt'),initial,'focus keeps the same native input');
  await u.change('home-prompt',prompt+'\n新增行');
  assert.equal(u.node('home-prompt').props.selection,undefined);
  await u.act(async()=>{u.node('home-prompt').props.onBlur();});
  assert.equal(opening(prompt+'\n新增行').length,1);
  assert.equal(u.node('home-prompt').props.value,prompt+'\n新增行');
  assert.equal(u.calls.post.length,0);
});

test('settings confirms the exact HTTP origin and saves the connection and Key atomically',async t=>{
  const u=await studio(t);
  const secret=['offline','credential','fixture'].join('-');
  await u.press('tab-settings');await u.press('settings-profile-section');
  assert.equal(u.node('settings-key').props.secureTextEntry,true);
  await u.press('settings-sniff');assert.deepEqual(u.calls.models,[]);
  await u.change('settings-base-url','http://studio.invalid');
  await u.change('settings-model','fixture-model');await u.change('settings-key',secret);
  const ask=async()=>{const press=u.node('settings-save').props.onPress;await u.act(async()=>{void press();});};
  await ask();
  assert.equal(u.alerts.at(-1).title,'允许此地址使用明文 HTTP？');
  assert.match(u.alerts.at(-1).message,/http:\/\/studio\.invalid/);
  assert.ok(!u.alerts.at(-1).message.includes(secret));
  assert.deepEqual(u.calls.keys,[]);assert.deepEqual(u.calls.settings,[]);
  await u.clickAlert('取消');assert.deepEqual(u.calls.keys,[]);
  await ask();await u.clickAlert('确认地址并保存');
  assert.deepEqual(u.calls.keys,[{dest:'agnes:http://studio.invalid',present:true}]);
  assert.equal(u.calls.settings.length,1);
  assert.equal(u.journal.settings.providers.agnes.baseUrl,'http://studio.invalid');
  assert.equal(u.journal.settings.providers.agnes.model,'fixture-model');
  assert.equal(u.node('settings-key').props.value,'');
  assert.ok(!JSON.stringify(u.journal.settings).includes(secret));
  await u.press('settings-sniff');assert.equal(u.calls.models.length,1);
  assert.ok(!JSON.stringify(u.calls.models).includes(secret));
  const remove=u.node('settings-clear-key').props.onPress;
  await u.act(async()=>{void remove();});await u.clickAlert('删除');
  assert.equal(u.calls.keys.at(-1).present,false);
  assert.equal(u.calls.post.length,0);
});
test('annotation canvas and explicit coordinates persist an oriented numbered copy, not a request',async t=>{
  const u=await studio(t,{key:true});
  await u.press('home-add-ref');
  assert.equal(u.calls.sample,0);
  await u.press('ref-sample');
  assert.equal(u.calls.sample,1);
  // Normal Add from preview is local and only the explicit opt-in imports it.
  await u.press('ref-view-1');
  await u.image();
  await u.press('viewer-export');
  assert.ok(u.all(n=>n.type==='Text'&&n.props.children==='已取消保存。').length);
  await u.back();
  assert.equal(u.id('sheet-refs').length,1);
  await u.press('ref-mark-1');
  const image=u.all(n=>n.type==='Image'&&n.props.onLoad)[0];
  assert.equal(image.props.source.uri,sample.thumb);
  assert.equal(u.node('annotation-center').props.disabled,true);
  await u.image();
  const canvas=u.node('annotation-canvas').props;
  assert.deepEqual({left:canvas.style.left,top:canvas.style.top,width:canvas.style.width,height:canvas.style.height},{left:0,top:70,width:320,height:160});
  await u.act(async()=>{canvas.onPress({nativeEvent:{locationX:80,locationY:40}});});
  assert.equal(u.id('annotation-pin-1').length,1);
  await u.press('annotation-apply');
  assert.equal(u.calls.annotations.length,0,'points with missing instructions cannot be applied');
  await u.change('annotation-text','提亮左侧山脊');
  await u.press('annotation-coordinates');
  await u.change('annotation-x','101');
  await u.press('annotation-add-at');
  assert.equal(u.id('annotation-pin-2').length,0);
  await u.change('annotation-x','12.5');
  await u.change('annotation-y','75');
  await u.press('annotation-add-at');
  await u.change('annotation-text','保留右侧雾层');
  await u.press('annotation-apply');
  assert.deepEqual(u.calls.annotations,[{file:sample.file,points:[{x:.25,y:.25,text:'提亮左侧山脊'},{x:.125,y:.75,text:'保留右侧雾层'}]}]);
  assert.deepEqual(u.journal.draft.refs,[{file:sample.file},{file:markedMedia.file,isMarked:true,originFile:sample.file,notes:['提亮左侧山脊','保留右侧雾层']}]);
  assert.equal(u.id('ref-view-2').length,1);
  await u.restart();
  await u.press('home-references');
  assert.equal(u.id('ref-view-2').length,1);
  await u.press('ref-view-2');
  await u.image();
  const annotate=u.node('viewer-annotate').props;
  assert.equal(annotate.accessibilityState.disabled,true);
  assert.ok(u.all(n=>n.type==='Text'&&String(n.props.children).includes('回到未标注的原图')).length);
  await u.act(async()=>{annotate.onPress();});
  assert.equal(u.id('annotation-center').length,0,'a stale callback cannot mark a numbered derivative');
  await u.back();
  await u.press('ref-mark-2');
  const original=u.all(n=>n.type==='Image'&&n.props.onLoad)[0];
  assert.equal(original.props.source.uri,sample.thumb,'the reference-list shortcut reopens the clean original');
  await u.back(); // leave empty annotation mode
  await u.back(); // return to reference list
  assert.ok(u.node('ref-view-2'));await u.back();
  assert.equal(u.node('home-prompt').props.value,'');
  assert.equal(u.calls.post.length,0);
});
