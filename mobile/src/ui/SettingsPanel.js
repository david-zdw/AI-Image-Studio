import React,{useEffect,useRef,useState} from 'react';
import {Keyboard,KeyboardAvoidingView,Platform,ScrollView,StyleSheet,Switch,Text,View} from 'react-native';
import {AppDialog,useAppDialog} from './AppDialog';
import {GoSheetScope} from './GoSheet';
import {PROVIDER_ORDER,getProvider,resolveProviderConfig} from '../core/providers';
import * as api from '../bridge/studio';
import {Action,Chips,Field,Head,Icon,Label,Note,Sheet,Type,useInk} from './kit';
import {HubOverview,HubRow,HubSection} from './GoHub';
import GoSegmented from './GoSegmented';
import {selectionClick} from './goHaptics';
import {endpointParts,modelPage,summarizeError,validatedProfile} from './model';

const paletteChoices=[['mist','雾蓝','#4B67B4'],['slate','黛青','#236185'],['sand','琥珀','#8D6636']];
const segments=(prefix,choices)=>choices.map(([value,label,accent])=>({value,label,testID:`${prefix}-${value}`,accent}));

function Disclosure({title,detail,open,onPress,icon,testID,children,disabled,separator,compact=false}) {
  const t=useInk();
  return <>
    <HubRow title={title} meta={detail} compact={compact} icon={icon} testID={testID} expanded={open} disabled={disabled} onPress={onPress} separator={separator}/>
    {open&&<View style={[s.sectionBody,{borderTopColor:t.line}]}>{children}</View>}
  </>;
}

function ModelOption({value,selected,busy,onPress}) {
  return <HubRow role="checkbox" title={value} selected={selected} disabled={!!busy} onPress={onPress} testID={`settings-option-${value}`} chevron={false}/>;
}

function Appearance({settings,onDisplay,task,busy}) {
  const t=useInk(),fluid=settings.fluidMotion!==false;
  const palette=paletteChoices.find(([id])=>id===(settings.palette||'mist'))||paletteChoices[0];
  return <HubSection title="外观" testID="settings-appearance">
    <View style={s.preference} testID="settings-pref-palette">
      <View style={s.prefLabel}><Icon name="image" size={20} color={t.muted}/><Text style={[Type.body,{color:t.ink}]}>配色</Text></View>
      <GoSegmented testID="settings-palette-segments" segments={segments('palette',paletteChoices)} selected={palette[0]} onChanged={busy?undefined:v=>task('palette',()=>onDisplay({palette:v}),`配色已保存：${paletteChoices.find(([id])=>id===v)?.[1]}。`)}/>
    </View>
    <View style={[s.preference,s.preferenceRule,{borderTopColor:t.line}]} testID="settings-pref-appearance">
      <View style={s.prefLabel}><Icon name="settings" size={20} color={t.muted}/><Text style={[Type.body,{color:t.ink}]}>显示模式</Text></View>
      <GoSegmented testID="settings-appearance-segments" segments={segments('appearance',[["system","跟随系统"],["light","日间"],["dark","夜间"]])} selected={settings.appearance} onChanged={busy?undefined:v=>task('appearance',()=>onDisplay({appearance:v}),'显示模式已保存。')}/>
    </View>
    <View style={[s.preference,s.preferenceRule,{borderTopColor:t.line}]} testID="settings-pref-motion">
      <View style={s.prefLabel}><Icon name="spark" size={20} color={t.muted}/><Text style={[Type.body,{color:t.ink}]}>减少动效</Text></View>
      <GoSegmented testID="settings-motion-segments" segments={segments('motion',[["system","跟随系统"],["on","始终减少"]])} selected={settings.reduceMotion?'on':'system'} onChanged={busy?undefined:v=>task('motion',()=>onDisplay({reduceMotion:v==='on'}),'动效偏好已保存。')}/>
    </View>
    <View style={[s.fluid,s.preferenceRule,{borderTopColor:t.line}]}>
      <Icon name="spark" size={20} color={t.muted}/>
      <View style={s.grow}><Text style={[Type.body,{color:t.ink}]}>灵动反馈</Text><Label>触点光晕与松手回弹</Label></View>
      <Switch testID="settings-pref-fluid-motion" accessibilityLabel="灵动反馈" value={fluid&&!t.reduced} disabled={!!busy||!!t.reduced} trackColor={{false:t.line,true:t.accent}} thumbColor={t.paper} onValueChange={v=>{selectionClick();return task('fluid',()=>onDisplay({fluidMotion:v}),'灵动反馈已保存。');}}/>
    </View>
    <View style={[s.fluid,s.preferenceRule,{borderTopColor:t.line}]}>
      <Icon name="lens" size={20} color={t.muted}/>
      <View style={s.grow}><Text style={[Type.body,{color:t.ink}]}>相机刻度声</Text><Label>滑过档位时轻响，跟随媒体音量</Label></View>
      <Switch testID="settings-wheel-sound" accessibilityLabel="相机刻度声" value={settings.wheelSoundEnabled!==false} disabled={!!busy} trackColor={{false:t.line,true:t.accent}} thumbColor={t.paper} onValueChange={v=>task('wheelSound',()=>onDisplay({wheelSoundEnabled:v===true}),'相机刻度声已保存。')}/>
    </View>
  </HubSection>;
}
// A new secret exists only in this mounted form and the native connection
// transaction. It never becomes part of the settings object or a model request.
export default function SettingsPanel({settings,initialProvider,onProfile,onDisplay,onKeyChanged,onClose,page=false,focusKey=false,onDirty}) {
  const t=useInk();
  const dialog=useAppDialog(),dialogHost={reducedMotion:t.reduced,fluidMotion:t.fluid};
  const initial=getProvider(initialProvider)?initialProvider:settings.provider;
  const [id,setId]=useState(initial),[draft,setDraft]=useState(()=>({...settings.providers[initial]}));
  const [secret,setSecret]=useState(''),[keyCheck,setKeyCheck]=useState(null),[rows,setRows]=useState([]),[search,setSearch]=useState(''),[limit,setLimit]=useState(30);
  const [notice,setNotice]=useState(null),[busy,setBusy]=useState(''),[rev,setRev]=useState(0),[profileOpen,setProfileOpen]=useState(!page||focusKey);
  const guard=useRef(null),alive=useRef(true),profileDirty=useRef(false),secretDirty=useRef(false),dirtyReporter=useRef(onDirty),scroll=useRef(null);
  dirtyReporter.current=onDirty;
  const p=getProvider(id);
  let dest;
  try{dest=endpointParts(id,draft);}catch{}
  const scope=dest?`${id}|${new URL(dest.baseUrl).origin}`:null;
  const keyPresent=scope&&keyCheck?.scope===scope&&keyCheck.rev===rev?keyCheck.present:null;
  const report=()=>{if(alive.current)dirtyReporter.current?.(profileDirty.current||secretDirty.current,!!guard.current);};
  const flash=(area,text,bad=false)=>{if(alive.current)setNotice({area,text,bad});};
  const updateSecret=value=>{secretDirty.current=!!value;setSecret(value);report();};
  useEffect(()=>{alive.current=true;report();return()=>{alive.current=false;dirtyReporter.current?.(false,false);};},[]);
  useEffect(()=>{if(focusKey){setProfileOpen(true);scroll.current?.scrollTo?.({y:0,animated:false});}},[focusKey]);
  useEffect(()=>{
    if(!scope)return;
    let current=true;
    api.keyStatus(id,dest.baseUrl).then(v=>{if(current)setKeyCheck({scope,rev,present:!!v});}).catch(()=>{if(current)setKeyCheck({scope,rev,present:null});});
    return()=>{current=false;};
  },[scope,rev]);

  const patch=change=>{if(guard.current)return;profileDirty.current=true;setDraft(v=>({...v,...change}));setNotice(null);report();};
  const editEndpoint=change=>{
    if(guard.current)return;
    // Never carry an unsaved secret across an edited address; results fetched for
    // one endpoint likewise do not become candidates at a different endpoint.
    if(Object.prototype.hasOwnProperty.call(change,'baseUrl'))updateSecret('');
    setRows([]);setSearch('');setLimit(30);patch(change);
  };
  const editSchema=schema=>editEndpoint({schema,endpointPath:resolveProviderConfig(p,{schema}).endpointPath});
  function switchTo(next) {
    if(id===next||guard.current)return;
    const apply=()=>{
      Keyboard.dismiss();profileDirty.current=false;updateSecret('');
      setId(next);setDraft({...settings.providers[next]});setRows([]);setSearch('');setLimit(30);setNotice(null);
    };
    if(profileDirty.current||secretDirty.current)void dialog.show({title:'切换通道？',message:'未保存的输入不会转移到另一个通道。',cancelLabel:'继续编辑',confirmLabel:'舍弃并切换',destructive:true}).then(ok=>{if(ok&&alive.current&&!guard.current)apply();});
    else apply();
  }
  function close() {
    if(guard.current)return;
    const leave=()=>{profileDirty.current=false;updateSecret('');onClose?.();};
    if(profileDirty.current||secretDirty.current)void dialog.show({title:'离开设置？',message:'未保存的通道设置或 Key 输入将被舍弃。',cancelLabel:'继续编辑',confirmLabel:'舍弃并关闭',destructive:true}).then(ok=>{if(ok&&alive.current&&!guard.current)leave();});
    else leave();
  }
  async function task(name,fn,success,returnAfter=false) {
    if(!alive.current||guard.current)return;
    const area=name==='key'?'key':['appearance','motion','palette','fluid','wheelSound'].includes(name)?'display':'profile';
    guard.current=name;setBusy(name);setNotice(null);report();
    let ok=false;
    try {
      ok=(await fn())!==false;
      if(ok&&success)flash(area,success);
    } catch(e) {
      // Never render an unchecked native credential error or echoed secret.
      const error=name==='key'?'未能更新本机 Key，请检查地址后再试。':summarizeError(e,'操作未完成，请检查设置后再试。');
      flash(area,error,true);
    } finally {
      guard.current=null;
      if(alive.current){setBusy('');report();}
    }
    if(ok&&alive.current&&returnAfter&&!profileDirty.current&&!secretDirty.current)onClose?.();
  }
  function save(returnAfter=false) {
    return task('save',async()=>{
      const cfg=validatedProfile(id,settings.providers[id],draft);
      const target=new URL(cfg.baseUrl), key=secret.trim();
      if(key&&!/^[!-~]{1,8192}$/.test(key))throw Error('Key 只能包含不带空格的可打印英文字符。');
      const http=target.protocol==='http:';
      if(http){
        const approved=await dialog.show({title:'允许此地址使用明文 HTTP？',message:`${target.origin}\n此连接不加密。网络上的其他人可能读取或篡改 Key、提示词、参考图和响应。建议使用 HTTPS；仅继续连接你信任的确切地址。`,confirmLabel:'确认地址并保存',destructive:true});
        if(!approved||!alive.current)return false;
      }
      await onProfile(id,cfg,key,http?target.origin:'');
      if(!alive.current)return;
      setDraft({...cfg});profileDirty.current=false;updateSecret('');setRev(v=>v+1);onKeyChanged?.();Keyboard.dismiss();
    },'连接已保存在本机，未发送请求。',returnAfter);
  }
  function clearKey() {
    if(!dest)return;
    return task('key',async()=>{
      const approved=await dialog.show({title:'删除此地址的 Key？',message:`${p.shortLabel} · ${new URL(dest.baseUrl).origin}\n只删除此通道和地址的凭据。`,confirmLabel:'删除',destructive:true});
      if(!approved||!alive.current)return false;
      await api.saveKey(id,dest.baseUrl,'');
      if(!alive.current)return;
      updateSecret('');setRev(v=>v+1);onKeyChanged?.();Keyboard.dismiss();
    },'已删除该地址的 Key。');
  }
  function sniff() {
    return task('models',async()=>{
      const target=endpointParts(id,draft);
      if(!await api.keyStatus(id,target.baseUrl))throw Error('请先为当前通道和地址保存 Key，再获取模型。');
      const res=modelPage(await api.models(id,{...draft,...target}));
      if(!alive.current)return;
      setRows(res);setSearch('');setLimit(30);
      flash('profile',res.length?`此地址返回 ${res.length} 个模型。勾选要保留的模型后保存通道。`:'此地址没有返回可选模型；仍可手动输入模型 ID。');
    });
  }
  const choose=v=>{
    const selected=draft.models.includes(v);
    if(!selected&&draft.models.length>=50){flash('profile','每个通道最多保留 50 个模型。',true);return;}
    const next=selected?draft.models.filter(n=>n!==v):[...draft.models,v];
    patch({models:next,...(selected&&v===draft.model&&next.length?{model:next[0]}:{})});
  };
  const candidates=profileOpen?modelPage([...p.models,...draft.models,...rows]).filter(x=>x.toLowerCase().includes(search.trim().toLowerCase())):[];
  const switcher=<Chips idPrefix="settings-provider" items={PROVIDER_ORDER.map(x=>[x,getProvider(x).shortLabel])} selected={id} onPress={switchTo} disabled={!!busy}/>;
  const note=area=>notice?.area===area?<Note danger={notice.bad}>{notice.text}</Note>:null;
  const keyText=keyPresent===true?'此地址已有加密 Key；留空会保留，不会显示旧值。':keyPresent===false?'此地址没有 Key；旧地址的 Key 不会自动带过来。':dest?'正在检查本机 Key 状态，或暂不可读取。':'请先填写有效的服务地址和接口路径。';
  const keyForm=<>
    <Text accessibilityLiveRegion="polite" style={{color:t.muted,fontSize:13,lineHeight:19}}>{keyText}</Text>
    {!!dest&&<Label style={s.fieldLabel}>{new URL(dest.baseUrl).origin}</Label>}
    <Field testID="settings-key" accessibilityLabel="新的通道 Key" editable={!busy&&!!dest} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" value={secret} maxLength={8192} placeholder={keyPresent?'输入新 Key 可替换':'在此输入 Key'} onChangeText={updateSecret}/>
    {keyPresent===true&&<Action text="删除此地址的 Key" kind="danger" icon="trash" testID="settings-clear-key" disabled={!!busy} onPress={clearKey}/>}
    {note('key')}
  </>;
  const endpoint=<>
    {page&&switcher}
    <Head>{p.label}</Head><Label>{p.description}</Label>
    {p.schemas?<><Head>请求协议</Head><Chips items={p.schemas} selected={draft.schema} onPress={editSchema} disabled={!!busy} idPrefix="schema"/></>:<Label style={s.fieldLabel}>固定协议 · {({agnes:'Agnes Image',grok:'Grok Images',openai:'OpenAI Images',seedream:'Seedream Images',minimax:'MiniMax H3'})[p.kind]||p.kind}</Label>}
    <Field testID="settings-base-url" editable={!busy} label="服务地址（推荐 HTTPS）" value={id==='openai-compatible'&&draft.baseUrl==='https://api.example.com'?'':draft.baseUrl} placeholder="https://你的网关域名" keyboardType="url" autoCapitalize="none" autoCorrect={false} onChangeText={v=>editEndpoint({baseUrl:v})}/>
    <Field testID="settings-path" editable={!busy} label="生成接口路径" value={draft.endpointPath} placeholder="/v1/images/generations" autoCapitalize="none" autoCorrect={false} onChangeText={v=>editEndpoint({endpointPath:v})}/>
  </>;
  const models=<>
    <Head>模型</Head><Field label="当前模型 ID" editable={!busy} testID="settings-model" value={draft.model} autoCapitalize="none" autoCorrect={false} maxLength={120} onChangeText={v=>patch({model:v})}/>
    <View style={s.actions}><Action text={busy==='models'?'正在获取模型…':'从接口获取模型'} icon="download" testID="settings-sniff" disabled={!!busy} onPress={sniff}/></View>
    <Label>主动获取模型时才会连接该地址。可多选常用模型，手动填入的当前模型也会保留。</Label>
    {(p.models.length+draft.models.length>8||rows.length>0||search)?<Field editable={!busy} label="筛选模型" placeholder="按模型 ID 搜索" value={search} onChangeText={v=>{setSearch(v);setLimit(30);}}/>:null}
    {candidates.slice(0,limit).map(v=><ModelOption key={v} value={v} selected={draft.models.includes(v)} busy={busy} onPress={()=>choose(v)}/>)}
    {!!search.trim()&&!candidates.length&&<Note>没有匹配的模型，可以清除搜索或手动输入模型 ID。</Note>}
    {candidates.length>limit&&<Action text={`显示更多（剩余 ${candidates.length-limit}）`} disabled={!!busy} onPress={()=>setLimit(v=>v+30)}/>}
  </>;
  const saveAction=<Action testID="settings-save" text={busy==='save'?'正在保存…':'保存连接'} kind="primary" icon="check" disabled={!!busy} onPress={()=>save()}/>;
  const appearance=<><Appearance settings={settings} onDisplay={onDisplay} task={task} busy={busy}/>{note('display')}</>;
  if(!page)return <GoSheetScope {...dialogHost}><Sheet title="通道设置" onClose={close} stretch testID="settings-sheet" footer={<>{note('profile')}{saveAction}</>}>
    {switcher}{endpoint}<Head>通道 Key</Head>{keyForm}{models}{appearance}
  </Sheet><AppDialog dialog={dialog}/></GoSheetScope>;
  return <GoSheetScope {...dialogHost}><KeyboardAvoidingView testID="settings-page" behavior={Platform.OS==='ios'?'padding':undefined} style={s.root}>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.scroll}>
      <Text accessibilityRole="header" style={[Type.display,s.title,{color:t.ink}]}>设置</Text>
      <HubOverview title={p.shortLabel} subtitle={draft.model||p.label} icon="settings" footer={keyPresent===true?'Key 已加密保存在本机':keyPresent===false?'尚未配置通道 Key':'本机凭据'} ready={keyPresent===true} disabled={!!busy} onPress={()=>setProfileOpen(true)} onFooter={()=>setProfileOpen(true)} testID="settings-overview" footerID="settings-overview-key" heading={false}/>
      <HubSection title="通道" testID="settings-channel">
        <Disclosure compact title="通道连接" detail="服务地址、Key 与模型" icon="sliders" testID="settings-profile-section" open={profileOpen} disabled={!!busy} onPress={()=>setProfileOpen(v=>!v)}>
          {endpoint}<Head>通道 Key</Head>{keyForm}{note('profile')}
          <View style={s.actions}>
            {saveAction}
            {onClose&&<Action text="保存并返回" icon="check" testID="settings-save-return" disabled={!!busy} onPress={()=>save(true)}/>}
          </View>
          {models}
        </Disclosure>
      </HubSection>
      {appearance}
      <Label>外观自动保存。地址、模型和 Key 一次保存在本机，不会立即连接。</Label>
    </ScrollView>
  </KeyboardAvoidingView><AppDialog dialog={dialog}/></GoSheetScope>;
}

const s=StyleSheet.create({
  root:{flex:1,width:'100%',maxWidth:660,alignSelf:'center'},scroll:{paddingTop:12,paddingHorizontal:16,paddingBottom:28,gap:24},
  title:{fontSize:26,lineHeight:34,fontWeight:'600',marginHorizontal:4},
  preference:{minHeight:56,gap:8,paddingVertical:10,marginHorizontal:16},preferenceRule:{borderTopWidth:StyleSheet.hairlineWidth},
  prefLabel:{minHeight:24,flexDirection:'row',gap:12,alignItems:'center'},
  fluid:{minHeight:58,marginHorizontal:16,paddingVertical:8,flexDirection:'row',alignItems:'center',gap:12},
  fieldLabel:{marginTop:4},grow:{flex:1,minWidth:0},sectionBody:{borderTopWidth:StyleSheet.hairlineWidth,marginHorizontal:16,paddingVertical:12,gap:8},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:8,marginVertical:8},
});