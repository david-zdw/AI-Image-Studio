import React, {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Pressable,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {GO_SHEET,useGoSheetActionGuard} from './GoSheet';
import {Action,Body,Sheet,SheetGroup,Type,useInk} from './kit';
import {apertures,baseLens,bodies,focals,lensInfo,optics} from './camera';
import LensPreview from './LensPreview';
import {prepareWheelFeedback,releaseWheelFeedback,wheelDetent} from './wheelFeedback';

// Deliberate two-line aliases for narrow or large-print wheels. The unabridged
// name remains the radio's accessible label and is printed in 当前参数.
const bodyNames={arri:'阿莱\nMini LF',canon:'佳能\nC500 II',sony:'索尼\nVenice 2',red:'RED\n科莫多',pana:'潘那维申\nDXL2',bmd:'黑魔法\n12K'};
const opticNames={arri:'阿莱\n大师定焦',cooke:'库克\nS7/i',zeiss:'蔡司\n至尊定焦',canon:'佳能\nSumire',wide:'Cooke\n变形宽幕',macro:'100 mm\n微距'};
const named=(items,short)=>items.map(([value,label])=>[value,label,short[value]]);
const wheels=[
  ['camera','机身','body',named(bodies,bodyNames)],
  ['optic','镜头','optic',named(optics,opticNames)],
  ['focal','焦距','focal',focals.map(v=>[v,`${v} mm`,`${v}\nmm`])],
  ['aperture','光圈','aperture',apertures.map(v=>[v,`f/${v}`])],
];
const clampIndex=(n,count)=>Math.max(0,Math.min(count-1,n));
// Coalesce rapid cross-row frames across all four wheels; never queue missed rows.
const DETENT_INTERVAL=60;

export function lensWheelGeometry(width,height,fontScale=1){
  const inner=Math.max(0,Math.min(GO_SHEET.width,width)-2*GO_SHEET.gutter);
  const gap=inner<340?4:6,usable=Math.max(0,inner-3*gap);
  const numberWidth=Math.min(82,Math.floor(usable*.205));
  const nameWidth=(usable-2*numberWidth)/2;
  const scale=Math.max(1,fontScale),compact=height<530,tight=height<=360;
  // Keep the longest numerical value (f/5.6) whole, and budget for two lines
  // in the name cells. Full details below use unrestricted system scaling.
  const typeCap=Math.max(1,Math.min(tight?1.35:2,(numberWidth-4)/34,(nameWidth-4)/58));
  const shownScale=Math.min(scale,typeCap),lineHeight=tight?17:19;
  const stackedFocal=numberWidth-4<53*shownScale;
  const singleLine=tight&&nameWidth>=125*shownScale&&!stackedFocal;
  const abbreviated=!singleLine&&nameWidth<132*shownScale;
  const row=Math.ceil(Math.max(44,(singleLine?1:2)*lineHeight*shownScale+4));
  const window=row+(tight?8:compact?Math.max(12,Math.ceil(row*.24)):row*2);
  return {row,window,pad:(window-row)/2,compact,gap,typeCap,lineHeight,abbreviated,stackedFocal,
    widths:[nameWidth,nameWidth,numberWidth,numberWidth]};
}
export const lensWheelIndex=(offset,row,count)=>clampIndex(Math.round(offset/row)||0,count);

function Wheel({name,label,prefix,items,value,geo,width,abbreviate,nested,onPick}){
  const t=useInk(),active=useGoSheetActionGuard(),native=useRef(null),gesture=useRef(null);
  const index=Math.max(0,items.findIndex(([v])=>v===value));
  const [initial]=useState(()=>({x:0,y:index*geo.row}));
  const selected=useRef(index),reframe=useRef(true),mounted=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;gesture.current=null;};},[active,t.reduced]);
  const live=()=>mounted.current&&active();
  const choose=i=>{
    const changed=selected.current!==i;
    if(onPick(items[i][0],changed))selected.current=i;
  };
  const tap=i=>{
    if(!live())return;
    gesture.current=null;
    reframe.current=false;
    choose(i);
    native.current?.scrollTo({y:i*geo.row,animated:!t.reduced});
  };
  const follow=(event,phase)=>{
    const drag=gesture.current;
    // A late release/momentum from a covered, reset or replaced wheel cannot
    // affect its new owner. A tap invalidates the drag before scrollTo.
    if(!drag||drag.guard!==active||drag.reduced!==t.reduced||!live())return;
    if(phase==='momentum'){
      if(drag.phase!=='released')return;
      drag.phase='momentum';
      // Android may coalesce ordinary scroll events around the fling boundary.
      // Consume the begin offset too, when present, without adding a second pulse.
    }
    if((phase==='release'&&drag.phase!=='drag')||(phase==='settle'&&drag.phase==='drag'))return;
    // Keep following this user drag between END_DRAG and MOMENTUM_BEGIN too.
    // Native scroll frames can reach JS first; the same selected index deduplicates
    // the begin/release/settle offsets and the shared gate bounds pulse cadence.
    const offset=event?.nativeEvent?.contentOffset?.y;
    if(!Number.isFinite(offset))return;
    const finish=phase==='settle'||(phase==='release'&&t.reduced);
    // Keep a small dead band around the midpoint so subpixel finger jitter
    // cannot toggle the highlight, preview and detent between adjacent rows.
    // The final native snap (or the immediate reduced-motion snap) is exact.
    const position=offset/geo.row,current=selected.current;
    const i=!finish&&Math.abs(position-current)<.58?current:lensWheelIndex(offset,geo.row,items.length);
    if(finish)gesture.current=null;
    else if(phase==='release')drag.phase='released';
    if(i!==current)choose(i);
    if(finish&&t.reduced)native.current?.scrollTo({y:i*geo.row,animated:false});
  };
  return <View testID={`lens-column-${name}`} style={[s.wheelGroup,{width}]}>
    <Text accessibilityRole="header" maxFontSizeMultiplier={geo.typeCap} numberOfLines={1}
      style={[Type.caption,s.wheelLabel,{color:t.muted}]}>{label}</Text>
    <View style={[s.window,{height:geo.window,backgroundColor:t.panel}]}>
      <View pointerEvents="none" testID={`lens-center-${name}`} importantForAccessibility="no-hide-descendants"
        style={[s.center,{top:geo.pad,height:geo.row,backgroundColor:t.on}]}/>
      <ScrollView ref={native} testID={`lens-wheel-${name}`} nestedScrollEnabled={nested} style={s.wheel}
        accessibilityLabel={label} contentOffset={initial} showsVerticalScrollIndicator={false}
        overScrollMode="never" bounces={false} decelerationRate={t.reduced?0:'fast'} disableIntervalMomentum={t.reduced}
        snapToInterval={geo.row} snapToAlignment="start" scrollEventThrottle={16}
        contentContainerStyle={{paddingVertical:geo.pad}}
        onContentSizeChange={()=>{if(reframe.current){reframe.current=false;if(initial.y)native.current?.scrollTo({y:initial.y,animated:false});}}}
        onScrollBeginDrag={()=>{if(live()){reframe.current=false;gesture.current={guard:active,reduced:t.reduced,phase:'drag'};}}}
        onScroll={e=>follow(e,'scroll')} onScrollEndDrag={e=>follow(e,'release')}
        onMomentumScrollBegin={e=>follow(e,'momentum')} onMomentumScrollEnd={e=>follow(e,'settle')}>
        {items.map(([v,text,short],i)=>{
          const checked=i===index;
          return <Pressable key={v} testID={`lens-${prefix}-${v}`} android_disableSound accessibilityRole="radio" accessibilityLabel={`${label} ${text}`}
            accessibilityState={{checked,selected:checked}} onPress={()=>tap(i)} style={[s.entry,{height:geo.row}]}>
            <Text accessible={false} maxFontSizeMultiplier={geo.typeCap} numberOfLines={2} ellipsizeMode="tail"
              style={[Type.caption,s.entryText,{lineHeight:geo.lineHeight,color:checked?t.onSoft:t.muted,fontWeight:checked?'700':'400'}]}>
              {abbreviate&&short?short:text}
            </Text>
          </Pressable>;
        })}
      </ScrollView>
    </View>
  </View>;
}

export default function LensPanel({lens,onClose,onApply,wheelSoundEnabled=true}){
  const [draft,render]=useState(()=>lensInfo(lens)),latest=useRef(draft),ended=useRef(false);
  const epoch=useRef(0),[resetID,resetEpoch]=useState(0),lastDetent=useRef(-Infinity);
  const {width,height,fontScale=1}=useWindowDimensions(),[frame,setFrame]=useState(null);
  const viewport=`${width}:${height}:${fontScale}`,metrics=frame?.viewport===viewport?frame:{};
  const panelWidth=metrics.inner?metrics.inner+2*GO_SHEET.gutter:width;
  const geo=lensWheelGeometry(panelWidth,height,fontScale),previewGap=geo.compact?3:10,wheelsGap=14;
  const shownScale=Math.min(fontScale,geo.typeCap),inner=panelWidth-2*GO_SHEET.gutter;
  // Estimate before native layout, then decide with the actual space left by
  // the header/footer and the measured intrinsic heights of both fixed blocks.
  const bodyHeight=metrics.body??height*GO_SHEET.fixedFraction-124;
  const previewHeight=(metrics.preview??(geo.compact?(height<=350?60:Math.max(78,54*fontScale)):
    Math.min(192,(inner-12)*243/516)+21+48*fontScale))+previewGap;
  const wheelsHeight=(metrics.wheels??geo.window+Math.ceil(18*shownScale)+4)+wheelsGap;
  const roomBelowPreview=bodyHeight-previewHeight;
  const pinWheels=roomBelowPreview-wheelsHeight>=64;
  // Pin the illustration only if the full wheel row can fit underneath it.
  // Otherwise scroll them together: the user can move the illustration out of
  // the way instead of losing part of every wheel behind the fixed footer.
  const pinPreview=roomBelowPreview>=wheelsHeight;
  const measure=event=>{
    const {width:inner,height:body}=event.nativeEvent.layout;
    if(inner>0&&body>0)setFrame(previous=>previous?.viewport===viewport&&previous.inner===inner&&previous.body===body?previous:
      {...(previous?.viewport===viewport?previous:null),viewport,inner,body});
  };
  const measureBlock=(key,event)=>{
    const value=event.nativeEvent.layout.height;
    if(value>0)setFrame(previous=>previous?.viewport===viewport&&previous[key]===value?previous:
      {...(previous?.viewport===viewport?previous:null),viewport,[key]:value});
  };
  useEffect(()=>releaseWheelFeedback,[]);
  useEffect(()=>{prepareWheelFeedback(wheelSoundEnabled);},[wheelSoundEnabled]);
  const patch=(key,value,changed)=>{
    if(ended.current||resetID!==epoch.current)return false;
    if(latest.current.enabled&&latest.current[key]===value)return true;
    latest.current=lensInfo({...latest.current,[key]:value,enabled:true});render(latest.current);
    // Dropping too-fast pulses must never drop parameter updates or queue a
    // sound to be played after the wheel has stopped. Share the gate across wheels.
    if(changed){
      const now=Date.now();
      if(now-lastDetent.current>=DETENT_INTERVAL){lastDetent.current=now;wheelDetent(key,wheelSoundEnabled);}
    }
    return true;
  };
  const reset=()=>{
    if(ended.current)return;
    latest.current=lensInfo(baseLens);render(latest.current);resetEpoch(++epoch.current);
  };
  const cancel=()=>{if(!ended.current){ended.current=true;onClose();}};
  const apply=()=>{if(!ended.current){ended.current=true;onApply(latest.current);}};
  const preview=<View testID="lens-preview-slot" onLayout={e=>measureBlock('preview',e)}
    style={[s.fixed,{marginBottom:previewGap}]}>
    <LensPreview focal={draft.focal} aperture={draft.aperture} compact={geo.compact}/>
  </View>;
  const wheelRow=<View testID="lens-wheels" onLayout={e=>measureBlock('wheels',e)}
    style={[s.fixed,s.wheels,{gap:geo.gap,marginBottom:wheelsGap}]}>
    {wheels.map(([key,label,prefix,items],i)=><Wheel key={`${key}-${resetID}-${panelWidth}-${height}-${fontScale}`} name={key==='optic'?'lens':key}
      label={label} prefix={prefix} items={items} value={draft[key]} geo={geo} width={geo.widths[i]} nested={!pinWheels}
      abbreviate={i<2?geo.abbreviated:key==='focal'&&geo.stackedFocal} onPick={(v,changed)=>patch(key,v,changed)}/>)}
  </View>;
  return <Sheet title="虚拟镜头" testID="lens-sheet" onClose={cancel} stretch dismissDrag={false} scroll={false}
    footer={<View style={s.actions}>
      <Action text="取消" testID="lens-cancel" kind="plain" onPress={cancel}/>
      <Action text="应用镜头" icon="check" kind="primary" style={s.cta} testID="lens-apply" onPress={apply}/>
    </View>}>
    <View style={s.content} onLayout={measure}>
      {pinPreview&&preview}
      {pinWheels&&<View testID="lens-pinned-wheels" style={s.fixed}>{wheelRow}</View>}
      <ScrollView key={pinWheels?'details':pinPreview?'wheels':'all'} testID="lens-controls" nestedScrollEnabled={!pinWheels}
        keyboardShouldPersistTaps="handled" style={s.controls}>
        {!pinPreview&&preview}
        {!pinWheels&&wheelRow}
        <SheetGroup label="当前参数">
          {wheels.map(([key,label,,items])=><Body key={key} testID={`lens-detail-${key}`}>{`${label}：${items.find(([v])=>v===draft[key])[1]}`}</Body>)}
        </SheetGroup>
        <SheetGroup label="描述">
          <Body>应用后写入可编辑的镜头描述，不会直接修改照片。</Body>
          <Body>{draft.line||'当前使用自由视角，不添加镜头描述。'}</Body>
          <Action text="自由视角" icon="reset" testID="lens-reset" kind="plain" onPress={reset}/>
        </SheetGroup>
      </ScrollView>
    </View>
  </Sheet>;
}

const s=StyleSheet.create({
  content:{flex:1,minHeight:0},fixed:{flexShrink:0},controls:{flex:1,minHeight:0},
  wheels:{flexDirection:'row',flexWrap:'nowrap'},wheelGroup:{minWidth:0,gap:4},
  wheelLabel:{fontWeight:'600',textAlign:'center',includeFontPadding:false},window:{overflow:'hidden',borderRadius:14},wheel:{flex:1},
  center:{position:'absolute',left:2,right:2,borderRadius:11},entry:{paddingHorizontal:2,alignItems:'center',justifyContent:'center'},
  entryText:{width:'100%',fontSize:14,lineHeight:19,textAlign:'center',includeFontPadding:false},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:8},cta:{flexGrow:1},
});
