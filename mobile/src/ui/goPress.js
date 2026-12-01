import {useEffect,useRef,useState} from 'react';
import {Animated,Easing} from 'react-native';
import {androidGlowRadius,GLOW_CANCEL_MS,GLOW_CONFIRM_MS,GLOW_GROW_MS,GLOW_IN_MS,GLOW_MAX_RADIUS,PRESS_HOLD_MS,PRESS_SCALE} from './tabPhysics';

export const PRESS={minHold:PRESS_HOLD_MS,enter:GLOW_IN_MS,grow:GLOW_GROW_MS,confirm:GLOW_CONFIRM_MS,
  cancel:GLOW_CANCEL_MS,reach:GLOW_MAX_RADIUS,scale:PRESS_SCALE};
// Preserve Reveal's call signature; the contact position translates, but never sizes, the stamp.
export function reachAt(_x,_y,w,h){return androidGlowRadius(w,h);}
// Map a period and damping ratio to RN's physical spring rather than playing a
// fixed keyframe: a second tap can reverse the live spring at its current value.
export function physical(value,toValue,ms,bounce=0){
  const omega=2*Math.PI*1000/ms;
  return Animated.spring(value,{toValue,mass:1,stiffness:omega*omega,damping:2*omega*(1-bounce),overshootClamping:bounce===0,restSpeedThreshold:.002,restDisplacementThreshold:.0002,useNativeDriver:true,isInteraction:false});
}
const time=(v,toValue,duration,easing=Easing.out(Easing.cubic))=>Animated.timing(v,{toValue,duration,easing,useNativeDriver:true,isInteraction:false});
const soon=fn=>Promise.resolve().then(fn);
export function useGoPress({disabled,reduced,fluid,managed=false,amount=PRESS.scale}){
  const scale=useRef(new Animated.Value(1)).current,light=useRef(new Animated.Value(0)).current,growth=useRef(new Animated.Value(0)).current;
  const status=useRef({serial:0,alive:true}),box=useRef(null),[origin,setOrigin]=useState(null),skip=disabled||reduced;
  const clear=s=>{clearTimeout(s.timer);s.timer=null;};
  useEffect(()=>{
    const s=status.current;s.alive=true;
    if(skip){scale.setValue(1);light.setValue(0);growth.setValue(0);setOrigin(null);}
    return()=>{s.alive=false;s.serial++;s.held=false;clear(s);scale.stopAnimation();light.stopAnimation();growth.stopAnimation();};
  },[skip,fluid,scale,light,growth]);
  const pressIn=e=>{
    const s=status.current;if(skip||s.held||!s.alive)return;
    s.serial++;s.held=true;s.confirmed=false;s.released=false;s.began=Date.now();clear(s);
    const {locationX,locationY}=e?.nativeEvent||{};
    const hasPoint=fluid&&Number.isFinite(locationX)&&Number.isFinite(locationY);
    setOrigin(hasPoint?{x:Math.max(0,locationX),y:Math.max(0,locationY)}:null);
    s.shine=hasPoint;
    if(hasPoint){light.setValue(0);growth.setValue(0);time(growth,1,PRESS.grow).start();time(light,1,PRESS.enter,Easing.linear).start();}
    if(amount!==1)physical(scale,amount,150).start();
  };
  const release=(s,cancel)=>{
    if(s.released||!s.alive)return;s.released=true;const id=s.serial;
    const start=()=>{
      if(id!==s.serial||!s.alive)return;
      physical(scale,1,fluid&&!cancel?320:150,fluid&&!cancel?.45:0).start();
      if(s.shine)time(light,0,cancel?PRESS.cancel:PRESS.confirm,Easing.linear).start(done=>{
        if(done?.finished&&s.serial===id&&s.alive){growth.stopAnimation();setOrigin(null);}
      });
    };
    const remaining=cancel?0:Math.max(0,PRESS.minHold-(Date.now()-s.began));
    if(remaining)s.timer=setTimeout(start,remaining);else start();
  };
  const pressOut=()=>{
    const s=status.current;if(skip||!s.held)return;s.held=false;const id=s.serial;
    // RN dispatches onPress after onPressOut (or before if minimum press time
    // delays onPressOut). Only the successful tap may play the long afterglow.
    if(managed)soon(()=>{if(id===s.serial&&!s.held)release(s,!s.confirmed);});else release(s,false);
  };
  const confirm=()=>{status.current.confirmed=true;};
  const cancel=()=>{const s=status.current;if(skip||!s.held)return;s.held=false;release(s,true);};
  const layout=e=>{const b=e?.nativeEvent?.layout;if(b&&b.width>0&&b.height>0)box.current={width:b.width,height:b.height};};
  return {scale:skip?1:scale,light,growth,origin:skip||!fluid?null:origin,pressIn,pressOut,confirm,cancel,layout,box};
}
