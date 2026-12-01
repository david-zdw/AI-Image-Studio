import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,work} from './support/studioMounted.mjs';

const {act}=renderer,{createElement:h}=React;
const styleOf=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
const event=value=>({nativeEvent:value});
const point=(identifier,x,y)=>({identifier,pageX:x+30,pageY:y+60,locationX:x,locationY:y});
const touches=(...values)=>event({touches:values.map(value=>point(...value))});

async function mount(t,module,path,props,native={}){
  const {rn}=makeRN(native);
  const Component=loadSource(rn,path)[module];
  let root;await act(async()=>{root=renderer.create(h(Component,props));});
  t.after(()=>act(async()=>root.unmount()));
  const nodes=id=>root.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const get=id=>{
    const hits=nodes(id);
    assert.equal(hits.length,1,id);return hits[0];
  };
  const image=()=>{
    const nodes=root.root.findAllByType('Image').filter(n=>n.props.onLoad);
    assert.equal(nodes.length,1);return nodes[0];
  };
  const emit=(id,name,value)=>act(async()=>get(id).props[name](value));
  const open=async(id,w=300,h=220)=>{
    await emit(id,'onLayout',event({layout:{width:w,height:h}}));
    await act(async()=>image().props.onLoad(event({source:{width:600,height:440}})));
  };
  const touch=(name,...values)=>emit('zoom-photo-touch',name,touches(...values));
  const matrix=()=>({scale:styleOf(image().props.style).transform[0].scale,offset:image().parent.props.style.transform.map(x=>Object.values(x)[0])});
  return {root,get,nodes,image,open,emit,touch,matrix,update:props=>act(async()=>root.update(h(Component,props)))};
}

const galleryPhoto=(id,prompt,model=id)=>({...work,id,prompt,model,media:{...work.media,file:`${id}.jpg`,uri:`file:///studio/${id}.jpg`,thumb:`file:///studio/${id}-thumb.jpg`}});
const albumEntry=item=>({item,uri:item.media.thumb,thumb:item.media.thumb,originalUnavailable:false});
function liveAlbum(initial){
  const listeners=new Set();let entries=initial.map(albumEntry);
  return {getSnapshot:()=>entries,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);},
    set:next=>act(async()=>{entries=next.map(albumEntry);listeners.forEach(fn=>fn());})};
}
async function horizontal(v,dx,dy=0){
  await v.touch('onResponderGrant',[0,150,110]);
  await v.touch('onResponderMove',[0,150+dx/2,110+dy/2]);
  await v.emit('zoom-photo-touch','onResponderRelease',event({changedTouches:[point(0,150+dx,110+dy)]}));
}

test('同时双指按距离缩放，以偏心焦点定位并允许双指平移；抬起一指无跳变',async t=>{
  const v=await mount(t,'ZoomPhoto','ui/ZoomPhoto.js',{uri:work.media.uri,accessibilityLabel:'测试山谷'});
  await v.open('zoom-photo-frame');
  assert.equal(v.get('zoom-photo-touch').props.accessibilityLabel,'测试山谷');
  await v.touch('onResponderGrant',[0,70,85]);
  await v.touch('onResponderStart',[1,130,85],[0,70,85]);
  await v.touch('onResponderMove',[0,40,85],[1,160,85]);
  assert.deepEqual(v.matrix(),{scale:2,offset:[50,25]});
  // Distance remains the same, only the centroid moves; pointer order may change.
  await v.touch('onResponderMove',[1,170,95],[0,50,95]);
  assert.deepEqual(v.matrix(),{scale:2,offset:[60,35]});
  await v.touch('onResponderEnd',[1,170,95]);
  await v.touch('onResponderMove',[1,190,90]);
  assert.deepEqual(v.matrix(),{scale:2,offset:[80,30]});
  // A different second finger reanchors at the current transform and shrinks it back.
  await v.touch('onResponderStart',[1,190,90],[2,70,90]);
  await v.touch('onResponderMove',[1,160,90],[2,100,90]);
  assert.deepEqual(v.matrix(),{scale:1,offset:[0,0]});
});

test('放大上限、拖动边缘、按钮和读屏重置、新图与重排复位',async t=>{
  const v=await mount(t,'ZoomPhoto','ui/ZoomPhoto.js',{uri:work.media.uri});
  await v.open('zoom-photo-frame');
  await v.touch('onResponderGrant',[0,145,110],[1,155,110]);
  await v.touch('onResponderMove',[0,5,110],[1,295,110]);
  assert.equal(v.matrix().scale,4);
  await v.touch('onResponderEnd',[1,295,110]);
  await v.touch('onResponderMove',[1,1700,1000]);
  assert.deepEqual(v.matrix(),{scale:4,offset:[450,330]});
  await v.emit('zoom-photo-touch','onAccessibilityAction',event({actionName:'zoomOut'}));
  assert.equal(v.get('zoom-photo-touch').props.accessibilityValue.text,'267%');
  await v.emit('zoom-photo-fit','onPress');
  assert.deepEqual(v.matrix(),{scale:1,offset:[0,0]});
  await v.emit('zoom-photo-fit','onPress');
  await v.emit('zoom-photo-frame','onLayout',event({layout:{width:440,height:290}}));
  assert.deepEqual(v.matrix(),{scale:1,offset:[0,0]});
  await v.emit('zoom-photo-fit','onPress');
  await v.update({uri:'file:///next.jpg'});
  await v.open('zoom-photo-frame');
  assert.deepEqual(v.matrix(),{scale:1,offset:[0,0]});
  await act(async()=>v.image().props.onError());
  assert.equal(v.root.root.findAll(n=>n.props.testID==='zoom-photo-touch').length,0);
});

test('作品打开原图并保留详情动作，标注返回后复位，硬件返回退出预览',async t=>{
  let close=0;
  const v=await mount(t,'default','ui/Viewer.js',{media:work.media,item:work,onClose:()=>close++});
  await v.open('viewer-image-frame');
  assert.equal(v.image().props.source.uri,work.media.uri);
  assert.equal(v.get('viewer-prompt-summary').props.children,work.prompt);
  assert.ok(v.get('viewer-work-byline').props.children.includes(work.model),'the prompt and model are visible without opening the info panel');
  assert.equal(v.get('zoom-photo-touch').props.accessibilityLabel,work.prompt);
  await v.emit('viewer-info','onPress');
  assert.ok(v.get('viewer-copy-prompt'));assert.ok(v.get('viewer-delete'));
  assert.ok(v.get('viewer-export'));assert.ok(v.get('viewer-share'));assert.ok(v.get('viewer-continue'));
  await v.emit('viewer-zoom','onPress');assert.equal(v.matrix().scale,2);
  await v.emit('viewer-annotate','onPress');
  await v.open('viewer-image-frame');
  assert.equal(v.image().props.source.uri,work.media.thumb);
  assert.ok(v.get('annotation-canvas'));
  await act(async()=>v.root.root.findByType('Modal').props.onRequestClose());assert.equal(close,0);
  await v.open('viewer-image-frame');assert.equal(v.matrix().scale,1);
  await act(async()=>v.root.root.findByType('Modal').props.onRequestClose());assert.equal(close,1);
});

const originalActions=['continue','annotate','export','copy','share'];

test('原图解码失败时只看缩略图，缩放或迟到的原图事件不会恢复原图动作',async t=>{
  const calls=[],record=name=>async arg=>calls.push([name,arg]);
  const v=await mount(t,'default','ui/Viewer.js',{media:work.media,item:work,onClose:()=>{},onEdit:record('edit'),onDelete:record('delete')},
    {exportImage:record('export'),copyImage:record('copy'),shareImage:record('share'),copyText:record('prompt')});
  const disabled=()=>originalActions.forEach(action=>assert.equal(v.get(`viewer-${action}`).props.accessibilityState.disabled,true,action));
  const original=v.image().props;
  assert.equal(original.source.uri,work.media.uri);
  disabled();
  await act(async()=>original.onError());
  assert.equal(v.image().props.source.uri,work.media.thumb);
  const warning=v.get('viewer-original-unavailable').props;
  assert.match(warning.children.join(''),/原图不可用.*缩略图仅供预览/);
  assert.equal(warning.accessibilityLiveRegion,'polite');
  await v.open('viewer-image-frame');
  assert.match(v.get('zoom-photo-touch').props.accessibilityLabel,/^缩略预览：/);
  await v.emit('viewer-zoom','onPress');assert.equal(v.matrix().scale,2);
  await act(async()=>original.onLoad(event({source:{width:800,height:400}})));
  assert.equal(v.image().props.source.uri,work.media.thumb);
  disabled();
  for(const action of originalActions)await act(async()=>v.get(`viewer-${action}`).props.onPress?.());
  assert.deepEqual(calls,[]);
  await v.emit('viewer-info','onPress');
  await v.emit('viewer-copy-prompt','onPress');await v.emit('viewer-delete','onPress');
  assert.deepEqual(calls,[['prompt',work.prompt],['delete',work]]);
  await act(async()=>v.image().props.onError());
  assert.equal(v.image().props.source.uri,work.media.thumb,'never fall back to the broken original');
  assert.ok(v.root.root.findAllByType('Text').some(n=>n.props.children==='无法读取图片。'));
});

test('原图 URI 缺失时直接显示只读缩略图，同地址不能当作独立回退',async t=>{
  const media={...work.media,uri:undefined},v=await mount(t,'default','ui/Viewer.js',{media,item:work,initialMark:true});
  assert.equal(v.image().props.source.uri,media.thumb);
  await v.open('viewer-image-frame');
  assert.equal(v.get('viewer-annotate').props.disabled,true);
  assert.equal(v.get('viewer-export').props.disabled,true);
  await v.update({media:{...work.media,thumb:work.media.uri},item:work});
  await act(async()=>v.image().props.onError());
  assert.match(v.get('viewer-original-unavailable').props.children.join(''),/原图不可用/);
  assert.doesNotMatch(v.get('viewer-original-unavailable').props.children.join(''),/缩略图/);
  assert.equal(v.image().props.source,undefined);
  assert.equal(v.get('viewer-share').props.disabled,true);
});

test('从非首张进入，按可见顺序和边界切图、只挂当前原图及其资料和动作',async t=>{
  const [a,b,c]=[galleryPhoto('a','第一张的描述'),galleryPhoto('b','第二张的描述'),galleryPhoto('c','第三张的描述','当前模型')];
  const album=liveAlbum([a,b,c]),calls=[],record=name=>async value=>calls.push([name,value]);
  const v=await mount(t,'default','ui/Viewer.js',{item:b,media:b.media,album,onClose:()=>{},onEdit:record('edit')},
    {exportImage:record('export'),shareImage:record('share'),copyImage:record('copy')});
  const position=()=>v.get('viewer-album-position').props.children;
  const disabled=id=>v.get(id).props.accessibilityState.disabled;
  const current=async(item,count)=>{
    assert.equal(v.image().props.source.uri,item.media.uri);
    assert.equal(position(),count);
    assert.equal(v.get('viewer-prompt-summary').props.children,item.prompt);
    await v.open('viewer-image-frame');
    assert.equal(v.get('zoom-photo-touch').props.accessibilityValue.text,'100%');
  };
  await current(b,'2 / 3');
  const staleExport=v.get('viewer-export').props.onPress,oldDecode=v.image().props.onLoad;
  await horizontal(v,104);
  assert.equal(disabled('viewer-previous'),true);
  await current(a,'1 / 3');
  await horizontal(v,104);assert.equal(position(),'1 / 3','no wrap at the beginning');
  await horizontal(v,-104);await current(b,'2 / 3');
  await v.emit('viewer-next','onPress');
  assert.equal(disabled('viewer-next'),true);
  assert.equal(disabled('viewer-continue'),true,'replacement must decode first');
  await act(async()=>{await staleExport();oldDecode(event({source:{width:800,height:400}}));});
  assert.equal(disabled('viewer-continue'),true,'late decode belongs to the old rendered instance');
  assert.deepEqual(calls,[]);
  await current(c,'3 / 3');await horizontal(v,-104);assert.equal(position(),'3 / 3','no wrap at the end');
  assert.match(v.get('viewer-work-byline').props.children,/当前模型/);
  const softTheme=loadSource(makeRN({}).rn,'ui/goTheme.js').goTheme('mist',false);
  assert.equal(styleOf(v.get('viewer-continue-face').props.style).backgroundColor,softTheme.on);
  assert.notEqual(softTheme.on,softTheme.accent,'the continue face must not use the solid primary color');
  assert.equal(styleOf(v.get('viewer-continue').props.style).minHeight,48);
  for(const id of ['export','share','copy','continue'])await v.emit(`viewer-${id}`,'onPress');
  assert.deepEqual(calls,[['export',c.media.file],['share',c.media.file],['copy',c.media.file],['edit',c]]);
});

test('适屏单指横滑与竖向、缩放平移、多指和中断互斥，单张不会循环',async t=>{
  const a=galleryPhoto('only-a','A'),b=galleryPhoto('only-b','B'),album=liveAlbum([a,b]);
  const v=await mount(t,'default','ui/Viewer.js',{item:a,media:a.media,album,onClose:()=>{}});
  const position=()=>v.get('viewer-album-position').props.children;
  await v.open('viewer-image-frame');
  await horizontal(v,-25);assert.equal(position(),'1 / 2','drag shorter than the page threshold');
  await v.touch('onResponderGrant',[0,180,80]);
  await v.touch('onResponderMove',[0,175,112]);
  await v.touch('onResponderMove',[0,35,116]);
  await v.emit('zoom-photo-touch','onResponderRelease',event({changedTouches:[point(0,35,116)]}));
  assert.equal(position(),'1 / 2','a vertical gesture cannot change axes late');
  await v.emit('viewer-zoom','onPress');
  await horizontal(v,-114);assert.equal(position(),'1 / 2');assert.equal(v.matrix().scale,2);assert.ok(v.matrix().offset[0]<0);
  await v.emit('viewer-zoom','onPress');
  await v.touch('onResponderGrant',[0,140,110]);
  await v.touch('onResponderStart',[0,140,110],[1,160,110]);
  await v.touch('onResponderMove',[0,110,110],[1,190,110]);assert.equal(v.matrix().scale,4);
  await v.touch('onResponderMove',[0,140,110],[1,160,110]);assert.equal(v.matrix().scale,1);
  await v.touch('onResponderEnd',[0,140,110]);await v.touch('onResponderMove',[0,25,110]);
  await v.emit('zoom-photo-touch','onResponderRelease',event({changedTouches:[point(0,25,110)]}));
  assert.equal(position(),'1 / 2','pinch-to-fit with one remaining finger cannot page');
  await v.touch('onResponderGrant',[0,180,80]);await v.touch('onResponderMove',[0,40,80]);
  await v.emit('zoom-photo-touch','onResponderTerminate');await v.emit('zoom-photo-touch','onResponderRelease');
  assert.equal(position(),'1 / 2','cancelled responders cannot page');
  await album.set([a]);await horizontal(v,-115);
  assert.equal(position(),'1 / 1');
  for(const id of ['viewer-previous','viewer-next'])assert.equal(v.get(id).props.accessibilityState.disabled,true);
});

test('同 ID 刷新重绑图和动作，删除/清空后不允许旧回调或异步动作串图',async t=>{
  const [a,b,c]=[galleryPhoto('refresh-a','A'),galleryPhoto('refresh-b','B'),galleryPhoto('refresh-c','C')],album=liveAlbum([a,b,c]);
  const calls=[];let finishShare;
  const v=await mount(t,'default','ui/Viewer.js',{item:b,media:b.media,album,onClose:()=>{},onEdit:value=>calls.push(['edit',value])},
    {exportImage:async file=>calls.push(['export',file]),shareImage:file=>{calls.push(['share',file]);return new Promise(resolve=>{finishShare=resolve;});}});
  await v.open('viewer-image-frame');
  const staleExport=v.get('viewer-export').props.onPress,staleContinue=v.get('viewer-continue').props.onPress;
  const b2={...b,prompt:'刷新描述',media:{...b.media,file:'replacement.jpg',uri:'file:///studio/replacement.jpg'}};
  await album.set([a,b2,c]);
  assert.equal(v.get('viewer-prompt-summary').props.children,'刷新描述');
  assert.equal(v.image().props.source.uri,b2.media.uri);
  assert.equal(v.get('viewer-share').props.disabled,true);
  await act(async()=>{await staleExport();await staleContinue();});assert.deepEqual(calls,[]);
  await v.open('viewer-image-frame');
  let sharing;await act(async()=>{sharing=v.get('viewer-share').props.onPress();});
  assert.equal(v.get('viewer-next').props.disabled,true);
  await album.set([a,c]);
  assert.match(v.get('viewer-missing-work').props.children,/不可用/);
  assert.equal(v.nodes('viewer-export').length,0);assert.equal(v.nodes('viewer-continue').length,0);
  await v.emit('viewer-next','onPress');assert.ok(v.get('viewer-missing-work'),'pending share locks navigation');
  await act(async()=>{finishShare(true);await sharing;});
  await v.emit('viewer-next','onPress');assert.equal(v.image().props.source.uri,c.media.uri);
  await album.set([]);
  assert.equal(v.get('viewer-album-position').props.children,'0 / 0');assert.equal(v.nodes('viewer-tools').length,0);
  assert.deepEqual(calls,[['share',b2.media.file]]);
});

test('原图与缩略图双双解码失败时提示不阻挡切去下一张',async t=>{
  const a=galleryPhoto('broken','打不开'),b=galleryPhoto('healthy','可读取');
  const album=liveAlbum([a,b]);
  const v=await mount(t,'default','ui/Viewer.js',{item:a,media:a.media,album,onClose:()=>{}});
  await v.emit('viewer-image-frame','onLayout',event({layout:{width:300,height:220}}));
  await act(async()=>v.image().props.onError());
  assert.equal(v.image().props.source.uri,a.media.thumb);
  await v.emit('viewer-image-frame','onLayout',event({layout:{width:300,height:220}}));
  await act(async()=>v.image().props.onError());
  assert.equal(v.get('zoom-photo-error').props.pointerEvents,'none');
  assert.equal(v.get('zoom-photo-touch').props.accessible,false);
  assert.equal(v.get('viewer-share').props.disabled,true);
  await horizontal(v,-104);
  assert.equal(v.image().props.source.uri,b.media.uri);
});
