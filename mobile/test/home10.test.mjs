import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN,sample,work} from './support/studioMounted.mjs';

const {act}=renderer,h=React.createElement;
const flatten=style=>Object.assign({},...[style].flat(Infinity).filter(Boolean));
const style=node=>flatten(node.props.style);
const host=node=>typeof node.type==='string';
const ancestor=(node,match)=>{for(let n=node.parent;n;n=n.parent)if(host(n)&&match(n))return n;};
const buttons=node=>node.findAllByType('Pressable').map(n=>n.props.testID);

async function mount(t,{width=393,height=800,fontScale=1,reduced=true,appearance='light',nativeIme=false,prompt='一直保留的草稿'}={}){
  const {rn,emitBack,emitKeyboard}=makeRN({}),opens=[],scrolls=[];
  let imeObserver;
  if(nativeIme){
    rn.DeviceEventEmitter={addListener:(_,notify)=>{imeObserver=notify;return {remove:()=>{imeObserver=undefined;}};}};
    rn.NativeModules.StudioImeWindow={observeWindow(){imeObserver(false);},refreshWindow(){},stopWindow(){}};
  }
  rn.useWindowDimensions=()=>({width,height,fontScale,scale:1});
  rn.Dimensions={get:()=>({width,height})};
  rn.AccessibilityInfo.isReduceMotionEnabled=async()=>reduced;
  rn.UIManager={getViewManagerConfig:name=>name==='StudioAcrylicView'?{}:null};
  rn.requireNativeComponent=name=>name;
  const dismiss=rn.Keyboard.dismiss;rn.Keyboard.dismiss=()=>{opens.push('dismiss');dismiss();};
  const [{default:Home},{GoSheetHost},{Ink},{default:TabBar}]=loadSource(rn,['ui/Home.js','ui/GoSheet.js','ui/kit.js','ui/TabBar.js']);
  const draft={provider:'agnes',profile:{model:work.model,ratio:'1:1',size:'1K'},cap:{maxRefs:3,models:[work.model]},
    mode:{outputFormat:'png'},lens:{label:'默认'},prompt,refs:[sample],ready:true,stage:'generating',pending:{phase:'unknown'}};
  const props={s:draft,onMain:()=>opens.push('generate'),open:name=>opens.push(`sheet:${name}`),onOpen:name=>opens.push(`destination:${name}`)};
  const element=()=>h(GoSheetHost,{reducedMotion:reduced},h(Ink,{settings:{appearance,fluidMotion:false}},h(Home,{...props})),
    h(TabBar,{active:'home',floating:false}));
  let root;
  draft.onNewDraft=()=>{};
  await act(async()=>{root=renderer.create(element(),{createNodeMock:n=>n.props.testID==='home-scroll'?{scrollToEnd:opt=>scrolls.push(opt)}:{}});});
  t.after(()=>act(()=>root.unmount()));
  const all=id=>root.root.findAll(n=>host(n)&&n.props.testID===id);
  const one=id=>{const nodes=all(id);assert.equal(nodes.length,1,id);return nodes[0];};
  const press=id=>act(()=>{const node=one(id);assert.equal(node.props.disabled,false,id);node.props.onPress();});
  const face=id=>one(`${id}-face`);
  return {all,one,press,face,opens,scrolls,draft,back:()=>emitBack(),
    keyboard:name=>act(()=>emitKeyboard(name)),nativeIme:visible=>act(()=>imeObserver(visible)),keyboardCache:rn.Keyboard.isVisible,
    measureWidth:measured=>act(()=>one('home-page').props.onLayout({nativeEvent:{layout:{width:measured}}})),
    update:patch=>act(()=>{Object.assign(props,patch);root.update(element());})};
}

test('Home dock has symmetric 44 dp faces, 52 dp targets, and four matched 8 dp clearances',async t=>{
  const v=await mount(t);
  const ids=['home-channel','home-options','home-lens'];
  const dock=v.one('home-dock-row'),[left,pill,right]=ids.map(v.one);
  assert.deepEqual(buttons(dock),ids);
  for(const id of ids){
    assert.equal(style(v.one(id)).height,52,id);
    assert.equal(style(v.face(id)).height,44,id);
    assert.equal(style(v.face(id)).borderRadius,22,id);
  }
  assert.equal(style(pill).flex,1);
  assert.deepEqual(style(left),style(right));
  assert.equal(style(v.face('home-channel')).width,44);assert.equal(style(v.face('home-lens')).width,44);
  const inset=(style(right).width-style(v.face('home-lens')).width)/2;
  const leftGap=inset+style(dock).columnGap;
  const rightGap=style(dock).columnGap+inset;
  const above=style(v.one('home-composer')).gap+inset;
  const tabTop=ancestor(v.one('tab-track'),n=>style(n).paddingTop===2);
  assert.ok(tabTop,'real TabBar uses 2 dp in-flow padding');
  const columnStyle=flatten(v.one('home-scroll').props.contentContainerStyle);
  assert.equal(columnStyle.paddingHorizontal,style(tabTop).paddingHorizontal);
  assert.deepEqual([leftGap,rightGap,above,inset+columnStyle.paddingBottom+style(tabTop).paddingTop],[8,8,8,8]);
  const visibleWidth=393-2*columnStyle.paddingHorizontal-style(left).width-style(right).width-2*style(dock).columnGap;
  assert.equal(visibleWidth,241);
  assert.ok(visibleWidth/style(v.face('home-options')).height>5,'dock remains a wide bar, not a text-sized chip');
});

// Evaluate the x positions from mounted RN styles. The mock renderer itself does not run Yoga.
function xGeometry(v,width,fontScale,{input,submit:output,dock:expectedDock,stack=false,compact=false}){
  const page=style(v.one('home-page')),column=flatten(v.one('home-scroll').props.contentContainerStyle);
  const edge=column.paddingHorizontal,frame=Math.min(width,page.maxWidth),writer=style(v.one('home-writing-pane'));
  const minX=edge+writer.paddingHorizontal,maxX=frame-minX;
  const toolbar=v.one('home-submit-zone'),tools=v.one('home-input-actions'),submit=v.one('home-submit-actions');
  const groups=[tools,submit],ids=groups.map(buttons),run=v.one('home-run'),runTarget=style(run),runFace=style(v.face('home-run'));
  const label=run.findByType('Text');
  assert.deepEqual(buttons(toolbar),['home-add-ref','home-mention','home-commands','home-inspiration','home-run']);
  assert.deepEqual(ids[0].slice(0,2),['home-add-ref','home-mention']);
  assert.deepEqual(ids[1].slice(-2),['home-inspiration','home-run']);
  assert.equal(style(toolbar).flexDirection,stack?'column':'row');
  assert.equal(style(toolbar).flexWrap,'nowrap');
  assert.equal(style(toolbar).direction,'ltr');
  if(stack){assert.equal(style(tools).alignSelf,'flex-start');assert.equal(style(submit).alignSelf,'flex-end');}
  else assert.equal(style(submit).marginLeft,'auto');
  assert.equal(style(submit).flexWrap,'nowrap');assert.equal(style(submit).alignItems,'center');
  assert.deepEqual(groups.map(group=>style(group).flexShrink),[0,0]);

  const span=keys=>keys.reduce((total,id)=>{const target=style(v.one(id));return total+target.width+(target.marginLeft||0);},0);
  const startRight=maxX-span(ids[1]);
  const place=(keys,start)=>keys.map(id=>{
    const target=style(v.one(id)),face=style(v.face(id));
    start+=target.marginLeft||0;
    assert.equal(target.flexShrink,0,id);
    assert.ok((target.height??target.minHeight)>=44&&target.width>=44,id);
    assert.ok(start>=minX&&start+target.width<=maxX,id);
    const inset=(target.width-(face.width??target.width))/2;
    const result=[start+inset,start+target.width-inset];start+=target.width;return result;
  });
  const leftFaces=place(ids[0],minX),rightFaces=place(ids[1],startRight);
  assert.deepEqual(leftFaces,input);assert.deepEqual(rightFaces,output);
  if(!stack)assert.ok(minX+span(ids[0])<=startRight,'targets in the same row do not overlap');
  assert.equal(rightFaces.at(-1)[1],maxX,'painted Generate face stays flush with the toolbar right edge');
  assert.equal(rightFaces.at(-1)[0]-rightFaces.at(-2)[1],leftFaces[1][0]-leftFaces[0][1],'book/pill and +/@ have the same visible gap');
  assert.deepEqual([runTarget.minHeight,runTarget.justifyContent,runFace.height,runFace.borderRadius],[48,'center',36,999]);
  assert.equal(runTarget.width,runTarget.minWidth,'glyph sizing cannot grow the target into adjacent keys');
  assert.equal(label.children.join(''),'生成图片');assert.equal(label.props.numberOfLines,1);
  assert.deepEqual([style(label).fontSize,style(label).lineHeight],[13,18]);
  assert.equal(runFace.paddingHorizontal,compact?4:12);
  const required=18+runFace.gap+2*runFace.paddingHorizontal+2*runFace.borderWidth+4*style(label).fontSize*Math.min(fontScale,label.props.maxFontSizeMultiplier);
  assert.ok(required<=runTarget.width,'room for the spark and all four glyphs at the selected text scale');

  const dock=v.one('home-dock-row'),dockIds=['home-channel','home-options','home-lens'];
  const [left,pill,right]=dockIds.map(id=>style(v.one(id)));
  assert.deepEqual(buttons(dock),dockIds);
  assert.deepEqual([style(dock).flexDirection,style(dock).flexWrap,style(dock).direction],['row','nowrap','ltr']);
  assert.deepEqual(left,right);assert.equal(pill.flex,1);assert.equal(pill.minWidth,44);
  assert.equal(pill.height,left.height);assert.ok(left.height>=44);
  const [leftFace,pillFace,rightFace]=dockIds.map(id=>style(v.face(id)));
  assert.equal(pillFace.height,leftFace.height);assert.deepEqual([leftFace.width,leftFace.height],[rightFace.width,rightFace.height]);
  const sideInset=(left.width-leftFace.width)/2,gap=style(dock).columnGap;
  const pillLeft=edge+left.width+gap,pillRight=frame-edge-right.width-gap;
  assert.ok(pillRight-pillLeft>=pill.minWidth,'text never expands the center into the fixed sides');
  const dockFaces=[[edge+sideInset,edge+left.width-sideInset],[pillLeft,pillRight],[frame-edge-right.width+sideInset,frame-edge-sideInset]];
  assert.deepEqual(dockFaces,expectedDock);
  assert.equal(dockFaces[1][0]-dockFaces[0][1],dockFaces[2][0]-dockFaces[1][1]);
  assert.equal(dockFaces[0][0],frame-dockFaces[2][1]);
}

const normal={input:[[30,66],[74,110]],submit:[[171,207],[215,251],[259,367]],dock:[[24,68],[76,317],[325,369]]};
const compact={input:[[14,50],[58,94]],submit:[[14,50],[58,94],[102,196]],dock:[[8,52],[60,146],[154,198]],stack:true,compact:true};
const landscape={input:[[30,66],[74,110]],submit:[[389,425],[433,469],[477,604]],dock:[[24,68],[76,554],[562,606]]};
const splitWindow={input:[[10,46],[54,90],[98,134]],submit:[[10,46],[54,144]],dock:[[4,40],[48,102],[110,146]],stack:true,compact:true};
const longPrompt='总是保留这个多行提示词，窗窄或软键盘出现时，正文也不挤占生成按钮。\n'.repeat(45);

for(const [width,height,fontScale,expected] of [[393,800,1,normal],[206,365,2,compact],[790,350,1.75,landscape]]){
  test(`Home left, right and dock coordinates at ${width} dp / ${fontScale}× with a long draft`,async t=>{
    const v=await mount(t,{width,height,fontScale,prompt:longPrompt}),input=v.one('home-prompt');
    xGeometry(v,width,fontScale,expected);
    assert.equal(input.props.value,longPrompt);assert.ok(v.one('home-prompt-opening'));
    await v.keyboard('keyboardDidShow');
    assert.ok(v.one('home-editor-outside'));assert.equal(v.one('home-prompt'),input);
    xGeometry(v,width,fontScale,expected);
    await v.press('home-run');assert.deepEqual(v.opens,['dismiss','generate']);
  });
}

test('Home reflows to its measured multi-window width and restores without remounting the editor or right pair',async t=>{
  const v=await mount(t,{fontScale:2,prompt:longPrompt});
  const input=v.one('home-prompt'),book=v.one('home-inspiration'),run=v.one('home-run');
  await v.measureWidth(150);
  xGeometry(v,150,2,splitWindow);
  await v.keyboard('keyboardDidShow');
  xGeometry(v,150,2,splitWindow);
  assert.equal(v.one('home-prompt'),input);assert.equal(v.one('home-inspiration'),book);assert.equal(v.one('home-run'),run);
  await v.measureWidth(206);
  xGeometry(v,206,2,compact);
  await v.press('home-channel');await v.press('home-options');await v.press('home-lens');
  assert.deepEqual(v.opens,['dismiss','destination:channel','dismiss','sheet:options','dismiss','sheet:lens']);
});

test('Home writer tools remain circular and @ keeps its centered mask',async t=>{
  const v=await mount(t),toolbar=v.one('home-submit-zone');
  for(const id of ['home-new-draft','home-add-ref','home-mention','home-commands','home-inspiration']){
    const face=style(v.face(id));
    assert.deepEqual([face.width,face.height,face.borderRadius],[36,36,18],id);
    assert.ok(face.backgroundColor&&face.borderColor&&face.borderWidth>0,id);
  }
  const add=v.one('home-add-ref'),at=v.one('home-mention');
  assert.equal((style(add).width-style(v.face('home-add-ref')).width+style(at).width-style(v.face('home-mention')).width)/2,8);
  assert.equal(toolbar.findAll(n=>host(n)&&n.props.testID==='home-character-count').length,0);
  assert.equal(style(v.one('home-character-count')).textAlign,'right');
  const glyph=v.one('home-mention-glyph');
  assert.equal(glyph.type,'Image');assert.equal(glyph.props.source,'asset:home-mention.png');
  assert.equal(glyph.props.resizeMode,'contain');assert.equal(glyph.props.accessible,false);
  assert.equal(style(glyph).width,18);assert.equal(style(glyph).height,18);assert.ok(style(glyph).tintColor);
  assert.equal(style(v.face('home-mention')).alignItems,'center');assert.equal(style(v.face('home-mention')).justifyContent,'center');
});

for(const [appearance,reduced] of [['light',true],['dark',false]]){
  test(`Home ${appearance} dock floats above the writing pane and navigation with unclipped native shadows`,async t=>{
    const v=await mount(t,{appearance,reduced}),scroll=v.one('home-scroll');
    const [writerShadow,writerSkin,...writerOther]=v.one('home-writing-pane').findAllByType('StudioAcrylicView');
    const navigation=v.one('tab-track').findAllByType('StudioAcrylicView');
    assert.deepEqual(navigation.map(layer=>layer.props.variant),['dock'],'navigation track has Frost but no outer shadow');
    assert.equal(writerShadow.props.variant,'contactShadow');assert.equal(writerSkin.props.variant,'dock');
    assert.ok(writerShadow.props.shadowDepth>0&&writerShadow.props.shadowDepth<=.6);
    assert.ok(!writerOther.some(layer=>['shadow','contactShadow'].includes(layer.props.variant)),'no second writing pane shadow');
    for(const edge of ['left','top','right','bottom']){assert.equal(style(writerShadow)[edge],-8);assert.equal(style(writerSkin)[edge],0);}
    assert.equal(writerShadow.props.dark,appearance==='dark');
    assert.equal(ancestor(writerShadow,n=>style(n).overflow==='hidden'),undefined);
    assert.equal(scroll.props.removeClippedSubviews,false);
    assert.equal(style(scroll).overflow,'visible');
    const fill=style(v.face('home-run')).backgroundColor,ink=style(v.one('home-run').findByType('Text')).color;
    const rgb=hex=>hex.slice(1).match(/../g).map(channel=>parseInt(channel,16));
    const luminance=hex=>rgb(hex).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const [darker,lighter]=[luminance(fill),luminance(ink)].sort((a,b)=>a-b);
    assert.ok((lighter+.05)/(darker+.05)>=4.5);
    assert.ok(Math.max(...rgb(fill))-Math.min(...rgb(fill))<40,'low-chroma solid face');
    for(const id of ['home-channel','home-options','home-lens']){
      const face=v.face(id),[shadow,skin]=face.findAllByType('StudioAcrylicView');
      assert.equal(face.findAllByType('StudioAcrylicView').length,2);
      assert.equal(shadow.props.variant,'compactContactShadow','only the three toolbar keys use the half-range falloff');assert.equal(skin.props.variant,'dock');
      assert.equal(shadow.props.radius,22);assert.equal(skin.props.radius,22);
      assert.equal(shadow.props.dark,appearance==='dark');assert.equal(skin.props.dark,appearance==='dark');
      assert.equal(shadow.props.shadowDepth,1,'native depth limit');
      assert.ok(shadow.props.shadowDepth>writerShadow.props.shadowDepth);
      for(const edge of ['left','top','right','bottom']){assert.equal(style(shadow)[edge],-4,'half the previous 8dp outset without moving the face');assert.equal(style(skin)[edge],0);}
      assert.equal(shadow.props.pointerEvents,'none');assert.equal(skin.props.pointerEvents,'none');
      assert.equal(shadow.props.importantForAccessibility,'no-hide-descendants');
      assert.equal(ancestor(shadow,n=>style(n).overflow==='hidden'),undefined);
      assert.equal(style(face).transform,undefined,'no liquid/scale');
    }
  });
}

test('Home has one vertical workspace, no horizontal responders or header actions; only buttons dispatch destinations',async t=>{
  const v=await mount(t),prompt=v.one('home-prompt'),page=v.one('home-page'),heading=v.one('home-heading');
  assert.equal(heading.props.accessibilityRole,'header');
  assert.ok(!heading.props.accessibilityActions);assert.ok(!heading.props.onAccessibilityAction);
  assert.ok(!v.one('home-scroll').props.horizontal);
  for(const node of [page,...page.findAll(host)]){
    assert.ok(!Object.keys(node.props).some(key=>/^onPanResponder|ShouldSetPanResponder/.test(key)||key==='onTouchStart'&&typeof node.props[key]==='function'),node.props.testID??node.type);
    assert.ok(!style(node).transform?.some(part=>'translateX' in part),node.props.testID??node.type);
  }
  assert.equal(v.back(),false,'Home installs no side-page Back handler');
  await v.press('home-channel');await v.press('home-inspiration');await v.press('home-options');await v.press('home-lens');
  assert.deepEqual(v.opens,['dismiss','destination:channel','dismiss','destination:inspiration','dismiss','sheet:options','dismiss','sheet:lens']);
  for(const id of ['home-pager','home-pager-track','home-page-inspiration','home-page-channel','home-channel-list','home-side-gesture-channel','home-side-gesture-inspiration']){
    assert.equal(v.all(id).length,0,id);
  }
  assert.equal(v.one('home-prompt'),prompt);assert.equal(prompt.props.value,'一直保留的草稿');
});

test('Home keeps destination entry disabled behind overlays or until draft hydration',async t=>{
  const v=await mount(t);
  const assertBlocked=()=>{for(const id of ['home-channel','home-inspiration']){
    const node=v.one(id);assert.equal(node.props.disabled,true);assert.equal(node.props.onPress,undefined);
  }};
  await v.update({overlay:true});assertBlocked();
  const draft=v.one('home-prompt').props.value;
  await v.update({overlay:false,s:{...v.draft,ready:false}});assertBlocked();
  assert.equal(v.one('home-prompt').props.value,draft);assert.deepEqual(v.opens,[]);
});

test('Home anchors the same native editor at the bottom when the authoritative IME hides without JS didHide',async t=>{
  const v=await mount(t,{nativeIme:true}),input=v.one('home-prompt');
  await v.keyboard('keyboardDidShow');await v.nativeIme(true);
  assert.ok(v.one('home-editor-outside'));assert.equal(v.all('tab-track').length,0);
  assert.equal(v.back(),false,'No obsolete pager consumes the Back reserved for the native IME');
  await v.nativeIme(false);assert.equal(v.keyboardCache(),true);
  await act(()=>v.one('home-scroll').props.onLayout());
  assert.ok(v.scrolls.length>0);assert.deepEqual(v.scrolls.at(-1),{animated:false});
  assert.equal(v.all('home-editor-outside').length,0);assert.ok(v.one('tab-track'));
  assert.equal(v.one('home-prompt'),input);assert.equal(input.props.value,'一直保留的草稿');
  await v.press('home-inspiration');assert.deepEqual(v.opens,['dismiss','destination:inspiration']);
});
