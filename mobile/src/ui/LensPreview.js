import React from 'react';
import {Image,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {lensPreviewFrames} from '../assets/lens-preview/frames';
import {apertures,baseLens,focals} from './camera';
import {Type,useInk} from './kit';

const DEPTH_LABELS=['极浅景深','浅景深','中等景深','较深景深','大景深'];
const FRAME_RATIO=516/243;

export function lensPreviewSelection(focal,aperture){
  const mm=focals.includes(focal)?focal:baseLens.focal;
  const fNumber=apertures.includes(aperture)?aperture:baseLens.aperture;
  const depth=fNumber<=1.4?0:fNumber<=2.8?1:fNumber<=5.6?2:fNumber<=11?3:4;
  const framing=mm<=24?'宽广取景':mm<=40?'带入环境':mm<=65?'标准取景':mm<=100?'收紧取景':'局部特写';
  return {mm,fNumber,depth,framing,focus:DEPTH_LABELS[depth],source:lensPreviewFrames[mm][depth]};
}

export default function LensPreview({focal,aperture,compact=false}){
  const t=useInk(),{height}=useWindowDimensions();
  const short=compact&&height<=350;
  const {mm,fNumber,depth,framing,focus,source}=lensPreviewSelection(focal,aperture);
  const params=`${mm} mm · f/${fNumber}`;
  const description=`${framing} · ${focus}`;
  const explanation='五档景深近似 · 不代表实际出图';
  const background=t.dark?'#233333':'#e7efed',border=t.dark?'#3e5352':'#cfdfdb';
  const ink=t.dark?'#e6f1ee':'#213e3a',quiet=t.dark?'#bfd1cd':'#3e5b56';
  const compactHeight=short?50:66;
  return <View testID="lens-preview" accessible accessibilityRole="image"
    accessibilityLabel={`取景与景深示意，原创静物。${mm} 毫米，光圈 f/${fNumber}。${framing}，${focus}，第 ${depth+1} 档（共五档）。焦点在花和花瓶。不代表实际出图。`}
    style={[s.card,compact&&s.compact,short&&s.short,{backgroundColor:background,borderColor:border}]}>
    <View style={[s.picture,compact?s.compactPicture:s.fullPicture,compact&&{height:compactHeight}]}>
      <Image testID="lens-preview-photo" source={source} accessible={false} importantForAccessibility="no"
        fadeDuration={0} resizeMode="contain" style={s.photo}/>
    </View>
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[s.copy,compact&&s.compactCopy]}>
      <View style={[s.titleRow,compact&&s.compactRow]}>
        <Text maxFontSizeMultiplier={short?1.25:0} style={[Type.caption,s.title,{color:ink}]}>取景与景深示意</Text>
        <Text maxFontSizeMultiplier={short?1.25:0} style={[Type.caption,s.params,{color:ink}]}>{params}</Text>
      </View>
      <Text maxFontSizeMultiplier={short?1.25:0} style={[Type.micro,{color:quiet}]}>
        {short?'近似示意 · 非实际出图':description}
      </Text>
      {!short&&<Text style={[Type.micro,{color:quiet}]}>{explanation}</Text>}
    </View>
  </View>;
}

export {LensPreview};

const s=StyleSheet.create({
  card:{borderRadius:16,borderWidth:1,padding:5,overflow:'hidden'},
  compact:{flexDirection:'row',alignItems:'center',gap:9},
  short:{paddingVertical:4},
  picture:{overflow:'hidden',borderRadius:11},
  fullPicture:{width:'100%',aspectRatio:FRAME_RATIO,maxHeight:192},
  compactPicture:{aspectRatio:FRAME_RATIO,flexShrink:0},
  photo:{width:'100%',height:'100%'},
  copy:{paddingHorizontal:6,paddingTop:5,paddingBottom:2},
  compactCopy:{flex:1,minWidth:0,paddingTop:0,paddingBottom:0,paddingHorizontal:0},
  titleRow:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:8},
  compactRow:{justifyContent:'flex-start'},
  title:{fontWeight:'700'},
  params:{fontVariant:['tabular-nums'],fontWeight:'600'},
});
