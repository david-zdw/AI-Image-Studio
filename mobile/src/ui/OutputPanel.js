import React, {useRef,useState} from 'react';
import {ScrollView,StyleSheet,Text,useWindowDimensions,View} from 'react-native';
import {HubTarget} from './GoHub';
import {useGoSheetActionGuard} from './GoSheet';
import {Action,Field,Label,Note,Sheet,SheetGroup,Type,useInk} from './kit';
import {getProvider,gptImageGifRatios,gptImageGifFrameSize,supportsCustomPixelSize,customPixelSizeHint,supportsCustomRatio,normalizeRatio} from '../core/providers';
import {shortModel,summarizeError} from './model';

const friendly={auto:'自动',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最高',standard:'标准',hd:'高清'};
const pairs=(values,label=v=>friendly[v]||v)=>[...new Set(values)].map(v=>[v,label(v)]);
const pixel=/^(\d+)x(\d+)$/i;
const gcd=(a,b)=>b?gcd(b,a%b):a;
const common=['1:1','3:4','4:3','9:16','16:9'];
const labels=v=>v==='auto'?'自动':v;
const customAllowed=(cap,model)=>supportsCustomPixelSize(cap.ef,model);
const ratioAllowed=(cap,model)=>supportsCustomRatio(cap.ef,model);

function customAspect(value,cap,model) {
  const raw=value.trim();
  if(!/^\d{1,3}:\d{1,3}$/.test(raw)||normalizeRatio(raw,cap.ef,model)!==raw)
    throw Error('自定义画幅无效：宽高各为 1–300，长短边比不超过 3:1。');
  // A custom spelling of an existing preset is the same aspect, not a new one.
  const [w,h]=raw.split(':').map(Number),unit=gcd(w,h),reduced=`${w/unit}:${h/unit}`;
  return cap.ratios.includes(reduced)?reduced:raw;
}

export function outputAspect(cap) {
  if (cap.pixelSize) return pairs(cap.sizes,v=>{
    const px=pixel.exec(v);
    if (!px) return labels(v);
    const w=+px[1],h=+px[2],unit=gcd(w,h);
    return `${w/unit}:${h/unit} · ${w} × ${h}`;
  });
  return pairs([...new Set([...common,...cap.ratios])].filter(x=>cap.ratios.includes(x)),labels);
}

function OptionRail({id,prefix,label,items,selected,onPick,busy}) {
  const t=useInk(),active=useGoSheetActionGuard(),{fontScale=1}=useWindowDimensions(),rail=useRef(null);
  const metrics=items.map(([value,text])=>({value,text,width:Math.max(52,Math.ceil((text.length*8+8)*fontScale+20))}));
  const initial=useRef(selected);
  const at=metrics.findIndex(m=>m.value===initial.current);
  const offset=at>0?metrics.slice(0,at).reduce((n,m)=>n+m.width+4,0):0;
  const anchored=useRef(false);
  const anchor=()=>{if(!anchored.current){anchored.current=true;if(offset)rail.current?.scrollTo({x:offset,animated:false});}};
  return <ScrollView ref={rail} horizontal nestedScrollEnabled keyboardShouldPersistTaps="handled" testID={id}
    accessibilityRole="radiogroup" accessibilityLabel={label} showsHorizontalScrollIndicator
    onContentSizeChange={anchor} style={[s.track,{backgroundColor:t.panel}]} contentContainerStyle={s.rail}>
    {metrics.map(({value,text,width})=>{
      const checked=value===selected;
      return <HubTarget key={value} testID={`${prefix}-${value}`} accessibilityRole="radio" accessibilityLabel={`${label} ${text}`}
        accessibilityState={{checked,selected:checked,disabled:busy}} disabled={busy} radius={22} delay={false}
        face={[s.option,{minWidth:width},checked&&{backgroundColor:t.on}]}
        onPress={()=>{if(active())onPick(value);}}>
        <Text style={[Type.caption,s.optionText,{color:checked?t.onSoft:t.ink}]}>{text}</Text>
      </HubTarget>;
    })}
  </ScrollView>;
}

function OutputOptions({cap,profile,state,set,busy}) {
  const active=useGoSheetActionGuard();
  const edit=(key,value)=>{if(!busy&&active())set(key,value);};
  const gif=cap.formats.includes('gif')&&state.outputFormat==='gif',canCustom=customAllowed(cap,profile.model);
  const customRatio=!gif&&ratioAllowed(cap,profile.model);
  const aspects=outputAspect(cap).filter(([v])=>!gif||gptImageGifRatios.includes(v))
    .map(([v,label])=>[v,gif?`${label} · ${gptImageGifFrameSize(v).replace('x',' × ')}`:label]);
  if(customRatio)aspects.push(['custom','自定义']);
  const aspectKey=cap.pixelSize?'size':'ratio';
  const rail=(key,label,items,selected,id=`output-${key}-rail`,prefix=key)=>!!items.length&&
    <SheetGroup label={label}><OptionRail id={id} prefix={prefix} label={label} items={items} selected={selected} onPick={v=>edit(key,v)} busy={busy}/></SheetGroup>;
  return <>
    {!!aspects.length&&(gif||cap.pixelSize||(!state.custom&&state.size!=='auto'))&&<SheetGroup label="画幅">
      <OptionRail key={gif?'gif':'still'} id="output-aspect-rail" prefix="ratio" label="画幅" items={aspects}
        selected={customRatio&&state.customRatio?'custom':state[aspectKey]} onPick={v=>edit(aspectKey,v)} busy={busy}/>
      {customRatio&&state.customRatio&&<Field label="宽:高（每项 1–300，长短边比 ≤3:1）"
        testID="output-custom-ratio" value={state.ratioDraft} onChangeText={v=>edit('ratioDraft',v)} maxLength={7} editable={!busy}/>}
    </SheetGroup>}
    {!cap.pixelSize&&!gif&&rail('size','分辨率',pairs(cap.sizes),state.custom?undefined:state.size)}
    {!gif&&canCustom&&<SheetGroup label="像素尺寸">
      <Action text={state.custom?'使用预设分辨率':'自定义宽高'} testID="output-custom" kind="plain" compact disabled={busy} onPress={()=>edit('custom',!state.custom)}/>
      {state.custom&&<>
        <Note>{customPixelSizeHint(cap.ef,profile.model)} 自定义宽高决定实际画幅。</Note>
        <View style={s.inputs}>
          <Field label="宽（像素）" testID="setting-width" value={state.width} onChangeText={v=>edit('width',v)} keyboardType="number-pad" maxLength={5} editable={!busy} style={s.input}/>
          <Field label="高（像素）" testID="setting-height" value={state.height} onChangeText={v=>edit('height',v)} keyboardType="number-pad" maxLength={5} editable={!busy} style={s.input}/>
        </View>
      </>}
    </SheetGroup>}
    {rail('quality','质量',pairs(cap.qualities),state.quality)}
    {rail('complexity','复杂度',pairs(cap.complexities),state.complexity)}
    {rail('outputFormat','格式',pairs(cap.formats,v=>v.toUpperCase()),state.outputFormat,'output-format-rail','format')}
    {gif&&<SheetGroup label="动图">
      <Note>GIF 只支持文生图，帧尺寸由画幅决定；提交前需移除参考图。</Note>
      <Field label="帧数（2–16）" testID="output-frame-count" value={String(state.frameCount)} onChangeText={v=>edit('frameCount',v)} keyboardType="number-pad" maxLength={2} editable={!busy}/>
      <Field label="每帧毫秒（20–2000）" testID="output-frame-duration" value={String(state.frameDurationMs)} onChangeText={v=>edit('frameDurationMs',v)} keyboardType="number-pad" maxLength={4} editable={!busy}/>
    </SheetGroup>}
    {!aspects.length&&!cap.sizes.length&&!cap.qualities.length&&!cap.complexities.length&&!cap.formats.length&&!canCustom&&<Note>此模型使用通道默认参数。</Note>}
  </>;
}

function initialDraft({cap,profile,mode}) {
  const dimensions=pixel.exec(profile.size||'');
  const custom=!!dimensions&&customAllowed(cap,profile.model);
  const customRatio=ratioAllowed(cap,profile.model)&&!cap.ratios.includes(profile.ratio);
  const ratio=customRatio?customAspect(profile.ratio,cap,profile.model):profile.ratio;
  return {...mode,ratio,customRatio:customRatio&&ratio===profile.ratio,ratioDraft:customRatio?profile.ratio:'',
    size:custom?cap.sizes[0]:profile.size,quality:profile.quality,custom,width:custom?dimensions[1]:'',height:custom?dimensions[2]:''};
}

export default function OutputPanel({s:data,onMode,onClose}) {
  const {cap,provider,profile,mode}=data;
  const [state,render]=useState(()=>initialDraft(data)), draft=useRef(state), lock=useRef(false), ended=useRef(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const set=(key,value)=>{
    if(lock.current||ended.current)return;
    const changes=key==='ratio'?(value==='custom'?{customRatio:true}:{ratio:value,customRatio:false}):
      {[key]:value,...(key==='size'?{custom:false}:{})};
    draft.current={...draft.current,...changes};render(draft.current);
  };
  const cancel=()=>{if(!lock.current&&!ended.current){ended.current=true;onClose();}};
  const apply=async()=>{
    if(lock.current||ended.current)return;
    lock.current=true;setBusy(true);setError('');
    try {
      const d=draft.current,format=cap.formats.includes(d.outputFormat)?d.outputFormat:mode.outputFormat;
      const gif=format==='gif';
      if(gif&&(!cap.ratios.includes(d.ratio)||!gptImageGifRatios.includes(d.ratio)))throw Error('GIF 不支持当前画幅，请选择可用的画幅。');
      if(gif&&(!/^\d+$/.test(String(d.frameCount))||+d.frameCount<2||+d.frameCount>16||!/^\d+$/.test(String(d.frameDurationMs))||+d.frameDurationMs<20||+d.frameDurationMs>2000))throw Error('动图需要 2–16 帧，帧间隔为 20–2000 毫秒。');
      const opts={...mode,outputFormat:format,complexity:cap.complexities.includes(d.complexity)?d.complexity:mode.complexity,
        frameCount:gif?+d.frameCount:mode.frameCount,frameDurationMs:gif?+d.frameDurationMs:mode.frameDurationMs};
      const patch={};
      if(!cap.pixelSize&&(gif||(!d.custom&&d.size!=='auto'))){
        const ratio=!gif&&d.customRatio&&ratioAllowed(cap,profile.model)
          ?customAspect(d.ratioDraft,cap,profile.model):d.ratio;
        if(ratio!==profile.ratio)patch.ratio=ratio;
      }
      if(!gif&&d.custom&&customAllowed(cap,profile.model)) {
        if(!/^\d{3,5}$/.test(d.width)||!/^\d{3,5}$/.test(d.height))throw Error('请输入有效的宽和高（像素）。');
        const value=`${+d.width}x${+d.height}`;
        if(value!==profile.size)patch.size=value;
      } else if(!gif&&cap.sizes.includes(d.size)&&d.size!==profile.size)patch.size=d.size;
      await onMode(opts,cap.qualities.includes(d.quality)?d.quality:profile.quality,patch);
      ended.current=true;onClose();
    } catch(e) {setError(summarizeError(e));}
    finally {lock.current=false;setBusy(false);}
  };
  return <Sheet title="出图参数" onClose={cancel} testID="output-sheet" footer={<View style={s.actions}>
    <Action text="取消" testID="output-cancel" kind="plain" disabled={busy} onPress={cancel}/>
    <Action text="应用参数" testID="output-apply" icon="check" kind="primary" disabled={busy} style={s.cta} onPress={apply}/>
  </View>}>
    <Label style={s.context}>{getProvider(provider).shortLabel} · {shortModel(profile.model)}</Label>
    <OutputOptions cap={cap} profile={profile} state={state} set={set} busy={busy}/>
    {!!error&&<Note danger>{error}</Note>}
  </Sheet>;
}

const s=StyleSheet.create({
  context:{marginBottom:12},track:{borderRadius:22},rail:{flexDirection:'row',alignItems:'stretch',gap:4,padding:4},
  option:{minHeight:44,flex:1,paddingHorizontal:8,paddingVertical:7,justifyContent:'center',alignItems:'center',borderRadius:22},optionText:{fontWeight:'600',textAlign:'center'},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:8},cta:{flexGrow:1},inputs:{flexDirection:'row',flexWrap:'wrap',gap:8},input:{flexGrow:1,minWidth:120},
});
