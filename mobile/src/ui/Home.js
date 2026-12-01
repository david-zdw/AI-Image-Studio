import React,{useEffect,useRef,useState} from 'react';
import {Dimensions,Image,Keyboard,Pressable,ScrollView,StyleSheet,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {Action,Frost,Icon,Mark,Type,useInk} from './kit';
import AcrylicLayer,{ACRYLIC_CONTACT_OUTSET,ACRYLIC_COMPACT_CONTACT_OUTSET} from './Acrylic';
import {GenerateActionKey} from './FloatingActionKey';
import {GoTap} from './goWorkPrimitives';
import {selectionClick} from './goHaptics';
import {mediaSource} from './model';
import HomeMentions,{useHomeMentions} from './HomeMentions';
import PromptCommandSheet from './PromptCommandSheet';
import {PROMPT_LIMIT} from './draft';
import {useImeVisibility} from './useImeVisibility';
import {DOCK_MAX_WIDTH,dockFramePadding} from './tabPhysics';
import {buildRequestBody,getProvider} from '../core/providers';

const PILL_SEPARATOR=' · ';
const levelName={auto:'自动',low:'低',medium:'中',high:'高',standard:'标准',hd:'高清',draft:'草稿'};
function pixelRatio(w,h) {
  let a=w,b=h;
  while(b)[a,b]=[b,a%b];
  return `${w/a}:${h/a}`;
}
function optionSummary({provider,cap,profile,mode}) {
  // Pure preview of the same resolver as a job; never contact a provider or touch attachments.
  let plan;
  try {plan=buildRequestBody(getProvider(provider),profile,{...profile,...mode,prompt:'参数预览'});} catch {}
  const wire=plan?.body;
  const pixel=/^(\d+)x(\d+)$/i.exec(plan?.size||'');
  const pixels=pixel?`${pixel[1]}×${pixel[2]}`:null;
  const ratio=plan?.ratio==='auto'?'自动画幅':plan?.ratio||(pixel?pixelRatio(+pixel[1],+pixel[2]):null);
  const selectedTier=/^(512|[1-4](?:\.5)?K)$/i.test(profile.size)&&cap.sizes?.includes(profile.size)?profile.size:null;
  const size=plan?.size==='auto'?(ratio?'自动尺寸':'自动尺寸／画幅'):
    pixels?(wire?.output_format!=='gif'&&plan.ratio&&selectedTier)||pixels:
    cap.sizes?.includes(plan?.size)?plan.size:null;
  // response_format is transport, not file type. Only show explicitly sent formats.
  const format=wire?.output_format?.toUpperCase();
  const q=plan?.quality,c=wire?.complexity||(plan&&mode.complexity==='auto'?'auto':null);
  const quality=cap.qualities?.includes(q)?`质量 ${levelName[q]||q}`:null;
  const complexity=cap.complexities?.includes(c)?`复杂度 ${levelName[c]||c}`:null;
  const base=[ratio,size,format].filter(Boolean),details=[quality,complexity].filter(Boolean);
  const spoken=[...base,...(pixels&&pixels!==size?[pixels]:[]),...details];
  return {visible:(base.length?base:details).join(PILL_SEPARATOR)||'出图参数',
    spoken:spoken.join(PILL_SEPARATOR)||'未选择'};
}

// The transparent hit box is part of the layout; only the inner face is visible.
const KEY_HIT=44,KEY_FACE=36,KEY_INSET=(KEY_HIT-KEY_FACE)/2;
const WORK_GAP=8,TAB_TOP_INSET=2; // Studio's Home uses the in-flow TabBar.
// Keep the broad writing pane quieter than the three compact floating keys.
const KEY_DEPTH=1,WRITER_DEPTH=.46;
const RUN_WIDTH=108,RUN_HIT=48,WRITER_PAD=6;
const DOCK_FACE=44,DOCK_HIT=52;

function homeGeometry(frameWidth,fontScale) {
  const inset=dockFramePadding(frameWidth);
  const dockWidth=frameWidth-2*inset;
  const writerPad=Math.min(WRITER_PAD,Math.max(0,(dockWidth-3*KEY_HIT)/2));
  const toolbarWidth=dockWidth-2*writerPad;
  const fontCap=Math.min(1.35,Math.max(1,fontScale));
  const preferredRunWidth=RUN_WIDTH+Math.ceil(52*(fontCap-1));
  // 32dp for spark, gap, border and padding + 4dp glyph rounding slack + four 13dp CJK glyphs.
  const compactChrome=36, labelWidth=52, compactRunWidth=compactChrome+labelWidth;
  // The final pill has no trailing/leading circle inset. Budget the missing 4 dp on its left
  // so all adjacent painted faces have the same 8 dp gap without moving the right edge.
  const commandWithSubmit=toolbarWidth>=2*KEY_HIT+compactRunWidth+KEY_INSET;
  const submitKeys=(commandWithSubmit?2:1)*KEY_HIT+KEY_INSET, inputKeys=(commandWithSubmit?2:3)*KEY_HIT;
  const split=toolbarWidth<submitKeys+compactRunWidth+inputKeys;
  const runWidth=Math.max(RUN_HIT,Math.min(preferredRunWidth,toolbarWidth-submitKeys-(split?0:inputKeys)));
  const compactRun=runWidth<preferredRunWidth;
  const smallDock=dockWidth<2*DOCK_HIT+KEY_HIT+2*KEY_INSET;
  const dockGap=smallDock?Math.max(0,Math.min(KEY_INSET,(dockWidth-3*KEY_HIT)/2)):KEY_INSET;
  const pillWidth=dockWidth-2*(smallDock?KEY_HIT:DOCK_HIT)-2*dockGap;
  return {inset,writerPad,runWidth,runFontCap:compactRun?Math.min(fontCap,Math.max(1,(runWidth-compactChrome)/labelWidth)):undefined,compactRun,
    commandWithSubmit,split,smallDock,dockGap,compactSummary:pillWidth<152||fontScale>=1.4};
}

function HomeShadow({t,radius,depth,compact=false}) {
  return <AcrylicLayer variant={compact?'compactContactShadow':'contactShadow'} radius={radius} tone={t.tone} dark={t.dark} shadowDepth={depth}
    style={compact?p.compactShadow:p.floatShadow} lifted={compact}/>;
}

function HomeKey({id,label,onPress,style,faceStyle,radius=KEY_FACE/2,material,children,disabled=false,expanded}) {
  const t=useInk();
  return <Pressable testID={id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled,...(expanded==null?{}:{expanded})}} disabled={disabled}
    style={style} onPress={disabled?undefined:e=>{selectionClick();return onPress(e);}}>
    {({pressed})=><View testID={`${id}-face`} accessible={false} pointerEvents="none" style={[{borderRadius:radius,
      backgroundColor:material==="dock"?undefined:(pressed?t.panel:t.on),borderColor:material==="dock"?undefined:t.line},faceStyle]}>
      {material==='dock'&&<HomeShadow compact t={t} radius={radius} depth={KEY_DEPTH}/>}
      {material==="dock"&&<Frost variant={material} radius={radius} lift={0}/>}
      {material==="dock"&&pressed&&<View accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFillObject,{borderRadius:radius,
        backgroundColor:material==='primary'?t.pressed:`${t.accent}1a`}]}/>}
      {children}
    </View>}
  </Pressable>;
}

function PagePill({label,summary,onPress,compact,smallDock}) {
  const t=useInk();
  return <HomeKey id="home-options" label={label} style={[p.pillHit,smallDock&&p.smallDockTarget]} faceStyle={[p.pagePill,smallDock&&p.smallPill]} radius={(smallDock?KEY_FACE:DOCK_FACE)/2} material="dock" onPress={onPress}>
    {!compact&&<Icon name="sliders" size={16} color={t.accent}/>}
    <Text testID="home-dock-summary" numberOfLines={compact?2:1} adjustsFontSizeToFit minimumFontScale={.85} maxFontSizeMultiplier={1.5}
      style={[Type.caption,p.summary,compact&&p.compactSummary,smallDock&&p.smallSummary,{color:t.ink}]}>{summary}</Text>
  </HomeKey>;
}

function References({refs,onPress}) {
  const t=useInk();
  return <GoTap testID="home-references" accessibilityLabel={`管理 ${refs.length} 张参考图`} radius={14} faceStyle={p.refs} onPress={onPress}>
    <View style={p.thumbs}>{refs.slice(0,2).map((ref,i)=>{
      const source=mediaSource(ref);
      return <View key={`${ref.file}-${i}`} style={[p.thumb,{backgroundColor:t.on}]}>
        {source?<Image accessible={false} source={source} fadeDuration={0} style={p.picture}/>:<Icon name="image" size={17} color={t.muted}/>}
      </View>;
    })}</View>
    <Text style={[Type.caption,p.grow,{color:t.muted}]}>{refs.length} 张参考图</Text>
    <Icon name="right" size={15} color={t.hint}/>
  </GoTap>;
}

// A centered alpha mask avoids both font metrics and Android's irregular border joins.
function MentionGlyph({color}) {
  return <Image testID="home-mention-glyph" accessible={false} source={require('./art/home-mention.png')}
    resizeMode="contain" fadeDuration={0} style={[p.at,{tintColor:color}]}/>;
}
function RoundKey({id,label,icon,onPress,disabled=false,raised=false,smallDock=false,expanded}) {
  const t=useInk(),color=disabled?t.hint:raised?t.ink:t.onSoft;
  const large=raised&&!smallDock;
  return <HomeKey id={id} label={label} radius={large?DOCK_FACE/2:KEY_FACE/2} style={[p.keyTarget,large&&p.dockTarget]} faceStyle={[p.roundKey,large&&p.dockFace,!raised&&p.flatEdge]} material={raised?'dock':undefined} onPress={onPress} disabled={disabled} expanded={expanded}>
    {icon==='@'?<MentionGlyph color={color}/>:<Icon name={icon} size={18} color={color}/>}
  </HomeKey>;
}

export default function Home({s,open,onMain,onOpen,overlay}) {
  const t=useInk(),{width,height,fontScale=1}=useWindowDimensions(),screen=Dimensions?.get?.('screen');
  const shortLandscape=height<520&&width>height&&(!screen||screen.width>screen.height);
  const {refs,profile,prompt,stage,pending,ready,booting,lens,mode,cap}=s;
  const input=useRef(null),scroll=useRef(null),[editingText,setEditingText]=useState(false),[contentHeight,setContentHeight]=useState(0);
  const [atLimit,setAtLimit]=useState(false),imeVisible=useImeVisibility();
  const mentions=useHomeMentions({prompt,setPrompt:s.setPrompt,input});
  const finishEditing=(dismiss=false)=>{
    setEditingText(false);mentions.close();setAtLimit(false);
    if(dismiss)Keyboard.dismiss();
  };
  // Only the actual IME ever changes the vertical composition. Text focus,
  // selection and pending native changes can outlive Back or physical typing.
  const editing=imeVisible&&!overlay;
  const oldIme=useRef(false),restoreAnchor=useRef(false);
  const restoreBottom=()=>{if(restoreAnchor.current)scroll.current?.scrollToEnd?.({animated:false});};
  useEffect(()=>{
    if(oldIme.current!==editing){
      if(!editing)finishEditing();
      restoreAnchor.current=true;
      // Keep the action row reachable through either native window resize.
      const frame=globalThis.requestAnimationFrame?.(restoreBottom);
      const clear=setTimeout(()=>{restoreBottom();restoreAnchor.current=false;},180);
      oldIme.current=editing;
      return()=>{if(frame!==undefined)globalThis.cancelAnimationFrame?.(frame);clearTimeout(clear);restoreAnchor.current=false;};
    }
    oldIme.current=editing;
  },[editing]);
  const entryDisabled=!!overlay||!ready||booting||!onOpen;
  const [commandsOpen,setCommandsOpen]=useState(false);
  const sheet=name=>{finishEditing(true);open(name);};
  const openDestination=name=>{finishEditing(true);return onOpen(name);};
  const [frameWidth,setFrameWidth]=useState(null);
  const layout=homeGeometry(Math.min(width,frameWidth??width,DOCK_MAX_WIDTH),fontScale);
  const onFrameLayout=({nativeEvent})=>{
    const w=nativeEvent.layout.width;
    if(w>0)setFrameWidth(w);
  };
  const promptCommands=<RoundKey id="home-commands" label="提示词命令" icon="text" expanded={commandsOpen}
    disabled={!!overlay||!ready||booting} onPress={()=>{finishEditing(true);setCommandsOpen(true);}}/>;
  const headerTitle=prompt?'继续这份草稿':'今天想画什么？';
  const busy=!!stage,unsupportedGif=refs.length>0&&mode.outputFormat==='gif',warn=refs.length>cap.maxRefs||unsupportedGif;
  const hint=booting?'正在读取本机工作区…':!ready?'工作区尚未读取。':busy||pending?null:warn?(unsupportedGif?'GIF 只支持文生图，请先移除参考。':'参考图超出当前模型上限，请先调整。'):null;
  const taskLabel=busy?(stage==='retrieving'?'正在取回原图 · 查看任务':'正在生成 · 查看任务'):pending?.phase==='download'?'原图待取回 · 查看任务':'有待处理任务 · 查看结果';

  const summary=optionSummary(s);
  const lineHeight=Math.ceil(24*fontScale);
  // Keep the anchor at the bottom. Give idle portraits more writing room, but
  // keep the former compact IME layout and a scrollable short/large-type page.
  const spacious=!shortLandscape&&height>=650&&fontScale<1.5;
  // At 1×: 7×24+8 = 176 dp before; 14×24+8 = 344 dp now.
  const restingLines=spacious?Math.min(14,Math.max(7,Math.floor((height-275)/lineHeight))):2;
  const previewLimit=spacious?Math.max(restingLines,Math.min(17,Math.floor((height-250)/lineHeight))):restingLines;
  const lineCount=shortLandscape||height<315?3:height<420?4:6,ceil=lineHeight*lineCount+8;
  const idleCeil=lineHeight*previewLimit+8;
  const writerHeight=editing?Math.min(ceil,Math.max(lineHeight*Math.min(lineCount,shortLandscape?2:4)+8,contentHeight)):
    Math.min(idleCeil,Math.max(lineHeight*restingLines+8,prompt?contentHeight:0));
  const previewLines=Math.max(1,Math.floor((writerHeight-8)/lineHeight));
  const showOpening=!editing&&!editingText&&!!prompt&&(contentHeight>writerHeight||prompt.length>120||prompt.split('\n',3).length>2);
  const writerRadius=editing?20:28;
  return <View testID="home-page" style={p.page} onLayout={onFrameLayout}>
        <ScrollView ref={scroll} testID="home-scroll" horizontal={false} style={p.scroll} contentContainerStyle={[p.column,{paddingHorizontal:layout.inset}]}
          removeClippedSubviews={false} onContentSizeChange={restoreBottom} onLayout={restoreBottom} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          <View testID="home-welcome" style={[p.space,shortLandscape&&p.shortSpace,editing&&p.editingSpace]}>
            {editing&&<Pressable testID="home-editor-outside" accessibilityRole="button" accessibilityLabel="收起画面描述键盘"
              onPress={()=>finishEditing(true)} style={StyleSheet.absoluteFillObject}/>}
            {!editing&&<View style={[p.welcome,shortLandscape&&p.shortWelcome]}>
              {!shortLandscape&&<View style={p.brand}><Mark size={40}/></View>}
              <Text testID="home-heading" accessible accessibilityRole="header"
                style={[shortLandscape?Type.section:Type.welcome,p.center,{color:t.ink}]}>{headerTitle}</Text>
            </View>}
            <View style={p.topTools} pointerEvents="box-none">
              {!!s.onNewDraft&&<RoundKey id="home-new-draft" label="新建草稿" icon="pen" disabled={booting||!ready} onPress={()=>{finishEditing(true);s.onNewDraft();}}/>}
            </View>
          </View>
          <View testID="home-composer" style={p.composer}>
            {(busy||pending)&&!!s.onTask&&<Action testID="home-task" text={taskLabel} icon="right" kind="plain" compact onPress={()=>{finishEditing(true);s.onTask();}}/>}
            {!booting&&!ready&&<Action testID="home-retry" text="重新读取本机草稿" icon="reset" kind="plain" compact onPress={onMain}/>}
            {!!hint&&<Text accessibilityLiveRegion="polite" style={[Type.caption,p.note,{color:warn&&ready?t.warn:t.muted}]}>{hint}</Text>}
            {mentions.active&&<View testID="home-mention-editor"><HomeMentions refs={refs} small={shortLandscape||height<500} onAdd={()=>sheet('add-ref')}
              onMention={index=>setAtLimit(!mentions.insert(index))} onClose={()=>{mentions.close();setAtLimit(false);}}/></View>}
            {atLimit&&mentions.active&&<Text accessibilityLiveRegion="polite" style={[Type.caption,p.note,{color:t.warn}]}>描述已接近 12,000 字，先删减文字再插入参考。</Text>}
            <View testID="home-writing-pane" style={[p.writer,{paddingHorizontal:layout.writerPad,borderRadius:writerRadius}]}>
              <HomeShadow t={t} radius={writerRadius} depth={WRITER_DEPTH}/>
              <Frost variant="dock" radius={writerRadius} lift={0}/>
              {!!s.adoption&&<View style={p.adoption}>
                <Text accessibilityLiveRegion="polite" style={[Type.caption,{color:t.accent}]}>已填入灵感</Text>
                {!!s.adoption.canUndo&&!!s.onUndoAdoption&&<Action text="撤销" accessibilityLabel="撤销填入灵感" kind="plain" compact testID="home-undo-inspiration" disabled={booting||!ready} onPress={s.onUndoAdoption}/>}
              </View>}
              {refs.length>0&&<References refs={refs} onPress={()=>sheet('refs')}/>}
              <View testID="home-prompt-frame" style={p.promptFrame}>
                <TextInput ref={input} testID="home-prompt" accessibilityLabel="画面描述" multiline textAlignVertical="top"
                  value={prompt} placeholder="描述你想看到的画面…" placeholderTextColor={t.hint}
                  onChangeText={value=>{setAtLimit(false);mentions.onChange(value);}}
                  onSelectionChange={mentions.updateSelection}
                  onContentSizeChange={({nativeEvent})=>setContentHeight(Math.ceil(nativeEvent.contentSize.height))}
                  onFocus={()=>setEditingText(true)} onPressIn={()=>setEditingText(true)}
                  onBlur={()=>finishEditing()} selectionColor={t.accent} underlineColorAndroid="transparent" maxLength={Math.max(PROMPT_LIMIT,prompt.length)}
                  scrollEnabled={(editing||editingText)&&contentHeight>writerHeight}
                  style={[p.prompt,{color:showOpening?'transparent':t.ink,height:writerHeight}]}/>
                {showOpening&&<View testID="home-prompt-opening" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={p.opening}>
                  <Text numberOfLines={previewLines} style={[p.prompt,{color:t.ink}]}>{prompt.slice(0,1600)}</Text>
                </View>}
              </View>
              <Text testID="home-character-count" importantForAccessibility="no" numberOfLines={1} maxFontSizeMultiplier={1.5}
                style={[Type.caption,p.counter,{color:t.muted}]}>{prompt.length.toLocaleString('en-US')} / 12,000</Text>
              <View testID="home-submit-zone" style={[p.toolbar,layout.split&&p.stackedToolbar]}>
                <View testID="home-input-actions" style={[p.toolGroup,layout.split&&p.stackedTools]}>
                  <RoundKey id="home-add-ref" label="添加参考图" icon="plus" onPress={()=>sheet('add-ref')}/>
                  <RoundKey id="home-mention" label="提及参考图" icon="@" onPress={()=>{mentions.toggle();setAtLimit(false);}}/>
                  {!layout.commandWithSubmit&&promptCommands}
                </View>
                <View testID="home-submit-actions" style={[p.submitGroup,layout.split&&p.stackedSubmit]}>
                  {layout.commandWithSubmit&&promptCommands}
                  <RoundKey id="home-inspiration" label="查看灵感" icon="book" disabled={entryDisabled} onPress={()=>openDestination('inspiration')}/>
                  <GenerateActionKey testID="home-run" text="生成图片" style={[p.runTarget,{width:layout.runWidth,minWidth:layout.runWidth}]}
                    faceStyle={layout.compactRun&&p.compactRunFace} maxFontSizeMultiplier={layout.runFontCap} floating={false}
                    onPress={()=>{finishEditing(true);return onMain();}}/>
                </View>
              </View>
            </View>
            <View testID="home-dock-row" style={[p.dockRow,layout.smallDock&&{columnGap:layout.dockGap}]}>
              <RoundKey id="home-channel" label="选择通道和模型" icon="grid" raised smallDock={layout.smallDock} disabled={entryDisabled} onPress={()=>openDestination('channel')}/>
              <PagePill label={`出图参数，${summary.spoken}`} summary={summary.visible} compact={layout.compactSummary} smallDock={layout.smallDock} onPress={()=>sheet('options')}/>
              <RoundKey id="home-lens" label={`虚拟镜头，${lens.label}`} icon="lens" raised smallDock={layout.smallDock} onPress={()=>sheet('lens')}/>
            </View>
          </View>
        </ScrollView>
        {commandsOpen&&<PromptCommandSheet prompt={prompt} onChange={s.setPrompt} onClose={()=>setCommandsOpen(false)}/>}
      </View>;
}

const p=StyleSheet.create({
  page:{flex:1,minHeight:0,width:'100%',maxWidth:DOCK_MAX_WIDTH,alignSelf:'center'},grow:{flex:1,minWidth:0},
  // Draw contact shadows outside the faces without changing the existing 8dp dock clearance.
  scroll:{flex:1,overflow:'visible'},column:{flexGrow:1,paddingBottom:WORK_GAP-KEY_INSET-TAB_TOP_INSET},
  space:{position:'relative',flexGrow:1,minHeight:150,justifyContent:'center',alignItems:'center'},editingSpace:{minHeight:KEY_HIT},shortSpace:{minHeight:56},
  topTools:{position:'absolute',top:0,right:0},
  welcome:{alignItems:'center',gap:8,paddingTop:48,paddingBottom:20},shortWelcome:{paddingTop:44,paddingBottom:4,gap:0},brand:{opacity:.48},center:{textAlign:'center'},
  composer:{flexShrink:0,gap:WORK_GAP-KEY_INSET},
  dockRow:{flexDirection:'row',flexWrap:'nowrap',direction:'ltr',alignItems:'center',alignSelf:'stretch',columnGap:KEY_INSET},
  pillHit:{flex:1,minWidth:KEY_HIT,height:DOCK_HIT,justifyContent:'center'},
  pagePill:{height:DOCK_FACE,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,paddingHorizontal:6},
  smallDockTarget:{height:KEY_HIT},smallPill:{height:KEY_FACE,paddingHorizontal:3},
  floatShadow:{position:'absolute',top:-ACRYLIC_CONTACT_OUTSET,right:-ACRYLIC_CONTACT_OUTSET,bottom:-ACRYLIC_CONTACT_OUTSET,left:-ACRYLIC_CONTACT_OUTSET},
  compactShadow:{position:'absolute',top:-ACRYLIC_COMPACT_CONTACT_OUTSET,right:-ACRYLIC_COMPACT_CONTACT_OUTSET,bottom:-ACRYLIC_COMPACT_CONTACT_OUTSET,left:-ACRYLIC_COMPACT_CONTACT_OUTSET},
  summary:{flexShrink:1,minWidth:0,textAlign:"center",fontSize:12,lineHeight:16,fontWeight:'500',includeFontPadding:false},
  compactSummary:{lineHeight:14},smallSummary:{lineHeight:12},
  writer:{padding:WRITER_PAD,gap:2,justifyContent:'center'},promptFrame:{marginHorizontal:10},opening:{...StyleSheet.absoluteFillObject,overflow:'hidden'},
  prompt:{fontSize:16,lineHeight:24,fontWeight:'400',paddingVertical:4,paddingHorizontal:0},
  adoption:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,paddingHorizontal:8},
  refs:{minHeight:40,flexGrow:0,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:8,paddingVertical:2},thumbs:{flexDirection:'row',gap:4},
  thumb:{width:32,height:32,borderRadius:8,alignItems:'center',justifyContent:'center',overflow:'hidden'},picture:{width:'100%',height:'100%'},
  toolbar:{flexDirection:'row',flexWrap:'nowrap',direction:'ltr',alignSelf:'stretch',alignItems:'center',minHeight:RUN_HIT},
  stackedToolbar:{flexDirection:'column',alignItems:'stretch',rowGap:KEY_INSET},
  toolGroup:{flexDirection:'row',flexShrink:0},stackedTools:{alignSelf:'flex-start'},
  // Keep the book and pill together, with the same visible gap as two round keys.
  submitGroup:{flexDirection:'row',flexWrap:'nowrap',flexShrink:0,alignItems:'center',marginLeft:'auto'},
  stackedSubmit:{alignSelf:'flex-end'},
  keyTarget:{height:KEY_HIT,width:KEY_HIT,flexShrink:0,alignItems:'center',justifyContent:'center'},
  roundKey:{width:KEY_FACE,height:KEY_FACE,justifyContent:'center',alignItems:'center'},flatEdge:{borderWidth:StyleSheet.hairlineWidth},
  dockTarget:{height:DOCK_HIT,width:DOCK_HIT},dockFace:{width:DOCK_FACE,height:DOCK_FACE},
  at:{width:18,height:18},
  counter:{textAlign:'right',fontSize:11,lineHeight:15,includeFontPadding:false,fontVariant:['tabular-nums']},
  // Retain the original hit area and row height; only the painted face changes.
  runTarget:{marginLeft:KEY_INSET,flexShrink:0,justifyContent:'center',minHeight:RUN_HIT},
  compactRunFace:{gap:4,paddingHorizontal:4},
  note:{paddingHorizontal:8},
});