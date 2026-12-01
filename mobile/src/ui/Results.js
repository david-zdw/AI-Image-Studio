import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import {FlatList,Image,Pressable,StyleSheet,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {getProvider} from '../core/providers';
import {Action,Frost,Icon,IconButton,Note,Type,useInk} from './kit';
import {GoTap} from './goWorkPrimitives';
import {dateLabel} from './model';
import ResultTaskStrip,{resultTaskRows} from './ResultTaskStrip';
import {useResultWorkActions,WorkSelectionBar} from './ResultWorkActions';
import {useImeVisibility} from './useImeVisibility';

const PAGE_WIDTH=660,SIDE=12,GUTTER=4,SEARCH_INSET=8,SEARCH_HEIGHT=48;
const EMPTY=[];
const localImageUri=uri=>typeof uri==='string'&&/^(?:file|content):\/\/[^\s]/i.test(uri);
const workId=item=>typeof item?.id==='string'&&item.id.trim()===item.id&&item.id.length>0?item.id:null;
const words=value=>typeof value==='string'?value:'';
function workImage(item,failedUris){
  const {media}=item;
  if(media?.mime&&(typeof media.mime!=='string'||!/^image\//i.test(media.mime)))return null;
  return [media?.thumb,media?.uri].find(uri=>localImageUri(uri)&&!failedUris.has(uri));
}

// Results stays mounted behind its viewer. Publish the same filtered sequence
// the grid actually uses, only after the grid commits; never retain it on unmount.
function useResultAlbum(items){
  const [store]=useState(()=>{
    let snapshot=EMPTY;
    const listeners=new Set();
    return {
      album:{getSnapshot:()=>snapshot,subscribe:listener=>{listeners.add(listener);return ()=>listeners.delete(listener);}},
      publish(next){if(next!==snapshot){snapshot=next;listeners.forEach(listener=>listener());}},
    };
  });
  useLayoutEffect(()=>{store.publish(items);},[items,store]);
  useLayoutEffect(()=>()=>store.publish(EMPTY),[store]);
  return store.album;
}

function WorkTile({item,uri,side,multi,selected,disabled,canView,onPress,onLongPress,onImageError}) {
  const t=useInk(),title=words(item.prompt).trim().slice(0,120),date=typeof item.at==='number'||typeof item.at==='string'?dateLabel(item.at):null;
  const image=<Image key={uri} source={{uri}} fadeDuration={0} resizeMode="cover" accessible={false} importantForAccessibility="no" style={s.picture} onError={()=>onImageError(uri)}/>;
  const props={testID:`results-work-${item.id}`,style:{width:side,height:side},
    accessibilityLabel:['作品',title||'未记录描述',date].filter(Boolean).join('，'),onPress,
    ...(onLongPress&&{onLongPress,delayLongPress:350,accessibilityActions:[{name:'longpress',label:'作品操作'}],
      onAccessibilityAction:event=>{if(event.nativeEvent.actionName==='longpress')onLongPress();}})};
  if(multi)return <Pressable {...props} accessibilityRole="checkbox" accessibilityState={{checked:selected,disabled}} disabled={disabled}
    accessibilityHint={selected?'轻点取消勾选，长按打开作品操作':'轻点勾选，长按打开作品操作'} style={[props.style,s.tile]}>
    {image}
    {selected&&<View pointerEvents="none" style={[StyleSheet.absoluteFillObject,s.selectionFrame,{borderColor:t.accent}]}/>}
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[s.check,{backgroundColor:selected?t.accent:'#101820b8'}]}>
      {selected&&<Icon name="check" size={16} color={t.primaryInk}/>}
    </View>
  </Pressable>;
  return <GoTap {...props} accessibilityHint={canView?(onLongPress?'轻点打开作品详情，长按打开作品操作':'打开作品详情'):'长按打开作品操作'}
    radius={6} disabled={disabled||(!canView&&!onLongPress)} faceStyle={s.tile}>{image}</GoTap>;
}

function FloatingSearch({value,onChange,count,bottom,onLayout}) {
  const t=useInk(),[focus,setFocus]=useState(false);
  return <View testID="results-search-float" onLayout={onLayout} style={[s.search,{bottom,backgroundColor:t.sheet},focus&&{borderColor:t.accent}]}>
    <Frost variant="button" radius={999} lift={0}/>
    <TextInput testID="results-search" accessibilityLabel="搜索作品" placeholder="搜索提示词、模型或通道" value={value} onChangeText={onChange}
      onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)} autoCorrect={false} returnKeyType="search" maxLength={150}
      selectionColor={t.accent} placeholderTextColor={t.hint} underlineColorAndroid="transparent" style={[Type.body,s.input,{color:t.ink}]}/>
    {!!value&&<IconButton name="close" label="清除搜索" testID="results-search-clear" onPress={()=>onChange('')}/>}
    <Text testID="results-search-count" accessibilityLabel={`${count} 张作品`} accessibilityLiveRegion="polite" numberOfLines={1}
      style={[Type.caption,s.count,{color:t.muted}]}>{count}</Text>
  </View>;
}

export default function Results({history=EMPTY,jobs=EMPTY,pending=null,stage='',activeMeta,failure,queued=EMPTY,onPending,onCancelQueued,onResumeQueued,onView,onHome,onRefresh,ready=true,bottomInset=0,
  active=true,resultsBackRef,onDeleteWorks,onShareWork,onCopyPrompt}) {
  const t=useInk(),{height:windowHeight,width:windowWidth,fontScale=1}=useWindowDimensions();
  const [viewport,setViewport]=useState(null),[search,setSearch]=useState(''),[searchHeight,setSearchHeight]=useState(SEARCH_HEIGHT);
  const keyboard=useImeVisibility(),[failedUris,setFailedUris]=useState(()=>new Set());
  const [stripHeight,setStripHeight]=useState(0),[scrolled,setScrolled]=useState(false);
  const [selectionHeight,setSelectionHeight]=useState(SEARCH_HEIGHT),[noticeHeight,setNoticeHeight]=useState(44);
  const completedIds=useMemo(()=>new Set(history.map(workId).filter(Boolean)),[history]);
  const rows=resultTaskRows({jobs,pending,stage,activeMeta,failure,queued,ready,completedIds});
  const query=search.trim().toLowerCase();
  const photos=useMemo(()=>{
    const byId=new Map();
    for(const item of history){
      const id=workId(item),uri=id&&workImage(item,failedUris);
      if(uri&&!byId.has(id))byId.set(id,{item,uri,thumb:uri!==item.media.uri?uri:undefined,
        originalUnavailable:!localImageUri(item.media.uri)||failedUris.has(item.media.uri)});
    }
    return byId;
  },[history,failedUris]);
  const items=useMemo(()=>[...photos.values()].filter(({item})=>!query||[item.prompt,item.model,item.provider,getProvider(words(item.provider))?.shortLabel].some(v=>words(v).toLowerCase().includes(query))),[photos,query]);
  const actions=useResultWorkActions({photos,active,resultsBackRef,onDeleteWorks,onShareWork,onCopyPrompt});
  const album=useResultAlbum(items);
  const openWork=onView&&((item)=>{
    if(album.getSnapshot().some(entry=>entry.item===item))onView(item,album);
  });
  const multi=actions.selection!==null,canMenu=!!(onDeleteWorks||onShareWork||onCopyPrompt);
  const width=Math.min(PAGE_WIDTH,viewport?.width||windowWidth),columns=width>=580?5:width>=420?4:3;
  const side=Math.max(1,Math.floor((width-2*SIDE-(columns-1)*GUTTER)/columns));
  const searchBottom=(keyboard?0:bottomInset)+SEARCH_INSET;
  const noticeBottom=searchBottom+(multi?selectionHeight:searchHeight)+SEARCH_INSET;
  const bottomClearance=noticeBottom+(actions.notice?noticeHeight+SEARCH_INSET:0);
  const [refreshing,setRefreshing]=useState(false),[failed,setFailed]=useState(false),refreshLock=useRef(false),list=useRef(null);
  const refresh=async()=>{
    if(refreshLock.current||!onRefresh)return;
    refreshLock.current=true;setRefreshing(true);setFailed(false);
    try{await onRefresh();setFailedUris(new Set());}catch{setFailed(true);}finally{refreshLock.current=false;setRefreshing(false);}
  };
  const updateSearch=value=>{setSearch(value);setScrolled(false);list.current?.scrollToOffset({offset:0,animated:false});};
  const recordImageError=uri=>setFailedUris(prior=>prior.has(uri)?prior:new Set([...prior,uri]));
  const onScroll=e=>setScrolled(e.nativeEvent.contentOffset.y>4);
  const refreshAction=<Action testID="results-refresh" text={refreshing?'正在读取…':'重新读取'} compact disabled={refreshing} onPress={refresh}/>;
  const receiptNeedsReading=pending&&pending.phase!=='download'&&!completedIds.has(String(pending.id));
  const canRefresh=!ready||receiptNeedsReading||failed;
  const header=canRefresh?<View style={s.notice}>
    {!ready&&<Note>暂时无法读取本机记录。</Note>}
    {failed&&<Note danger>没有读到最新记录，请稍后重新读取。</Note>}
    {onRefresh&&refreshAction}
  </View>:null;
  const empty=<View style={s.empty} testID="results-empty">
    <Text accessibilityRole="header" style={[Type.title,s.center,{color:t.ink}]}>{query?'没有匹配的作品':!ready?'作品记录未读取':history.length?'没有可读取的作品':'还没有作品'}</Text>
    <Text style={[Type.body,s.center,{color:t.muted}]}>{query?'试试其他关键词。':!ready?'重新读取本机记录后可查看已保存的作品。':'生成并保存的图片会出现在这里。'}</Text>
    {ready&&!query&&(!history.length?onHome&&<Action testID="results-home" text="前往首页" compact onPress={onHome}/>:
      onRefresh&&!canRefresh&&refreshAction)}
  </View>;
  return <View testID="results-page" style={s.page} onLayout={e=>{const {height,width}=e.nativeEvent.layout;setViewport(old=>old?.height===height&&old.width===width?old:{height,width});}}>
    <FlatList key={columns} ref={list} testID="results-works-scroll" data={items} keyExtractor={({item})=>item.id} ListHeaderComponent={header} ListEmptyComponent={empty}
      numColumns={columns} columnWrapperStyle={s.row} refreshing={refreshing} onRefresh={onRefresh?refresh:undefined} initialNumToRender={12} windowSize={5} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets={false} scrollIndicatorInsets={{bottom:bottomClearance}} onScroll={onScroll} scrollEventThrottle={32}
      contentContainerStyle={[s.list,{paddingTop:8+(rows.length?stripHeight:0),paddingBottom:bottomClearance}]}
      renderItem={({item:{item,uri}})=><WorkTile item={item} uri={uri} side={side} multi={multi} selected={!!actions.selection?.has(item.id)} disabled={!active||actions.busy}
        canView={!!onView} onPress={()=>actions.onPressPhoto(item.id,openWork)} onLongPress={canMenu?()=>actions.onLongPress(item.id):undefined} onImageError={recordImageError}/>}/>
    {!!rows.length&&<ResultTaskStrip rows={rows} ready={ready} busy={refreshing} onPending={onPending}
      onCancelQueued={onCancelQueued} onResumeQueued={onResumeQueued} viewportHeight={viewport?.height||windowHeight} bottomClearance={bottomClearance}
      fontScale={fontScale} width={width} hasWorks={items.length>0} scrolled={scrolled} onHeight={setStripHeight}/>}
    {multi?<WorkSelectionBar count={actions.selection.size} busy={actions.busy} bottom={searchBottom} onLayout={e=>setSelectionHeight(e.nativeEvent.layout.height)}
      onCancel={actions.exitSelection} onDelete={()=>void actions.requestDelete()}/>
      :<FloatingSearch value={search} onChange={updateSearch} count={items.length} bottom={searchBottom} onLayout={e=>setSearchHeight(e.nativeEvent.layout.height)}/>}
    {actions.notice&&<View testID="results-work-notice" pointerEvents="none" onLayout={e=>setNoticeHeight(e.nativeEvent.layout.height)}
      style={[s.workNotice,{bottom:noticeBottom,backgroundColor:t.sheet,borderColor:t.line}]}><Note danger={actions.notice.danger}>{actions.notice.text}</Note></View>}
    {actions.overlays}
  </View>;
}

const s=StyleSheet.create({
  page:{flex:1,width:'100%',maxWidth:PAGE_WIDTH,alignSelf:'center'},list:{flexGrow:1,paddingHorizontal:SIDE},row:{gap:GUTTER,marginBottom:GUTTER},
  tile:{overflow:'hidden',borderRadius:6},picture:{width:'100%',height:'100%'},notice:{alignItems:'flex-start',marginBottom:8},
  selectionFrame:{borderWidth:3,borderRadius:6},check:{position:'absolute',top:5,right:5,borderRadius:12,width:24,height:24,borderWidth:1.5,
    borderColor:'#ffffff',alignItems:'center',justifyContent:'center'},workNotice:{position:'absolute',zIndex:2,left:16,right:16,
    borderRadius:12,borderWidth:StyleSheet.hairlineWidth,paddingHorizontal:12,paddingVertical:4},
  empty:{flexGrow:1,justifyContent:'center',alignItems:'center',gap:8,paddingHorizontal:12,paddingVertical:8},center:{textAlign:'center'},
  search:{position:'absolute',zIndex:2,left:16,right:16,borderRadius:999,borderColor:'transparent',borderWidth:1,minHeight:SEARCH_HEIGHT,
    flexDirection:'row',alignItems:'center',paddingLeft:16,paddingRight:14,gap:7},
  input:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:0,paddingVertical:5},count:{fontVariant:['tabular-nums'],textAlign:'right'},
});
