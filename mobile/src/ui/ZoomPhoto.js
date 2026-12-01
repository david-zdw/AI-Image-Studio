import React,{useRef,useState} from 'react';
import {Image,StyleSheet,Text,View} from 'react-native';
import {Action,Type,useInk} from './kit';
import {frameBox} from './model';

const MIN=1,MAX=4,HOME={scale:1,x:0,y:0};
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
const sizeOf=e=>e.nativeEvent.layout;
const touchesOf=e=>(e.nativeEvent.touches||[]).filter(t=>Number.isFinite(t.pageX)&&Number.isFinite(t.pageY))
  .slice().sort((a,b)=>a.identifier-b.identifier);
const sameTouches=(a,b)=>a.length===b.length&&a.every((t,i)=>t.identifier===b[i].identifier);
const center=(a,b)=>({x:(a.pageX+b.pageX)/2,y:(a.pageY+b.pageY)/2});
const spread=(a,b)=>Math.hypot(a.pageX-b.pageX,a.pageY-b.pageY);

function bounded(scale,x,y,box,layout){
  if(scale<=MIN)return HOME;
  const mx=Math.max(0,(box.w*scale-layout.width)/2),my=Math.max(0,(box.h*scale-layout.height)/2);
  return {scale,x:clamp(x,-mx,mx),y:clamp(y,-my,my)};
}

// Changing the source starts at fit and discards any old native image load events.
export function ZoomPhoto({uri,source,accessibilityLabel='图片预览',style,...props}){
  const imageSource=source??(uri?{uri}:undefined);
  return <Photo key={imageSource?.uri??imageSource??''} source={imageSource} accessibilityLabel={accessibilityLabel} style={style} {...props}/>;
}

function Photo({source,accessibilityLabel,style,width,height,onReady,frameTestID='zoom-photo-frame',buttonTestID='zoom-photo-fit'}){
  const t=useInk(),[layout,setLayout]=useState({width:0,height:0}),[natural,setNatural]=useState(null),[status,setStatus]=useState('loading');
  const [view,renderView]=useState(HOME),current=useRef(HOME),session=useRef(null),lastTap=useRef(0);
  const box=frameBox(layout.width,layout.height,natural?.width||width,natural?.height||height);
  const live=status==='ready'&&box.w>0;
  const write=next=>{current.current=next;renderView(next);};
  const zoomTo=scale=>{session.current=null;lastTap.current=0;write(bounded(clamp(scale,MIN,MAX),0,0,box,layout));};
  const onLayout=e=>{
    const {width:w,height:h}=sizeOf(e);
    if(w!==layout.width||h!==layout.height){setLayout({width:w,height:h});zoomTo(MIN);}
  };
  const begin=e=>{
    const touches=touchesOf(e),first=touches[0];
    if(!first)return;
    // The untransformed overlay itself is the only hit target. The position read
    // here converts root-relative pageX/Y to the overlay's center, not the image's
    // transformed origin. Android delivers touches with stable pointer identifiers.
    const cx=first.pageX-first.locationX+layout.width/2,cy=first.pageY-first.locationY+layout.height/2;
    session.current={touches,cx,cy,start:current.current,changed:touches.length!==1};
  };
  const rebase=(g,touches)=>{g.touches=touches;g.start=current.current;g.changed=true;};
  const adjustTouches=e=>{
    const g=session.current,touches=touchesOf(e);
    if(g&&touches.length&&!sameTouches(touches,g.touches))rebase(g,touches);
  };
  const move=e=>{
    const g=session.current,touches=touchesOf(e);
    if(!g||!touches.length)return;
    if(!sameTouches(touches,g.touches)){rebase(g,touches);return;}
    const start=g.start,a=g.touches[0],x=touches[0].pageX-a.pageX,y=touches[0].pageY-a.pageY;
    if(touches.length>=2){
      g.changed=true;
      const initial=spread(a,g.touches[1]);
      if(initial<2){rebase(g,touches);return;}
      const scale=clamp(start.scale*spread(...touches.slice(0,2))/initial,MIN,MAX),factor=scale/start.scale;
      const from=center(a,g.touches[1]),to=center(touches[0],touches[1]);
      write(bounded(scale,to.x-from.x+start.x+(1-factor)*(from.x-g.cx-start.x),
        to.y-from.y+start.y+(1-factor)*(from.y-g.cy-start.y),box,layout));
    }else{
      if(Math.hypot(x,y)>5)g.changed=true;
      if(start.scale>MIN)write(bounded(start.scale,start.x+x,start.y+y,box,layout));
    }
  };
  const toggle=()=>zoomTo(current.current.scale>MIN?MIN:2);
  const release=()=>{
    const g=session.current;session.current=null;
    if(!g||g.changed){lastTap.current=0;return;}
    const now=Date.now();if(lastTap.current&&now-lastTap.current<320)toggle();else lastTap.current=now;
  };
  const access=e=>{
    const name=e.nativeEvent.actionName,scale=current.current.scale;
    if(name==='zoomIn')zoomTo(scale*1.5);
    else if(name==='zoomOut')zoomTo(scale/1.5);
    else if(name==='reset')zoomTo(MIN);
  };
  return <View style={[s.frame,style]} testID={frameTestID} onLayout={onLayout}>
    <View pointerEvents="none" style={box.w>0?{position:'absolute',left:box.x,top:box.y,width:box.w,height:box.h,transform:[{translateX:view.x},{translateY:view.y}]}:StyleSheet.absoluteFillObject}>
      {/* Separate parent translation from scaling about the RN child center. */}
      <Image source={source} accessible={false} importantForAccessibility="no" fadeDuration={0} resizeMode="contain" style={[s.image,{transform:[{scale:view.scale}]}]}
        onLoad={e=>{const size=e.nativeEvent.source;if(size?.width>0&&size?.height>0)setNatural({width:size.width,height:size.height});setStatus('ready');onReady?.(true);}}
        onError={()=>{zoomTo(MIN);setStatus('error');onReady?.(false);}}/>
    </View>
    {live&&<View testID="zoom-photo-touch" collapsable={false} style={StyleSheet.absoluteFillObject} accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}
      accessibilityHint="双指捏合缩放，放大后可拖动。也可选用缩放操作。" accessibilityValue={{text:`${Math.round(view.scale*100)}%`}}
      accessibilityActions={[{name:'zoomIn',label:'放大图片'},{name:'zoomOut',label:'缩小图片'},{name:'reset',label:'重置到适屏'}]} onAccessibilityAction={access}
      onStartShouldSetResponder={()=>true} onResponderGrant={begin} onResponderStart={adjustTouches} onResponderEnd={adjustTouches}
      onResponderMove={move} onResponderRelease={release} onResponderTerminationRequest={()=>false}
      onResponderTerminate={()=>{session.current=null;lastTap.current=0;}}/>}
    {live&&<View pointerEvents="box-none" style={s.controls}>
      <Action text={view.scale>MIN?`适屏 · ${view.scale.toFixed(1)}×`:'放大 2×'} icon={view.scale>MIN?'reset':'expand'} compact testID={buttonTestID} onPress={toggle}/>
    </View>}
    {(status==='error'||!source)&&<View style={s.error}><Text style={[Type.body,{color:t.muted}]} accessibilityLiveRegion="polite">无法读取图片。</Text></View>}
  </View>;
}

const s=StyleSheet.create({
  frame:{minHeight:54,overflow:'hidden'},image:{width:'100%',height:'100%'},
  error:{...StyleSheet.absoluteFillObject,justifyContent:'center',alignItems:'center',padding:8},
  controls:{position:'absolute',right:8,bottom:4},
});
