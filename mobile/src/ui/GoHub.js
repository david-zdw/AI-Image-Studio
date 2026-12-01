import React from 'react';
import {Animated,Pressable,StyleSheet,Text,View} from 'react-native';
import {Frost,Icon,Reveal,Type,useInk,usePressMotion} from './kit';
import {selectionClick} from './goHaptics';
import {useGoSheetActionGuard} from './GoSheet';

export function HubCard({children,style,testID}) {
  return <View testID={testID} style={[s.card,style]}><Frost variant="panel" radius={20} lift={0}/>{children}</View>;
}

export function HubSection({title,sub,children,testID}) {
  const t=useInk();
  return <View style={s.section}>
    <View style={s.sectionHeading}>
      <Text accessibilityRole="header" style={[Type.caption,s.sectionTitle,{color:t.muted}]}>{title}</Text>
      {!!sub&&<Text style={[Type.caption,{color:t.muted}]}>{sub}</Text>}
    </View>
    <HubCard testID={testID}>{children}</HubCard>
  </View>;
}

export function HubTarget({children,style,face,disabled=false,onPress,scale=.97,radius=20,high=false,delay=true,...props}) {
  const t=useInk(),m=usePressMotion(disabled,scale,false,false,true),active=useGoSheetActionGuard(),Face=t.reduced?View:Animated.View;
  return <Pressable {...props} disabled={disabled} onLayout={m.layout} unstable_pressDelay={delay?90:0} onPressIn={m.pressIn} onPressOut={m.pressOut} onPress={onPress?event=>{if(disabled||!active())return;m.confirm();selectionClick();return onPress(event);}:undefined} style={style}>
    <Face pointerEvents="none" style={[face,!t.reduced&&{transform:[{scale:m.scale}]},disabled&&{opacity:.52}]}>
      {children}
      <Reveal motion={m} radius={radius} high={high}/>
    </Face>
  </Pressable>;
}

export function HubRow({title,sub,meta,icon,onPress,testID,selected,expanded,disabled=false,separator=false,chevron=true,compact=false,role='button'}) {
  const t=useInk(),active=!!selected;
  return <View style={separator?{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:t.line,marginHorizontal:16}:null}>
    <HubTarget testID={testID} accessibilityRole={role} accessibilityLabel={compact?`${title}，${meta}`:undefined} accessibilityState={{...(role==='checkbox'?{checked:active}:selected!==undefined?{selected:active}:{}),...(expanded!==undefined?{expanded}:{}),disabled}} disabled={disabled} onPress={onPress} style={separator&&s.seam} face={compact?[s.row,s.compactRow]:s.row}>
      {icon&&<Icon name={icon} size={20} color={active?t.accent:t.muted}/>}
      <View style={compact?s.compactTitle:s.grow}>
        <Text numberOfLines={compact?1:undefined} style={[Type.value,s.rowTitle,{color:t.ink}]}>{title}</Text>
        {!!sub&&<Text style={[Type.caption,{color:t.muted}]}>{sub}</Text>}
      </View>
      {!!meta&&<Text testID={compact?`${testID}-meta`:undefined} numberOfLines={compact?1:undefined} ellipsizeMode="tail" style={[Type.caption,compact?s.compactMeta:s.meta,{color:t.muted}]}>{meta}</Text>}
      {active?<Icon name="check" size={20} color={t.accent}/>:chevron?<View style={expanded&&s.flip}><Icon name={expanded===undefined?'right':'down'} size={20} color={t.hint}/></View>:null}
    </HubTarget>
  </View>;
}

export function HubOverview({title,subtitle,icon,footer,footerIcon,ready,disabled,heading=true,onPress,onFooter,testID,footerID}) {
  const t=useInk();
  const head=<>
    <View style={[s.glyph,{backgroundColor:t.panel}]}><Icon name={icon} size={26} color={t.accent}/></View>
    <View style={s.grow}>
      <Text accessibilityRole={heading?'header':undefined} style={[Type.value,s.overviewTitle,{color:t.ink}]}>{title}</Text>
      {!!subtitle&&<Text style={[Type.caption,s.overviewSub,{color:t.muted}]}>{subtitle}</Text>}
    </View>
    {!!onPress&&<Icon name="right" size={20} color={t.hint}/>}
  </>;
  const tail=!!footer&&<>
    <View style={s.footerMark}>{footerIcon?<Icon name={footerIcon} size={18} color={t.muted}/>:<View style={[s.dot,{backgroundColor:ready?t.accent:t.hint}]}/>}</View>
    <Text style={[Type.caption,s.grow,{color:t.muted}]}>{footer}</Text>
    {!!onFooter&&<Icon name="right" size={20} color={t.hint}/>}
  </>;
  return <HubCard testID={testID}>
    {onPress?<HubTarget disabled={disabled} accessibilityRole="button" accessibilityState={{disabled:!!disabled}} onPress={onPress} face={s.overview}>{head}</HubTarget>:<View style={s.overview}>{head}</View>}
    {!!footer&&<>
      <View pointerEvents="none" style={[s.rule,{backgroundColor:t.line}]}/>
      {onFooter?<HubTarget testID={footerID} disabled={disabled} accessibilityRole="button" accessibilityState={{disabled:!!disabled}} onPress={onFooter} face={s.footer}>{tail}</HubTarget>:<View style={s.footer}>{tail}</View>}
    </>}
  </HubCard>;
}

const s=StyleSheet.create({
  card:{borderRadius:20},section:{gap:8},sectionHeading:{paddingHorizontal:16,gap:4},sectionTitle:{fontWeight:'600'},
  compactRow:{gap:8},compactTitle:{flexShrink:0},compactMeta:{flex:1,minWidth:0,textAlign:'right'},
  grow:{flex:1,minWidth:0},meta:{maxWidth:'34%',textAlign:'right'},seam:{marginHorizontal:-16},row:{minHeight:52,flexDirection:'row',alignItems:'center',paddingVertical:8,paddingHorizontal:16,gap:12},rowTitle:{fontSize:15,fontWeight:'400'},flip:{transform:[{rotate:'180deg'}]},
  overview:{padding:16,gap:14,flexDirection:'row',alignItems:'center'},overviewTitle:{fontSize:17,lineHeight:23,fontWeight:'600'},overviewSub:{fontSize:14,lineHeight:20,marginTop:2},
  glyph:{width:52,height:52,borderRadius:17,alignItems:'center',justifyContent:'center'},rule:{height:StyleSheet.hairlineWidth,marginHorizontal:16},
  footer:{minHeight:44,flexDirection:'row',alignItems:'center',paddingVertical:8,paddingHorizontal:16,gap:14},footerMark:{width:52,alignItems:'center',justifyContent:'center'},dot:{width:8,height:8,borderRadius:4},
});
