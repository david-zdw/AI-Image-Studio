import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Animated, Easing, Image, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Frost, useInk} from './kit';
import {useGoSheetActionGuard} from './GoSheet';
import {selectionClick as tick} from './goHaptics';
import {DRAG_SLOP, GLOW_CANCEL_MS, GLOW_CONFIRM_MS, GLOW_GROW_MS, GLOW_IN_MS, LABEL_SIZE, MIN_TARGET,
  PRESS_HOLD_MS, PRESS_SCALE, STANDARD_MS, TRACK_INSET, androidGlowRadius, dragIntent, goSpring, limitTravel, nearestSegment} from './tabPhysics';

const glowMask = require('./art/go-glow.png');
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_ACTION = 'scrollToTop';
const decoration = {pointerEvents:'none',accessible:false,accessibilityElementsHidden:true,importantForAccessibility:'no-hide-descendants'};
const time = (value,toValue,duration,easing) => Animated.timing(value,{toValue,duration,easing,useNativeDriver:true,isInteraction:false});
const spring = (value,toValue,period,bounce,clamp=false) => Animated.spring(value,{toValue,...goSpring(period,bounce),
  overshootClamping:clamp,restDisplacementThreshold:.002,restSpeedThreshold:.02,useNativeDriver:true,isInteraction:false});
const standard = Easing.bezier?.(.2,0,0,1) || Easing.out(Easing.cubic);
const easeOut = Easing.out(Easing.cubic);
const linear = a => a;
const touches = e => e?.nativeEvent?.touches?.length ?? 1;
const pointer = e => Number.isFinite(e?.nativeEvent?.pageX) || Number.isFinite(e?.nativeEvent?.locationX);

const asEnd = (onSelect, e, confirm) => {if (onSelect(e)) confirm();};

function SegItem({item, selected, preview, disabled, role, itemID, width, height, fontSize, reduced, fluid, suppress, onSelect, onDoubleTapAction, renderSegment}) {
  const ink = useInk();
  const [scale] = useState(() => new Animated.Value(1));
  const [alpha] = useState(() => new Animated.Value(0));
  const [growth] = useState(() => new Animated.Value(.35));
  const [light,setLight] = useState(null);
  const press = useRef(null), timer = useRef(null), fade = useRef(null);

  const finish = confirmed => {
    const current = press.current;
    if (!current || (current.confirmed && !confirmed)) return;
    if (confirmed) current.confirmed = true;
    clearTimeout(timer.current);
    const release = () => {
      if (press.current !== current || current.released) return;
      current.released = true;
      spring(scale,1,fluid ? 320 : 150,fluid ? .45 : 0,!fluid).start();
      if (current.lit) time(alpha,0,current.confirmed ? GLOW_CONFIRM_MS : GLOW_CANCEL_MS,linear).start(({finished}={}) => {
        if (finished && press.current === current) {press.current=null;setLight(null);}
      });
      else press.current = null;
    };
    // Delay a quick release until the feedback has had time to become visible.
    const ms = Math.max(0,PRESS_HOLD_MS - (Date.now()-current.start));
    if (ms) timer.current = setTimeout(release,ms); else release();
  };
  useEffect(() => {
    if (reduced || disabled) {scale.setValue(1);alpha.setValue(0);setLight(null);}
    return () => {clearTimeout(timer.current);clearTimeout(fade.current);press.current=null;scale.stopAnimation();alpha.stopAnimation();growth.stopAnimation();};
  },[reduced,disabled,scale,alpha,growth]);
  useLayoutEffect(() => {if (suppress) finish(false);},[suppress]);

  const begin = e => {
    if (reduced || disabled || suppress || !pointer(e)) return;
    const {locationX:x,locationY:y} = e.nativeEvent;
    const lit = fluid && Number.isFinite(x) && Number.isFinite(y);
    clearTimeout(timer.current);clearTimeout(fade.current);
    press.current = {start:Date.now(),lit};
    alpha.setValue(0); growth.setValue(.35);
    if (lit) {
      const radius = androidGlowRadius(width,height);
      setLight({x,y,radius});
      time(alpha,1,GLOW_IN_MS,linear).start();
      time(growth,1,GLOW_GROW_MS,easeOut).start();
    } else setLight(null);
    spring(scale,PRESS_SCALE,150,0,true).start();
  };
  const out = () => {clearTimeout(fade.current);fade.current=setTimeout(() => finish(false),0);};
  const checked = role === 'radio' ? {checked:selected,selected} : {selected};
  return <Pressable testID={itemID} accessibilityRole={role} accessibilityLabel={item.label} accessibilityHint={item.accessibilityHint}
    accessibilityActions={onDoubleTapAction?[{name:DOUBLE_TAP_ACTION,label:item.doubleTapActionLabel}]:undefined}
    onAccessibilityAction={onDoubleTapAction?e=>{if(e.nativeEvent.actionName===DOUBLE_TAP_ACTION)onDoubleTapAction();}:undefined}
    accessibilityState={{...checked,disabled}} disabled={disabled} unstable_pressDelay={role === 'radio' ? PRESS_HOLD_MS : undefined} onPressIn={begin} onPressOut={out}
    onPress={e => asEnd(onSelect,e,() => finish(true))} style={s.target}>
    <View pointerEvents="none" accessible={false} style={s.content}>
      {!reduced && light && <View {...decoration} style={s.glowClip}>
        <Animated.View style={{position:'absolute',left:light.x-light.radius,top:light.y-light.radius,width:light.radius*2,height:light.radius*2,
          opacity:alpha.interpolate({inputRange:[0,1],outputRange:[0,ink.dark ? .25 : .13]}),transform:[{scale:growth}]}}>
          <Image source={glowMask} fadeDuration={0} resizeMode="stretch" style={[s.mask,{tintColor:ink.dark ? '#ffffff' : ink.accent}]}/>
        </Animated.View>
      </View>}
      <Animated.View style={[s.item,{transform:[{scale:reduced ? 1 : scale}]}]}>
        {renderSegment ? renderSegment(item,preview) : <View style={s.labelRow}>
          {!!item.accent && <View style={[s.swatch,{backgroundColor:item.accent}]}/>}<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.55}
          allowFontScaling={false} style={[s.label,{fontSize,lineHeight:Math.ceil(fontSize*1.2),fontWeight:preview?'600':'500',color:preview?ink.ink:ink.muted}]}>{item.label}</Text></View>}
      </Animated.View>
    </View>
  </Pressable>;
}

/** Controlled, equal-width segmented selector. `onChanged` requests a value;
 * only `selected` commits it. `onReselect` runs on taps, never on a drag. */
export default function GoSegmented({segments,selected,onChanged,onReselect,expand=true,height=36,style,testID,
  fluid,variant='pill',initialRowWidth,onRowLayout,renderSegment,getDoubleTapAction}) {
  const ink = useInk(), {width:windowWidth,fontScale=1} = useWindowDimensions();
  const active = useGoSheetActionGuard();
  const dock = variant === 'dock', enabled = typeof onChanged === 'function';
  const reduced = ink.reduced, lively = (fluid ?? ink.fluid ?? true) && !reduced;
  const count = segments.length;
  const index = Math.max(0,segments.findIndex(item => Object.is(item.value,selected)));
  const fontSize = LABEL_SIZE * fontScale;
  // An inline control has a bounded, equal-width estimate until Yoga lays it out.
  // Text still uses native single-line fit, including CJK and large-font settings.
  const natural = Math.ceil(Math.max(0,...segments.map(({label}) => Array.from(label).reduce((sum,char) => sum+(char.codePointAt(0)>255 ? 1 : .61),0)))*fontSize+28);
  const inlineWidth = count*natural+2*TRACK_INSET;
  const rowHeight = dock ? height : Math.max(height,Math.ceil(fontSize*1.2)+14,MIN_TARGET-2*TRACK_INSET);
  const geometry = `${windowWidth}/${fontScale}/${count}/${Number(expand)}/${inlineWidth}/${initialRowWidth ?? ''}`;
  const [layout,setLayout] = useState(null);
  const width = layout?.geometry === geometry ? layout.width : (initialRowWidth || 0);
  const step = count ? width/count : 0, max = Math.max(0,(count-1)*step), offset = step*index;
  const [preview,setPreview] = useState(null);
  const [,settleRelease] = useState(0);
  const [x] = useState(() => new Animated.Value(offset));
  const drag = useRef(null), native = useRef(null), release = useRef(null), live = useRef(null);
  const input = useRef({axis:null,dx:0,blocked:false});
  const lastRequest = useRef(null), lastTap = useRef(null);
  const old = live.current;
  const snap = !old || old.step !== step || old.reduced !== reduced || old.enabled !== enabled;

  function updatePosition(current) {
    const state = live.current;
    if (!state.active()) {finish(true);return;}
    const position = limitTravel(current.start + current.dx,state.max);
    current.position = position;
    x.setValue(position);
    const next = nearestSegment(position,state.step,state.count);
    if (next !== current.preview) {
      if (state.lively && current.preview != null) {
        for (let n=Math.abs(next-current.preview);n>0;n--) tick();
      }
      current.preview=next;
      setPreview(next);
    }
  }

  function request(i, isDrag, event) {
    const state = live.current;
    const previousTap = lastTap.current;
    lastTap.current=null;
    const physical=pointer(event);
    if (!state?.enabled || !state.active() || !state.segments[i] || (!isDrag && (drag.current || (physical && (input.current.blocked || input.current.axis))))) return false;
    const {value} = state.segments[i];
    if (state.index === i) {
      if (!isDrag) {
        state.onReselect?.(value);
        const action=physical&&state.getDoubleTapAction?.(value);
        if (action) {
          const now=Date.now(), elapsed=now-previousTap?.time;
          // No delayed single-tap behavior; two completed taps must target the same live list.
          if (previousTap?.action===action && elapsed>=0 && elapsed<=DOUBLE_TAP_MS) action();
          else lastTap.current={action,time:now};
        }
      }
      return !isDrag;
    }
    if (dock) {
      const now = Date.now(), previous = lastRequest.current;
      if (previous?.index === i && now-previous.time < 220) return false;
      lastRequest.current={index:i,time:now};
    }
    if (!(state.lively && isDrag)) tick();
    state.onChanged(value);
    return true;
  }

  function finish(cancelled) {
    const current = drag.current, state = live.current;
    if (!current || !state) return;
    // Cancellation must not wait for a presentation sample that may never arrive.
    if (!cancelled && !current.ready) {current.end=true;return;}
    drag.current = null;
    release.current = current.ready ? current.position : NaN;
    setPreview(null);
    settleRelease(n => n+1);
    if (!cancelled) request(nearestSegment(current.position,state.step,state.count),true);
  }

  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponderCapture(e) {
      if (touches(e)>1) {lastTap.current=null;input.current.blocked=true;finish(true);}
      else if (!drag.current) {input.current={axis:null,dx:0,blocked:false};lastRequest.current=null;}
      return false;
    },
    onMoveShouldSetPanResponderCapture(e,g) {
      const state = live.current, track = input.current;
      if (touches(e)>1 || g.numberActiveTouches>1) {lastTap.current=null;track.blocked=true;return false;}
      if (!state?.enabled || !state.active() || state.count<2 || !state.step || drag.current || track.blocked) return false;
      track.axis ||= dragIntent(g.dx,g.dy);
      if (!track.axis && Math.hypot(g.dx,g.dy) >= DRAG_SLOP*2) track.axis='vertical';
      if (track.axis) lastTap.current=null;
      if (track.axis !== 'horizontal') return false;
      track.dx=g.dx;
      return true;
    },
    onPanResponderGrant() {
      const state = live.current, track = input.current;
      if (!state?.enabled || !state.active() || track.axis !== 'horizontal' || track.blocked) return;
      track.blocked=true;
      const interrupted = native.current != null;
      native.current = null;
      release.current = null;
      const current = {ready:false,dx:track.dx,preview:null,end:false};
      drag.current = current;
      // PanResponder zeroes dx at grant. Retain the first move; buffer later
      // moves while RN reads the presentation coordinate of an interrupted snap.
      const start = raw => {
        if (drag.current !== current) return;
        current.start=limitTravel(Number.isFinite(raw) ? raw : state.offset,state.max);
        current.preview=nearestSegment(current.start,state.step,state.count);
        current.ready=true;
        setPreview(current.preview);
        updatePosition(current);
        if (current.end) finish(false);
      };
      if (interrupted) x.stopAnimation(start);else start(state.offset);
    },
    onPanResponderMove(e,g) {
      const current = drag.current;
      if (touches(e)>1 || g.numberActiveTouches>1) {finish(true);return;}
      if (!current || current.end) return;
      current.dx=input.current.dx+g.dx;
      if (current.ready) updatePosition(current);
    },
    onPanResponderStart(e,g) {if (touches(e)>1 || g.numberActiveTouches>1) finish(true);},
    onPanResponderRelease() {finish(false);},
    onPanResponderTerminate() {lastTap.current=null;finish(true);},
    onPanResponderReject() {lastTap.current=null;input.current.blocked=true;},
    onPanResponderTerminationRequest:() => true,
  }));

  useLayoutEffect(() => {
    const prev = live.current;
    live.current = {segments,selected,count,index,step,max,offset,lively,reduced,enabled,active,onChanged,onReselect,getDoubleTapAction};
    if (!Object.is(prev?.selected,selected) || snap || prev?.active!==active || prev?.getDoubleTapAction!==getDoubleTapAction) lastTap.current=null;
    if (!Object.is(prev?.selected,selected)) lastRequest.current=null;
    if (!prev || snap) {
      if (drag.current) input.current.blocked=true;
      drag.current=null;native.current=null;release.current=null;
      x.setValue(offset);
      if (preview != null) setPreview(null);
      return;
    }
    if (prev.active !== active && drag.current) finish(true);
    if (prev.offset === offset && Object.is(prev.selected, selected) && release.current == null) return;
    const current = drag.current;
    const from = current ? (current.ready ? current.position : NaN) : release.current;
    const sample = native.current != null || Number.isNaN(from);
    drag.current=null;
    release.current=null;
    if (current) setPreview(null);
    const run = {};
    native.current=run;
    const settle = raw => {
      if (native.current !== run) return;
      const start = limitTravel(Number.isFinite(raw) ? raw : prev.offset,max);
      const immediate = reduced || Math.abs(start-offset)<.5;
      x.setValue(immediate ? offset : start);
      if (immediate) {native.current=null;return;}
      const a = lively ? spring(x,offset,320,.15,offset===0 || offset===max) : time(x,offset,STANDARD_MS,standard);
      a.start(() => {if (native.current === run) native.current=null;});
    };
    if (sample && !reduced) x.stopAnimation(settle); else settle(from);
  });
  useLayoutEffect(() => () => {live.current=null;drag.current=null;native.current=null;x.stopAnimation();},[x]);

  if (!count) return null;
  const id = suffix => testID ? `${testID}-${suffix}` : undefined;
  const radius = rowHeight/2+TRACK_INSET;
  const trackColor = ink.dark ? '#ffffff12' : `${ink.ink}0f`;
  const thumbColor = ink.dark ? '#ffffff33' : '#ffffff';
  // RN shadow props reproduce the light rest shadow on iOS. The hairline below
  // supplies the same subtle lower edge on Android without elevation/Z stacking.
  const shadow = !ink.dark && s.lightShadow;
  const visual = preview ?? index;
  const translate = snap || (reduced && preview == null) ? offset : x;
  return <View accessibilityRole={dock?'tablist':'radiogroup'} testID={testID} style={[s.track,{borderRadius:radius,opacity:enabled?1:.5,
    backgroundColor:dock?'transparent':trackColor}, expand ? s.full : {alignSelf:'flex-start',width:inlineWidth,maxWidth:'100%'},style]}>
    {dock && <Frost variant="dock" radius={radius} lift={0}/>}
    {dock && <View {...decoration} style={[s.trackTint,{borderRadius:radius,backgroundColor:trackColor,borderColor:ink.acrylicEdge}]}/>}
    <View testID={id('row')} {...pan.panHandlers} style={[s.row,{height:rowHeight}]} onLayout={({nativeEvent:{layout:{width:w}}}) => {
      if (w>0) {
        onRowLayout?.(w);
        setLayout(prev => prev?.geometry===geometry && prev.width===w ? prev : {geometry,width:w});
      }
    }}>
      <Animated.View testID={dock?'tab-thumb':id('thumb')} {...decoration} style={[s.thumb,{width:step || `${100/count}%`,start:step ? 0 : `${index*100/count}%`,
        borderRadius:rowHeight/2,transform:[{translateX:translate}],backgroundColor:thumbColor,borderColor:ink.dark?'#ffffff29':`${ink.ink}0a`,
        borderBottomColor:ink.dark?'#ffffff29':'#00000019'},shadow]}>
        <View style={[s.rim,{borderColor:ink.dark ? '#ffffff21' : '#ffffff',borderRadius:rowHeight/2}]}/>
      </Animated.View>
      {segments.map((item,i) => <SegItem key={item.testID ?? `${i}:${item.value}`} item={item} selected={i===index} preview={i===visual} disabled={!enabled}
        role={dock?'tab':'radio'} itemID={item.testID ?? id(item.value)} width={step} height={rowHeight} fontSize={fontSize} reduced={reduced} fluid={lively}
        suppress={preview!=null} onSelect={event => active() ? request(i,false,event) : (lastTap.current=null,false)} renderSegment={renderSegment}
        onDoubleTapAction={enabled&&i===index&&getDoubleTapAction&&item.doubleTapActionLabel?()=>{
          const state=live.current;
          lastTap.current=null;
          if (active() && state?.enabled && state.active() && !drag.current && Object.is(state.selected,item.value)) state.getDoubleTapAction?.(item.value)?.();
        }:undefined}/>)}
    </View>
  </View>;
}

const s = StyleSheet.create({
  track:{padding:TRACK_INSET},
  full:{alignSelf:'stretch'},
  trackTint:{...StyleSheet.absoluteFillObject,borderWidth:StyleSheet.hairlineWidth},
  row:{flexDirection:'row',alignItems:'stretch',direction:'ltr'},
  thumb:{position:'absolute',start:0,top:0,bottom:0,borderWidth:StyleSheet.hairlineWidth},
  lightShadow:{shadowColor:'#000000',shadowOpacity:.08,shadowRadius:6,shadowOffset:{width:0,height:1}},
  rim:{...StyleSheet.absoluteFillObject,borderTopWidth:StyleSheet.hairlineWidth},
  target:{flex:1,minWidth:0,justifyContent:'center'},
  content:{flex:1,justifyContent:'center'},
  item:{alignSelf:'stretch',justifyContent:'center',paddingHorizontal:6},
  labelRow:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4},
  swatch:{width:8,height:8,borderRadius:4,flexShrink:0},
  label:{flexShrink:1,includeFontPadding:false,letterSpacing:.1,textAlign:'center'},
  glowClip:{...StyleSheet.absoluteFillObject,borderRadius:999,overflow:'hidden'},
  mask:{width:'100%',height:'100%'},
});
