import React,{useEffect,useRef,useState} from 'react';
import {Image,Keyboard,KeyboardAvoidingView,Modal,Platform,Pressable,ScrollView,StyleSheet,Text,useWindowDimensions,View} from 'react-native';
import {AppDialog,useAppDialog} from './AppDialog';
import {GoSheetHost} from './GoSheet';
import * as api from '../bridge/studio';
import {getProvider} from '../core/providers';
import {Action,Field,Frost,IconButton,Label,Note,Type,useInk} from './kit';
import {dateLabel,frameBox,mediaSource,pointAt,summarizeError,timeLabel} from './model';
import {ZoomPhoto} from './ZoomPhoto';

const sample=require('../../assets/ridge.jpg'),clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

function AnnotationImage({source,blocked,points,index,onPoint,onSelect,width,height,onReady}){
  const t=useInk(),[layout,setLayout]=useState({width:0,height:0}),[natural,setNatural]=useState(null),[loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false);
  const box=frameBox(layout.width,layout.height,width||natural?.width,height||natural?.height);
  const tap=e=>{
    if(blocked||!loaded)return;
    // The canvas is a separate sibling of the image and pin controls. Its event origin is the contained image, never the outer letterbox.
    const {locationX,locationY}=e.nativeEvent,p=pointAt(locationX,locationY,{x:0,y:0,w:box.w,h:box.h});
    if(p)onPoint(p);
  };
  return <View testID="viewer-image-frame" style={[v.frame,{backgroundColor:t.bg}]} onLayout={e=>{const l=e.nativeEvent.layout;setLayout(old=>l.width===old.width&&l.height===old.height?old:{width:l.width,height:l.height});}}>
    <View pointerEvents="none" style={box.w>0?{position:'absolute',left:box.x,top:box.y,width:box.w,height:box.h}:StyleSheet.absoluteFillObject}>
      <Image source={source} accessible={false} fadeDuration={0} resizeMode="contain" style={v.image} onLoad={e=>{const {width:w,height:h}=e.nativeEvent.source||{};if(w>0&&h>0)setNatural({width:w,height:h});setLoaded(true);setFailed(false);onReady(true);}} onError={()=>{setFailed(true);setLoaded(false);onReady(false);}}/>
    </View>
    {failed?<View style={v.imageError}><Text accessibilityLiveRegion="polite" style={[Type.body,{color:t.muted}]}>无法读取本机图片。</Text></View>:loaded&&box.w>0?<>
      <Pressable style={{position:'absolute',left:box.x,top:box.y,width:box.w,height:box.h}} testID="annotation-canvas" accessible={false} importantForAccessibility="no" disabled={blocked||points.length>=20} onPress={tap}/>
      {points.map((p,i)=>{
        // Match the native compositor's relative edge inset; the 48 dp hit box does not change the stored coordinates.
        const inset=Math.min(box.w,box.h)*.026,cx=box.x+clamp(p.x*box.w,inset,box.w-inset),cy=box.y+clamp(p.y*box.h,inset,box.h-inset);
        const hitX=clamp(cx-24,0,Math.max(0,layout.width-48)),hitY=clamp(cy-24,0,Math.max(0,layout.height-48));
        return <Pressable accessibilityRole="button" accessibilityLabel={`编辑标注 ${i+1}`} accessibilityState={{selected:i===index,disabled:blocked}} disabled={blocked} key={p.uid} testID={`annotation-pin-${i+1}`} onPress={()=>onSelect(i)} style={[v.pinTarget,{left:hitX,top:hitY,zIndex:i===index?1:0}]}><View pointerEvents="none" style={[v.pin,{left:cx-hitX-13,top:cy-hitY-13},i===index&&v.activePin]}><Text allowFontScaling={false} style={v.pinText}>{i+1}</Text></View></Pressable>;
      })}
    </>:null}
  </View>;
}

export default function Viewer({media,item,initialMark=false,onClose,onEdit,onUse,onMark,onSample,onDelete,onPick,dialog:externalDialog}){
  const ownDialog=useAppDialog(),dialog=externalDialog||ownDialog,modalBack=useRef(null);
  const t=useInk(),{height,width,fontScale}=useWindowDimensions(),file=media?.file,gif=media?.mime==='image/gif',marked=!!media?.isMarked;
  const original=mediaSource(media,true),originalUri=original?.uri;
  const thumb=media?.thumb&&media.thumb!==originalUri?{uri:media.thumb}:undefined;
  const [originalLoad,setOriginalLoad]=useState(null);
  const originalStatus=!originalUri?'error':originalLoad?.uri===originalUri?originalLoad.status:'loading';
  const originalReady=originalStatus==='ready',originalUnavailable=!!media&&originalStatus==='error';
  const originalStatusChanged=ready=>setOriginalLoad(previous=>previous?.uri===originalUri&&previous.status==='error'
    ?previous:{uri:originalUri,status:ready?'ready':'error'});
  const canMark=!!file&&!gif&&!marked&&!originalUnavailable;
  const [marking,mark]=useState(initialMark&&canMark),[points,put]=useState([]),[index,select]=useState(-1),[detail,setDetail]=useState(false),[message,say]=useState(''),[busy,setBusy]=useState(''),[imageReady,imageStatus]=useState(false),[coordinates,setCoordinates]=useState(false),[x,setX]=useState('50'),[y,setY]=useState('50');
  const latch=useRef(null),uid=useRef(0),alive=useRef(true);
  const tight=width<360||height<600||fontScale>=1.35;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const called=(name,fn,ok)=>async()=>{
    if(latch.current)return;latch.current=name;setBusy(name);say('');
    try{const result=await fn();if(alive.current&&name==='export'&&result===false)say('已取消保存。');else if(ok&&alive.current&&result!==false)say(ok);}catch(e){if(alive.current)say(summarizeError(e));}
    finally{latch.current=null;if(alive.current)setBusy('');}
  };
  // The native thumbnail has already had EXIF orientation applied by the same path used to draw the submitted numbered copy.
  const annotationSource=thumb??original,previewSource=media?(originalUnavailable?thumb:original):sample;
  const title=item?'本机作品':marked?'编号副本':file?'参考原图':'云海边缘';
  const originalAction=(name,fn,ok)=>originalReady?called(name,fn,ok):undefined;
  const byline=item?[item.provider&&getProvider(item.provider)?.shortLabel,item.model,item.at!=null?dateLabel(item.at):null].filter(Boolean).join(' · '):'';
  const done=async()=>{
    if(!imageReady||!points.length)return;
    const missing=points.findIndex(p=>!p.text.trim());if(missing>=0){select(missing);throw Error(`请先填写第 ${missing+1} 点的修改说明。`);}
    Keyboard.dismiss();await onMark(media,points.map(({x,y,text})=>({x,y,text})),item);
  };
  const selectPoint=i=>{select(i);say('');};
  const add=p=>{
    if(latch.current||!imageReady)return;
    if(points.length>=20){say('最多添加 20 个标注点。');return;}
    put([...points,{...p,uid:++uid.current}]);selectPoint(points.length);
  };
  const addCoordinates=()=>{
    const valid=value=>/^(?:\d+\.?\d*|\.\d+)$/.test(value.trim())&&Number(value)>=0&&Number(value)<=100;
    if(!valid(x)||!valid(y)){say('横向和纵向位置都须填写 0–100 的数字。');return;}
    Keyboard.dismiss();add({x:Number(x)/100,y:Number(y)/100,text:''});
  };
  const remove=()=>{if(latch.current)return;const next=points.filter((_,i)=>i!==index);put(next);selectPoint(Math.min(index,next.length-1));};
  const leaveMark=()=>{Keyboard.dismiss();put([]);mark(false);select(-1);imageStatus(false);setOriginalLoad(null);setCoordinates(false);say('');};
  const exit=()=>{
    if(latch.current)return;
    if(marking&&points.length){void dialog.show({title:'放弃未应用的标注？',message:'原图不会受影响。',cancelLabel:'继续标注',confirmLabel:'放弃标注',destructive:true}).then(ok=>{if(ok&&alive.current)leaveMark();});return;}
    if(marking){leaveMark();return;}onClose();
  };
  const startMark=()=>{if(!canMark||!originalReady)return;imageStatus(false);mark(true);setDetail(false);say('');};
  const cannotAdd=!!busy||!imageReady||points.length>=20;
  // RN copies the activity's icon style when it shows an Android dialog. Keep its
  // status bar undimmed and owned by the activity; the content below is opaque.
  return <Modal visible transparent animationType={t.reduced?'none':'fade'} onRequestClose={()=>{if(!modalBack.current?.())exit();}} statusBarTranslucent={false} hardwareAccelerated>
    <GoSheetHost reducedMotion={t.reduced} fluidMotion={t.fluid} modalBackRef={modalBack}>
    <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={[v.root,{backgroundColor:t.bg}]} accessibilityViewIsModal onAccessibilityEscape={exit}>
      <View style={v.top}>
        <IconButton name="back" label={marking?'返回预览':'关闭全屏'} disabled={!!busy} onPress={exit} testID="viewer-close"/>
        <View style={v.flex}><Text accessibilityRole="header" style={[Type.title,{color:t.ink}]}>{marking?'编号标注':title}</Text><Text style={[Type.caption,{color:t.muted,marginTop:2}]}>{marking?'轻点图像，给改动位置编号':media?`${media.width} × ${media.height}   ·   ${String(media.mime||'').replace('image/','').toUpperCase()}`:'本地示例照片 · 未上传'}</Text></View>
        {!marking&&<IconButton name="info" label="图片详情与操作" expanded={detail} onPress={()=>setDetail(n=>!n)} testID="viewer-info"/>}
      </View>
      {marking?<AnnotationImage source={annotationSource} blocked={!!busy} points={points} index={index} onPoint={add} onSelect={selectPoint} width={media?.width} height={media?.height} onReady={imageStatus}/>
        :<ZoomPhoto source={previewSource} accessibilityLabel={`${originalUnavailable&&thumb?'缩略预览：':''}${item?.prompt?.trim()?.slice(0,120)||title}`} width={media?.width} height={media?.height}
          style={v.frame} frameTestID="viewer-image-frame" buttonTestID="viewer-zoom" onReady={media&&!originalUnavailable?originalStatusChanged:undefined}/>}
      {!marking&&originalUnavailable&&<Text testID="viewer-original-unavailable" accessibilityLiveRegion="polite" style={[Type.body,v.unavailable,{color:t.muted}]}>
        {thumb?'原图不可用。缩略图仅供预览。':'原图不可用。'} 无法保存、复制、分享或编辑原图。
      </Text>}
      <View testID="viewer-tools" style={[v.tools,{backgroundColor:t.acrylicSheet??t.sheet,maxHeight:marking?(tight?'67%':'57%'):detail?'62%':tight?'52%':'46%'}]}>
        <Frost variant="sheet" radius={24} lift={0} style={v.toolFrost}/>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[v.toolContent,{paddingHorizontal:tight?16:20}]}>
          {marking?<>
            <View style={[v.row,v.wrap]}><Text accessibilityRole="header" style={[v.flex,{color:t.ink,fontSize:16,fontWeight:'700'}]}>修改说明 · {points.length}/20</Text><Action text="中央加点" kind="plain" compact testID="annotation-center" icon="plus" disabled={cannotAdd} onPress={()=>add({x:.5,y:.5,text:''})}/></View>
            {points.length>0?<>
              <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:5}}>{points.map((p,i)=><Action key={p.uid} text={`${i+1}`} accessibilityLabel={`编辑第 ${i+1} 点，横向 ${Math.round(p.x*100)}%，纵向 ${Math.round(p.y*100)}%`} selected={i===index} disabled={!!busy} testID={`annotation-note-${i+1}`} onPress={()=>selectPoint(i)}/>)}</ScrollView>
              {points[index]&&<Field key={points[index].uid} testID="annotation-text" label={`第 ${index+1} 点的修改说明`} value={points[index].text} maxLength={500} multiline editable={!busy} placeholder="例如：只提亮山脊受光面，保留暗部细节" onChangeText={text=>put(arr=>arr.map((p,i)=>i===index?{...p,text}:p))}/>}
            </>:<Label>最多 20 点。应用后生成新的编号参考图，原图不变。</Label>}
            <View style={[v.row,v.wrap]}><Action text="删除此点" kind="danger" icon="trash" disabled={index<0||!!busy} onPress={remove} testID="annotation-delete"/><Action text={busy?'正在制作…':'应用到草稿'} kind="primary" style={v.primary} icon="check" disabled={!imageReady||!points.length||!!busy} onPress={called('mark',done)} testID="annotation-apply"/></View>
            <Action text={coordinates?'收起坐标输入':'按图像坐标加点'} icon="marker" kind="plain" selected={coordinates} disabled={!!busy} onPress={()=>setCoordinates(open=>!open)} testID="annotation-coordinates"/>
            {coordinates&&<View style={[v.detail,{backgroundColor:t.panel,borderColor:t.line}]}>
              <Label>以图像左上角为原点。横向从左到右、纵向从上到下，各输入 0–100%。</Label>
              <View style={v.row}><Field label="横向位置（%）" style={v.flex} editable={!cannotAdd} value={x} onChangeText={setX} keyboardType="decimal-pad" maxLength={7} testID="annotation-x"/><Field label="纵向位置（%）" style={v.flex} editable={!cannotAdd} value={y} onChangeText={setY} keyboardType="decimal-pad" maxLength={7} testID="annotation-y"/></View>
              <Action text="在此坐标加点" icon="plus" disabled={cannotAdd} onPress={addCoordinates} testID="annotation-add-at"/>
            </View>}
            {!!message&&<Note danger>{message}</Note>}
          </>:<>
            {item&&!detail&&<View style={{gap:2}}>
              <Text testID="viewer-prompt-summary" numberOfLines={tight?1:2} style={[Type.body,{color:t.ink}]}>{item.prompt?.trim()||'未记录描述'}</Text>
              {!!byline&&<Text testID="viewer-work-byline" numberOfLines={1} style={[Type.caption,{color:t.muted}]}>{byline}</Text>}
            </View>}
            <View style={[v.row,v.wrap]}>{file?<><Action text={item?'继续修改':'加入草稿'} icon={item?'pen':'plus'} kind="primary" style={v.primary} testID="viewer-continue" disabled={!!busy||!originalReady||(!item&&gif)} onPress={originalAction('use',()=>item?onEdit(item):onUse(media))}/><Action text="编号标注" icon="marker" disabled={!!busy||!canMark||!originalReady} testID="viewer-annotate" onPress={startMark}/></>:<><Action text="选本机照片" kind="primary" icon="image" style={v.primary} onPress={called('pick',onPick)} disabled={!!busy}/>{onSample&&<Action text="使用此示例" icon="plus" testID="viewer-use-sample" onPress={called('sample',onSample)} disabled={!!busy}/>}</>}</View>
            {marked&&<Label>编号副本不能再次标注。请回到未标注的原图，或在参考图列表里点「编号标注」。</Label>}
            {file&&<View style={v.actions}>{[['download','保存','export',()=>api.exportImage(file),Platform.OS==='android'&&Number(Platform.Version)<29?'已保存到所选位置。':'已保存到系统相册。'],['copy','复制图片','copy',()=>api.copyImage(file),'已复制图片。'],['share','分享','share',()=>api.shareImage(file),'已打开系统分享。']].map(([icon,text,n,fn,ok])=><Action key={n} kind="plain" text={text} icon={icon} compact testID={`viewer-${n}`} disabled={!!busy||!originalReady} onPress={originalAction(n,fn,ok)}/>)}</View>}
            {!!message&&<Note>{message}</Note>}
            {detail&&<View style={v.detail}>
              <Text accessibilityRole="header" style={[Type.section,{color:t.ink}]}>图片详情</Text>
              {item?<>
                {!!byline&&<Label>{byline}</Label>}
                <Label>{item.parentId?'从已有作品续创':'首轮作品'} · 生成 {timeLabel(item.requestMs)} · 取回 {timeLabel(item.downloadMs)}</Label>
                <Text selectable style={[Type.body,{color:t.ink}]}>{item.prompt}</Text>
                <View style={v.actions}><Action text="复制描述" icon="text" kind="plain" disabled={!!busy} testID="viewer-copy-prompt" onPress={called('text',()=>api.copyText(item.prompt),'已复制描述。')}/><Action text="删除作品" icon="trash" kind="danger" disabled={!!busy} testID="viewer-delete" onPress={()=>onDelete(item)}/></View>
              </>:<Label>{file?'图片保存在应用自己的文件区。手动提交生成才会上传草稿里的参考图。':'随应用内置的示例照片，不是模型生成结果，也不会自动作为参考上传。'}</Label>}
            </View>}
            {gif&&<Label>动图按原文件保存和分享；标注与参考需要静态图片。</Label>}
          </>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
    <AppDialog dialog={dialog}/>
    </GoSheetHost>
  </Modal>;
}
const v=StyleSheet.create({
  // Pins retain a high-contrast fixed pair on both themes.
  root:{flex:1},top:{minHeight:64,paddingHorizontal:12,paddingVertical:8,gap:8,flexDirection:'row',alignItems:'center'},flex:{flex:1,minWidth:0},
  frame:{flex:1,minHeight:54,overflow:'hidden'},image:{width:'100%',height:'100%'},imageError:{...StyleSheet.absoluteFillObject,alignItems:'center',justifyContent:'center',padding:8},
  unavailable:{paddingHorizontal:16,paddingVertical:6},
  pinTarget:{position:'absolute',width:48,height:48},pin:{position:'absolute',width:26,height:26,alignItems:'center',justifyContent:'center',borderColor:'white',borderWidth:2,borderRadius:13,backgroundColor:'#1e4836'},activePin:{backgroundColor:'#2c664d',borderColor:'#d9eed1',elevation:3},pinText:{color:'#fff',fontSize:12,fontWeight:'800'},
  tools:{borderTopLeftRadius:24,borderTopRightRadius:24,overflow:'hidden'},toolFrost:{borderBottomLeftRadius:0,borderBottomRightRadius:0},toolContent:{gap:8,paddingTop:12,paddingBottom:16},
  row:{flexDirection:'row',alignItems:'center',gap:8},wrap:{flexWrap:'wrap'},primary:{flex:1,minWidth:118},actions:{flexDirection:'row',gap:6,flexWrap:'wrap'},detail:{paddingVertical:8,gap:7}
});
