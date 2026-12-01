import React, {useCallback, useEffect, useRef, useState} from 'react';
import {AppState, Keyboard, StatusBar, ToastAndroid, useWindowDimensions, View} from 'react-native';
import {AppDialog,useAppDialog} from './AppDialog';
import {dockClearance} from './tabPhysics';
import {getProvider, validateProviderPatch} from '../core/providers.js';
import {fileGenerationPlan} from '../core/filePlan.js';
import * as storage from '../bridge/studio';
import {Ink, Sheet, useInk} from './kit';
import {ChannelPage} from './HomeSides';
import {GoSheetHost} from './GoSheet';
import Home from './Home';
import Viewer from './Viewer';
import SettingsPanel from './SettingsPanel';
import TabBar from './TabBar';
import Results from './Results';
import SceneFrame from './SceneFrame';
import AcrylicLayer from './Acrylic';
import {useDestinations} from './useDestinations';
import {ConfirmPanel, LensPanel, ParamPanel, PendingPanel, RefPanel} from './Panels';
import {appendRefs, buildInput, capabilities, cleanSettings, mergeMarked, summarizeError} from './model';
import {applyLensText, lensInfo} from './camera';
import {adoptInspiration, appendText, createDraftWriter, emptyDraft, restoreDraft, undoInspiration, withoutRef, withText} from './draft';
import {canClaim, canRefillJob, journalJobs, liveJob, sameJobs, taskPrompt} from './jobs';

const say = text => ToastAndroid.show(text, ToastAndroid.LONG);
const params = ['provider', 'ratio', 'size', 'model', 'options'];
// Native journal snapshots contain only acyclic JSON. Compare by value, not key order.
function sameJournalValue(a,b) {
  if(a===b)return true;
  if(a==null||b==null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&sameJournalValue(a[k],b[k]));
}
const hasParentFile = (d, item) => item && d.refs.some(r => r.file === item.media?.file || r.originFile === item.media?.file);
function Chrome({children, booting}) {
  const t = useInk();
  return <GoSheetHost reducedMotion={t.reduced} fluidMotion={t.fluid}><View style={{flex:1, backgroundColor:t.bg}} pointerEvents={booting ? 'none' : 'auto'}>
    <StatusBar translucent={false} barStyle={t.dark?'light-content':'dark-content'} backgroundColor={t.top}/>
    <AcrylicLayer variant="ambient" radius={0} tone={t.tone} dark={t.dark}/>{children}
  </View></GoSheetHost>;
}

export default function Studio({LibraryPanel, InspirationPage, api = storage}) {
  const [settings, setSettings] = useState(cleanSettings), cfg = useRef(settings);
  const [draft, setDraft] = useState(emptyDraft), local = useRef(draft);
  const [history, setHistory] = useState([]), works = useRef(history);
  const [jobs,setJobs]=useState([]), jobRows=useRef([]);
  const [ready, setReady] = useState(false), hydrated = useRef(false);
  const [booting, setBooting] = useState(true), bootLock = useRef(false);
  const [route,navigate]=useState(null);
  const alive=useRef(true),cfgTail=useRef(Promise.resolve()),seq=useRef(0);
  // Local key lookup may finish after the user leaves. Invalidate the preflight
  // independently from the later, one-use paid confirmation ticket.
  const approvedOnce=useRef(null),preparing=useRef(null),approvedDraft=useRef(null);
  const [waiting,setWaiting]=useState([]), waitingRef=useRef([]), queueRevision=useRef(0);
  const foreground=useRef(!AppState.currentState||AppState.currentState==='active'),[visible,setVisible]=useState(foreground.current);
  const accepting=useRef(false),backgroundEpoch=useRef(0),claiming=useRef(new Set());
  const close=useCallback(()=>{preparing.current=null;approvedOnce.current=null;approvedDraft.current=null;navigate(null);},[]);
  const dialog=useAppDialog(),viewerDialog=useAppDialog();
  const problem=(err,title='操作未完成',scope=dialog)=>void scope.show({title,message:summarizeError(err),notice:true});
  const confirm=(title,message,confirmLabel,destructive=false,scope=dialog)=>scope.show({title,message,confirmLabel,destructive});
  const safeAction=(fn,scope=dialog)=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(e=>{if(alive.current)problem(e,undefined,scope);});
  const resultsBackRef=useRef(null);
  const tabs=useDestinations(!!route||!!dialog.request||!!viewerDialog.request,close,dialog.show,resultsBackRef), page=tabs.page;
  const inspirationTop=useRef(null);
  const getInspirationTop=useCallback(()=>page==='inspiration'&&!route&&!booting&&foreground.current?inspirationTop.current:null,[page,route,booting]);
  const writerRef = useRef(null);
  if (!writerRef.current) writerRef.current = createDraftWriter(api.saveDraft, e => {if (alive.current) say(summarizeError(e, '草稿暂未保存，请检查手机空间。'));});
  const writer = writerRef.current;

  function change(fn, immediate = false) {
    if (!hydrated.current) throw Error('请先重新读取本机工作台。');
    const next = fn(local.current);
    local.current = next; setDraft(next); writer.change(next, immediate);
    return next;
  }
  function setJournal(data) {
    const items=Array.isArray(data.history)?data.history:[], next=journalJobs(data);
    // Album rows are bounded native JSON metadata, not pixels. Keep unchanged rows stable on polls,
    // but publish a changed file/thumbnail or prompt even if its local work ID stays the same.
    if(items.length!==works.current.length||items.some((row,i)=>!sameJournalValue(row,works.current[i]))){works.current=items;setHistory(items);}
    if(!sameJobs(jobRows.current,next)){jobRows.current=next;setJobs(next);}
    navigate(old=>old?.name==='pending'&&!next.some(r=>r.id===old.id)?null:old);
  }
  function keepWaiting(entries){++queueRevision.current;waitingRef.current=entries;if(alive.current)setWaiting(entries);}
  async function readWaiting(){
    const revision=++queueRevision.current,entries=await api.loadWaiting();
    if(alive.current&&revision===queueRevision.current)keepWaiting(entries);
  }
  async function boot() {
    if (bootLock.current) return;
    bootLock.current = true; setBooting(true);
    try {
      const [state, saved, queue] = await Promise.all([api.state(), api.loadDraft(), api.loadWaiting()]);
      if (!alive.current) return;
      const config = cleanSettings(state.settings); cfg.current = config; setSettings(config); setJournal(state);
      keepWaiting(queue);
      const restored = restoreDraft(saved, works.current);
      local.current = restored.draft; setDraft(restored.draft); hydrated.current = true; setReady(true);
      if (restored.missing) {
        writer.change(restored.draft, true);
        say(`有 ${restored.missing} 张本机参考图已不可用，草稿中的编号已调整。`);
      }
    } catch (e) {if (alive.current) {hydrated.current = false; setReady(false); problem(e, '未能读取本机工作台');}}
    finally {bootLock.current = false; if (alive.current) setBooting(false);}
  }
  async function refresh(includeWaiting=true) {
    if(!hydrated.current)return;
    const ticket=++seq.current,[state]=await Promise.all([api.state(),includeWaiting?readWaiting():undefined]);
    if(alive.current&&ticket===seq.current)setJournal(state);
    return state;
  }
  useEffect(() => {
    alive.current = true; void boot();
    const sub = AppState.addEventListener('change', next => {
      const was=foreground.current;foreground.current=next==='active';setVisible(foreground.current);
      // Android's host resume claims existing receipts; JS only refreshes what is shown.
      if(foreground.current){if(hydrated.current)void refresh().catch(e=>say(summarizeError(e)));}
      else {if(was)++backgroundEpoch.current;dialog.dismiss();viewerDialog.dismiss();preparing.current=null;approvedOnce.current=null;approvedDraft.current=null;navigate(old=>old?.name==='confirm'?null:old);if(hydrated.current)void writer.flush().catch(()=>{});}
    });
    return () => {alive.current = false; sub.remove(); if (hydrated.current) void writer.flush().catch(()=>{});};
  }, []);

  const activeWork=jobs.some(liveJob);
  const watching=activeWork||jobs.some(row=>row.retryScheduled===true);
  useEffect(()=>{
    if(!ready||!visible||!watching)return;
    let stopped=false,timer;
    async function tick(){try{if(foreground.current)await refresh(false);}catch{/* Temporary read failure; keep the last known jobs. */}
      finally{if(!stopped)timer=setTimeout(tick,activeWork?1500:5000);}}
    timer=setTimeout(tick,250);return ()=>{stopped=true;clearTimeout(timer);};
  },[ready,visible,watching,activeWork]);
  const id = settings.provider, profile = settings.providers[id], cap = capabilities(id, profile, settings.modes[id]);

  function configure(update, persist=api.settings) {
    if (!hydrated.current) return Promise.reject(Error('请先读取本机设置。'));
    const commit = cfgTail.current.catch(()=>{}).then(async () => {
      const next = cleanSettings(update(cfg.current));
      await persist(next); cfg.current = next; if (alive.current) setSettings(next);
    });
    cfgTail.current = commit; return commit;
  }
  const patchProfile = (config, provider, next) => ({...config, providers:{...config.providers, [provider]:next}});
  function choose(field, value) {
    return configure(config => {
      if (field === 'provider') {
        if (!getProvider(value)) throw Error('请选择有效的通道。');
        return {...config, provider:value};
      }
      return patchProfile(config, id, validateProviderPatch(getProvider(id), config.providers[id], {[field]:value}));
    });
  }
  function updateMode(value, quality, layout={}) {
    const patch={quality};
    if(layout.ratio!==undefined)patch.ratio=layout.ratio;
    if(layout.size!==undefined)patch.size=layout.size;
    return configure(config => ({...patchProfile(config, id, validateProviderPatch(getProvider(id), config.providers[id], patch)),
      modes:{...config.modes, [id]:value}}));
  }
  function open(name, extras = {}) {
    if (!hydrated.current) {if (!bootLock.current) void boot(); return;}
    if (name !== 'confirm') {preparing.current=null;approvedOnce.current=null;approvedDraft.current=null;}
    Keyboard.dismiss(); navigate({name, ...extras});
  }
  // A picker can call onClose after onPrompt already moved the user home.
  // Only pop the route that actually owns this close callback.
  const back = () => navigate(old => old === route ? (old?.back || null) : old);
  const showViewer = (media, item, initialMark = false, backTo = null, album = null) => open('viewer', {media, item, initialMark, back:backTo, album});
  const showLibrary = tab => open('library', {tab,...(route?.name==='inspiration'?{back:{name:'inspiration'}}:{})});
  const availableCap = () => {
    const c = cfg.current, p = c.provider;
    return capabilities(p, c.providers[p], c.modes[p]);
  };
  function addMedia(items, allowExisting = false) {
    if (!items?.length) return false;
    const d = local.current, result = appendRefs(d.refs, items, availableCap().maxRefs);
    const duplicate = items.length === 1 && d.refs.some(r => r.file === items[0]?.file);
    if (result.added) change(v => ({...v, refs:result.refs, focusId:''}), true);
    if (result.message) say(result.message);
    return !!result.added || (allowExisting && duplicate);
  }
  async function pickMedia() {if (addMedia(await api.pick())) open('refs');}
  async function addSample() {if (addMedia([await api.sample()])) open('refs');}
  function returnToEditor(){tabs.jump('home');}
  function adopt(text) {
    change(d=>adoptInspiration(d,text),true);returnToEditor();return true;
  }
  async function libraryPrompt(text, options) {
    // Advanced library explicitly says append. Main gallery explicitly fills the editor.
    const ratio = options?.ratio, currentCap = availableCap();
    appendText(local.current, text);
    if (ratio && !currentCap.pixelSize && currentCap.ratios.includes(ratio)) await choose('ratio', ratio);
    else if (ratio) say('已保留当前模型的画幅设置。');
    change(v=>appendText(v, text), true);returnToEditor();return true;
  }
  function adoptReference(media){if(!addMedia([media],true))return false;returnToEditor();return true;}
  function removeRef(i) {
    change(v=>{
      const next = withoutRef(v, i);
      if (!hasParentFile(next, works.current.find(it=>it.id === next.parentId))) next.parentId='';
      return next;
    }, true);
  }
  async function editItem(item) {
    if (!addMedia([item.media], true)) throw Error('无法把此原图加入草稿。请检查图片格式、大小及当前模型参考上限。');
    change(v=>({...v, parentId:item.id, focusId:item.id}), true);
    tabs.jump('home');say('原图已加入草稿。写下想改的地方，再确认生成。');
  }
  async function mark(media, points, item) {
    if (media.isMarked) throw Error('这是已合成的编号图。请从未标注的原图重新标注，以免编号重叠。');
    const source = media.file, max = availableCap().maxRefs;
    if (max === 0) throw Error('当前模型不接受参考图，请更换模型。');
    const marked = await api.annotate(source, points.map(({x,y,text})=>({x,y,text:text.trim()})));
    let replace = false;
    try {mergeMarked(local.current.refs, marked, source, points, max);}
    catch (e) {
      if (!local.current.refs.some(r=>r.file===source)) throw e;
      if (!await confirm('用编号副本替换这张草稿参考？', '当前参考名额或容量不足。只替换本次标注的原图位置，其他手工参考和原图文件不变。', '替换此参考',false,viewerDialog)) return;
      replace = true;
    }
    change(v=>{
      const index = replace ? v.refs.findIndex(r=>r.file===source) : -1;
      const base = index < 0 ? v.refs : v.refs.filter((_,i)=>i!==index);
      const merged = mergeMarked(base, marked, source, points, availableCap().maxRefs);
      if (index >= 0) {merged.refs.splice(merged.refs.indexOf(merged.media),1); merged.refs.splice(index,0,merged.media);}
      return {...v, refs:merged.refs, parentId:item?.id || v.parentId, focusId:''};
    }, true);
    tabs.jump('home');open('refs');say('编号副本和修改说明已加入草稿，尚未提交。');
  }
  function markOrView(media, direct) {
    if (direct && media.isMarked) {
      const original = local.current.refs.find(r=>r.file===media.originFile) || works.current.find(it=>it.media?.file===media.originFile)?.media;
      if (!original) {say('请重新选择未标注的原图后再标注。'); return;}
      media = original;
    }
    showViewer(media, works.current.find(it=>it.media?.file===media.file), direct, {name:'refs'});
  }
  async function deleteWorks(ids) {
    const wanted=new Set(ids);
    // Let native see even the latest debounced draft before retiring private media.
    await writer.flush();
    const removed=await api.removeWorks([...wanted]); // A rejected transaction does not change the visible album.
    if(!alive.current)return removed;
    ++seq.current; // Ignore a poll issued before the durable removal.
    const keep=works.current.filter(it=>!wanted.has(it.id)); // A requested ID already absent on disk is absent here too.
    works.current=keep;setHistory(keep);
    const before=local.current;
    const parentId=wanted.has(before.parentId)?'':before.parentId,focusId=wanted.has(before.focusId)?'':before.focusId;
    // A draft uses its references independently of the gallery: preserve slots, annotations, text and undo.
    if(parentId!==before.parentId||focusId!==before.focusId)change(v=>({...v,parentId,focusId}),true);
    return removed;
  }
  async function deleteItem(item) {
    if (!await confirm('删除本机作品？', '将移除本机作品。已另存到系统相册的图片不受影响。', '删除', true,viewerDialog)) return;
    await deleteWorks([item.id]);if(alive.current)tabs.jump('results');
  }
  async function newDraft() {
    // Active snapshots are immutable; starting another draft does not cancel them.
    const d = local.current;
    if ((d.prompt || d.refs.length || d.focusId || d.lens.enabled) && !await confirm('新建空白草稿？', '清空当前描述、参考图、镜头和续创关系。已保存作品、通道设置和待取回记录不变。', '新建草稿')) return;
    change(emptyDraft, true); close(); say('已新建草稿。');
  }
  async function refillJob(jobId) {
    const epoch=backgroundEpoch.current, before=local.current;
    const latest=()=>jobRows.current.find(row=>row.id===jobId);
    const row=latest(), prompt=taskPrompt(row);
    if(!foreground.current||!canRefillJob(row))return;
    if(before.prompt.trim()&&before.prompt!==prompt&&!await confirm('替换当前草稿的提示词？',
      '当前提示词将被这笔任务的原提示词替换；参考图、镜头和通道设置不变。不会提交新任务，也不会删除原任务。','仅回填提示词'))return;
    const now=latest();
    if(!alive.current||!foreground.current||epoch!==backgroundEpoch.current||local.current!==before||!canRefillJob(now)||taskPrompt(now)!==prompt)return;
    if(before.prompt!==prompt){
      // Unlike ordinary typing, this copies the complete paid prompt. It may
      // exceed the editor limit when the original request included annotations.
      change(({undoPrompt,...draft})=>({...draft,prompt}),true);
    }
    close();returnToEditor();
    say(before.refs.length||Number(row.meta?.referenceCount)>0||/@参考图\s*\d+/.test(prompt)?'已回填提示词，参考图未更改，请核对后再手动生成。':'已回填提示词，尚未提交生成。');
  }
  async function prepare() {
    if (!ready || !hydrated.current) {void boot(); return;}
    if (!foreground.current || accepting.current || preparing.current || approvedOnce.current) return;
    if (waitingRef.current.length>=8) {say('已有 8 笔未提交记录，可在作品页取消不需要的任务。');return;}
    const d = local.current, settingsAtTap = cfg.current;
    const input = buildInput({prompt:d.prompt, profile, mode:cap.mode, refs:d.refs});
    const ticket = {}; preparing.current = ticket;
    const currentTap = () => alive.current && preparing.current === ticket && local.current === d && cfg.current === settingsAtTap && foreground.current;
    try {
      // Read only a boolean from the local origin-bound vault. Browsing the
      // studio or previewing prompts has no reason to query credentials.
      const present = await api.keyStatus(id, profile.baseUrl);
      if (!currentTap()) return;
      if (!present) {
        void dialog.show({title:'未提交生成',message:'当前通道还没有可用的 Key。请在「设置 → 通道连接」中保存后再试。草稿保留，未发送请求。',notice:true});
        return;
      }
      fileGenerationPlan(id, profile, input, d.refs);
      const parentId = hasParentFile(d, works.current.find(it=>it.id===d.parentId)) ? d.parentId : '';
      const snapshot = {id, profile, mode:cap.mode, input, refs:d.refs, parentId};
      approvedOnce.current=snapshot;approvedDraft.current=d;
      open('confirm',{snapshot});
    } catch(e) { if (currentTap()) problem(e,'未提交生成'); }
    finally { if (preparing.current===ticket) preparing.current=null; }
  }
  // The receipt ACK is durable, not a network result. Release the UI after ACK;
  // each confirmed snapshot is scheduled independently by the native owner.
  function applyAdmission(ticket,ack,editor) {
    if(!ticket||!ack||ack.id!==ticket||!ack.phase)throw Error('未读到匹配的接单记录，请检查作品页，不要重复下单。');
    if(!alive.current)return;
    ++seq.current;keepWaiting(waitingRef.current.filter(it=>it.ticket!==ticket));
    if(ack.phase!=='ready'&&!works.current.some(it=>it.id===ack.id)){
      const next=[...jobRows.current.filter(it=>it.id!==ack.id),ack];jobRows.current=next;setJobs(next);
    }
    // Object identity also protects a new draft whose text happens to be identical.
    if(editor&&local.current===editor&&editor.prompt)change(d=>withText(d,''),true);
  }
  async function syncAfterAction(){
    if(alive.current)try{await refresh();}catch{say('稍后可在作品页重新读取本机任务。');}
  }
  async function accept(snapshot){
    if(accepting.current||!foreground.current||!snapshot||snapshot!==approvedOnce.current)return;
    const editor=approvedDraft.current;
    accepting.current=true;approvedOnce.current=null;approvedDraft.current=null;preparing.current=null;
    try{
      // Consume the one-use foreground confirmation before ANY await. Once handed off,
      // only the native owner may admit/send it; app resume is never a submit trigger.
      const handoff=api.submitConfirmed(snapshot);tabs.jump('results');
      const response=await handoff;
      applyAdmission(response?.ticket,response?.receipt,editor);
    }catch(e){if(alive.current)problem(e,'请核对本机任务');}
    finally{accepting.current=false;await syncAfterAction();}
  }
  async function cancelQueued(ticket){
    if(!ticket||claiming.current.has(ticket))return;
    if(await api.cancelWaiting(ticket))keepWaiting(waitingRef.current.filter(it=>it.ticket!==ticket));else await refresh();
  }
  async function resumeQueued(ticket){
    const row=waitingRef.current.find(it=>it.ticket===ticket),epoch=backgroundEpoch.current;
    if(!row||row.invalid||claiming.current.has(ticket)||!foreground.current)return;
    claiming.current.add(ticket);
    try{
      if(!await confirm('提交这笔尚未发出的任务？','仅执行这一笔已保存的描述与参数，服务商可能计费。其他待发记录不会跟随提交。','确认提交'))return;
      if(!alive.current||epoch!==backgroundEpoch.current||!foreground.current||!waitingRef.current.some(it=>it.ticket===ticket&&!it.invalid))return;
      applyAdmission(ticket,await api.generateQueued(ticket,row.snapshot),null);
    }finally{claiming.current.delete(ticket);await syncAfterAction();}
  }
  async function claim(id){
    if(!foreground.current||claiming.current.has(id)||!canClaim(jobRows.current.find(r=>r.id===id)))return;
    claiming.current.add(id);try{await api.retrieveJob(id);}finally{claiming.current.delete(id);await syncAfterAction();}
  }
  async function forget(id){
    const row=jobRows.current.find(r=>r.id===id),epoch=backgroundEpoch.current;
    if(!row||liveJob(row)||!foreground.current||claiming.current.has(id))return;
    claiming.current.add(id);
    try{
      if(!await confirm('放弃这笔本机任务？','只移除本机记录，不撤销服务商订单，也不会退款。放弃后不能再用这条本机记录取回原图。','放弃记录',true))return;
      const latest=jobRows.current.find(r=>r.id===id);
      if(!alive.current||!foreground.current||epoch!==backgroundEpoch.current||!latest||liveJob(latest))return;
      await api.forgetJob(id);await refresh();
    }finally{claiming.current.delete(id);}
  }
  const active=jobs.find(liveJob),stage=active?(['remote','downloading','local'].includes(active.phase)?'retrieving':'generating'):'';
  const queued=waiting.filter(it=>!jobs.some(j=>j.id===it.ticket)&&!history.some(w=>w.id===it.ticket)).map(({ticket,createdAt,snapshot,invalid,reason})=>({id:ticket,invalid,reason,state:'paused',meta:{provider:snapshot?.id,model:snapshot?.profile?.model,prompt:snapshot?.input?.prompt,startedAt:createdAt}}));
  const pending=jobs.find(j=>!liveJob(j))||queued[0]||null,selected=jobs.find(j=>j.id===route?.id);
  const s = {refs:draft.refs,profile,provider:id,prompt:draft.prompt,
    setPrompt:text=>{if(hydrated.current)change(v=>withText(v,text));},stage,pending,ready,booting,
    adoption:typeof draft.undoPrompt==='string'?{canUndo:true}:null,onUndoAdoption:safeAction(()=>change(undoInspiration,true)),
    lens:lensInfo(draft.lens),mode:cap.mode,cap,onNewDraft:safeAction(newDraft),onTask:()=>tabs.select('results')};
  const name=route?.name, scene={serial:tabs.serial,direction:tabs.direction};
  const {width,fontScale}=useWindowDimensions();
  const floating=page==='inspiration'||page==='results', listInset=dockClearance(width,fontScale);
  return <Ink settings={settings}><Chrome booting={booting}>
    {page==='home'&&<SceneFrame active {...scene}><Home s={s} open={open} onOpen={open} onMain={safeAction(prepare)} overlay={!!route}/></SceneFrame>}
    {page==='results'&&<SceneFrame active {...scene}><Results history={history} jobs={jobs} ready={ready} queued={queued} onResumeQueued={safeAction(resumeQueued)} onCancelQueued={safeAction(cancelQueued)} bottomInset={listInset}
      active={visible&&!route} resultsBackRef={resultsBackRef} onDeleteWorks={deleteWorks} onShareWork={api.shareImage} onCopyPrompt={api.copyText}
      onRefresh={async()=>{if(!ready)await boot();else await refresh();}} onPending={id=>open('pending',{id})} onView={(item,album)=>showViewer(item.media,item,false,null,album)} onHome={()=>tabs.select('home')}/></SceneFrame>}
    {tabs.seenInspiration&&<SceneFrame active={page==='inspiration'} {...scene}><InspirationPage active={page==='inspiration'} scrollToTopRef={inspirationTop} bottomInset={listInset} onOpenLibrary={showLibrary} onPrompt={adopt}/></SceneFrame>}
    {page==='settings'&&<SceneFrame active {...scene}><SettingsPanel page focusKey={tabs.focusKey} settings={settings} initialProvider={id} onDirty={tabs.onDirty}
      onProfile={(provider,next,key,confirmedOrigin)=>configure(c=>patchProfile(c,provider,next),value=>api.saveConnection(provider,value,key,confirmedOrigin))} onDisplay={patch=>configure(c=>({...c,...patch}))} onClose={()=>tabs.jump('home')}/></SceneFrame>}
    <TabBar active={page} getInspirationTop={getInspirationTop} hasTask={!!stage||!!pending||!!queued.length} onSelect={p=>{if(p!==page)preparing.current=null;tabs.select(p);}} floating={floating}/>
    {name==='channel'&&<Sheet testID="home-channel-sheet" title="通道和模型" stretch scroll={false} dismissBackdrop onClose={close}>
      <ChannelPage s={s} onChoose={choose} onSettings={()=>tabs.jump('settings',true)} onDone={close}/>
    </Sheet>}
    {(name==='inspiration'||route?.back?.name==='inspiration')&&<Sheet testID="home-inspiration-sheet" title="灵感库" stretch scroll={false} dismissBackdrop onClose={close}>
      <InspirationPage active={name==='inspiration'} presentation="drawer" bottomInset={0} onOpenLibrary={showLibrary} onPrompt={adopt}/>
    </Sheet>}
    {params.includes(name)&&<ParamPanel key={name} which={name} s={s} onChoose={choose} onMode={updateMode} onSettings={()=>tabs.jump('settings',true)} onClose={close}/>}
    {(name==='refs'||name==='add-ref')&&<RefPanel key={name} addOnly={name==='add-ref'} refs={draft.refs} cap={cap} onClose={back}
      onAdd={()=>open('add-ref',{back:{name:'refs'}})} onPick={pickMedia} onLibrary={()=>showLibrary('references')} onSample={addSample}
      onView={markOrView} onRemove={removeRef} onMention={safeAction(i=>{change(v=>appendText(v,`@参考图${i+1}`),true);close();})}/>}
    {name==='lens'&&<LensPanel lens={draft.lens} wheelSoundEnabled={settings.wheelSoundEnabled} onClose={close}
      onApply={safeAction(next=>{change(v=>({...withText(v,applyLensText(v.prompt,v.lens,next)),lens:lensInfo(next)}),true);close();})}/>}
    {name==='library'&&<LibraryPanel visible initialTab={route.tab} onClose={back} onPrompt={libraryPrompt} onReference={adoptReference}/>}
    {name==='viewer'&&<Viewer key={route.media.file} media={route.media} item={route.item} album={route.album} initialMark={route.initialMark} onClose={back} dialog={viewerDialog}
      onEdit={editItem} onUse={media=>{if(!adoptReference(media))throw Error('当前草稿无法接收此图。');}} onMark={mark} onPick={pickMedia} onSample={addSample} onDelete={safeAction(deleteItem,viewerDialog)}/>}
    {name==='pending'&&selected&&<PendingPanel key={selected.id} pending={selected} canRetrieve={canClaim(selected)} onRetrieve={safeAction(()=>claim(selected.id))}
      onRefresh={safeAction(()=>refresh())} onRefill={safeAction(()=>refillJob(selected.id))} onForget={safeAction(()=>forget(selected.id))} onClose={back}/>}
    {name==='confirm'&&<ConfirmPanel queued={route.queued} provider={route.snapshot.id} profile={route.snapshot.profile} refs={route.snapshot.refs} mode={route.snapshot.mode}
      onSubmit={()=>void accept(route.snapshot)} onClose={close}/>}
    <AppDialog dialog={dialog}/>
  </Chrome></Ink>;
}
