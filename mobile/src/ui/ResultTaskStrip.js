import React,{useRef,useState} from 'react';
import {Animated,Image,ScrollView,StyleSheet,Text,View} from 'react-native';
import {Action,Frost,Type,useInk,useMotionProgress} from './kit';
import {GoTap} from './goWorkPrimitives';
import {getProvider} from '../core/providers';
import {describeJob,liveJob} from './jobs';
import {dateLabel,shortModel,summarizeError,timeLabel} from './model';

const FEATHER=40,GAP=6,RADIUS=20;
const idOf=obj=>obj?.id??obj?.requestId??obj?.taskId??obj?.queueId;

export function resultTaskRows({jobs=[],pending,stage,activeMeta,failure,queued=[],ready,completedIds=new Set()}) {
  const rows=[],seen=new Set(completedIds);
  for(const job of [...jobs].sort((a,b)=>Number(liveJob(b))-Number(liveJob(a)))){
    if(job?.id==null||job.id===''||seen.has(String(job.id)))continue;
    seen.add(String(job.id));
    rows.push({key:`job-${job.id}`,jobId:job.id,remoteId:job.remoteId,meta:{...job.meta,provider:job.provider||job.meta?.provider},startedAt:job.startedAt,requestMs:job.requestMs,...describeJob(job)});
  }
  const pendingId=idOf(pending)??idOf(pending?.meta);
  const activeId=idOf(activeMeta)??pendingId;
  const failureId=idOf(failure)??idOf(failure?.meta);
  const matchedWaiting=failureId!=null&&queued.some(item=>item?.id!=null&&String(item.id)===String(failureId));
  if(!rows.length){
    const retrieve=stage==='retrieving';
    if(stage&&(activeId==null||!seen.has(String(activeId)))){
      rows.push({key:'current',label:retrieve?'正在取回原图':'正在生成',meta:activeMeta||pending?.meta,
        detail:retrieve?'正在下载并保存原图，不会再次提交生成。':'已提交给通道，正在等待响应。'});
    }else if(ready&&pending&&(pendingId==null||!seen.has(String(pendingId)))){
      const download=pending.phase==='download';
      rows.push({key:'current',pendingId,label:download?'原图待取回':'任务待核实',tone:download?null:'warn',meta:pending.meta,
        startedAt:pending.startedAt,requestMs:pending.requestMs,
        detail:download?'已有原图地址；只取回原图，不会再次生成。':'无法确认是否已完成或计费。请先向服务商核实；应用不会自动重发。',primary:download?'取回':'核实'});
    }else if(failure&&!matchedWaiting&&(failureId==null||!seen.has(String(failureId)))){
      rows.push({key:'failure',label:'本次任务未完成',tone:'red',meta:failure,
        detail:summarizeError(failure,'本次任务未完成，请先核实记录。')});
    }
  }
  // One visible card per receipt, even if the waiting inbox still exposes it during hand-off.
  for(const id of [pendingId,stage?activeId:null])if(id!=null)seen.add(String(id));
  for(const item of queued) {
    if(item?.id==null||seen.has(String(item.id)))continue;
    seen.add(String(item.id));
    const paused=item.state==='paused',invalid=!!item.invalid;
    const previousFailure=matchedWaiting&&String(item.id)===String(failureId)?summarizeError(failure,'上次派发未完成。'):null;
    const detail=invalid?`${summarizeError({message:item.reason},'配置或参考图已不可用。')} 此任务尚未提交，只能取消。`:
      paused?'尚未提交。可取消，或单独确认提交这笔任务。':'尚未提交给生成服务，可以取消。';
    rows.push({key:`queued-${item.id}`,queueId:item.id,paused,invalid,
      label:invalid?'无法派发 · 未提交':paused?'暂停派发 · 未提交':'排队中 · 未提交',
      tone:invalid||previousFailure?'warn':'muted',meta:item.meta,detail:[previousFailure,detail].filter(Boolean).join(' ')});
  }
  return rows;
}

// A stretchable alpha ramp, not per-row fills. The shared tint matches the page backdrop.
const feather=require('./ResultFeather.png');

function TaskCard({row,open,onToggle,onPrimary,onCancel,onResume,busy,stackActions,problem}) {
  const t=useInk(),queued=row.queueId!=null;
  const prompt=typeof row.meta?.prompt==='string'?row.meta.prompt.trim():'';
  const model=[row.meta?.provider&&getProvider(row.meta.provider)?.shortLabel,row.meta?.model&&shortModel(row.meta.model)].filter(Boolean).join(' · ');
  const preview=prompt||model;
  const at=row.meta?.startedAt??row.startedAt??row.meta?.at;
  const metadata=[prompt?model:null,at!=null?dateLabel(at):null,row.requestMs!=null?`生成 ${timeLabel(row.requestMs)}`:null].filter(Boolean).join(' · ');
  const buttonLabel=queued?`取消未提交任务${preview?`：${preview.slice(0,90)}`:''}`:`${row.primary==='取回'?'处理取回':row.primary||'查看'}任务${preview?`：${preview.slice(0,90)}`:''}`;
  const mainAction=queued&&onCancel?<Action kind="plain" compact text="取消" accessibilityLabel={buttonLabel} testID={`results-cancel-queued-${row.queueId}`} disabled={busy} onPress={onCancel}/>:
    !queued&&row.primary&&onPrimary?<Action kind="plain" compact text={row.primary} accessibilityLabel={buttonLabel} testID={row.jobId!=null?`results-pending-${row.jobId}`:'results-pending'} disabled={busy} onPress={onPrimary}/>:null;
  return <View testID={queued?`results-queued-${row.queueId}`:row.jobId!=null?`results-job-${row.jobId}`:'results-task'} style={[s.card,{backgroundColor:t.sheet+'d9'}]}>
    <Frost radius={RADIUS} variant="panel" lift={0}/>
    <View style={s.head}>
      <GoTap radius={RADIUS} style={s.grow} faceStyle={s.face} onPress={onToggle}
        accessibilityLabel={[row.label,preview?.slice(0,120)].filter(Boolean).join('，')}
        accessibilityHint={open?'收起任务详情':'展开任务详情'} testID={`results-detail-${row.key}`}>
        <Text accessibilityLiveRegion={queued?'none':'polite'} testID={queued?`results-queued-state-${row.queueId}`:row.jobId!=null?`results-job-state-${row.jobId}`:'results-task-state'}
          style={[Type.label,{color:t[row.tone]||t.ink}]}>{row.label}</Text>
        {!!preview&&<Text style={[Type.caption,{color:t.muted}]} numberOfLines={1}>{preview}</Text>}
      </GoTap>
      {!stackActions&&mainAction}
    </View>
    {(stackActions&&mainAction||onResume)&&<View style={s.actions}>
      {stackActions&&mainAction}
      {onResume&&<Action kind="plain" compact text="确认提交这笔" testID={`results-resume-${row.queueId}`} disabled={busy} onPress={onResume}/>}
    </View>}
    {problem&&<Text accessibilityLiveRegion="polite" style={[Type.caption,s.problem,{color:t.red}]}>{problem}</Text>}
    {open&&<View style={s.detail} testID={`results-expanded-${row.key}`}>
      {row.diagnostic&&<Text style={[Type.body,{color:t.ink}]}>{[row.diagnostic.label,row.diagnostic.code,row.diagnostic.reason].filter(Boolean).join('\n')}</Text>}
      <Text style={[Type.body,{color:t.ink}]}>{row.detail}</Text>
      {!!row.remoteId&&<Text selectable style={[Type.caption,{color:t.muted}]}>服务商单号：{row.remoteId}</Text>}
      {!!preview&&<Text style={[Type.caption,{color:t.muted}]} numberOfLines={3}>{preview}</Text>}
      {!!metadata&&<Text style={[Type.caption,{color:t.muted}]}>{metadata}</Text>}
    </View>}
  </View>;
}

export default function ResultTaskStrip({rows,ready,onPending,onCancelQueued,onResumeQueued,busy,viewportHeight,bottomClearance=0,width,fontScale=1,hasWorks,scrolled,onHeight}) {
  const t=useInk(),[expanded,setExpanded]=useState(null),[height,setHeight]=useState(0),[contentHeight,setContentHeight]=useState(null);
  const [awaiting,setAwaiting]=useState([]),[problems,setProblems]=useState({}),locks=useRef(new Set());
  const opacity=useMotionProgress(hasWorks&&scrolled,160);
  const invoke=async(key,fn)=>{
    if(busy||locks.current.has(key))return;
    locks.current.add(key);setAwaiting(a=>[...a,key]);setProblems(p=>({...p,[key]:null}));
    try{await fn();}catch{setProblems(p=>({...p,[key]:'操作没有完成；请核对本机任务状态。'}));}
    finally{locks.current.delete(key);setAwaiting(a=>a.filter(x=>x!==key));}
  };
  if(!rows.length)return null;
  // Cap the entire deck, not each row. Long labels and extra tasks can scroll without
  // shrinking touch targets or taking over the album/search on short viewports.
  const maxHeight=Math.max(0,Math.min(208,Math.floor(viewportHeight*.35),viewportHeight-bottomClearance-32));
  const visibleHeight=Math.min(height,maxHeight);
  const scrollable=contentHeight==null||contentHeight>visibleHeight+1;
  const stackActions=width/fontScale<195;
  const layout=event=>{
    const next=event.nativeEvent.layout.height;
    setHeight(next);onHeight?.(next);
  };
  return <View testID="results-task-strip" pointerEvents="box-none" style={s.overlay}>
    {hasWorks&&visibleHeight>0&&<View testID="results-task-feather" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
      style={[s.feather,{height:visibleHeight+FEATHER}]}>
      <Animated.View style={[StyleSheet.absoluteFillObject,{opacity:typeof opacity==='number'?.72+opacity*.28:opacity.interpolate({inputRange:[0,1],outputRange:[.72,1]})}]}>
        <View testID="results-task-veil" style={{height:visibleHeight,backgroundColor:t.top}}/>
        <Image source={feather} accessible={false} fadeDuration={0} resizeMethod="scale" resizeMode="stretch" style={[s.featherImage,{tintColor:t.top}]}/>
      </Animated.View>
    </View>}
    <ScrollView testID="results-task-scroll" pointerEvents={scrollable?'auto':'box-none'} onLayout={layout} onContentSizeChange={(_,h)=>setContentHeight(h)} style={[s.frame,{maxHeight}]}
      keyboardShouldPersistTaps="handled" scrollEnabled={scrollable} nestedScrollEnabled showsVerticalScrollIndicator={scrollable} overScrollMode="never" contentContainerStyle={s.stack}>
      {rows.map(row=><TaskCard key={row.key} row={row} open={expanded===row.key} stackActions={stackActions}
        onToggle={()=>setExpanded(key=>key===row.key?null:row.key)} busy={busy||awaiting.includes(row.key)} problem={problems[row.key]}
        onPrimary={onPending&&(()=>invoke(row.key,()=>onPending(row.jobId??row.pendingId)))}
        onCancel={onCancelQueued&&(()=>invoke(row.key,()=>onCancelQueued(row.queueId)))}
        onResume={ready&&row.paused&&!row.invalid&&onResumeQueued?()=>invoke(row.key,()=>onResumeQueued(row.queueId)):undefined}/>)}
    </ScrollView>
  </View>;
}

const s=StyleSheet.create({
  overlay:{position:'absolute',top:0,left:0,right:0,zIndex:2},frame:{marginHorizontal:16},feather:{position:'absolute',top:0,left:0,right:0},
  featherImage:{width:'100%',height:FEATHER},stack:{gap:GAP,paddingVertical:GAP},card:{borderRadius:RADIUS},head:{flexDirection:'row',alignItems:'center',paddingRight:6},
  grow:{flex:1,minWidth:0},face:{paddingVertical:6,paddingHorizontal:14,minHeight:44,justifyContent:'center'},
  actions:{flexDirection:'row',flexWrap:'wrap',paddingHorizontal:4},detail:{paddingHorizontal:14,paddingBottom:10,gap:4},problem:{paddingHorizontal:14,paddingBottom:8},
});
