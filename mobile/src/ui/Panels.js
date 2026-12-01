import React,{useRef,useState} from 'react';
import {FlatList,Image,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {HubTarget} from './GoHub';
import {GO_SHEET} from './GoSheet';
import {ACTION_KEY_TARGET,GenerateActionKey,RoundActionKey} from './FloatingActionKey';
import {getProvider,PROVIDER_ORDER} from '../core/providers';
import {Action,Body,Choice,Field,Icon,IconButton,Label,Note,Sheet,Type,useInk} from './kit';
import OutputPanel from './OutputPanel';
import {canClaim,canRefillJob,describeJob,liveJob,taskPrompt} from './jobs';
import {dateLabel,mediaSource,shortModel,summarizeError,timeLabel} from './model';

export {default as LensPanel} from './LensPanel';
function Caption({children}){return <Label style={z.caption}>{children}</Label>;}
function Empty({icon,title,children}) {
  const t=useInk();
  return <View style={z.empty}>
    <Icon name={icon} size={19} color={t.accent}/>
    <View style={z.flex}><Body style={z.title}>{title}</Body><Caption>{children}</Caption></View>
  </View>;
}
function TouchRow({children,style,onPress,...props}) {
  return <HubTarget accessibilityRole="button" {...props} onPress={onPress} face={style} radius={14}>{children}</HubTarget>;
}
function useTask(){
  const guard=useRef(false),[busy,setBusy]=useState(false),[error,say]=useState('');
  return {busy,error,run:async(fn)=>{if(guard.current)return;guard.current=true;setBusy(true);say('');try{await fn();}catch(e){say(summarizeError(e));}finally{guard.current=false;setBusy(false);}}};
}

export function ParamPanel({which,s,onChoose,onMode,onSettings,onClose}) {
  if(which!=='provider'&&which!=='model')return <OutputPanel s={s} onMode={onMode} onClose={onClose}/>;
  return <ChannelPanel which={which} s={s} onChoose={onChoose} onSettings={onSettings} onClose={onClose}/>;
}

function ChannelPanel({which,s,onChoose,onSettings,onClose}) {
  const {cap,provider,profile}=s,tk=useTask(),[query,setQuery]=useState('');
  const select=(field,value)=>tk.run(async()=>{await onChoose(field,value);onClose();});
  const rows=cap.models.filter(x=>x.toLowerCase().includes(query.toLowerCase()));
  return <Sheet title={which==='provider'?'选择通道':'选择模型'} onClose={()=>{if(!tk.busy)onClose();}} testID={`sheet-${which}`}>
    {which==='provider'?<>
      {PROVIDER_ORDER.map(id=><Choice key={id} testID={`choose-provider-${id}`} label={getProvider(id).shortLabel} detail={getProvider(id).description} selected={provider===id} disabled={tk.busy} onPress={()=>select('provider',id)}/>)}
      <Action text="管理通道设置" icon="settings" kind="plain" disabled={tk.busy} onPress={onSettings}/>
    </>:<>
      <Caption>{getProvider(provider).shortLabel}</Caption>
      {cap.models.length>8&&<Field label="筛选模型" value={query} onChangeText={setQuery}/>}
      {rows.map(x=>{const label=shortModel(x);return <Choice key={x} label={label} detail={label===x?undefined:x} selected={x===profile.model} testID={`choose-model-${x}`} disabled={tk.busy} onPress={()=>select('model',x)}/>;})}
      {!rows.length&&<Note>没有匹配的模型。</Note>}
      <Action text="管理模型" icon="settings" kind="plain" disabled={tk.busy} onPress={onSettings}/>
    </>}
    {!!tk.error&&<Note danger>{tk.error}</Note>}
  </Sheet>;
}

function ReferenceRow({media:m,index:i,onView,onRemove,onMention}) {
  const n=i+1;
  return <View style={z.ref}>
    <View style={z.row}>
      <TouchRow accessibilityLabel={`全屏查看参考图 ${n}`} testID={`ref-view-${n}`} onPress={()=>onView(m,false)} style={z.thumbButton}>
        <Image source={mediaSource(m)} accessible={false} fadeDuration={0} style={z.thumb}/>
      </TouchRow>
      <View style={z.flex}>
        <Body style={z.title}>参考图 {n}</Body>
        <Caption>{m.notes?.length?`编号标注 · ${m.notes.length} 处`:`${m.width} × ${m.height}`} · {(m.bytes/1048576).toFixed(1)} MB</Caption>
      </View>
      <IconButton name="trash" label={`移除参考图 ${n}`} testID={`ref-remove-${n}`} onPress={()=>onRemove(i)}/>
    </View>
    <View style={[z.row,z.wrap]}>
      <Action text={`插入 @参考图${n}`} compact kind="plain" onPress={()=>onMention(i)} testID={`ref-mention-${n}`}/>
      <Action text="编号标注" icon="marker" compact kind="plain" disabled={m.mime==='image/gif'} onPress={()=>onView(m,true)} testID={`ref-mark-${n}`}/>
    </View>
  </View>;
}
export function RefPanel({addOnly,refs,cap,onClose,onAdd,onPick,onLibrary,onSample,onView,onRemove,onMention}){
  const tk=useTask();
  return <Sheet title={addOnly?'添加参考':'草稿参考图'} testID={addOnly?'sheet-add-ref':'sheet-refs'} onClose={onClose}>
    <Note danger={cap.maxRefs===0||refs.length>cap.maxRefs}>{cap.maxRefs===0?'当前模型不支持参考图。可保留草稿、切换至支持参考图的模型，或移除参考后再提交。':`当前 ${refs.length}/${cap.maxRefs} 张，单张 ≤12 MB，合计 ≤48 MB。仅手动提交生成时才会上传。`}</Note>
    {addOnly?<>
      <Choice icon="image" label="从手机选择" detail="系统照片选择器，可多选静态图片" testID="ref-pick" disabled={tk.busy} onPress={()=>tk.run(onPick)}/>
      <Choice icon="folder" label="从参考图库选择" detail="本地收藏与导入的素材" testID="ref-library" onPress={onLibrary}/>
      <Choice icon="plus" label="加入内置示例照片" detail="云海边缘 · 加入草稿后可标注" testID="ref-sample" disabled={tk.busy} onPress={()=>tk.run(onSample)}/>
    </>:<>
      {refs.length===0&&<Empty icon="image" title="尚未加入参考图">不加参考图也能生成。</Empty>}
      {refs.map((m,i)=><ReferenceRow key={m.file} media={m} index={i} onView={onView} onRemove={onRemove} onMention={onMention}/>)}
      <View style={z.space}><Action text="添加参考图" kind="primary" icon="plus" onPress={onAdd} testID="ref-add-more"/></View>
    </>}
    {!!tk.error&&<Note danger>{tk.error}</Note>}
  </Sheet>;
}

function HistoryRow({item,onView}) {
  const t=useInk(),prompt=item.prompt||'未记录作品描述',mark=item.parentId?'续创':'首轮',date=dateLabel(item.at),model=shortModel(item.model);
  return <TouchRow accessibilityLabel={`${prompt.slice(0,100)}，${date}，${mark}，${model}`} accessibilityHint="打开作品详情和操作"
    testID={`history-${item.id}`} onPress={()=>onView(item)} style={z.historyItem}>
    <Image source={mediaSource(item.media)} accessible={false} fadeDuration={0} resizeMode="cover" style={z.histThumb}/>
    <View style={z.flex}>
      <Text style={[z.title,{color:t.ink}]} numberOfLines={2}>{prompt}</Text>
      <Caption>{model} · 生成 {timeLabel(item.requestMs)}</Caption>
      <Caption>{date} · {mark}</Caption>
    </View>
    <Icon name="right" size={14} color={t.hint}/>
  </TouchRow>;
}
export function HistoryPanel({history,pending,onPending,onView,onClose}){
  const [search,setSearch]=useState('');
  const rows=history.filter(it=>`${it.prompt} ${it.model} ${getProvider(it.provider)?.shortLabel||''}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <Sheet title="作品历史" testID="history-sheet" onClose={onClose} scroll={false} stretch>
    <Caption>本机保留最近 80 项；重要原图请另存相册。</Caption>
    {pending&&<Choice label="有一笔待处理任务" icon="download" detail={pending.phase==='download'?'已有原图地址，可单独取回。':'状态未确认，不会自动重发。'} onPress={onPending}/>}
    <Field testID="history-search" accessibilityLabel="搜索作品" value={search} onChangeText={setSearch} placeholder="按描述、模型或通道搜索"/>
    <FlatList style={z.historyList} keyboardShouldPersistTaps="handled" data={rows} keyExtractor={x=>x.id} initialNumToRender={7} windowSize={5}
      ListEmptyComponent={<Empty icon="history" title={history.length?'没有匹配的作品':'这里还没有作品'}>{history.length?'试试其他关键词。':'完成生成并保存原图后，作品会出现在这里。'}</Empty>}
      renderItem={({item})=><HistoryRow item={item} onView={onView}/>}/>
  </Sheet>;
}

function PendingVerificationActions({onRefresh,onRefill,onForget}){
  const {width,fontScale=1}=useWindowDimensions();
  const [trackWidth,setTrackWidth]=useState(null);
  const available=Math.max(0,Math.min(trackWidth??Infinity,Math.min(width,GO_SHEET.width)-2*GO_SHEET.gutter));
  const slot=ACTION_KEY_TARGET;
  // Keep room for at least two scaled CJK glyphs per line in the compact face.
  // First reduce equal gaps, then move the icon above the label; split only if the side targets no longer fit.
  const twoGlyphs=Math.ceil(26*fontScale);
  const minimumMiddle=Math.max(slot,16+twoGlyphs);
  const split=available<2*slot+minimumMiddle;
  const gap=Math.max(0,Math.min(8,(available-2*slot-minimumMiddle)/2));
  const middle=Math.max(slot,Math.min(Math.max(108,Math.ceil(48+60*fontScale)),split?available:available-2*(slot+gap)));
  const stackIcon=middle<50+twoGlyphs;
  const refresh=<RoundActionKey testID="pending-refresh" icon="reset" label="刷新本机任务状态" onPress={onRefresh}/>;
  const refill=<GenerateActionKey testID="pending-regenerate" text="重新生成" accessibilityHint="仅把提示词带回首页，不提交生成"
    onPress={onRefill} wrapLabel stackIcon={stackIcon} style={{width:middle}}/>;
  const forget=<RoundActionKey testID="pending-forget" icon="trash" label="放弃本机记录" accessibilityHint="需要先确认，不会取消服务商任务"
    danger onPress={onForget}/>;
  return <View testID="pending-actions" style={z.verificationActions} onLayout={e=>setTrackWidth(e.nativeEvent.layout.width)}>
    {split?<>
      {refill}
      <View testID="pending-secondary-row" style={z.verificationSecondary}>{refresh}{forget}</View>
    </>:<View testID="pending-action-row" style={[z.verificationRow,{gap}]}>{refresh}{refill}{forget}</View>}
  </View>;
}

export function PendingPanel({pending,canRetrieve,onRetrieve,onForget,onRefresh,onRefill,onClose}){
  const [expanded,setExpanded]=useState(false);
  const t=useInk(),can=canClaim(pending),refill=canRefillJob(pending),{label,detail,diagnostic}=describeJob(pending),prompt=taskPrompt(pending);
  const actions=refill?<PendingVerificationActions onRefresh={onRefresh} onRefill={onRefill} onForget={onForget}/>:<View style={z.pendingActions} testID="pending-actions">
    {can?<Action text={pending.phase==='remote'?'仅续查此任务':pending.phase==='local'?'保存已有原图':'仅取回原图'} icon="download" testID="pending-retrieve" kind="primary" disabled={!canRetrieve} onPress={onRetrieve}/>:<Action compact text="刷新本机任务状态" testID="pending-refresh" onPress={onRefresh}/>}
    {!liveJob(pending)&&<Action compact text="放弃本机记录" testID="pending-forget" kind="danger" onPress={onForget}/>}
  </View>;
  return <Sheet title={label} onClose={onClose} testID="pending-sheet" footer={actions}>
    {!!diagnostic&&<View style={z.pendingCause} testID="pending-cause">
      <Text accessibilityRole="header" testID="pending-cause-source" style={[Type.label,{color:t.ink}]}>{diagnostic.label}</Text>
      {!!diagnostic.code&&<Text testID="pending-cause-code" style={[Type.caption,{color:t.muted}]}>{diagnostic.code}</Text>}
      {!!diagnostic.reason&&<Text testID="pending-cause-reason" style={[Type.body,{color:t.ink}]}>{diagnostic.reason}</Text>}
    </View>}
    <Note>{detail}</Note>
    {refill&&<Caption>重新生成仅把提示词带回首页，不会提交或删除原任务。</Caption>}
    {!!pending.remoteId&&<Caption>服务商单号：{pending.remoteId}</Caption>}
    {!!pending?.meta?.model&&<Caption>{pending.meta.model}</Caption>}
    {!!prompt&&<View style={z.pendingPrompt}>
      <Action compact kind="plain" text={expanded?'收起原提示词':'展开原提示词'} testID="pending-toggle-prompt" onPress={()=>setExpanded(v=>!v)}/>
      <Text selectable={expanded} testID="pending-prompt" style={[Type.body,{color:t.ink}]} numberOfLines={expanded?undefined:3}>{prompt}</Text>
    </View>}
  </Sheet>;
}
export function ConfirmPanel({provider,profile,refs,mode,onSubmit,onClose,queued=false}){
  let origin='';try{origin=new URL(profile.baseUrl).origin;}catch{}
  const params=[origin,profile.size,profile.ratio,mode.outputFormat==='gif'?'GIF':null].filter(Boolean).join(' · ');
  return <Sheet title={queued?'确认加入队列':'提交这次生成？'} testID="generate-confirm" onClose={onClose}>
    <Body>{getProvider(provider).shortLabel} · {profile.model}</Body>
    {!!params&&<Caption>{params}</Caption>}
    <Note>{refs.length?`将发送当前描述及 ${refs.length} 张草稿参考图（含已应用的标注）。`:'只发送当前文字描述，不上传图片。'}{'服务商可能计费；确认后由本机执行，不会自动重新下单。'}</Note>
    <View style={z.space}><Action text={queued?'确认加入队列':'确认生成'} kind="primary" icon="spark" testID="generate-submit" onPress={onSubmit}/></View>
  </Sheet>;
}
const z=StyleSheet.create({
  space:{marginTop:12,marginBottom:8},flex:{flex:1,minWidth:0},primary:{flex:1,minWidth:112},row:{flexDirection:'row',alignItems:'center',gap:9},wrap:{flexWrap:'wrap'},
  title:{...Type.value,marginBottom:3},caption:Type.caption,ref:{paddingVertical:8},
  verificationActions:{alignItems:'center',gap:4},
  verificationRow:{direction:'ltr',flexDirection:'row',alignItems:'center',justifyContent:'center'},
  verificationSecondary:{direction:'ltr',width:'100%',flexDirection:'row',flexWrap:'wrap',justifyContent:'center',columnGap:8,rowGap:4},
  pendingActions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:4},pendingCause:{gap:3,marginBottom:10},pendingPrompt:{marginTop:8,gap:4},
  thumbButton:{width:56,height:56},thumb:{width:56,height:56,borderRadius:14},
  empty:{paddingVertical:12,flexDirection:'row',alignItems:'flex-start',gap:12},lensPreview:{height:125,borderRadius:14,overflow:'hidden',marginBottom:16},previewImage:{width:'100%',height:'100%'},
  historyList:{flex:1,marginTop:8},historyItem:{minHeight:56,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:8},histThumb:{height:56,width:56,borderRadius:14}
});
