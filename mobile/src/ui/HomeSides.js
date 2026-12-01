import React,{useLayoutEffect,useRef,useState} from 'react';
import {ScrollView,StyleSheet,Text,TextInput} from 'react-native';
import {PROVIDER_ORDER,getProvider} from '../core/providers';
import {Action,Choice,Type,useInk} from './kit';
import {shortModel,summarizeError} from './model';

// This list lives in the channel button's sheet; it never owns a horizontal gesture.
export function ChannelPage({s,onChoose,onSettings,onDone}) {
  const {cap,provider,profile}=s,t=useInk();
  const [query,search]=useState(''),[busy,setBusy]=useState(false),[error,say]=useState('');
  const inFlight=useRef(false),live=useRef(true);
  useLayoutEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const choose=async(field,value)=>{
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);say('');
    try{
      await onChoose(field,value);
      if(live.current){if(field==='provider')search('');else if(field==='model')onDone?.();}
    }
    catch(e){if(live.current)say(summarizeError(e));}
    finally{inFlight.current=false;if(live.current)setBusy(false);}
  };
  const models=cap.models||[],list=models.filter(model=>model.toLowerCase().includes(query.trim().toLowerCase()));
  return <ScrollView testID="home-channel-list" style={z.grow} contentContainerStyle={z.options} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={[Type.caption,{color:t.muted}]}>通道</Text>
    {PROVIDER_ORDER.map(id=><Choice key={id} label={getProvider(id).shortLabel} selected={provider===id} disabled={busy}
      testID={`home-channel-provider-${id}`} onPress={()=>choose('provider',id)}/>)}
    <Text accessibilityRole="header" style={[Type.caption,{color:t.muted}]}>模型 · 选定后回首页</Text>
    {models.length>8&&<TextInput testID="home-channel-query" accessibilityLabel="筛选模型" value={query}
      placeholder="筛选模型" placeholderTextColor={t.hint} onChangeText={search} style={[z.filter,{backgroundColor:t.on,color:t.ink}]}/>}
    {list.map(id=><Choice key={id} label={shortModel(id)} detail={shortModel(id)===id?undefined:id}
      selected={profile.model===id} disabled={busy} testID={`home-channel-model-${id}`} onPress={()=>choose('model',id)}/>)}
    {!list.length&&<Text style={[Type.body,{color:t.muted}]}>没有匹配的模型。</Text>}
    {!!error&&<Text accessibilityLiveRegion="polite" style={[Type.caption,{color:t.warn}]}>{error}</Text>}
    <Action text="管理通道和模型" icon="settings" onPress={onSettings} kind="plain" compact disabled={busy}/>
  </ScrollView>;
}

const z=StyleSheet.create({
  grow:{flex:1,minWidth:0,minHeight:0},options:{paddingBottom:8,gap:4},
  filter:{minHeight:44,paddingHorizontal:12,borderRadius:14},
});
