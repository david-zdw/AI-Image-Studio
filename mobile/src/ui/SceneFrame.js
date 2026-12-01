import React,{useLayoutEffect,useRef,useState} from 'react';
import {Animated,Easing,View} from 'react-native';
import {useInk} from './kit';
const arrive=Easing.bezier?.(.05,.7,.1,1)||Easing.out(Easing.cubic);

// These are peer workspaces, not a pushed route. Reuse Go's 8dp reveal and
// 300ms page cadence, without sliding an entire hierarchy sideways on tab taps.
export default function SceneFrame({active,serial,children}) {
  const {reduced}=useInk(), entering=active&&serial&&!reduced, last=useRef(null);
  const [shift]=useState(()=>new Animated.Value(entering?8:0));
  const [opacity]=useState(()=>new Animated.Value(entering ? 0 : 1));
  useLayoutEffect(()=>{
    const previous=last.current;
    last.current={active,serial};
    if(!active||reduced||!serial||(previous?.active&&previous.serial===serial)){
      shift.setValue(0);opacity.setValue(1);return;
    }
    shift.setValue(8);opacity.setValue(0);
    const config={duration:300,easing:arrive,useNativeDriver:true,isInteraction:false};
    const slide=Animated.timing(shift,{...config,toValue:0});
    const fade=Animated.timing(opacity,{...config,toValue:1});
    slide.start();fade.start();
    return()=>{slide.stop();fade.stop();};
  },[active,serial,reduced,shift,opacity]);
  const motion=active&&!reduced?{opacity,transform:[{translateY:shift}]}:undefined;
  return <View style={{flex:1,display:active?'flex':'none'}} pointerEvents={active?'auto':'none'} accessibilityElementsHidden={!active} importantForAccessibility={active?'auto':'no-hide-descendants'}><Animated.View style={[{flex:1},motion]}>{children}</Animated.View></View>;
}
