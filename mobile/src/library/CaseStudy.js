import React,{memo,useEffect,useState} from 'react';
import {ActivityIndicator,Image,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Icon,IconButton,Label,useInk} from '../ui/kit';
import {HubTarget} from '../ui/GoHub';
import {ZoomPhoto} from '../ui/ZoomPhoto';
import {cachedCaseThumb,callResource,forgetThumb,thumbFor} from './native';

// Only real media fields qualify. Built-in editorial illustrations are not examples.
export function casePhotos(item){
  const photos=[],seen=new Set();
  function add(entry,variant){
    const row=typeof entry==='string'?{image:entry}:entry;
    if(!row)return;
    const preview=row.thumb||row.image||row.full,full=row.full||row.image||row.thumb;
    if(!preview||seen.has(full))return;
    seen.add(full);photos.push({preview,full,variant,label:row.angle||row.label||`图片 ${photos.length+1}`});
  }
  if(item?.variants?.length)item.variants.forEach(add);
  else add(item);
  if(Array.isArray(item?.images))item.images.forEach(entry=>add(entry));
  return photos;
}

export function caseDetailFraction(height,fontScale){return height<480||fontScale>=1.3?1:.9;}

export const Thumb=memo(function Thumb({source='',path,size=58,large=false,cover=false,fallback,cacheOnly=false,onReady}){
  const t=useInk(),[uri,setUri]=useState(''),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{setAttempt(0)},[path,source]);
  useEffect(()=>{
    let live=true;setUri('');setFailed(false);onReady?.(false);
    if(path)(cacheOnly?cachedCaseThumb(path):thumbFor(source,path)).then(v=>live&&setUri(v)).catch(()=>live&&setFailed(true));
    return()=>{live=false};
  },[source,path,attempt,cacheOnly,onReady]);
  if(cover&&failed&&fallback)return fallback;
  return <View style={[s.thumb,{width:large||cover?'100%':size,height:size,backgroundColor:t.panel}]}>
    {uri?<Image source={{uri}} resizeMode={large?'contain':'cover'} fadeDuration={0} accessible={false}
      onLoad={onReady?()=>onReady(true):undefined} onError={()=>{onReady?.(false);forgetThumb(source,path);if(!attempt)setAttempt(1);else{setUri('');setFailed(true)}}} style={StyleSheet.absoluteFillObject}/>:<>
      {!failed&&path&&large&&!t.reduced?<ActivityIndicator size="small" color={t.accent}/>:<Icon name={path?'image':'text'} size={large?25:18} color={t.muted}/>}
      {large&&failed&&<Label>预览不可用</Label>}
    </>}
  </View>;
});

export function CasePhotos({photos,source='',cacheOnly=false,onPreview,selected,testID='case-photos'}){
  const t=useInk(),{width,height,fontScale}=useWindowDimensions();
  if(!photos.length)return null;
  const singleColumn=photos.length===1||width<335||fontScale>=1.5;
  const imageHeight=Math.max(118,Math.min(singleColumn?260:176,height*(singleColumn ? .32 : .25)));
  return <View testID={testID} style={s.photos}>
    {photos.map((photo,i)=><HubTarget key={photo.full} testID={`${testID}-${i}`} accessibilityRole="button" accessibilityLabel={`查看大图：${photo.label}`} accessibilityState={selected===undefined?undefined:{selected:selected===photo.variant}} onPress={()=>onPreview(photo)} style={singleColumn?s.wide:s.tile} face={[s.tileFace,{borderColor:selected!==undefined&&selected===photo.variant?t.accent:t.line}]} radius={14}>
      <Thumb source={source} path={photo.preview} large size={imageHeight} cacheOnly={cacheOnly}/>
      {photos.length>1&&<Text style={[s.caption,{color:t.muted}]}>{photo.label}</Text>}
    </HubTarget>)}
  </View>;
}

// Use the resource bridge rather than bypassing public image validation and cache policy.
// Preview must not call addReference: only the explicit draft action imports media.
export function CasePhotoViewer({photo,title,source='',cacheOnly=false,onClose,testID='case-viewer'}){
  const t=useInk(),[uri,setUri]=useState(''),[failed,setFailed]=useState(false);
  useEffect(()=>{
    let live=true;setUri('');setFailed(false);
    async function resolve(){
      try{
        const reply=await callResource('previewLarge',source,photo.full);
        if(typeof reply?.uri==='string'&&(reply.noStore?reply.uri.startsWith('data:image/jpeg;base64,'):reply.uri.startsWith('file://')))return reply.uri;
      }catch{}
      return cacheOnly?cachedCaseThumb(photo.preview):thumbFor(source,photo.preview);
    }
    resolve().then(value=>{if(live)setUri(value);}).catch(()=>{if(live)setFailed(true);});
    return()=>{live=false;};
  },[photo.full,photo.preview,source,cacheOnly]);
  return <View testID={testID} accessibilityViewIsModal onAccessibilityEscape={onClose} style={[s.viewer,{backgroundColor:t.bg}]}>
    <View style={s.viewerBar}>
      <Text accessibilityRole="header" numberOfLines={2} style={[s.viewerTitle,{color:t.ink}]}>{title||photo.label}</Text>
      <IconButton name="close" label="关闭大图，返回详情" testID={`${testID}-close`} onPress={onClose}/>
    </View>
    {uri?<ZoomPhoto key={uri} uri={uri} accessibilityLabel={`${title||'案例'} · ${photo.label}`} style={s.viewerPhoto}/>:
      <View style={s.viewerPending}>{!failed&&!t.reduced&&<ActivityIndicator color={t.accent}/>}<Text accessibilityLiveRegion="polite" style={{color:t.muted}}>{failed?'当前无法读取这张图片':'正在读取大图…'}</Text></View>}
  </View>;
}

const s=StyleSheet.create({
  thumb:{borderRadius:12,overflow:'hidden',alignItems:'center',justifyContent:'center'},
  photos:{flexDirection:'row',flexWrap:'wrap',gap:8},wide:{width:'100%'},tile:{width:'48%',flexGrow:1,minWidth:0},
  tileFace:{overflow:'hidden',borderWidth:StyleSheet.hairlineWidth},caption:{fontSize:12,paddingHorizontal:8,paddingVertical:4},
  viewer:{...StyleSheet.absoluteFillObject,zIndex:2,paddingHorizontal:12,paddingBottom:8},viewerBar:{minHeight:52,flexDirection:'row',alignItems:'center',gap:8},
  viewerTitle:{flex:1,minWidth:0,fontSize:17,fontWeight:'600',paddingLeft:8},viewerPhoto:{flex:1,minHeight:0},viewerPending:{flex:1,justifyContent:'center',alignItems:'center',gap:8},
});
