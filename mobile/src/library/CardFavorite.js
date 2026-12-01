import React,{useLayoutEffect,useRef,useState} from 'react';
import {Animated,Easing,Image,Pressable,StyleSheet,View} from 'react-native';
import {useInk} from '../ui/kit';
import {useGoSheetActionGuard} from '../ui/GoSheet';
import {selectionClick} from '../ui/goHaptics';

// Lucide Heart v0.468.0, ISC (see bundled notices/lucide-heart.txt).
// Density-specific masks are rendered from the same 24×24 heart.svg path.
const heartOutline=require('./heart-outline.png'),heartFill=require('./heart-fill.png'),heartEdge=require('./heart-edge.png');
const photoInk='#FFF8F2',photoHeart='#F7A3B5',photoEdge='#2B2023';
const decoration={pointerEvents:'none',accessible:false,importantForAccessibility:'no-hide-descendants',accessibilityElementsHidden:true};
const directions=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);

export function Heart({filled=false,onPhoto=false,size=22}){
  const t=useInk();
  const color=onPhoto?(filled?photoHeart:photoInk):(filled?t.heart:t.ink);
  return <View {...decoration} style={{width:size,height:size}}>
    {/* One contrast contour of the same path; no badge or offset duplicates. */}
    {onPhoto&&<Image source={heartEdge} accessible={false} resizeMode="contain" fadeDuration={0} style={[StyleSheet.absoluteFillObject,{width:size,height:size,tintColor:photoEdge}]}/>}
    <Image source={filled?heartFill:heartOutline} accessible={false} resizeMode="contain" fadeDuration={0} style={{width:size,height:size,tintColor:color}}/>
  </View>;
}

export function CardFavorite({item,saved,shown,disabled,enabled,onFavorite}){
  const t=useInk(),motion=t.fluid&&!t.reduced,allowed=useGoSheetActionGuard();
  const [pulse,setPulse]=useState(null);
  const [scale]=useState(()=>new Animated.Value(1)),[spray]=useState(()=>new Animated.Value(0));
  const life=useRef(null),pending=useRef(null),playing=useRef(null);

  // Motion eligibility belongs to the originating, still-visible card instance.
  // Turning motion off or leaving the surface invalidates even an in-flight save.
  useLayoutEffect(()=>{
    const token=enabled&&motion?{}:null;
    life.current=token;
    return()=>{life.current=null;};
  },[enabled,motion]);
  useLayoutEffect(()=>{
    if(!pulse)return;
    if(!enabled||!motion||!saved||pulse!==playing.current||pulse.life!==life.current){
      // A save and its React-rendered checked state may arrive in separate commits.
      // Only discard an unchecked pulse once its animation was actually started.
      if(enabled&&motion&&!saved&&pulse===playing.current&&pulse.life===life.current&&!pulse.started)return;
      if(playing.current===pulse){playing.current=null;setPulse(null);}
      return;
    }
    pulse.started=true;
    const spring=toValue=>Animated.spring(scale,{toValue,stiffness:300,damping:10,mass:1,overshootClamping:toValue===1.3,useNativeDriver:true,isInteraction:false});
    scale.setValue(1);spray.setValue(0);
    const burst=Animated.timing(spray,{toValue:1,duration:360,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});
    const beat=Animated.sequence([spring(1.3),spring(1)]);
    const animation=Animated.parallel([beat,burst]);
    let live=true;
    animation.start(()=>{
      // An interrupted native animation must clear the card-local burst too.
      // Cleanup first resets `live`, so a stale callback cannot affect a new beat.
      if(live&&playing.current===pulse){playing.current=null;setPulse(null);}
    });
    return()=>{live=false;animation.stop();scale.setValue(1);spray.setValue(0);};
  },[enabled,motion,pulse,saved,scale,spray]);

  async function press(event){
    event?.stopPropagation?.();
    if(disabled||!enabled||pending.current||!allowed())return;
    const request={},origin=life.current;
    pending.current=request;
    selectionClick();
    try{
      const result=await onFavorite(item);
      if(result==='added'&&origin&&life.current===origin&&allowed()&&!playing.current){
        const next={life:origin,started:false};
        playing.current=next;
        setPulse(next);
      }
    }finally{if(pending.current===request)pending.current=null;}
  }

  return <Pressable testID={'favorite-'+item.id} accessibilityRole="togglebutton" accessibilityLabel={(saved?'取消收藏：':'收藏：')+item.title} accessibilityState={{checked:saved,disabled:!!disabled}} disabled={disabled} onPress={press} style={s.target}>
    <Animated.View {...decoration} style={[s.glyph,{transform:[{scale:motion?scale:1}]}]}>
      <Heart filled={saved} onPhoto={shown}/>
    </Animated.View>
    {pulse&&saved&&enabled&&motion&&<View {...decoration} testID={'favorite-burst-'+item.id} style={StyleSheet.absoluteFillObject}>
      {directions.map(([x,y],i)=><Animated.View key={i} style={[s.dot,{backgroundColor:shown?photoHeart:t.heart,opacity:spray.interpolate({inputRange:[0,.2,1],outputRange:[0,.84,0]}),transform:[
        {translateX:spray.interpolate({inputRange:[0,1],outputRange:[x*11,x*19]})},
        {translateY:spray.interpolate({inputRange:[0,1],outputRange:[y*11,y*19]})},
      ]}]}/>)}
    </View>}
  </Pressable>;
}

const s=StyleSheet.create({
  target:{position:'absolute',top:0,right:0,width:48,height:48,alignItems:'center',justifyContent:'center'},
  glyph:{width:22,height:22},
  dot:{position:'absolute',left:22.75,top:22.75,width:2.5,height:2.5,borderRadius:1.25},
});
