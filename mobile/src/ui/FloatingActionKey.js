import React from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import AcrylicLayer,{ACRYLIC_COMPACT_CONTACT_OUTSET} from './Acrylic';
import {useGoSheetActionGuard} from './GoSheet';
import {selectionClick} from './goHaptics';
import {Icon,Type,useInk} from './kit';

export const ACTION_KEY_TARGET=48;
const FACE=36;

function ActionKey({testID,label,accessibilityHint,onPress,disabled=false,style,faceStyle,
  icon,text,wrapLabel=false,stackIcon=false,maxFontSizeMultiplier,floating=true,danger=false,dialogRole}) {
  const t=useInk(),active=useGoSheetActionGuard(),round=!text,radius=round?FACE/2:999;
  const color=danger?(t.dark?'#2e1715':'#ffffff'):dialogRole==='primary'?t.primaryInk:dialogRole==='neutral'?t.ink:t.onSoft;
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={accessibilityHint}
    accessibilityState={{disabled}} disabled={disabled} style={[s.target,round&&s.roundTarget,style]}
    onPress={disabled?undefined:e=>{if(!active()||!onPress)return;selectionClick();return onPress(e);}}>
    {({pressed})=><View testID={`${testID}-face`} accessible={false} pointerEvents="none"
      style={[s.face,round?s.round:wrapLabel?s.wrapping:s.generate,stackIcon&&s.stacked,{
        borderRadius:radius,borderColor:danger?(t.dark?'#f3aaa3':'#853632'):t.line,
        backgroundColor:danger?(pressed?(t.dark?'#f3aaa3':'#853632'):t.red):
          dialogRole==='primary'?(pressed?t.pressed:t.accent):dialogRole==='neutral'?(pressed?t.on:t.panel):
          pressed?t.on:t.dark?t.panel:round?t.paper:t.on,
        opacity:disabled ? .55 : 1,
      },faceStyle]}>
      {floating&&<AcrylicLayer variant="compactContactShadow" radius={radius} tone={t.tone} dark={t.dark} shadowDepth={1} style={s.shadow}/>}
      {!!icon&&<Icon name={icon} size={18} color={color}/>}
      {!round&&<Text numberOfLines={wrapLabel?undefined:1} maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[Type.caption,s.label,wrapLabel&&s.wrapLabel,{color}]}>{text}</Text>}
    </View>}
  </Pressable>;
}

export function GenerateActionKey({text,icon='spark',wrapLabel=false,maxFontSizeMultiplier=wrapLabel?undefined:1.35,...props}) {
  return <ActionKey {...props} text={text} label={text} icon={icon} wrapLabel={wrapLabel} maxFontSizeMultiplier={maxFontSizeMultiplier}/>;
}

export function RoundActionKey(props) {
  return <ActionKey {...props}/>;
}

export function DialogActionKey({label,primary=false,destructive=false,...props}) {
  return <ActionKey {...props} label={label} text={label} wrapLabel danger={destructive}
    dialogRole={primary?'primary':'neutral'} style={s.dialogTarget}/>;
}

const OUTSET=ACRYLIC_COMPACT_CONTACT_OUTSET;
const s=StyleSheet.create({
  target:{minWidth:ACTION_KEY_TARGET,minHeight:ACTION_KEY_TARGET,justifyContent:'center',flexShrink:0},
  roundTarget:{width:ACTION_KEY_TARGET,alignItems:'center'},
  dialogTarget:{minWidth:76,maxWidth:'100%',flexShrink:1},
  face:{flexDirection:'row',justifyContent:'center',alignItems:'center',borderWidth:StyleSheet.hairlineWidth},
  round:{width:FACE,height:FACE},
  generate:{height:FACE,gap:6,paddingHorizontal:12},
  wrapping:{minHeight:FACE,gap:6,paddingHorizontal:12,paddingVertical:6},
  stacked:{flexDirection:'column',gap:4,paddingHorizontal:6},
  label:{textAlign:'center',fontSize:13,lineHeight:18,fontWeight:'600'},
  wrapLabel:{flexShrink:1,minWidth:0,maxWidth:'100%'},
  shadow:{position:'absolute',top:-OUTSET,right:-OUTSET,bottom:-OUTSET,left:-OUTSET},
});
