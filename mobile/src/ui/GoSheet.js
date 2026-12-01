import React, {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {Animated, BackHandler, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';

// Android sheet motion reference: DSH Go v1.5.0 / PiPilot (CikeSeven, MIT).
// See the Android asset notices/motion-reference.txt.
export const GO_SHEET = Object.freeze({enter:380, exit:260, settle:500, glass:120,
  width:640, radius:28, gutter:20, shortHeight:480, maxFraction:9/16, fixedFraction:.86,
  pageScale:.94, pageRadius:20, pageWidth:600, fling:700, closeFraction:.5});

// Invert the x coordinate of a cubic Bézier. Keep this independent of RN's
// Easing implementation so the visual contract is also testable without RN.
const cubic = (x1,y1,x2,y2) => t => {
  if (t <= 0 || t >= 1) return t;
  const point = (a,b,u) => u*(3*(1-u)*((1-u)*a+u*b)+u*u);
  let lo=0, hi=1;
  for (let i=0;i<18;i++) {
    const m=(lo+hi)/2;
    if (point(x1,x2,m)<t) lo=m; else hi=m;
  }
  return point(y1,y2,(lo+hi)/2);
};
const reverse = easing => t => 1-easing(1-t);
export const sheetRise = cubic(.2,.9,.25,1);
// Flutter easeOutCubic is evaluated against *decreasing* progress on pop.
export const sheetDescend = reverse(cubic(.215,.61,.355,1));
const barrierEase = cubic(.25,.1,.25,1);
const line = t => t;
const clamp = v => Math.max(0,Math.min(1,v));

const HostContext = createContext(null);
const allow = () => true;
const ActionContext = createContext(allow);
export const useGoSheetActionGuard = () => useContext(ActionContext);

function makeStore() {
  const listeners = new Set();
  let entries = [], version = 0, key = 0;
  const notify = () => {++version; for (const fn of [...listeners]) fn();};
  const top = () => {
    for (let i=entries.length-1;i>=0;i--) if (entries[i].open) return entries[i];
    return null;
  };
  const active = (entry, activation) => entry?.open && top()===entry && (activation===undefined || activation===entry.activation);
  const pushActivation = previous => {
    const next=top();
    if (previous===next) return;
    if (previous) ++previous.activation;
    if (next) ++next.activation;
  };
  return {
    subscribe(fn) {listeners.add(fn); return () => listeners.delete(fn);},
    version: () => version,
    entries: () => entries,
    top,
    active,
    request(entry,activation) {
      // Never infer acceptance from the callback return value. Existing owners
      // all decide by unmounting/changing visibility; a busy owner can veto.
      if (active(entry,activation)) entry.props.onClose?.();
    },
    open(props) {
      const previous=top(), start=Number(!!props.ink.reduced);
      const entry={key:++key, open:true, activation:0, props, pos:new Animated.Value(start),
        shade:new Animated.Value(start), recede:Platform.OS==='ios'?new Animated.Value(start):null};
      // A replacement is always drawn above any surviving exit frames.
      entries=[...entries,entry]; pushActivation(previous); notify(); return entry;
    },
    update(entry,props) {entry.props=props; notify();},
    close(entry,reduced) {
      if (!entry?.open) return;
      const previous=top();
      entry.open=false;
      if (reduced ?? entry.props.ink.reduced) entries=entries.filter(item=>item!==entry);
      pushActivation(previous); notify();
    },
    reap(entry) {
      if (entry.open || !entries.includes(entry)) return;
      entries=entries.filter(item=>item!==entry); notify();
    },
  };
}

// Max blends overlapping routes without stacking multiple scrims, or letting
// a newly pushed sheet snap a partly dismissed sheet's scene back into place.
function maxMotion(a,b) {
  if (typeof a==='number' && typeof b==='number') return Math.max(a,b);
  if (a===0 || b===1) return b;
  if (b===0 || a===1) return a;
  const dist=Animated.subtract(a,b).interpolate({inputRange:[-1,0,1],outputRange:[1,0,1],extrapolate:'clamp'});
  return Animated.multiply(Animated.add(Animated.add(a,b),dist),.5);
}
// Composite scrim coverage in one native opacity node. This keeps the
// background dim through a route handoff without painting multiple overlays.
function scrimOpacity(entries,reduced) {
  if (reduced || entries.some(entry=>entry.open&&entry.props.ink.reduced)) {
    if (reduced) return Number(entries.some(entry=>entry.open));
    return 1;
  }
  const moving=entries.filter(entry=>!entry.props.ink.reduced);
  if (moving.length<2) return moving[0]?.shade ?? 0;
  const clear=moving.reduce((opacity,entry)=>Animated.multiply(opacity,Animated.subtract(1,entry.shade)),1);
  return Animated.subtract(1,clear);
}
const interpolate = (value,from,to) => typeof value==='number' ? from+(to-from)*value
  : value.interpolate({inputRange:[0,1],outputRange:[from,to],extrapolate:'clamp'});
const mapMotion = (entries,key) => entries.reduce((value,entry) => maxMotion(value,
  entry.props.ink.reduced ? Number(entry.open) : entry[key]),0);

export function GoSheetHost({children, standalone=false, modalBackRef, reducedMotion, fluidMotion=false, topInset=0}) {
  const [store]=useState(makeStore);
  const version=useSyncExternalStore(store.subscribe,store.version,store.version);
  const entries=store.entries(), top=store.top(), topActivation=top?.activation;
  const viewport=useWindowDimensions();
  const currentInk=(top??entries[entries.length-1])?.props.ink;
  const reduced=!!(reducedMotion ?? currentInk?.reduced);
  const occupied=entries.length>0;
  const back=useCallback(()=>{
    const live=store.top();
    if (live) store.request(live);
    return store.entries().length>0 || !!live;
  },[store]);
  // A native Modal already owns Android Back. Offer it this stack's handler
  // rather than putting a second native dialog above it.
  useLayoutEffect(()=>{
    if(!modalBackRef)return;
    modalBackRef.current=back;
    return ()=>{if(modalBackRef.current===back)modalBackRef.current=null;};
  },[modalBackRef,back]);
  useEffect(()=>{
    if (!occupied || standalone || modalBackRef) return;
    const sub=BackHandler.addEventListener('hardwareBackPress',back);
    return ()=>sub.remove();
  },[occupied,standalone,modalBackRef,back,top]);
  useLayoutEffect(()=>{
    if (reduced) entries.forEach(entry=>{if (!entry.open) store.reap(entry);});
  },[version,reduced]);

  const [frame,setFrame]=useState(null);
  const width=frame?.width||viewport.width, height=frame?.height||viewport.height;
  const receding=Platform.OS==='ios'&&fluidMotion&&Math.min(width,height)<GO_SHEET.pageWidth&&!reduced;
  const [scrim,page]=useMemo(()=>[Platform.OS==='ios'?mapMotion(entries,'shade'):scrimOpacity(entries,reduced),receding?mapMotion(entries,'recede'):0],
    [version,receding,reduced]);
  // Go's scene recedes only on small iOS windows in the fluid tier. Keep
  // its top pivot despite RN scaling around the center, without remounting it.
  const tucked=receding&&occupied;
  const sceneMotion=!tucked ? null : {borderRadius:interpolate(page,0,GO_SHEET.pageRadius),
    transform:[{translateY:interpolate(page,0,topInset-height*(1-GO_SHEET.pageScale)/2)},
      {scale:interpolate(page,1,GO_SHEET.pageScale)}]};
  const overlay=occupied&&<KeyboardAvoidingView testID="go-sheet-host-overlay" style={[StyleSheet.absoluteFillObject,styles.clip]}
    accessibilityViewIsModal accessibilityElementsHidden={!top} importantForAccessibility={top?'auto':'no-hide-descendants'}
    behavior={Platform.OS==='ios'?'padding':undefined} pointerEvents={top?'auto':'none'}>
    <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFillObject,{opacity:scrim,backgroundColor:currentInk?.dark?'#0000007a':withAlpha(currentInk?.veil,'52','#101c16')}]}/>
    <Pressable testID="go-sheet-backdrop" accessible={false} importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFillObject} onPress={top && (!top.props.stretch||top.props.dismissBackdrop)?()=>store.request(top,topActivation):undefined}/>
    {entries.map(entry=><SheetLayer key={entry.key} entry={entry} open={entry.open} active={entry===top}
      reduced={reduced||!!entry.props.ink.reduced} store={store} height={height} fontScale={viewport.fontScale}/>)}
  </KeyboardAvoidingView>;

  return <HostContext.Provider value={store}>{standalone ? <>{children}{occupied&&
    <Modal transparent visible animationType="none" onRequestClose={()=>store.request(store.top()||{})}
      statusBarTranslucent={false} hardwareAccelerated>{overlay}</Modal>}</> :
    <View style={[styles.host,tucked&&{backgroundColor:currentInk?.dark?'#000000':'#141b17'}]}
      onLayout={e=>{const {width:w,height:h}=e.nativeEvent.layout;setFrame(prev=>prev?.width===w&&prev?.height===h?prev:{width:w,height:h});}}>
      <Animated.View testID="go-sheet-underlay" style={[styles.scene,tucked&&styles.clip,sceneMotion]}
        pointerEvents={top?'none':'auto'} accessibilityElementsHidden={!!top}
        importantForAccessibility={top?'no-hide-descendants':'auto'}>{children}</Animated.View>
      {overlay}
    </View>}</HostContext.Provider>;
}

export function GoSheetScope({children,...props}) {
  const parent=useContext(HostContext);
  return parent&&!props.modalBackRef?children:<GoSheetHost {...props}>{children}</GoSheetHost>;
}

export function GoSheet(props) {
  const store=useContext(HostContext);
  return store?<RegisterSheet store={store} snapshot={props}/>:<GoSheetHost standalone><GoSheet {...props}/></GoSheetHost>;
}

function RegisterSheet({store,snapshot}) {
  const entry=useRef(null);
  useLayoutEffect(()=>()=>{store.close(entry.current);entry.current=null;},[store]);
  useLayoutEffect(()=>{
    if (snapshot.visible===false) {
      store.close(entry.current,snapshot.ink.reduced); entry.current=null;
    } else if (entry.current) store.update(entry.current,snapshot);
    else entry.current=store.open(snapshot);
  },[store,snapshot]);
  return null;
}

const dialogLayout=StyleSheet.create({
  layer:{...StyleSheet.absoluteFillObject,alignItems:'center',justifyContent:'center',paddingHorizontal:20,paddingVertical:12},
  panel:{width:'100%',maxWidth:432,maxHeight:'100%',flexShrink:1,borderRadius:24,borderWidth:StyleSheet.hairlineWidth},
});
const withAlpha = (color,alpha,fallback) => (/^#[\da-f]{6,8}$/i.test(color||'')?color.slice(0,7):fallback)+alpha;
const run = (value,toValue,duration,easing) => Animated.timing(value,{toValue,duration,easing,useNativeDriver:true,isInteraction:false});

function SheetLayer({entry,open,active,reduced,store,height,fontScale}) {
  const {title,titleLines,kicker,sub,children,scroll=true,stretch=false,heightFraction,dismissDrag=true,testID,footer,closeText='完成',ink,primitives,dialog=false}=entry.props;
  const {Action,IconButton,Body,Label,Frost,titleStyle}=primitives;
  const {pos,shade,recede}=entry;
  const activation=entry.activation;
  const guard=useCallback(()=>store.active(entry,activation),[store,entry,activation]);
  const requestClose=useCallback(()=>store.request(entry,activation),[store,entry,activation]);
  const [measured,setMeasured]=useState(0);
  const measuredOnce=measured>0;
  const [glassVisible,setGlassVisible]=useState(reduced);
  const [glass]=useState(()=>new Animated.Value(Number(reduced)));
  const phase=useRef(reduced?'rest':'queued');
  const scrollY=useRef(0);
  const motion=useRef(null), drag=useRef(null), pending=useRef(null);
  const invalidateRelease=()=>{if (pending.current!==null) cancelAnimationFrame(pending.current);pending.current=null;};
  const moving=()=>{setGlassVisible(false);glass.stopAnimation();glass.setValue(0);};
  const settled=()=>{
    phase.current='rest';
    if (!store.active(entry)) return;
    setGlassVisible(true);
    if (reduced) glass.setValue(1); else run(glass,1,GO_SHEET.glass,line).start();
  };

  useLayoutEffect(()=>{
    if (!open && (!measuredOnce || reduced)) {store.reap(entry);return;}
    if (reduced) {pos.setValue(1);shade.setValue(1);recede?.setValue(1);settled();return;}
    if (!measuredOnce) return;
    phase.current=open?'enter':'exit';
    invalidateRelease(); drag.current=null;
    moving();
    const to=Number(open), duration=open?GO_SHEET.enter:GO_SHEET.exit;
    let valid=true;
    const anim=Animated.parallel([
      run(pos,to,duration,open?sheetRise:sheetDescend),
      run(shade,to,duration,open?barrierEase:reverse(barrierEase)),
      ...(recede?[run(recede,to,duration,open?sheetRise:reverse(sheetRise))]:[]),
    ]);
    motion.current=anim;
    anim.start(result=>{
      if (!valid || !result?.finished) return;
      motion.current=null;
      if (open) settled(); else store.reap(entry);
    });
    return ()=>{valid=false;invalidateRelease();drag.current=null;anim.stop();motion.current?.stop();motion.current=null;glass.stopAnimation();};
  },[open,reduced,measuredOnce]);

  // A covered route releases immediately; its old responder must not keep
  // dragging or leave it offset when revealed by a later dismissal.
  useLayoutEffect(()=>{
    if (!active && open && (phase.current==='drag'||phase.current==='return')) {
      invalidateRelease(); drag.current=null; motion.current?.stop(); motion.current=null;
      pos.setValue(1); shade.setValue(1); recede?.setValue(1); phase.current='rest';
    }
    if (active && open && phase.current==='rest') settled();
  },[active,open]);

  function returnDrag(velocity) {
    if (!guard()) return;
    if (reduced) {pos.setValue(1);shade.setValue(1);recede?.setValue(1);settled();return;}
    phase.current='return';
    const spring = value => Animated.spring(value,{toValue:1,stiffness:(2*Math.PI/(GO_SHEET.settle/1000))**2,
      damping:4*Math.PI/(GO_SHEET.settle/1000),mass:1,velocity,overshootClamping:true,
      restDisplacementThreshold:.001,restSpeedThreshold:.01,useNativeDriver:true,isInteraction:false});
    const anim=Animated.parallel([spring(pos),spring(shade),...(recede?[spring(recede)]:[])]);
    motion.current=anim;
    anim.start(result=>{if (motion.current===anim && result?.finished) {motion.current=null;settled();}});
  }
  function finishDrag(gesture,canDismiss) {
    if (!drag.current || !guard()) return;
    const {fraction,extent}=drag.current;drag.current=null;
    // PanResponder velocity is layout points per millisecond, Flutter's is per second.
    const pixelsPerSecond=(gesture?.vy||0)*1000;
    const closing=canDismiss&&(pixelsPerSecond>GO_SHEET.fling || 1-fraction>GO_SHEET.closeFraction);
    const back=Math.min(-pixelsPerSecond/extent,(1-fraction)*2*Math.PI/(GO_SHEET.settle/1000));
    if (!closing) {returnDrag(back);return;}
    requestClose();
    // When dismissal is accepted, the next commit owns the exit starting
    // at the finger's position. When refused, keep the route and settle back.
    if (guard()) pending.current=requestAnimationFrame(()=>{
      pending.current=null;
      if (phase.current==='drag' && guard()) returnDrag(0);
    });
  }
  // A vertical picker owns its gesture; Back, the header and the backdrop still dismiss it.
  const pan = dialog || stretch || !dismissDrag ? null : PanResponder.create({
    onMoveShouldSetPanResponderCapture:(_,g)=>guard()&&measuredOnce&&phase.current==='rest'&&scrollY.current<=0&&g.dy>8&&g.dy>Math.abs(g.dx)*1.25,
    onPanResponderGrant:()=>{if (guard()) {phase.current='drag';drag.current={extent:measured,fraction:1};moving();}},
    onPanResponderMove:(_,g)=>{
      if (!guard() || !drag.current) return;
      const f=clamp(1-g.dy/drag.current.extent);drag.current.fraction=f;
      pos.setValue(f);shade.setValue(barrierEase(f));recede?.setValue(f);
    },
    onPanResponderRelease:(_,g)=>finishDrag(g,true),
    onPanResponderTerminate:(_,g)=>finishDrag(g,false),
  });
  const fraction=height<GO_SHEET.shortHeight?1:GO_SHEET.maxFraction;
  const fixed=typeof heightFraction==='function'?heightFraction(height,fontScale):heightFraction;
  const maxHeight=height*(stretch?(fixed>0&&fixed<=1?fixed:GO_SHEET.fixedFraction):fraction);
  const distance=measured||height;
  // A reduced-motion drag still follows the finger, but all snap/rise/fall
  // transitions are immediate. Await real onLayout before a normal entrance.
  const y=interpolate(pos,distance,0);
  const subline=!!sub&&<Body style={[styles.sub,{color:ink.muted}]}>{sub}</Body>;
  if(dialog)return <View pointerEvents={active?'box-none':'none'} style={dialogLayout.layer}
    importantForAccessibility={active?'auto':'no-hide-descendants'} accessibilityElementsHidden={!active}>
    <ActionContext.Provider value={guard}>
      <Animated.View testID={testID} pointerEvents={active?'auto':'none'} accessibilityViewIsModal onAccessibilityEscape={requestClose}
        style={[dialogLayout.panel,{backgroundColor:ink.sheet,borderColor:ink.line,opacity:reduced?1:pos}]}
        onLayout={e=>{const h=e.nativeEvent.layout.height;if(h>0)setMeasured(h);}}>
        <Frost variant="sheet" radius={24} strength={.45}/>{children}
      </Animated.View>
    </ActionContext.Provider>
  </View>;
  return <View pointerEvents={active?'box-none':'none'} style={styles.layer}
    importantForAccessibility={active?'auto':'no-hide-descendants'} accessibilityElementsHidden={!active}>
    <ActionContext.Provider value={guard}>
      <Animated.View accessibilityViewIsModal pointerEvents={active?'auto':'none'} onAccessibilityEscape={requestClose}
        testID={testID} style={[styles.panel,{maxHeight,backgroundColor:ink.sheet,transform:[{translateY:y}]},stretch&&{height:maxHeight}]}
        onLayout={e=>{const h=e.nativeEvent.layout.height;if (h>0) setMeasured(h);}}>
        {glassVisible&&<Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFillObject,{opacity:glass}]}><Frost variant="sheet" radius={GO_SHEET.radius} lift={0}/></Animated.View>}
        <View {...pan?.panHandlers} style={[styles.content,stretch&&styles.fixedContent]}>
          {!stretch&&<Pressable accessibilityRole="button" accessibilityLabel="关闭面板" accessibilityHint={closeText}
            onPress={requestClose} testID="sheet-close" style={styles.handleTarget}>
            <View pointerEvents="none" style={[styles.handle,{backgroundColor:withAlpha(ink.muted,'59','#5a6a62')}]}/>
          </Pressable>}
          <View style={[styles.inner,stretch&&styles.fixedContent]}>
            <View style={styles.header}><View style={styles.title}>{!!kicker&&<Label>{kicker}</Label>}
              <Text accessibilityRole="header" numberOfLines={titleLines} style={[titleStyle,{color:ink.ink}]}>{title}</Text></View>
              {stretch&&(IconButton&&closeText==='完成'?<IconButton name="close" label="关闭面板" onPress={requestClose} testID="sheet-close"/>
                :<Action kind="plain" compact text={closeText} accessibilityLabel="关闭面板" onPress={requestClose} testID="sheet-close"/>)}
            </View>
            {scroll?<ScrollView keyboardShouldPersistTaps="handled" style={[styles.scroll,stretch&&styles.fill]}
              contentContainerStyle={styles.scrollContent} scrollEventThrottle={16} onScroll={e=>{scrollY.current=e.nativeEvent.contentOffset.y;}}>
              {subline}{children}</ScrollView>:<>{subline}{children}</>}
          </View>
        </View>
        {!!footer&&<View style={[styles.footer,{borderTopColor:ink.line}]}>{footer}</View>}
      </Animated.View>
    </ActionContext.Provider>
  </View>;
}

const styles=StyleSheet.create({
  host:{flex:1},scene:{flex:1},clip:{overflow:'hidden'},
  layer:{...StyleSheet.absoluteFillObject,alignItems:'center',justifyContent:'flex-end'},
  panel:{width:'100%',maxWidth:GO_SHEET.width,borderTopLeftRadius:GO_SHEET.radius,borderTopRightRadius:GO_SHEET.radius,overflow:'hidden',paddingBottom:8},
  content:{flexShrink:1,minHeight:0},fixedContent:{flex:1},inner:{paddingHorizontal:GO_SHEET.gutter,flexShrink:1,minHeight:0},
  handleTarget:{height:48,alignItems:'center',justifyContent:'center'},handle:{width:36,height:4,borderRadius:2,marginTop:-2},
  header:{minHeight:44,flexDirection:'row',alignItems:'center',gap:8,paddingBottom:8},title:{flex:1,minWidth:0},
  scroll:{flexShrink:1},fill:{flexGrow:1},scrollContent:{paddingBottom:16},sub:{marginBottom:16},
  footer:{paddingHorizontal:GO_SHEET.gutter,paddingVertical:8,borderTopWidth:StyleSheet.hairlineWidth},
});
