import React, {useCallback, useState} from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {useImeVisibility} from './useImeVisibility';
import GoSegmented from './GoSegmented';
import {Icon, Type, useInk} from './kit';
import {DOCK_BOTTOM_GAP, DOCK_HEADROOM, DOCK_MAX_WIDTH, dockFramePadding, dockMetrics, dockRowWidth} from './tabPhysics';

const tabs = [
  {value:'home',label:'首页',icon:'home',testID:'tab-home'},
  {value:'results',label:'结果',icon:'image',testID:'tab-results'},
  {value:'inspiration',label:'灵感',icon:'spark',testID:'tab-inspiration',doubleTapActionLabel:'返回灵感列表顶部'},
  {value:'settings',label:'设置',icon:'settings',testID:'tab-settings'},
];
const taskHint = '有进行中或待处理的任务';
const taskTabs = tabs.map(item => item.value==='results' ? {...item,accessibilityHint:taskHint} : item);

export default function TabBar({active,onSelect,hasTask,floating=false,getInspirationTop}) {
  const t = useInk(), {width,fontScale} = useWindowDimensions();
  const keyboard = useImeVisibility();
  const [layout,setLayout] = useState(null);
  const getDoubleTapAction=useCallback(value=>value==='inspiration'?getInspirationTop?.():null,[getInspirationTop]);
  const geometry = `${width}/${fontScale}`;
  if (keyboard) return null;
  const rowWidth = dockRowWidth(width);
  const metrics = dockMetrics(rowWidth,fontScale);
  return <View testID="tab-frame" pointerEvents="box-none" style={[s.frame,floating && s.floating]}>
    <View pointerEvents="box-none" style={[s.inset,{paddingHorizontal:dockFramePadding(width),paddingTop:floating ? DOCK_HEADROOM : 2}]}>
      <GoSegmented variant="dock" testID="tab-track" height={metrics.preferredHeight}
        initialRowWidth={layout?.geometry===geometry ? layout.width : rowWidth}
        onRowLayout={measured=>setLayout(prev=>prev?.geometry===geometry&&prev.width===measured ? prev : {geometry,width:measured})}
        segments={hasTask?taskTabs:tabs} selected={active} onChanged={onSelect}
        onReselect={value=>{if(value==='home')onSelect(value);}} getDoubleTapAction={getDoubleTapAction}
        renderSegment={(item,selected) => <View style={[s.item,{gap:metrics.gap}]}>
          <View style={s.glyph}>
            <Icon name={item.icon} color={selected?t.accent:t.muted} size={metrics.glyph}/>
            {!!item.accessibilityHint && <View testID="tab-task-marker" accessible={false} importantForAccessibility="no"
              style={[s.dot,{backgroundColor:t.accent,borderColor:t.paper}]}/>}
          </View>
          <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[Type.tab,s.label,{color:selected?t.ink:t.muted,
            fontSize:metrics.fontSize,lineHeight:metrics.lineHeight,fontWeight:selected?'600':'500'}]}>{item.label}</Text>
        </View>}/>
    </View>
  </View>;
}

const s = StyleSheet.create({
  frame:{width:'100%'},
  floating:{position:'absolute',left:0,right:0,bottom:0,zIndex:3},
  inset:{width:'100%',maxWidth:DOCK_MAX_WIDTH,alignSelf:'center',paddingBottom:DOCK_BOTTOM_GAP},
  item:{alignItems:'center',justifyContent:'center'},
  glyph:{position:'relative'},
  dot:{position:'absolute',right:-4,top:-2,width:7,height:7,borderWidth:StyleSheet.hairlineWidth,borderRadius:3.5},
  label:{textAlign:'center',includeFontPadding:false},
});
