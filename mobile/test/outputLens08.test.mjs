import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {makeRN,loadSource,sample,studio} from './support/studioMounted.mjs';
import {generationPlan} from '../src/core/requestPlan.js';
import {buildInput} from '../src/ui/model.js';

const buildBody=(id,profile,mode)=>generationPlan(id,profile,buildInput({prompt:'离线契约',profile,mode,refs:[]})).body;

const h=React.createElement,{act}=renderer;
const flat=s=>Object.assign({},...[s].flat(Infinity).filter(Boolean));
const evt=y=>({nativeEvent:{contentOffset:{x:0,y}}});
function fixture(t,{width=360,height=740,fontScale=1,reduced=true,hosted=false,palette,appearance,native}={}) {
  const {rn,emitBack}=makeRN({});
  if(native)rn.NativeModules.StudioWheelFeedback=native;
  rn.useWindowDimensions=()=>({width,height,fontScale});
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>reduced;
  const [{Ink},{ParamPanel,LensPanel,ConfirmPanel},{lensWheelGeometry,lensWheelIndex},{capabilities,baseMode},core,camera,{GoSheetHost}]=
    loadSource(rn,['ui/kit.js','ui/Panels.js','ui/LensPanel.js','ui/model.js','core/providers.js','ui/camera.js','ui/GoSheet.js']);
  const scroll=[],calls=[];
  let tree;
  const setup=(Comp,props)=>{
    const body=Comp&&h(Comp,props);
    const el=h(Ink,{settings:{reduceMotion:reduced,palette,appearance}},hosted?h(GoSheetHost,{reducedMotion:reduced},body):body);
    act(()=>{if(tree)tree.update(el);else tree=renderer.create(el,{createNodeMock:({props})=>({scrollTo:value=>scroll.push([props.testID,value])})});});
  };
  const output=(provider='agnes',input={},mode={},override={})=>{
    const preset=core.getProvider(provider),profile=core.resolveProviderConfig(preset,input),cap=capabilities(provider,profile,{...baseMode,...mode});
    Object.assign(profile,override.profile);Object.assign(cap,override.cap);
    const close=()=>{calls.push('closed');setup(null);};
    const props={which:'options',s:{provider,profile,cap,mode:cap.mode},onClose:close,onMode:async(o,q,p)=>{const next=core.validateProviderPatch(preset,profile,{...p,quality:q});calls.push({o,q,p,next});}};
    setup(ParamPanel,props);return props.s;
  };
  const lens=(lens=camera.baseLens,extra={})=>setup(LensPanel,{lens,source:sample,onClose:()=>{calls.push('closed');setup(null);},onApply:value=>{calls.push(value);setup(null);},...extra});
  const all=id=>tree.root.findAll(n=>typeof n.type==='string'&&n.props.testID===id);
  const node=id=>{const found=all(id);assert.equal(found.length,1,id);return found[0];};
  const press=async id=>act(async()=>{await node(id).props.onPress();});
  const field=(id,value)=>act(()=>node(id).props.onChangeText(value));
  const text=()=>tree.root.findAllByType('Text').map(n=>[n.props.children].flat().join('')).join(' ');
  t.after(()=>{if(tree)act(()=>tree.unmount());});
  return {setup,output,lens,all,node,press,field,calls,text,scroll,camera,lensWheelGeometry,lensWheelIndex,emitBack,ConfirmPanel};
}

test('all allowed static ratios render exactly once in one horizontal native rail; apply is atomic and cancel writes nothing',async t=>{
  const f=fixture(t,{width:320,fontScale:2}),s=f.output('agnes',{ratio:'16:9'});
  const rail=f.node('output-aspect-rail');assert.equal(rail.type,'ScrollView');assert.equal(rail.props.horizontal,true);
  for(const ratio of s.cap.ratios){const id=`ratio-${ratio}`;assert.equal(f.all(id).length,1,id);assert.ok(rail.findAll(n=>n.type==='Pressable'&&n.props.testID===id).length);}
  assert.equal(f.node('ratio-16:9').props.accessibilityState.checked,true);
  assert.equal(f.all('output-format-rail').length,0);
  await f.press('ratio-3:2');await f.press('size-4K');await f.press('output-cancel');assert.deepEqual(f.calls,['closed']);
  f.output('agnes',{ratio:'16:9'});await f.press('ratio-3:2');await f.press('size-4K');await f.press('output-apply');
  assert.deepEqual(f.calls[1].p,{ratio:'3:2',size:'4K'});assert.equal(f.calls[2],'closed');
});

test('horizontal browsing leaves one instance per choice; all five groups feed the same request',async t=>{
  const f=fixture(t,{width:320});const s=f.output('openai',{model:'gpt-image-2.6-sunburst',size:'2K'});
  const groups=[['output-aspect-rail','ratio',s.cap.ratios],['output-size-rail','size',s.cap.sizes],
    ['output-quality-rail','quality',s.cap.qualities],['output-format-rail','format',s.cap.formats],
    ['output-complexity-rail','complexity',s.cap.complexities]];
  const check=()=>{for(const [id,prefix,choices] of groups){
    const rail=f.node(id),radios=rail.findAll(n=>n.type==='Pressable'&&n.props.accessibilityRole==='radio');
    assert.equal(rail.props.horizontal,true);assert.equal(radios.length,choices.length);
    assert.equal(radios.filter(n=>n.props.accessibilityState.checked).length,1);
    for(const value of choices)assert.equal(f.all(`${prefix}-${value}`).length,1);
  }};
  check();
  for(const [id] of groups)act(()=>{const p=f.node(id).props;p.onContentSizeChange?.(900,52);p.onScroll?.({nativeEvent:{contentOffset:{x:400,y:0}}});});
  await f.press('ratio-21:9');await f.press('size-4K');await f.press('quality-high');
  await f.press('format-webp');await f.press('complexity-high');check();
  await f.press('output-apply');
  const {next,o}=f.calls[0];
  const body=buildBody('openai',next,o);
  assert.equal(body.size,'3840x1648');assert.equal(body.quality,'high');assert.equal(body.output_format,'webp');assert.equal(body.complexity,'high');
});

test('actual Studio parameter entry persists and passes all selected fields to the simulated POST',async t=>{
  const u=await studio(t,{key:true,settings:{provider:'openai',providers:{openai:{model:'gpt-image-2.6-sunburst',size:'2K'}}},
    generate:async()=>({status:'unknown'})});
  await u.press('home-options');
  for(const id of ['ratio-21:9','size-4K','quality-high','format-webp','complexity-high'])await u.press(id);
  await u.press('output-apply');
  assert.equal(u.calls.settings.length,1);assert.equal(u.calls.post.length,0);
  await u.change('home-prompt','测试参数落到请求体');await u.press('home-run');
  assert.equal(u.calls.post.length,0);await u.press('generate-submit');
  assert.equal(u.calls.post.length,1);
  assert.deepEqual(u.calls.post[0].plan.body,{model:'gpt-image-2.6-sunburst',prompt:'测试参数落到请求体',n:1,
    size:'3840x1648',quality:'high',output_format:'webp',complexity:'high'});
});

test('H3 custom aspect shares the only aspect rail, validates, and persists through the request path',async t=>{
  const f=fixture(t),s=f.output('minimax',{model:'MiniMax-H3-Image',ratio:'16:9'});
  const rail=f.node('output-aspect-rail');
  for(const ratio of [...s.cap.ratios,'custom'])assert.equal(rail.findAll(n=>n.type==='Pressable'&&n.props.testID===`ratio-${ratio}`).length,1);
  assert.equal(f.all('output-custom-ratio').length,0);
  await f.press('ratio-custom');f.field('output-custom-ratio','300:020');
  await f.press('output-apply');assert.match(f.text(),/自定义画幅无效/);assert.deepEqual(f.calls,[]);
  f.field('output-custom-ratio','300:121');await f.press('size-4K');await f.press('output-apply');
  const {next,o}=f.calls[0],body=buildBody('minimax',next,o);
  assert.equal(body.aspect_ratio,'300:121');assert.equal(body.area,'4K');assert.equal(body.size,'auto');
  f.output('minimax',{model:'MiniMax-H3-Image',ratio:'32:18'});
  assert.equal(f.node('ratio-16:9').props.accessibilityState.checked,true);
  await f.press('output-apply');assert.equal(f.calls[2].next.ratio,'16:9');
});

const luminance=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)
  .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
  .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const l=luminance(a),r=luminance(b);return (Math.max(l,r)+.05)/(Math.min(l,r)+.05);};

for(const palette of ['mist','slate','sand'])for(const appearance of ['light','dark'])test(`selection colors render in ${palette} ${appearance}`,t=>{
  const f=fixture(t,{palette,appearance});f.output('agnes',{ratio:'16:9'});
  const rail=f.node('output-aspect-rail'),picked=f.node('ratio-16:9'),other=f.node('ratio-1:1');
  const face=node=>flat(node.findByType('View').props.style);
  const selectedBG=face(picked).backgroundColor;
  assert.match(selectedBG,/^#[\da-f]{6}$/i);
  assert.notEqual(selectedBG,flat(rail.props.style).backgroundColor);
  assert.ok(contrast(flat(picked.findByType('Text').props.style).color,selectedBG)>=4.5);
  assert.equal(picked.props.accessibilityState.checked,true);
  assert.equal(other.props.accessibilityState.checked,false);
  assert.equal(other.props.accessibilityState.selected,false);
  assert.equal(face(other).backgroundColor,undefined);
  f.lens();
  const band=f.node('lens-center-focal'),focus=f.node('lens-focal-50'),elsewhere=f.node('lens-focal-85');
  assert.equal(flat(band.props.style).backgroundColor,selectedBG);
  assert.notEqual(flat(band.parent.props.style).backgroundColor,selectedBG);
  assert.ok(contrast(flat(focus.findByType('Text').props.style).color,selectedBG)>=4.5);
  assert.equal(focus.props.accessibilityState.checked,true);
  assert.equal(elsewhere.props.accessibilityState.checked,false);
  assert.equal(flat(elsewhere.props.style).backgroundColor,undefined);
});

test('fixed pixel models have one track without fictitious ratios or custom dimensions',async t=>{
  const f=fixture(t),s=f.output('openai',{model:'gpt-image-1.5',size:'1024x1536'});
  for(const size of s.cap.sizes)assert.equal(f.all(`ratio-${size}`).length,1);
  assert.equal(f.all('ratio-16:9').length,0);assert.equal(f.all('output-custom').length,0);
  assert.equal(f.all('output-size-rail').length,0);assert.equal(f.all('output-complexity-rail').length,0);
  assert.equal(f.node('ratio-1024x1536').props.accessibilityState.selected,true);
  await f.press('ratio-1536x1024');await f.press('output-apply');assert.deepEqual(f.calls[0].p,{size:'1536x1024'});
});

test('only supported custom dimensions persist; invalid pixels and GIF fields stay in the sheet',async t=>{
  const f=fixture(t),provider='openai',profile={model:'gpt-image-2.6-sunburst'};
  f.output(provider,profile);await f.press('output-custom');f.field('setting-width','1501');f.field('setting-height','1024');
  await f.press('output-apply');assert.match(f.text(),/16 的倍数/);assert.deepEqual(f.calls,[]);
  f.field('setting-width','1536');await f.press('quality-high');await f.press('complexity-high');await f.press('format-webp');await f.press('output-apply');
  assert.equal(f.calls[0].next.size,'1536x1024');assert.equal(f.calls[0].o.outputFormat,'webp');assert.equal(f.calls[0].o.complexity,'high');assert.equal(f.calls[0].q,'high');
  f.output(provider,{...profile,size:'1536x1024',ratio:'3:2'});assert.equal(f.node('setting-width').props.value,'1536');
  await f.press('format-gif');assert.equal(f.all('setting-width').length,0);assert.equal(f.all('output-size-rail').length,0);
  f.field('output-frame-count','17');await f.press('output-apply');assert.match(f.text(),/2–16 帧/);assert.equal(f.calls.length,2);
  f.field('output-frame-count','12');f.field('output-frame-duration','60');await f.press('output-apply');
  assert.equal(f.calls[2].o.frameCount,12);assert.equal(f.calls[2].o.frameDurationMs,60);assert.deepEqual(f.calls[2].p,{});
});

test('GIF hides unmapped ratios and requires an explicit supported choice before applying',async t=>{
  const f=fixture(t);
  f.output('openai',{model:'gpt-image-2.6-sunburst'}, {}, {profile:{ratio:'5:4'},cap:{ratios:['5:4','3:2','1:1']}});
  assert.equal(f.node('ratio-5:4').props.accessibilityState.selected,true);
  await f.press('format-gif');assert.equal(f.all('ratio-5:4').length,0);
  assert.match(f.text(),/3:2 · 768 × 512/);
  await f.press('output-apply');assert.match(f.text(),/GIF 不支持当前画幅/);assert.deepEqual(f.calls,[]);
  await f.press('ratio-3:2');await f.press('output-apply');assert.deepEqual(f.calls[0].p,{ratio:'3:2'});
});

test('four native wheels snap around the center at endpoints and feed only applied changes',async t=>{
  const f=fixture(t),c=f.camera;f.lens();
  const choices={camera:c.bodies.map(x=>x[0]),lens:c.optics.map(x=>x[0]),focal:c.focals,aperture:c.apertures};
  const ids={camera:'body',lens:'optic',focal:'focal',aperture:'aperture'};
  for(const [name,values] of Object.entries(choices)){
    const wheel=f.node(`lens-wheel-${name}`),center=flat(f.node(`lens-center-${name}`).props.style),row=wheel.props.snapToInterval;
    assert.equal(wheel.type,'ScrollView');assert.equal(wheel.props.nestedScrollEnabled,false);assert.equal(wheel.props.disableIntervalMomentum,true);
    assert.equal(center.top,wheel.props.contentContainerStyle.paddingVertical);assert.equal(center.height,row);
    const geom=f.lensWheelGeometry(360,740,1);assert.equal(2*center.top+row,geom.window);
    for(const v of values)assert.equal(flat(f.node(`lens-${ids[name]}-${v}`).props.style).height,row);
    act(()=>{wheel.props.onScrollBeginDrag();wheel.props.onScroll(evt(row*(values.length-1)+3));wheel.props.onScrollEndDrag(evt(row*(values.length-1)+3));});
    assert.equal(f.node(`lens-${ids[name]}-${values.at(-1)}`).props.accessibilityState.selected,true);
  }
  assert.equal(f.all('lens-source-preview').length,0);
  assert.equal(f.node('lens-detail-focal').props.children,'焦距：200 mm');
  assert.equal(f.node('lens-detail-aperture').props.children,'光圈：f/16');
  assert.equal(f.calls.length,0);await f.press('lens-apply');assert.equal(f.calls[0].camera,choices.camera.at(-1));
  assert.equal(f.calls[0].optic,choices.lens.at(-1));assert.equal(f.calls[0].focal,200);assert.equal(f.calls[0].aperture,16);
  assert.match(c.applyLensText('主体',c.baseLens,f.calls[0]),/^主体\n虚拟摄影机：/);
});

for(const [width,height,fontScale,pinned] of [[320,640,2,false],[360,720,1,true],[360,720,2,false],[393,850,2,true],[568,320,2,false]])
  test(`lens keeps its preview and four weighted columns at ${width}×${height}, ${fontScale}× print`,async t=>{
    const f=fixture(t,{width,height,fontScale,hosted:true});f.lens();
    const sheet=f.node('lens-sheet'),grid=f.node('lens-wheels'),geometry=f.lensWheelGeometry(width,height,fontScale);
    const controls=f.node('lens-controls'),preview=f.node('lens-preview-slot');
    assert.equal(flat(sheet.props.style).height,.86*height);
    assert.equal(f.all('lens-pinned-wheels').length,Number(pinned));
    assert.equal(controls.props.nestedScrollEnabled,!pinned);
    if(pinned){
      const fixed=f.node('lens-pinned-wheels');
      assert.ok(controls.parent.children[0]===preview && controls.parent.children[1]===fixed);
      assert.ok(grid.parent===fixed);assert.equal(controls.findAllByProps({testID:'lens-wheels'}).length,0);
    }else{
      assert.ok(grid.parent===controls);
      if(preview.parent===controls){
        assert.ok(controls.children[0]===preview && controls.children[1]===grid);
      }else{
        assert.ok(controls.parent.children[0]===preview && controls.parent.children[1]===controls);
        assert.ok(controls.children[0]===grid);
      }
    }
    assert.ok(controls.findAllByProps({testID:'lens-detail-focal'}).length);
    assert.ok(controls.findAllByProps({testID:'lens-reset'}).length);
    assert.equal(flat(grid.props.style).flexDirection,'row');assert.equal(flat(grid.props.style).flexWrap,'nowrap');
    assert.equal(grid.children.length,4);
    const widths=grid.findAllByType('ScrollView').map(wheel=>flat(wheel.parent.parent.props.style).width);
    assert.deepEqual(widths,geometry.widths);
    assert.ok(widths[0]===widths[1]&&widths[0]>widths[2]&&widths[2]===widths[3]);
    assert.equal(widths.reduce((a,b)=>a+b)+3*geometry.gap,width-40);
    assert.ok(geometry.row>=44);assert.ok(geometry.window+18*geometry.typeCap+4<.86*height-124);
    assert.equal(f.all('lens-source-preview').length,0);
    assert.ok(sheet.findAll(n=>n.type==='Pressable'&&n.props.testID==='sheet-close').length>0);
    if(width===360)await f.press('sheet-close');else act(()=>assert.equal(f.emitBack(),true));
    assert.deepEqual(f.calls,['closed']);
  });

test('layout measurements can safely move the lens controls into an accessible short-screen scroll',async t=>{
  const feedback=[];
  const f=fixture(t,{native:{detent:()=>feedback.push('detent')}});
  f.lens(f.camera.lensInfo({enabled:true,focal:85,aperture:2.8}));
  const controls=()=>f.node('lens-controls');
  const measure=(node,width,height)=>act(()=>node.props.onLayout({nativeEvent:{layout:{width,height}}}));
  assert.equal(f.all('lens-pinned-wheels').length,1);
  const initialWheel=f.node('lens-wheel-focal').props;
  act(()=>initialWheel.onScrollBeginDrag());
  measure(f.node('lens-preview-slot'),320,180);
  measure(f.node('lens-wheels'),320,160);
  // 180 dp image + 10 dp gap, then 160 dp wheels + 14 dp gap.
  measure(controls().parent,320,364);
  assert.equal(f.all('lens-pinned-wheels').length,0);
  assert.ok(f.node('lens-preview-slot').parent===controls().parent);
  assert.ok(f.node('lens-wheels').parent===controls());
  measure(controls().parent,320,363);
  assert.deepEqual(controls().children.slice(0,2),[f.node('lens-preview-slot'),f.node('lens-wheels')]);
  // Previously the preview stayed fixed here, leaving <=120 dp to show the
  // 160 dp wheel row. The entire row must now be reachable by outer scrolling.
  measure(controls().parent,320,310);
  assert.deepEqual(controls().children.slice(0,2),[f.node('lens-preview-slot'),f.node('lens-wheels')]);
  assert.ok(controls().props.nestedScrollEnabled);
  for(const column of ['camera','lens','focal','aperture'])
    assert.ok(f.node(`lens-wheel-${column}`).props.nestedScrollEnabled);
  assert.ok(controls().findAllByProps({testID:'lens-reset'}).length);
  act(()=>initialWheel.onScroll(evt(initialWheel.snapToInterval*10)));
  assert.deepEqual(feedback,[]);
  assert.equal(f.node('lens-detail-focal').props.children,'焦距：85 mm');
  await f.press('lens-apply');assert.equal(f.calls[0].aperture,2.8);
});

test('narrow wheel aliases retain full accessible names and uncapped visible details',async t=>{
  const f=fixture(t,{width:320,fontScale:2});f.lens();
  await f.press('lens-body-bmd');await f.press('lens-optic-wide');await f.press('lens-focal-200');await f.press('lens-aperture-5.6');
  for(const [id,spoken,key,detail] of [['body-bmd','机身 黑魔法 URSA 12K','camera','机身：黑魔法 URSA 12K'],
    ['optic-wide','镜头 Cooke 变形宽银幕','optic','镜头：Cooke 变形宽银幕'],['focal-200','焦距 200 mm','focal','焦距：200 mm'],
    ['aperture-5.6','光圈 f/5.6','aperture','光圈：f/5.6']]){
    const entry=f.node(`lens-${id}`),full=f.node(`lens-detail-${key}`);
    assert.equal(entry.props.accessibilityLabel,spoken);assert.equal(entry.props.accessibilityState.checked,true);
    assert.equal(full.props.children,detail);assert.equal(full.props.numberOfLines,undefined);assert.equal(full.props.maxFontSizeMultiplier,undefined);
  }
  assert.equal(f.node('lens-body-bmd').findByType('Text').props.children,'黑魔法\n12K');
  assert.equal(f.node('lens-optic-wide').findByType('Text').props.children,'Cooke\n变形宽幕');
  assert.equal(f.node('lens-focal-200').findByType('Text').props.children,'200\nmm');
  assert.equal(f.node('lens-aperture-5.6').findByType('Text').props.children,'f/5.6');
});

test('wide and short layouts, large print, momentum reset, dismissal and reopen preserve drafts',async t=>{
  const f=fixture(t,{width:760,height:400,fontScale:2,reduced:false});
  const phone=f.lensWheelGeometry(320,640,2),wide=f.lensWheelGeometry(760,400,2);
  assert.equal(phone.compact,false);assert.equal(wide.compact,true);
  assert.ok(phone.row>=44);assert.ok(phone.typeCap>1&&phone.typeCap<2);assert.equal(f.lensWheelIndex(-40,phone.row,5),0);assert.equal(f.lensWheelIndex(900,phone.row,5),4);
  const saved=f.camera.lensInfo({enabled:true,camera:'canon',optic:'zeiss',focal:85,aperture:2.8});await act(async()=>{f.lens(saved);});
  const wheel=f.node('lens-wheel-focal').props,row=wheel.snapToInterval;
  assert.equal(wheel.decelerationRate,'fast');assert.equal(wheel.contentOffset.y,row*f.camera.focals.indexOf(85));
  act(()=>{wheel.onScrollBeginDrag();wheel.onScroll(evt(row*2));});
  await f.press('lens-reset');act(()=>wheel.onMomentumScrollEnd(evt(row*9)));
  assert.equal(f.node('lens-focal-50').props.accessibilityState.selected,true);
  await f.press('lens-cancel');assert.deepEqual(f.calls,['closed']);
  f.lens(saved);act(()=>wheel.onMomentumScrollEnd(evt(row*10)));
  assert.equal(f.node('lens-focal-85').props.accessibilityState.selected,true);
  await f.press('lens-apply');assert.equal(f.calls[1].focal,85);
});

test('lens preview is pinned and uses different offline frames for focal length and aperture',async t=>{
  const f=fixture(t);f.lens();
  const preview=f.node('lens-preview'),photo=()=>f.node('lens-preview-photo').props.source;
  const initial=photo();assert.match(preview.props.accessibilityLabel,/原创静物.*50 毫米.*f\/4/);
  await f.press('lens-focal-200');const tele=photo();assert.notEqual(tele,initial);
  await f.press('lens-aperture-1.2');assert.notEqual(photo(),tele);
  assert.match(f.node('lens-preview').props.accessibilityLabel,/200 毫米.*f\/1\.2.*不代表实际出图/);
  assert.notEqual(photo().uri,sample.thumb);assert.deepEqual(f.calls,[]);
  await f.press('lens-reset');assert.equal(photo(),initial);
  await f.press('lens-apply');assert.equal(f.calls[0].enabled,false);
});

test('lens detents belong to distinct user transitions; releases, inertia duplicates and programmatic scrolls are quiet',async t=>{
  let now=1000;
  const original=Date.now;
  Date.now=()=>now;
  t.after(()=>{Date.now=original;});
  const feedback=[];
  const f=fixture(t,{reduced:false,native:{prepare:()=>feedback.push('prepare'),release:()=>feedback.push('release'),detent:()=>feedback.push('detent')}});
  await act(async()=>{f.lens();});
  assert.deepEqual(feedback,['prepare']);
  // Pressability otherwise plays the Android system click in addition to our mechanical detent.
  assert.equal(f.node('lens-focal-50').props.android_disableSound,true);
  const wheel=f.node('lens-wheel-focal').props,row=wheel.snapToInterval;
  const detents=()=>feedback.filter(x=>x==='detent').length;
  const step=()=>{now+=100;};
  act(()=>{wheel.onContentSizeChange();wheel.onScroll(evt(row*2));wheel.onMomentumScrollEnd(evt(row*8));});
  assert.equal(detents(),0);assert.equal(f.node('lens-focal-50').props.accessibilityState.checked,true);
  await f.press('lens-focal-50'); // Same detent, but explicitly enables the virtual lens.
  assert.equal(detents(),0);assert.match(f.text(),/虚拟摄影机：/);
  await f.press('lens-focal-65');assert.equal(detents(),1);
  step();act(()=>{wheel.onScroll(evt(row*9));wheel.onMomentumScrollEnd(evt(row*9));});
  assert.equal(detents(),1);assert.equal(f.node('lens-focal-65').props.accessibilityState.checked,true);
  act(()=>{wheel.onScrollBeginDrag();wheel.onScroll(evt(row*7));wheel.onScroll(evt(row*8));});
  assert.equal(detents(),2);assert.equal(f.node('lens-focal-100').props.accessibilityState.checked,true);
  step();act(()=>{wheel.onScroll(evt(row*8+1));wheel.onScrollEndDrag(evt(row*8+1));wheel.onScrollEndDrag(evt(row*8+1));});
  assert.equal(detents(),2);
  // RN can dispatch a coalesced scroll before MOMENTUM_BEGIN reaches JS.
  act(()=>{wheel.onScroll(evt(row*9));});
  assert.equal(detents(),3);assert.equal(f.node('lens-focal-135').props.accessibilityState.checked,true);
  act(()=>{wheel.onMomentumScrollBegin(evt(row*9));wheel.onScroll(evt(row*9));});assert.equal(detents(),3);
  step();act(()=>{wheel.onMomentumScrollEnd(evt(row*9));wheel.onMomentumScrollEnd(evt(row*9));});
  assert.equal(detents(),3);
  const beforeReset=f.node('lens-wheel-focal').props;
  act(()=>{beforeReset.onScrollBeginDrag();});await f.press('lens-reset');
  act(()=>{beforeReset.onScroll(evt(row*10));beforeReset.onScrollEndDrag(evt(row*10));beforeReset.onMomentumScrollEnd(evt(row*10));});
  assert.equal(detents(),3);assert.equal(f.node('lens-focal-50').props.accessibilityState.checked,true);
  const beforeLayout=f.node('lens-wheel-focal').props;
  act(()=>{beforeLayout.onScrollBeginDrag();});
  const layout=f.node('lens-controls').parent;
  act(()=>{layout.props.onLayout({nativeEvent:{layout:{width:280,height:520}}});});
  const rebased=f.node('lens-wheel-focal').props;
  assert.notEqual(rebased.onScroll,beforeLayout.onScroll);
  assert.equal(rebased.contentOffset.y,rebased.snapToInterval*f.camera.focals.indexOf(50));
  act(()=>{beforeLayout.onScroll(evt(row*10));rebased.onContentSizeChange();rebased.onScroll(evt(row*10));});
  assert.equal(detents(),3);assert.equal(f.node('lens-focal-50').props.accessibilityState.checked,true);
  await f.press('lens-cancel');assert.deepEqual(f.calls,['closed']);assert.equal(feedback.at(-1),'release');
});

test('each of the four wheels reaches the sound bridge on drag and inertia, including coalesced begin offsets',async t=>{
  let now=1000;
  const original=Date.now;
  Date.now=()=>now;
  t.after(()=>{Date.now=original;});
  const calls=[];
  const f=fixture(t,{hosted:true,reduced:false,native:{
    prepareWithSound:enabled=>calls.push(['prepare',enabled]),
    detentFromWheel:(name,enabled)=>calls.push([name,enabled]),
    release:()=>calls.push(['release']),
  }});
  await act(async()=>{f.lens();});
  const expected=[['prepare',true]];
  for(const [id,key] of [['camera','camera'],['lens','optic'],['focal','focal'],['aperture','aperture']]){
    const p=f.node(`lens-wheel-${id}`).props,row=p.snapToInterval;
    const dir=p.contentOffset.y===0?1:-1,at=n=>evt(p.contentOffset.y+dir*row*n);
    now+=80;
    act(()=>{p.onContentSizeChange();p.onScroll(at(3));p.onScrollBeginDrag();p.onScroll(at(.53));});
    assert.deepEqual(calls,expected,`${id}: layout and in-row motion`);
    act(()=>p.onScroll(at(.7)));
    expected.push([key,true]);assert.deepEqual(calls,expected,`${id}: first crossed detent`);
    act(()=>{p.onScroll(at(2.1));p.onScrollEndDrag(at(2.1));});
    assert.deepEqual(calls,expected,`${id}: rapid multi-row frame coalesces`);
    now+=80;
    act(()=>p.onMomentumScrollBegin(at(3)));
    expected.push([key,true]);assert.deepEqual(calls,expected,`${id}: momentum begin frame crosses a detent`);
    now+=80;
    act(()=>{p.onScroll(at(3));p.onMomentumScrollEnd(at(3));});
    assert.deepEqual(calls,expected,`${id}: duplicate momentum frames do not emit`);
  }
  await act(async()=>f.lens(f.camera.baseLens,{wheelSoundEnabled:false}));
  await f.press('lens-focal-200');
  assert.equal(f.node('lens-focal-200').props.accessibilityState.checked,true);
  assert.deepEqual(calls,[...expected,['prepare',false],['focal',false]]);
  await f.press('lens-cancel');assert.deepEqual(calls.at(-1),['release']);
});

test('wheel follows adjacent detents without midpoint chatter, then lands on the exact native snap',async t=>{
  const f=fixture(t,{reduced:false});await act(async()=>{f.lens();});
  const wheel=f.node('lens-wheel-focal').props,row=wheel.snapToInterval,start=f.camera.focals.indexOf(50);
  const move=position=>act(()=>wheel.onScroll(evt(row*(start+position))));
  const checked=value=>assert.equal(f.node(`lens-focal-${value}`).props.accessibilityState.checked,true);
  act(()=>wheel.onScrollBeginDrag());
  for(const offset of [.49,.51,.48,.54]){move(offset);checked(50);}
  move(.62);checked(65);
  for(const offset of [.49,.51,.48,.54]){move(offset);checked(65);}
  move(.38);checked(50);
  act(()=>wheel.onScrollEndDrag(evt(row*(start+.53))));
  move(3.3);checked(f.camera.focals[start+3]);
  // Even if RN omits MOMENTUM_BEGIN, the end can finish a released user drag.
  act(()=>wheel.onMomentumScrollEnd(evt(row*(start+4))));checked(f.camera.focals[start+4]);
  move(3.3);checked(f.camera.focals[start+4]);
  assert.equal(f.node('lens-aperture-4').props.accessibilityState.checked,true);
  await f.press('lens-apply');assert.equal(f.calls[0].focal,f.camera.focals[start+4]);
});

test('queued and immediate submissions always require an explicit confirmation',async t=>{
  const f=fixture(t),props={provider:'agnes',profile:{model:'fixture',baseUrl:'https://example.invalid/api',size:'2K'},refs:[sample],mode:{},onClose(){},onSubmit:()=>f.calls.push('submit')};
  f.setup(f.ConfirmPanel,{...props,queued:true});assert.match(f.text(),/确认加入队列/);assert.match(f.text(),/确认后由本机执行，不会自动重新下单/);
  assert.match(f.text(),/https:\/\/example.invalid/);assert.match(f.text(),/1 张草稿参考图/);assert.match(f.text(),/可能计费/);assert.deepEqual(f.calls,[]);
  await f.press('generate-submit');assert.deepEqual(f.calls,['submit']);
  f.setup(f.ConfirmPanel,props);assert.match(f.text(),/确认生成/);assert.match(f.text(),/服务商可能计费；确认后由本机执行，不会自动重新下单/);
});
