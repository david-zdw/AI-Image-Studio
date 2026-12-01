import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {makeRN,loadSource} from './support/studioMounted.mjs';
import {drawDiscovery,normalizeSources} from '../src/library/discovery.js';

const {act}=renderer,h=React.createElement;
const photo='https://assets.upma.cn/website-assets/image-prompts/paper.webp';
const prompt='旧书店里的靛蓝纸灯，窗外下雨。';
const cases=[{id:'p01',title:'纸灯和雨夜',category:'摄影',prompt,styles:['电影感'],scenes:['旧书店'],image:photo,author:'纸灯作者'},{id:'p02',title:'陶罐和纸灯',category:'插画',prompt:'奶油底色的陶罐\n\t和纸灯。'}];
const upma='<script>self.__next_f.push('+JSON.stringify([1,JSON.stringify({cases})])+')</script>';
function environment(){
  const e={file:'[]',sources:'["storyboard","comfy"]',calls:[],published:[],tabs:[],offline:false,blocked:null};
  return Object.assign(e,{bridge:{
    async readInspirationFavorites(){e.calls.push(['favorites-read']);return e.file;},
    async writeInspirationFavorites(json){e.calls.push(['favorites-write']);e.file=json;return 'true';},
    async readInspirationSources(){e.calls.push(['sources-read']);return e.sources;},
    async writeInspirationSources(json){e.calls.push(['sources-write']);e.sources=json;return 'true';},
    async readCachedInspirationCatalog(url){e.calls.push(['catalog-cache',url]);return JSON.stringify(e.cache?.[url]||{});},
    async readCatalog(url){e.calls.push(['catalog',url]);if(e.read) return e.read(url);if(e.offline)throw Error('公开来源暂离线');assert.equal(url,'https://www.upma.cn/image-prompts');return JSON.stringify({body:upma,cached:true});},
    async thumbnail(key,path){e.calls.push(['thumbnail',key,path]);assert.equal(key,'');assert.equal(path,photo);e.thumbnailCached=true;return JSON.stringify({uri:'file:///private/paper.jpg'});},
    async cachedInspirationThumbnail(path){e.calls.push(['thumbnail-cache',path]);assert.equal(path,photo);return JSON.stringify(e.thumbnailCached?{uri:'file:///private/paper.jpg'}:{});},
  }});
}
const flatten=x=>Array.isArray(x)?Object.assign({},...x.filter(Boolean).map(flatten)):x||{};
const hostParent=node=>{let parent=node.parent;while(parent&&typeof parent.type!=='string')parent=parent.parent;return parent;};
const heartImage=(node,filled=false)=>node.find(n=>n.type==='Image'&&!Array.isArray(n.props.style)&&n.props.source===`asset:heart-${filled?'fill':'outline'}.png`);
function mount(t,e,{width=393,fontScale=1,active=true,reduceMotion=false,appearance,bottomInset=0,shared=false}={}){
  const {rn}=makeRN(new Proxy({},{get(_,key){if(key==='selectionClick')return ()=>{};throw Error(`Unexpected generation bridge access: ${String(key)}`);}}));
  rn.NativeModules.StudioResources=e.bridge;
  rn.RefreshControl='RefreshControl';
  rn.Linking={async openURL(url){e.calls.push(['external-link',url]);}};
  let reduceChanged;
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>false;
  rn.AccessibilityInfo.addEventListener=(name,fn)=>{assert.equal(name,'reduceMotionChanged');reduceChanged=fn;return {remove(){}};};
  if(!shared||!e.modules){
    e.animations=[];
    const spring=rn.Animated.spring;
    rn.Animated.spring=(value,config)=>{if(config.stiffness===300&&config.damping===10)e.animations.push(config);return spring(value,config);};
    rn.Animated.sequence=animations=>({start:()=>animations.forEach(animation=>animation.start()),stop:()=>animations.forEach(animation=>animation.stop())});
    rn.Animated.parallel=animations=>({start:finish=>{animations.forEach(animation=>animation.start());e.finishHeart=(finished=true)=>finish({finished});},stop:()=>animations.forEach(animation=>animation.stop())});
    e.emitReduce=value=>reduceChanged(value);
  }
  rn.useWindowDimensions=()=>({width,height:760,fontScale});
  rn.FlatList=React.forwardRef(({data,renderItem,keyExtractor,ListEmptyComponent,ListHeaderComponent,ListFooterComponent,...props},ref)=>h('FlatList',{...props,ref},props.refreshControl,ListHeaderComponent,data.length?data.map((item,index)=>h(React.Fragment,{key:keyExtractor(item,index)},renderItem({item,index}))):ListEmptyComponent,ListFooterComponent));
  const modules=(shared&&e.modules)||loadSource(rn,['library/InspirationPage.js','ui/kit.js']);
  if(shared)e.modules=modules;
  const [{default:Page},{Ink}]=modules;
  let root;
  const byId=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const one=id=>{const found=byId(id);assert.equal(found.length,1,`Expected one ${id}`);return found[0];};
  function textSafe(node){
    if(Array.isArray(node)){node.forEach(textSafe);return;}
    if(!node?.type)return;
    for(const child of node.children||[]){if(typeof child==='string'||typeof child==='number')assert.equal(node.type,'Text',`Naked ${JSON.stringify(child)} under ${node.type}`);else textSafe(child);}
  }
  async function step(fn){await act(async()=>{await fn();});if(root)textSafe(root.toJSON());}
  const onPrompt=(...values)=>{e.published.push(values);return e.accept?.(...values);},onOpenLibrary=tab=>e.tabs.push(tab);
  async function render(value){await step(()=>{const tree=h(Ink,{settings:{reduceMotion,appearance}},h(Page,{active:value,onPrompt,onOpenLibrary,bottomInset}));if(root)root.update(tree);else root=renderer.create(tree);});}
  async function dispose(){if(root){const r=root;root=null;await step(()=>r.unmount());}}
  t.after(dispose);
  return {render,dispose,byId,one,step,start:()=>render(active),press:id=>step(()=>{const n=one(id);assert.ok(!n.props.disabled,id);return n.props.onPress();}),search:value=>step(()=>one('inspiration-search').props.onChangeText(value)),double:id=>step(()=>{const fn=one(id).props.onPress;return Promise.all([fn(),fn()]);}),back:()=>step(()=>root.root.findAll(n=>n.type==='Modal').at(-1).props.onRequestClose()),refresh:()=>step(()=>one('inspiration-refresh-control').props.onRefresh()),ids:()=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID?.startsWith('inspiration-case-')).map(n=>n.props.testID),text:s=>root.root.findAll(n=>n.type==='Text'&&n.children.join('').includes(s)).length};
}
async function select(u,...ids){await u.press('inspiration-recommendations');for(const id of ids)await u.press('inspiration-recommendation-'+id);await u.press('inspiration-recommendations-done');}

test('seeded draw is balanced, skips two recent batches, and gracefully recycles small pools',()=>{
  const rows=['a','b','c'].flatMap(source=>Array.from({length:90},(_,i)=>({source,id:source+i})));
  const ids=x=>x.map(r=>r.id),a=drawDiscovery(rows,1),b=drawDiscovery(rows,2,[ids(a)]),c=drawDiscovery(rows,3,[ids(a),ids(b)]);
  assert.notDeepEqual(ids(a),ids(drawDiscovery(rows,2)));assert.deepEqual(ids(a),ids(drawDiscovery(rows,1)));
  for(const source of ['a','b','c'])assert.equal(a.filter(r=>r.source===source).length,6);
  assert.equal(new Set([...ids(a),...ids(b),...ids(c)]).size,54);
  const small=rows.slice(0,3);assert.equal(new Set(ids(drawDiscovery(small,7,[ids(small)]))).size,3);
  assert.deepEqual(drawDiscovery([],9),[]);assert.deepEqual(normalizeSources(['invalid','upma','upma']),['upma']);
});

test('搜索图标、可编辑文字与清除分别占位，清除恢复未过滤结果',async t=>{
  const u=mount(t,environment(),{width:320,fontScale:1.6});await u.start();
  const field=u.one('inspiration-search'),row=hostParent(field);
  const icon=row.find(n=>n.type==='Image'&&n.props.source==='asset:search.png');
  assert.equal(hostParent(icon),row);assert.equal(flatten(row.props.style).flexDirection,'row');
  assert.ok(flatten(row.props.style).gap>=8);assert.equal(flatten(field.props.style).flex,1);
  assert.equal(flatten(icon.props.style).position,undefined);assert.equal(u.byId('inspiration-search-clear').length,0);
  const count=u.ids().length;await u.search('雾站九格连续分镜');assert.ok(u.ids().length<count);
  const clear=u.one('inspiration-search-clear');assert.equal(hostParent(clear),row);assert.equal(clear.props.accessibilityLabel,'清除搜索');
  await u.press('inspiration-search-clear');assert.equal(u.one('inspiration-search').props.value,'');assert.equal(u.ids().length,count);
});

test('default discovery mounts offline, pull and button change real batches, card opens cancelable detail',async t=>{
  const e=environment(),u=mount(t,e,{active:false});await u.start();assert.deepEqual(e.calls,[]);
  await u.render(true);assert.equal(u.byId('inspiration-lanes').length,3);assert.equal(u.ids().length,18);assert.deepEqual(e.calls.map(x=>x[0]).sort(),['favorites-read','sources-read']);
  const a=u.ids();await u.refresh();const b=u.ids();await u.press('inspiration-shuffle');const c=u.ids();
  assert.deepEqual([a.length,b.length,c.length],[18,18,18]);
  assert.equal(new Set([...a,...b]).size,36);assert.equal(new Set([...a,...b,...c]).size,45);
  assert.ok(a.some(id=>id.includes('storyboard:'))&&b.some(id=>id.includes('storyboard:')));
  await u.search('雾站九格连续分镜');const card='inspiration-case-storyboard:mist-tram-grid',heart='favorite-storyboard:mist-tram-grid';
  const star=u.one(heart),button=u.one(card);assert.ok(hostParent(star)===hostParent(button),'card and heart are sibling targets');assert.notEqual(star.props.onPress,button.props.onPress);assert.equal(button.props.accessibilityHint,'查看案例和提示词，不会填入首页');assert.equal(flatten(star.props.style).width,48);assert.equal(flatten(star.props.style).height,48);assert.equal(heartImage(star).props.accessible,false);
  await u.press(heart);assert.equal(heartImage(u.one(heart),true).props.accessible,false);assert.deepEqual(e.published,[]);
  const preview=card;
  await u.double(preview);assert.equal(u.byId('inspiration-detail').length,1);assert.equal(u.text('原创示意'),0);assert.equal(u.byId('inspiration-detail-photos').length,0);assert.match(u.one('inspiration-detail-prompt').children.join(''),/3x3/);assert.deepEqual(e.published,[]);
  await u.press('inspiration-detail-cancel');assert.equal(u.byId('inspiration-detail').length,0);
  await u.press(preview);await u.back();assert.equal(u.byId('inspiration-detail').length,0);assert.deepEqual(e.published,[]);
  await u.press(preview);await u.double('inspiration-detail-apply');assert.equal(e.published.length,1);assert.match(e.published[0][0],/3x3/);assert.equal(u.byId('inspiration-detail').length,0);
  await u.press('inspiration-open-prompts');await u.press('inspiration-open-references');assert.deepEqual(e.tabs,['prompts','references']);
});

test('complete case previews without adoption; one explicit confirmation applies the full prompt',async t=>{
  const e=environment();e.sources='["upma"]';const u=mount(t,e);await u.start();await u.search('陶罐和纸灯');
  const id='upma:p02',main='inspiration-case-'+id;
  const button=u.one(main),heart=u.one('favorite-'+id);
  assert.ok(hostParent(button)===hostParent(heart),'card and heart are sibling targets');
  assert.equal(u.byId('inspiration-preview-'+id).length,0);assert.equal(u.text('用此提示词'),0);
  assert.equal(u.one('case-preview-text-'+id).children.join(''),'奶油底色的陶罐 和纸灯。');
  await u.double(main);assert.equal(u.byId('inspiration-detail').length,1);assert.deepEqual(e.published,[]);
  await u.press('inspiration-detail-cancel');await u.press('favorite-'+id);await u.refresh();
  assert.deepEqual(e.published,[]);
  await u.press(main);await u.back();assert.deepEqual(e.published,[]);await u.press(main);
  let finish;e.accept=()=>new Promise(resolve=>{finish=resolve;});
  await u.step(()=>{const tap=u.one('inspiration-detail-apply').props.onPress;void tap();void tap();});
  assert.deepEqual(e.published,[['奶油底色的陶罐\n\t和纸灯。']]);assert.equal(u.one('inspiration-detail-apply').props.disabled,true);
  await u.step(()=>finish(false));assert.ok(u.text('可重试'));e.accept=()=>true;
  await u.press('inspiration-detail-apply');assert.equal(e.published.length,2);assert.equal(u.byId('inspiration-detail').length,0);
});

test('source choice is additive, private, persisted, and never starts a catalog before commit',async t=>{
  const e=environment(),u=mount(t,e);await u.start();
  await u.press('inspiration-recommendations');await u.press('inspiration-recommendation-upma');assert.equal(e.calls.some(x=>x[0]==='catalog'),false);
  await u.press('inspiration-recommendations-done');assert.equal(u.byId('inspiration-case-upma:p01').length,1);assert.ok(u.ids().some(id=>id.includes('comfy:')));
  await u.press('inspiration-filters');await u.press('inspiration-source-upma');await u.press('inspiration-category-摄影');await u.press('inspiration-style-电影感');await u.press('inspiration-scene-旧书店');
  assert.deepEqual(u.ids(),['inspiration-case-upma:p01']);
  await select(u,'storyboard','comfy');assert.equal(u.ids().some(x=>x.includes('comfy:')),false);
  await u.press('inspiration-recommendations');await u.press('inspiration-recommendation-upma');assert.ok(u.text('请至少保留一个'));await u.back();
  await u.dispose();e.calls.length=0;e.offline=true;
  const b=mount(t,e);await b.start();assert.ok(b.text('公开来源暂离线'));assert.equal(b.ids().length,0);assert.equal(b.byId('inspiration-retry-upma').length,1);
  await b.press('inspiration-recommendations');assert.equal(b.one('inspiration-recommendation-upma').props.accessibilityState.checked,true);assert.equal(b.one('inspiration-recommendation-comfy').props.accessibilityState.checked,false);await b.back();
  await b.press('inspiration-retry-upma');assert.equal(e.calls.filter(x=>x[0]==='catalog').length,2);
});

test('old favorites stay offline, use cache-only preview, and fill only after explicit action',async t=>{
  const e=environment();e.file=JSON.stringify([{id:'upma:p01',source:'upma',rawId:'p01',title:'旧收藏',category:'摄影',prompt,image:photo}]);e.thumbnailCached=true;
  const u=mount(t,e,{width:360,fontScale:1.5});await u.start();e.calls.length=0;
  assert.equal(u.one('inspiration-grid').props.numColumns,1);await u.press('inspiration-favorites');assert.deepEqual(u.ids(),['inspiration-case-upma:p01']);
  await u.press('inspiration-case-upma:p01');assert.ok(u.text(prompt));assert.deepEqual(e.published,[]);
  await u.press('inspiration-detail-apply');assert.deepEqual(e.published,[[prompt]]);
  await u.press('favorite-upma:p01');assert.equal(e.file,'[]');assert.ok(u.text('还没有收藏'));
  assert.deepEqual([...new Set(e.calls.map(x=>x[0]))],['thumbnail-cache','favorites-write']);
});

test('stale public cache and built-ins are visible before a slow network completes',async t=>{
  const e=environment(),url='https://www.upma.cn/image-prompts';
  e.sources='["upma","storyboard"]';e.cache={[url]:{body:upma,stale:true}};
  let complete;const blocked=new Promise(resolve=>{complete=resolve;});e.read=()=>blocked;
  const u=mount(t,e);await u.start();
  assert.ok(u.ids().includes('inspiration-case-upma:p01'));assert.ok(u.ids().some(id=>id.includes('storyboard:')));
  assert.deepEqual(e.calls.filter(x=>x[1]===url).map(x=>x[0]),['catalog-cache','catalog']);
  await u.step(()=>complete(JSON.stringify({body:upma,cached:true,stale:true})));
});

test('cancelling a pending public detail discards late response without touching the draft',async t=>{
  const e=environment();e.sources='["motuart"]';
  const list='<a href="/prompts/cinematic/123"><h2>人物摄影</h2></a>';
  let complete;const blocked=new Promise(resolve=>{complete=resolve;});
  const details=JSON.stringify({body:'<h1>公开详情</h1><h2>完整提示词</h2><pre>主体 &amp; 光线</pre>'});
  e.read=url=>url.endsWith('/123')?blocked:JSON.stringify({body:list});
  const u=mount(t,e);await u.start();assert.equal(u.ids().length,1);
  const id=u.ids()[0];await u.step(()=>{void u.one(id).props.onPress();});
  assert.equal(u.one('inspiration-detail-apply').props.disabled,true);
  await u.back();await u.step(()=>complete(details));
  assert.equal(u.byId('inspiration-detail').length,0);assert.deepEqual(e.published,[]);
  await u.press(id);assert.ok(u.text('主体 & 光线'));await u.press('inspiration-detail-apply');assert.deepEqual(e.published,[['主体 & 光线']]);
});

test('opening another source after closing pending detail isolates stale requests and actions',async t=>{
  const e=environment();e.sources='["motuart","storyboard"]';
  let complete;const blocked=new Promise(resolve=>{complete=resolve;});
  e.read=url=>url.endsWith('/123')?blocked:JSON.stringify({body:'<a href="/prompts/cinematic/123"><h2>摄影</h2></a>'});
  const u=mount(t,e);await u.start();const remote=u.ids().find(id=>id.includes('motuart:'));
  await u.step(()=>{void u.one(remote).props.onPress();});
  const oldApply=u.one('inspiration-detail-apply').props.onPress;await u.press('inspiration-detail-cancel');
  await u.search('雾站九格连续分镜');await u.press('inspiration-case-storyboard:mist-tram-grid');
  await u.step(()=>{complete(JSON.stringify({body:'<h1>旧详情</h1><h2>完整提示词</h2><pre>旧内容不得覆盖</pre>'}));return oldApply();});
  assert.equal(u.text('原创示意'),0);assert.equal(u.byId('inspiration-detail-photos').length,0);assert.match(u.one('inspiration-detail-prompt').children.join(''),/3x3/);assert.equal(u.text('旧内容不得覆盖'),0);assert.deepEqual(e.published,[]);
  await u.press('inspiration-detail-apply');assert.equal(e.published.length,1);assert.match(e.published[0][0],/3x3/);
});

test('remote card without full prompt can retry without adopting a partial reply',async t=>{
  const e=environment();e.sources='["motuart"]';let attempts=0;
  e.read=url=>JSON.stringify({body:url.endsWith('/123')?(++attempts===1?'<h1>只有标题</h1>':'<h1>详情</h1><h2>完整提示词</h2><pre>完整光线提示词</pre>'):'<a href="/prompts/cinematic/123"><h2>摄影</h2></a>'});
  const u=mount(t,e);await u.start();const id=u.ids()[0];assert.match(u.one(id).props.accessibilityHint,/查看案例/);
  await u.double(id);assert.equal(attempts,1);assert.equal(u.one('inspiration-detail-apply').props.disabled,true);assert.deepEqual(e.published,[]);
  await u.double('inspiration-detail-retry');assert.equal(attempts,2);assert.deepEqual(e.published,[]);
  assert.ok(u.text('完整光线提示词'));await u.press('inspiration-detail-apply');assert.deepEqual(e.published,[['完整光线提示词']]);
});

test('text-only ComfyUI case renders a prompt excerpt and can be saved and applied offline',async t=>{
  const e=environment(),u=mount(t,e);await u.start();
  const key='comfy:mist-celadon-tile',id='inspiration-case-'+key,preview='case-preview-text-'+key;
  await u.search('雾青釉砖微距');assert.equal(u.byId(id).length,1);
  assert.ok(u.text('文字预览'));
  const paragraph=u.one(preview);assert.equal(paragraph.type,'Text');assert.equal(paragraph.props.numberOfLines,3);
  const excerpt=paragraph.children.join('');assert.ok(excerpt.length>30);assert.match(excerpt,/釉砖/);
  assert.equal(u.one(id).findAll(n=>n.type==='Image'&&n.props.resizeMode==='cover').length,0);
  await u.press('favorite-'+key);await u.press('inspiration-favorites');assert.equal(u.one(preview).children.join(''),excerpt);
  await u.press(id);const full=u.one('inspiration-detail-prompt').children.join('');assert.equal(full.replace(/\s+/g,' ').trim(),excerpt);assert.deepEqual(e.published,[]);
  await u.press('inspiration-detail-apply');assert.equal(e.published.length,1);assert.match(e.published[0][0],/釉砖/);
  assert.ok(!e.calls.some(([call])=>/catalog|thumbnail/.test(call)));
});

test('compact and enlarged text cards keep the heading beside and the excerpt below the heart target',async t=>{
  const key='comfy:mist-celadon-tile';
  for(const [width,fontScale,columns,reduceMotion] of [[335,1.29,2,false],[335,1.6,1,false],[335,1.6,1,true]]){
    const e=environment(),u=mount(t,e,{width,fontScale,reduceMotion});await u.start();await u.search('雾青釉砖微距');
    assert.equal(u.byId('inspiration-lanes').length,columns===2?1:0);
    const excerpt=u.one('case-preview-text-'+key),body=excerpt.parent;
    const heading=body.findAll(n=>n.type==='View'&&flatten(n.props.style).paddingRight===32)[0];
    const heart=u.one('favorite-'+key),card=u.one('inspiration-case-'+key);
    const glow=target=>target.findAll(n=>n.type==='Image'&&n.props.source==='asset:go-glow.png');
    assert.equal(heartImage(heart).props.style.width,22);
    assert.equal(heartImage(u.one('inspiration-favorites')).props.style.width,18);
    for(const id of ['inspiration-favorites','inspiration-recommendations','inspiration-filters']){
      const button=u.one(id),target=flatten(button.props.style);
      assert.equal(target.width,48);assert.equal(target.height,48);
      assert.equal(target.alignItems,'center');assert.equal(target.justifyContent,'center');
      assert.equal(button.props.accessibilityRole,'button');assert.ok(button.props.accessibilityLabel);
      const faces=button.findAll(n=>typeof n.type==='string'&&n.props.pointerEvents==='none'&&flatten(n.props.style).borderRadius===18);
      assert.equal(faces.length,1,id);
      assert.equal(flatten(faces[0].props.style).width,36);assert.equal(flatten(faces[0].props.style).height,36);
      const glyphs=faces[0].findAll(n=>typeof n.type==='string'&&hostParent(n)===faces[0]&&flatten(n.props.style).width===18&&flatten(n.props.style).height===18);
      assert.equal(glyphs.length,1,id);
    }
    assert.equal(flatten(hostParent(card).props.style).borderRadius,20);
    assert.equal(flatten(card.props.style).backgroundColor,undefined);
    assert.deepEqual(glow(card),[]);assert.deepEqual(glow(heart),[]);
    const event={nativeEvent:{locationX:24,locationY:24}};
    await act(async()=>{card.props.onPressIn(event);});
    assert.equal(glow(card).length>0,!reduceMotion);assert.deepEqual(glow(heart),[]);
    assert.equal(heart.props.onPressIn,undefined);assert.equal(heart.props.android_ripple,undefined);
    assert.ok(heart.findAll(n=>typeof n.type==='string').every(n=>!flatten(n.props.style).backgroundColor));
    await act(async()=>{card.props.onPressOut(event);});
    assert.equal(e.published.length,0);
    const hit=flatten(heart.props.style),text=flatten(body.props.style),label=flatten(heading.props.style);
    assert.equal(hit.width,48);assert.equal(hit.height,48);
    assert.ok(text.padding+label.paddingRight>=hit.width);
    assert.ok(text.padding+label.minHeight+text.gap>=hit.height);
    assert.equal(flatten(excerpt.props.style).paddingRight,undefined);
    assert.equal(flatten(excerpt.props.style).fontSize,14);assert.equal(flatten(excerpt.props.style).lineHeight,20);
    await u.press('inspiration-case-'+key);
    assert.equal(heartImage(u.one('inspiration-detail-favorite')).props.style.width,22);
    assert.deepEqual(e.published,[]);await u.back();
    await u.dispose();
  }
});

test('favorite card, toolbar and detail use the same outline and selected colors in both appearances',async t=>{
  const key='storyboard:mist-tram-grid',card='favorite-'+key,toolbar='inspiration-favorites',detail='inspiration-detail-favorite';
  for(const [appearance,ink,selected] of [['light','#1e232e','#ae3656'],['dark','#e6e9f0','#f7a3b5']]){
    const u=mount(t,environment(),{appearance,reduceMotion:true});await u.start();await u.search('雾站九格连续分镜');
    const tint=(id,filled)=>heartImage(u.one(id),filled).props.style.tintColor;
    assert.equal(tint(card,false),ink);assert.equal(tint(toolbar,false),ink);
    let stopped=0;
    await u.step(()=>u.one(card).props.onPress({stopPropagation(){stopped++;}}));
    assert.equal(stopped,1);assert.equal(u.byId('inspiration-detail').length,0);
    assert.equal(tint(card,true),selected);
    await u.press(toolbar);assert.equal(tint(toolbar,true),selected);
    await u.press('inspiration-case-'+key);assert.equal(tint(detail,true),selected);
    await u.press(detail);assert.equal(tint(detail,false),ink);
    await u.dispose();
  }
});

test('card-local beat starts only after one committed add; rapid taps never stack',async t=>{
  const e=environment(),u=mount(t,e),key='storyboard:mist-tram-grid',id='favorite-'+key,burst='favorite-burst-'+key;
  await u.start();await u.search('雾站九格连续分镜');
  let finish;const write=e.bridge.writeInspirationFavorites;
  e.bridge.writeInspirationFavorites=json=>new Promise(resolve=>{finish=async accepted=>resolve(accepted?await write(json):'false');});
  const tap=()=>u.one(id).props.onPress();
  await u.step(()=>{void tap();void tap();});
  assert.equal(u.byId(burst).length,0);assert.equal(u.one(id).props.accessibilityState.checked,false);
  await u.step(()=>finish(false));assert.equal(u.byId(burst).length,0);assert.deepEqual(e.animations,[]);assert.ok(u.text('收藏未保存'));
  await u.step(()=>{void tap();void tap();});await u.step(()=>finish(true));
  assert.equal(heartImage(u.one(id),true).props.style.tintColor,'#ae3656');
  assert.equal(e.calls.filter(([call])=>call==='favorites-write').length,1);
  assert.deepEqual(e.animations.map(config=>[config.toValue,config.stiffness,config.damping]),[[1.3,300,10],[1,300,10]]);
  const effects=u.one(burst);assert.equal(effects.props.pointerEvents,'none');assert.equal(effects.props.accessibilityElementsHidden,true);
  assert.equal(effects.findAll(n=>n.type==='AnimatedView').length,8);
  const onFinish=e.finishHeart;
  await u.step(()=>onFinish(false));assert.equal(u.byId(burst).length,0);
  await u.step(()=>{void tap();void tap();});await u.step(()=>finish(true));
  assert.equal(u.one(id).props.accessibilityState.checked,false);assert.equal(e.animations.length,2);assert.equal(u.byId(burst).length,0);
  await u.step(()=>{void tap();});await u.step(()=>finish(true));assert.equal(e.animations.length,4);
  await u.step(()=>e.emitReduce(true));assert.equal(u.byId(burst).length,0);
  await u.step(()=>e.emitReduce(false));assert.equal(u.byId(burst).length,0);assert.equal(e.animations.length,4);
});

test('restored, off-screen and detail additions set the checked state without replay',async t=>{
  const e=environment(),u=mount(t,e),key='storyboard:mist-tram-grid',id='favorite-'+key,burst='favorite-burst-'+key;
  await u.start();await u.search('雾站九格连续分镜');
  let finish;const write=e.bridge.writeInspirationFavorites;
  e.bridge.writeInspirationFavorites=json=>new Promise(resolve=>{finish=async()=>resolve(await write(json));});
  await u.step(()=>{void u.one(id).props.onPress();});
  await u.search('雾青釉砖微距');assert.equal(u.byId(id).length,0);
  await u.step(()=>finish());await u.search('雾站九格连续分镜');
  assert.equal(u.one(id).props.accessibilityState.checked,true);assert.deepEqual(e.animations,[]);assert.equal(u.byId(burst).length,0);
  e.bridge.writeInspirationFavorites=write;
  await u.press(id);await u.press('inspiration-case-'+key);await u.press('inspiration-detail-favorite');await u.back();
  assert.equal(u.one(id).props.accessibilityState.checked,true);assert.deepEqual(e.animations,[]);
  await u.dispose();const restored=mount(t,e,{reduceMotion:true});await restored.start();await restored.search('雾站九格连续分镜');
  assert.equal(restored.one(id).props.accessibilityState.checked,true);assert.equal(restored.byId(burst).length,0);
  await restored.press(id);await restored.press(id);assert.equal(restored.one(id).props.accessibilityState.checked,true);assert.deepEqual(e.animations,[]);
});

test('leaving discovery before a delayed cache read does not start the public request',async t=>{
  const e=environment();e.sources='["upma"]';let resolveCache;
  e.bridge.readCachedInspirationCatalog=()=>new Promise(resolve=>{resolveCache=resolve;});
  const u=mount(t,e);await u.start();assert.equal(typeof resolveCache,'function');
  await u.render(false);await u.step(()=>resolveCache('{}'));
  assert.equal(e.calls.some(([call])=>call==='catalog'),false);
  await u.render(true);await u.step(()=>resolveCache('{}'));
  assert.equal(e.calls.filter(([call])=>call==='catalog').length,1);
});

test('two discovery mounts share source reads, in-flight catalogs and committed favorites',async t=>{
  const e=environment();e.sources='["upma"]';let finish;
  e.read=()=>new Promise(resolve=>{finish=resolve;});
  const a=mount(t,e,{shared:true}),b=mount(t,e,{shared:true});
  await a.start();await b.start();
  await a.render(false); // The active surface still needs the same in-flight catalog.
  await b.step(()=>finish(JSON.stringify({body:upma})));
  await a.render(true);await a.search('陶罐和纸灯');await b.search('陶罐和纸灯');
  await b.press('favorite-upma:p02');
  assert.equal(a.one('favorite-upma:p02').props.accessibilityState.checked,true);
  assert.equal(a.byId('favorite-burst-upma:p02').length,0);
  assert.equal(b.byId('favorite-burst-upma:p02').length,1);
  await a.press('favorite-upma:p02');
  assert.equal(b.one('favorite-upma:p02').props.accessibilityState.checked,false);
  for(const [name,count] of [['sources-read',1],['favorites-read',1],['catalog',1],['favorites-write',2]]){
    assert.equal(e.calls.filter(([n])=>n===name).length,count,name);
  }
});

test('reopened discovery reuses persisted paginated HTML and full detail; no network when cached',async t=>{
  const nav='https://navxd.com/prompt-template-library?cat=image&pg=';
  const motu='https://motuart.com/prompts/cinematic',detail=motu+'/112';
  const navBody=(id,title,page)=>`<article class="plg-card"><a href="/prompt/${id}">link</a><h3 class="plg-vtitle">${title}</h3><button data-prompt="完整测试提示 ${id}">copy</button></article><div class="plg-pager" id="plgPager"><span class="cur">${page}</span><a href="?cat=image&#038;pg=2">2</a></div>`;
  const pages={
    [nav+'1']:navBody('first','第一案例',1),[nav+'2']:navBody('second','第二案例',2),
    [motu]:'<a href="/prompts/cinematic/112"><h2>墨图测试</h2></a>',
    [detail]:'<h1>墨图测试</h1><h2>完整提示词</h2><pre>远山和纸灯的完整提案。</pre>',
  };
  const e=environment();e.sources='["navxd","motuart"]';e.cache={};e.pending={};
  e.read=url=>{assert.ok(pages[url],url);e.pending[url]=pages[url];return JSON.stringify({body:pages[url],pending:'test-token'});};
  e.bridge.finishCatalog=async(url,token,valid)=>{assert.equal(token,'test-token');assert.ok(valid);e.cache[url]={body:e.pending[url],cached:true};return '{}';};
  const a=mount(t,e);await a.start();await a.press('inspiration-next-page');
  await a.search('墨图测试');await a.press('inspiration-case-motuart:cinematic-112');
  assert.equal(a.one('inspiration-detail-prompt').children.join(''),'远山和纸灯的完整提案。');
  assert.equal(Object.keys(e.cache).length,4);await a.dispose();e.calls.length=0;e.offline=true;e.read=()=>{throw Error('offline');};
  e.cache[detail].stale=true;
  const b=mount(t,e);await b.start();await b.search('第二案例');assert.ok(b.ids().includes('inspiration-case-navxd:second'));
  await b.search('墨图测试');await b.press('inspiration-case-motuart:cinematic-112');
  assert.equal(b.one('inspiration-detail-prompt').children.join(''),'远山和纸灯的完整提案。');
  assert.equal(e.calls.some(([name])=>name==='catalog'),false);assert.deepEqual(e.published,[]);
});

test('source-specific selectors, stale exact cache and late results never cross categories',async t=>{
  const nav='https://navxd.com/prompt-template-library?cat=image&pg=1',motu='https://motuart.com/prompts/';
  const navRow='<article class="plg-card"><a href="/prompt/sample-nav">link</a><h3 class="plg-vtitle">模板示例</h3><button data-prompt="测试">copy</button></article>';
  const motuRow=(slug,id)=>`<a href="/prompts/${slug}/${id}"><h2>Sample ${slug}</h2></a>`;
  const e=environment();e.sources='["navxd","motuart"]';
  e.cache={[nav]:{body:navRow,cached:true},[motu+'cinematic']:{body:motuRow('cinematic',101),cached:true}};
  let anime;
  e.read=url=>{
    if(url===motu+'anime')return new Promise(resolve=>{anime=resolve;});
    throw Error('公开来源暂离线');
  };
  const u=mount(t,e);await u.start();await u.press('inspiration-filters');
  assert.equal(u.byId('inspiration-partition-anime').length,0);
  assert.ok(u.text('墨图默认专题：摄影 · 电影'));
  await u.press('inspiration-source-motuart');
  assert.ok(u.text('墨图当前专题：摄影 · 电影'));
  assert.equal(u.one('inspiration-partition-rail').findAll(n=>typeof n.type==='string'&&n.props.accessibilityRole==='tab').length,14);
  assert.equal(u.byId('inspiration-serverOrigin-curated').length,0);
  assert.deepEqual(u.ids(),['inspiration-case-motuart:cinematic-101']);
  await u.press('inspiration-partition-anime');assert.equal(typeof anime,'function');assert.deepEqual(u.ids(),[]);
  await u.press('inspiration-source-navxd');
  assert.equal(u.byId('inspiration-partition-anime').length,0);
  assert.equal(e.calls.some(([kind])=>kind==='external-link'),false);
  await u.press('navxd-advanced-link');
  assert.deepEqual(e.calls.filter(([kind])=>kind==='external-link'),[['external-link','https://navxd.com/prompt-template-library?cat=image']]);
  assert.deepEqual(u.ids(),['inspiration-case-navxd:sample-nav']);
  await u.step(()=>anime(JSON.stringify({body:motuRow('anime',102)})));
  assert.deepEqual(u.ids(),['inspiration-case-navxd:sample-nav']);
  await u.press('inspiration-serverOrigin-curated');
  assert.deepEqual(u.ids(),[]);
  assert.ok(e.calls.some(([kind,url])=>kind==='catalog'&&url===nav+'&origin=curated'));
  assert.equal(e.calls.some(([kind])=>kind==='favorites-write'),false);
});

test('favorites keep independent filters and restore discovery without a public read',async t=>{
  const e=environment(),u=mount(t,e);await u.start();
  const card='inspiration-case-storyboard:mist-tram-grid';
  await u.search('雾站九格连续分镜');await u.press('favorite-storyboard:mist-tram-grid');
  await u.press('inspiration-filters');await u.press('inspiration-source-comfy');
  assert.ok(u.text('已启用来源'));assert.deepEqual(u.ids(),[]);
  await u.press('inspiration-favorites');assert.deepEqual(u.ids(),[card]);
  assert.equal(u.one('inspiration-search').props.value,'');
  assert.equal(u.byId('inspiration-source-comfy').length,0);
  await u.search('收藏自己的筛选');assert.deepEqual(u.ids(),[]);
  await u.press('inspiration-favorites');
  assert.equal(u.one('inspiration-search').props.value,'雾站九格连续分镜');
  assert.equal(u.one('inspiration-source-comfy').props.accessibilityState.selected,true);
  await u.press('inspiration-favorites');
  assert.equal(u.one('inspiration-search').props.value,'收藏自己的筛选');
  assert.equal(e.calls.some(([type])=>type.startsWith('catalog')),false);
});

test('no-store public cases remain readable without creating an offline favorite',async t=>{
  const e=environment();e.sources='["storyboard","upma"]';
  e.read=async()=>JSON.stringify({body:upma,noStore:true});
  const data='data:image/jpeg;base64,YQ==';
  e.bridge.thumbnail=async(...args)=>{e.calls.push(['thumbnail',...args]);return JSON.stringify({uri:data,noStore:true});};
  const u=mount(t,e,{shared:true});await u.start();await u.search('纸灯和雨夜');
  const key='upma:p01';
  assert.equal(u.one('inspiration-case-'+key).findAll(n=>n.type==='Image'&&n.props.source?.uri===data).length,1);
  await u.press('favorite-'+key);assert.equal(e.file,'[]');assert.ok(u.text('该来源不允许离线保存'));
  await u.press('inspiration-case-'+key);assert.ok(u.text(prompt));
  assert.deepEqual(e.published,[]);await u.press('inspiration-detail-apply');assert.deepEqual(e.published,[[prompt]]);
  const downloads=e.calls.filter(([method])=>method==='thumbnail').length;
  await u.dispose();const v=mount(t,e,{shared:true});await v.start();await v.search('纸灯和雨夜');
  assert.ok(e.calls.filter(([method])=>method==='thumbnail').length>downloads);
  assert.equal(e.calls.filter(([method])=>method==='favorites-write').length,0);
});

test('Theme rail filters across libraries and can reset without opening advanced filters',async t=>{
  const e=environment(),u=mount(t,e,{bottomInset:82});await u.start();
  assert.equal(u.one('inspiration-page').props.style.paddingHorizontal,16);
  assert.equal(u.one('inspiration-grid').props.contentContainerStyle.paddingBottom,102);
  assert.equal(u.one('inspiration-theme-rail').props.horizontal,true);
  assert.ok(u.byId('inspiration-lanes').every(lane=>lane.props.style.gap===12));
  assert.equal(u.byId('inspiration-source-all').length,0);
  await u.press('inspiration-theme-story');
  assert.equal(u.one('inspiration-theme-story').props.accessibilityState.selected,true);
  assert.ok(u.ids().some(id=>id.includes('storyboard:')));
  await u.search('雾青釉砖微距');assert.equal(u.ids().length,0);
  await u.press('inspiration-empty-reset');assert.equal(u.one('inspiration-theme-all').props.accessibilityState.selected,true);
  await u.press('inspiration-theme-3d');await u.search('海雾陶土灯塔');
  assert.deepEqual(u.ids(),['inspiration-case-comfy:mist-clay-beacon']);
});

test('loaded photo becomes a rounded preview; its title stays below and heart stays independent',async t=>{
  const e=environment();e.sources='["upma","storyboard"]';const u=mount(t,e);await u.start();await u.search('纸灯和雨夜');
  const key='upma:p01',id='inspiration-case-'+key,textId='case-preview-text-'+key;
  const card=u.one(id),heart=u.one('favorite-'+key);
  const image=card.find(n=>n.type==='Image'&&typeof n.props.onLoad==='function');
  assert.equal(flatten(hostParent(card).props.style).borderRadius,20);
  assert.equal(u.byId(textId).length,1);assert.equal(u.text('纸灯和雨夜'),1);
  await u.step(()=>image.props.onLoad());
  assert.equal(flatten(hostParent(card).props.style).borderRadius,14);
  assert.equal(u.byId(textId).length,0);assert.equal(u.text('纸灯和雨夜'),1);
  const title=card.find(n=>n.type==='Text'&&n.children.join('')==='纸灯和雨夜');
  assert.notEqual(flatten(title.props.style).color,'#ffffff');
  assert.equal(flatten(heart.props.style).width,48);
  const edge=heart.findAll(n=>n.type==='Image'&&n.props.source==='asset:heart-edge.png');
  assert.equal(edge.length,1);assert.equal(flatten(edge[0].props.style).tintColor,'#2B2023');
  assert.equal(heartImage(heart).props.style.tintColor,'#FFF8F2');
  await u.press('favorite-'+key);assert.equal(heartImage(heart,true).props.style.tintColor,'#F7A3B5');
  await u.step(()=>image.props.onError());assert.equal(u.byId(textId).length,1);assert.equal(u.text('纸灯和雨夜'),1);
  await u.search('雾站九格连续分镜');assert.equal(u.text('原创示意'),0);
  const textCase=u.one('inspiration-case-storyboard:mist-tram-grid');
  assert.equal(textCase.findAll(n=>n.type==='Image'&&n.props.resizeMode==='cover').length,0);
  assert.ok(u.one('case-preview-text-storyboard:mist-tram-grid').children.join('').length>20);
});