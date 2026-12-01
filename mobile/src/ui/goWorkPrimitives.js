import React from 'react';
import {Animated,Pressable,StyleSheet,View} from 'react-native';
import {Frost,Icon,Reveal,useInk,usePressMotion} from './kit';
import {selectionClick} from './goHaptics';

// Scoped to the two workspace pages. The hit target stays still while its face moves.
export function GoTap({children,onPress,disabled=false,style,faceStyle,radius=14,tier,primary=false,...props}) {
  const t=useInk(),motion=usePressMotion(disabled,.97,false,false,true),Face=t.reduced?View:Animated.View;
  return <Pressable {...props} accessibilityRole="button" accessibilityState={{disabled:!!disabled}}
    onPress={disabled||!onPress?undefined:e=>{motion.confirm();selectionClick();return onPress(e);}}
    unstable_pressDelay={tier==='panel'||!tier&&!primary&&radius<28?90:0} onLayout={motion.layout}
    disabled={disabled} onPressIn={motion.pressIn} onPressOut={motion.pressOut} style={style}>
    {({pressed})=><Face pointerEvents="none" style={[s.fill,{borderRadius:radius},faceStyle,
      primary&&disabled&&{backgroundColor:t.on},
      t.reduced&&pressed&&!disabled&&!primary&&{backgroundColor:t.on},
      !t.reduced&&{transform:[{scale:motion.scale}]}]}>
      {(tier||primary&&!disabled)&&<Frost variant={primary?'primary':tier} radius={radius} lift={0}/>}
      {!t.reduced&&<Reveal motion={motion} radius={radius} high={primary}/>}
      {t.reduced&&pressed&&!disabled&&<View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFillObject,{borderRadius:radius,borderWidth:1,borderColor:primary?t.primaryInk+'66':t.accent+'66'}]}/>}
      {children}
    </Face>}
  </Pressable>;
}

export function GoGlyph({icon,dimension=52,iconSize=24,radius=16,color,style}) {
  const t=useInk();
  return <View accessible={false} style={[s.glyph,{width:dimension,height:dimension,borderRadius:radius,backgroundColor:t.on},style]}>
    <Icon name={icon} size={iconSize} color={color||t.accent}/>
  </View>;
}

const s=StyleSheet.create({
  fill:{flexGrow:1,minWidth:0},
  glyph:{alignItems:'center',justifyContent:'center',flexShrink:0},
});
