import React,{useEffect,useRef,useState} from 'react';
import {Keyboard,NativeModules,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import AcrylicLayer from './Acrylic';
import {GoSheet,useGoSheetActionGuard} from './GoSheet';
import {Action,Body,Frost,Icon,Label,Type,useInk} from './kit';
import {DialogActionKey} from './FloatingActionKey';
import {DialogFrame} from './AppDialog';
import {PROMPT_LIMIT} from './draft';
import {appendPromptCommands,BASE_STYLE_WEIGHT,clampWeight,MAX_COMMAND_STYLES,MAX_STYLE_NAME,normalizeCommandStyles,normalizeStyleName,SLIDER_INSET,weightAt,weightText} from './promptCommands';

const colors={
  light:{sheet:'#eef5f4',ink:'#1d3435',muted:'#496262',line:'#cbdbd9',accent:'#2b6563',accentInk:'#ffffff',pressed:'#205450',card:'#fafffed6',soft:'#e2eeec',track:'#b9cecb',thumb:'#ffffff',error:'#9d3c38',veil:'#1d343552'},
  dark:{sheet:'#202e31',ink:'#e7f1ef',muted:'#abbfbd',line:'#415655',accent:'#a3cfca',accentInk:'#173332',pressed:'#b8ddd8',card:'#2a3c3f',soft:'#304845',track:'#526e6c',thumb:'#effcf8',error:'#ffaaa0',veil:'#0000007a'},
};

function CommandFrost({radius}) {
  const {dark}=useInk();
  return <AcrylicLayer variant="sheet" radius={radius} tone="daiqing" dark={dark} style={{opacity:.27}}/>;
}
const primitives={Action,Body,Label,Frost:CommandFrost,titleStyle:Type.title};
const heightFraction=(height,fontScale)=>height<=450 ? 1 : Math.min(600/height,(height<650||fontScale>=1.5) ? .88 : .74);

function SheetButton({id,label,a11yLabel=label,icon,primary,destructive,iconOnly,disabled=false,expanded,onPress,c}) {
  const active=useGoSheetActionGuard();
  return <Pressable testID={id} accessibilityRole="button" accessibilityLabel={a11yLabel} disabled={disabled}
    accessibilityState={{disabled,...(expanded==null?{}:{expanded})}} style={iconOnly?s.square:s.buttonHit}
    onPress={()=>active()&&!disabled&&onPress()}>
    {({pressed})=><View pointerEvents="none" style={[s.buttonFace,{borderColor:destructive?c.error:primary?c.accent:c.line,
      backgroundColor:primary?(pressed?c.pressed:c.accent):pressed?c.soft:c.card},disabled&&s.disabledButton]}>
      {!!icon&&<Icon name={icon} size={18} color={primary?c.accentInk:c.accent}/>}
      {!iconOnly&&<Text style={[Type.label,s.buttonText,{color:destructive?c.error:primary?c.accentInk:c.ink}]}>{label}</Text>}
    </View>}
  </Pressable>;
}

function StyleNameInput({value,onChange,onSubmit,saving,c}) {
  const active=useGoSheetActionGuard();
  return <TextInput testID="command-style-name" accessibilityLabel="风格名称" value={value} maxLength={MAX_STYLE_NAME}
    placeholder="例如：天魔" placeholderTextColor={c.muted} selectionColor={c.accent} underlineColorAndroid="transparent"
    autoCapitalize="none" autoCorrect={false} returnKeyType="done" editable={!saving} blurOnSubmit={false}
    onSubmitEditing={()=>{if(active()&&!saving&&value.trim())onSubmit();}}
    onChangeText={onChange} style={[Type.body,s.field,{borderColor:c.line,color:c.ink,backgroundColor:c.sheet}]}/>;
}

function CheckRow({id,label,detail,checked,onToggle,onLongPress,c}) {
  const active=useGoSheetActionGuard(),styleRow=!!onLongPress;
  const longPress=()=>active()&&onLongPress?.();
  const shortcut=styleRow?{onLongPress:longPress,accessibilityHint:'长按可删除风格',
    accessibilityActions:[{name:'longpress',label:'删除风格'}],
    onAccessibilityAction:e=>{if(e.nativeEvent.actionName==='longpress')longPress();}}:{};
  return <Pressable testID={id} accessibilityRole="checkbox" accessibilityLabel={detail?`${label}，${detail}`:label}
    accessibilityState={{checked}} onPress={()=>active()&&onToggle()} {...shortcut} style={[s.checkRow,styleRow&&s.styleCheck]}>
    <View style={[s.check,{borderColor:checked?c.accent:c.track,backgroundColor:checked?c.accent:c.card}]} pointerEvents="none">
      {checked&&<Icon name="check" size={13} color={c.accentInk}/>}
    </View>
    {styleRow?<Text numberOfLines={1} ellipsizeMode="tail" style={[Type.label,s.styleName,{color:c.ink}]}>{label}</Text>:
      <View style={s.checkCopy} pointerEvents="none">
        <Text style={[Type.label,{color:c.ink}]}>{label}</Text>
        {!!detail&&<Text style={[Type.caption,s.token,{color:c.muted}]}>{detail}</Text>}
      </View>}
  </Pressable>;
}

function WeightSlider({name,value,onChange,c}) {
  const active=useGoSheetActionGuard();
  const [width,setWidth]=useState(0),gesture=useRef(null);
  const text=weightText(value);
  const current=e=>e.nativeEvent;
  const update=e=>{
    const g=gesture.current,n=current(e);
    if (!g||!active()||n.touches?.length>1) return;
    const x=Number.isFinite(g.left)&&Number.isFinite(n.pageX)?n.pageX-g.left:n.locationX;
    const next=weightAt(x,width);
    if (next!==null) onChange(next);
  };
  const stop=()=>{gesture.current=null;};
  const thumb=(Math.max(0,width-2*SLIDER_INSET)*value)/100;
  return <View style={s.weight}>
    <View testID={`command-slider-style-${name}`} collapsable={false} accessible focusable accessibilityRole="adjustable"
      accessibilityLabel={`${name} 强度`} accessibilityHint="可滑动调节，范围 0 到 1"
      accessibilityValue={{min:0,max:100,now:value,text}}
      accessibilityActions={[{name:'increment',label:'提高强度'},{name:'decrement',label:'降低强度'}]}
      onAccessibilityAction={({nativeEvent:{actionName}})=>{
        if (!active()) return;
        if (actionName==='increment') onChange(clampWeight(value+5));
        if (actionName==='decrement') onChange(clampWeight(value-5));
      }}
      onLayout={({nativeEvent:{layout}})=>setWidth(layout.width)}
      onTouchStart={e=>{
        const {pageX,pageY,locationX,touches}=current(e);
        if (!active()||touches?.length>1) {stop();return;}
        gesture.current={x:pageX,y:pageY,left:pageX-locationX,axis:null};
      }}
      onMoveShouldSetResponder={e=>{
        const g=gesture.current,{pageX,pageY,touches}=current(e);
        if (!g||!active()||touches?.length>1) return false;
        const dx=Math.abs(pageX-g.x),dy=Math.abs(pageY-g.y);
        if (!g.axis&&Math.max(dx,dy)>5) g.axis=dx>dy*1.25?'horizontal':'vertical';
        return g.axis==='horizontal';
      }}
      onResponderGrant={update} onResponderMove={update}
      onResponderRelease={e=>{update(e);stop();}} onResponderTerminate={stop} onTouchCancel={stop}
      onResponderTerminationRequest={()=>false}
      onTouchEnd={e=>{
        const g=gesture.current,n=current(e);
        if (g&&!g.axis&&Math.hypot(n.pageX-g.x,n.pageY-g.y)<=6) update(e);
        if (g?.axis!=='horizontal') stop();
      }} style={s.slider}>
      <View pointerEvents="none" accessible={false} style={[s.track,{backgroundColor:c.track}]}>
        <View style={[s.fill,{width:`${value}%`,backgroundColor:c.accent}]}/>
      </View>
      <View pointerEvents="none" accessible={false} style={[s.thumb,{left:thumb,borderColor:c.accent,backgroundColor:c.thumb}]}/>
    </View>
    <Text importantForAccessibility="no" accessible={false} numberOfLines={1} maxFontSizeMultiplier={1.5}
      style={[Type.caption,s.readout,{color:c.accent}]}>{text}</Text>
  </View>;
}

export default function PromptCommandSheet({prompt,onChange,onClose}) {
  const ink=useInk(),c=ink.dark?colors.dark:colors.light;
  const [expand,setExpand]=useState(false),[entries,setEntries]=useState([]),[choice,setChoice]=useState(()=>new Map());
  const [load,setLoad]=useState('loading'),[retry,setRetry]=useState(0),[managing,setManaging]=useState(false),[name,setName]=useState('');
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[applyError,setApplyError]=useState('');
  const [deleting,setDeleting]=useState(null),[deleteError,setDeleteError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(false),writeBusy=useRef(false),closing=useRef(false),deleteTarget=useRef(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    let current=true;
    (async()=>{
      try {
        const raw=await NativeModules.StudioResources.loadPromptCommandStyles(),parsed=JSON.parse(raw);
        if (!Array.isArray(parsed)) throw Error('Invalid styles');
        if (current) {setEntries(normalizeCommandStyles(parsed));setLoad('ready');}
      } catch {if (current) setLoad('failed');}
    })();
    return()=>{current=false;};
  },[retry]);
  const choose=(name,patch)=>{
    setApplyError('');
    setChoice(prev=>{const next=new Map(prev);next.set(name,{...prev.get(name),...patch});return next;});
  };
  const close=()=>{if(closing.current)return;closing.current=true;onClose();};
  const closeManager=()=>{
    if (writeBusy.current||deleteTarget.current) return;
    setManaging(false);setName('');setError('');Keyboard.dismiss();
  };
  const persist=async(next,onSaved,onError)=>{
    writeBusy.current=true;setSaving(true);
    try {
      await NativeModules.StudioResources.savePromptCommandStyles(JSON.stringify(next));
      if (!alive.current||closing.current) return;
      setEntries(next);onSaved();
    } catch {if(alive.current&&!closing.current)onError();}
    finally {writeBusy.current=false;if(alive.current&&!closing.current)setSaving(false);}
  };
  const save=async()=>{
    if (closing.current||writeBusy.current||deleteTarget.current||load!=='ready'||!managing) return;
    const valid=normalizeStyleName(name);
    if (!valid) {setError('请输入汉字、字母、数字或 _，其后可含 . 或 -，不要使用空格。');return;}
    if (entries.some(entry=>entry.name===valid)) {setError('已存在同名风格。');return;}
    if (entries.length>=MAX_COMMAND_STYLES) {setError('自定义风格已达上限。');return;}
    setError('');setNotice('');
    await persist([...entries,{name:valid,weight:BASE_STYLE_WEIGHT}],()=>{
      setName('');setManaging(false);Keyboard.dismiss();
    },()=>setError('未能保存风格，请稍后重试。'));
  };
  const requestDelete=styleName=>{
    if (closing.current||writeBusy.current||deleteTarget.current||load!=='ready'||!entries.some(entry=>entry.name===styleName)) return;
    const ticket={name:styleName};deleteTarget.current=ticket;setDeleting(ticket);setDeleteError('');setNotice('');Keyboard.dismiss();
  };
  const finishDelete=()=>{deleteTarget.current=null;setDeleting(null);setDeleteError('');};
  const cancelDelete=ticket=>{if(!writeBusy.current&&deleteTarget.current===ticket)finishDelete();};
  const remove=async ticket=>{
    if (closing.current||writeBusy.current||deleteTarget.current!==ticket) return;
    setDeleteError('');
    await persist(entries.filter(entry=>entry.name!==ticket.name),()=>{
      setChoice(prev=>{const next=new Map(prev);next.delete(ticket.name);return next;});
      setApplyError('');setNotice(`已删除「${ticket.name}」。`);finishDelete();
    },()=>setDeleteError('未能删除风格，请稍后重试。'));
  };
  const styles=entries.filter(entry=>choice.get(entry.name)?.checked).map(entry=>({...entry,weight:choice.get(entry.name)?.weight??entry.weight}));
  const apply=()=>{
    if (closing.current) return;
    const result=appendPromptCommands(prompt,{prompt:expand,styles});
    if (result.text.length>Math.max(PROMPT_LIMIT,prompt.length)) {setApplyError('画面描述超过 12,000 字，请缩短后再添加命令。');return;}
    if (result.text!==prompt) onChange(result.text);
    close();
  };
  const footer=<View style={s.footer}>
    {!!applyError&&<Text testID="command-apply-error" accessibilityLiveRegion="polite" style={[Type.caption,{color:c.error}]}>{applyError}</Text>}
    <View style={s.footerRow}>
      <SheetButton id="command-new-style" label="添加或管理 LoRA 风格" icon="plus" iconOnly c={c}
        expanded={managing} disabled={load!=='ready'} onPress={()=>{setApplyError('');setNotice('');setManaging(true);}}/>
      <View style={s.footerActions}>
        <SheetButton id="command-cancel" label="取消" c={c} onPress={close}/>
        <SheetButton id="command-apply" label="添加命令" primary c={c} disabled={!expand&&!styles.length} onPress={apply}/>
      </View>
    </View>
  </View>;
  const sheetInk={...ink,...c},cardTone={backgroundColor:c.card,borderColor:c.line};
  const deletionNotice=!!notice&&<Text testID="command-delete-notice" accessibilityLiveRegion="polite" style={[Type.caption,{color:c.muted}]}>{notice}</Text>;
  return <>
    <GoSheet testID="home-command-sheet" title="提示词命令" titleLines={1} stretch dismissBackdrop dismissDrag={false} heightFraction={heightFraction}
      closeText="取消" onClose={close} footer={footer} ink={sheetInk} primitives={primitives}>
      <View style={s.content}>
        <Text style={[Type.caption,{color:c.muted}]}>只编辑描述末尾的命令，不会自动生成图片。</Text>
        <View style={[s.card,cardTone]}>
          <CheckRow id="command-toggle-prompt" label="提示词扩写" detail="-prompt" checked={expand} c={c}
            onToggle={()=>{setApplyError('');setExpand(prev=>!prev);}}/>
        </View>
        <View style={s.section}>
          <Text accessibilityRole="header" style={[Type.section,{color:c.ink}]}>自定义风格化</Text>
          <Text style={[Type.caption,s.token,{color:c.muted}]}>-lora</Text>
        </View>
        {load==='loading'&&<Text accessibilityLiveRegion="polite" style={[Type.caption,{color:c.muted}]}>正在读取本机风格…</Text>}
        {load==='failed'&&<View style={s.formActions}>
          <Text style={[Type.caption,s.loadError,{color:c.error}]}>无法读取本机风格。</Text>
          <SheetButton id="command-retry-styles" label="重试" c={c} onPress={()=>{setLoad('loading');setRetry(prev=>prev+1);}}/>
        </View>}
        {load==='ready'&&!entries.length&&<Text style={[Type.caption,{color:c.muted}]}>用底部 ＋ 添加风格，再勾选并调节强度。</Text>}
        {!managing&&deletionNotice}
        {entries.map(({name,weight})=>{
          const chosen=choice.get(name);
          return <View key={name} testID={`command-style-row-${name}`} style={[s.card,s.styleRow,cardTone]}>
            <CheckRow id={`command-toggle-style-${name}`} label={name} checked={!!chosen?.checked} c={c}
              onToggle={()=>choose(name,{checked:!chosen?.checked})} onLongPress={()=>requestDelete(name)}/>
            <WeightSlider name={name} value={chosen?.weight??weight} c={c} onChange={next=>choose(name,{weight:next})}/>
          </View>;
        })}
      </View>
    </GoSheet>
    {managing&&<GoSheet testID="command-style-manager" title="LoRA 风格" titleLines={1} stretch dismissDrag={false} heightFraction={heightFraction}
      closeText="返回" onClose={closeManager} ink={sheetInk} primitives={primitives}>
      <View style={s.content}>
        {entries.length<MAX_COMMAND_STYLES&&<View style={[s.card,s.form,cardTone]}>
          <Text accessibilityRole="header" style={[Type.label,{color:c.ink}]}>新增自定义风格</Text>
          <StyleNameInput value={name} onSubmit={save} saving={saving} c={c} onChange={value=>{setName(value);setError('');}}/>
          {!!error&&<Text testID="command-style-error" accessibilityLiveRegion="polite" style={[Type.caption,{color:c.error}]}>{error}</Text>}
          <View style={s.formActions}>
            <SheetButton id="command-discard-style" label="返回" c={c} disabled={saving} onPress={closeManager}/>
            <SheetButton id="command-save-style" label={saving?'保存中…':'保存风格'} primary c={c} disabled={saving||!name.trim()} onPress={save}/>
          </View>
        </View>}
        <Text accessibilityRole="header" style={[Type.section,{color:c.ink}]}>已有风格</Text>
        {entries.length>=MAX_COMMAND_STYLES&&<Text style={[Type.caption,{color:c.muted}]}>已达 {MAX_COMMAND_STYLES} 个风格上限，删除后可添加。</Text>}
        {!entries.length&&<Text style={[Type.caption,{color:c.muted}]}>还没有本机风格。</Text>}
        {deletionNotice}
        {entries.map(({name})=><View key={name} style={[s.manageRow,s.card,cardTone]}>
          <Text numberOfLines={1} ellipsizeMode="tail" style={[Type.label,s.styleName,{color:c.ink}]}>{name}</Text>
          <SheetButton id={`command-delete-style-${name}`} label="删除" a11yLabel={`删除风格 ${name}`} destructive
            c={c} disabled={saving} onPress={()=>requestDelete(name)}/>
        </View>)}
      </View>
    </GoSheet>}
    {!!deleting&&<GoSheet dialog testID="command-style-delete-confirmation" onClose={()=>cancelDelete(deleting)} ink={ink} primitives={{Frost}}>
      <DialogFrame actions={<>
        <DialogActionKey testID="command-delete-cancel" label="取消" disabled={saving} onPress={()=>cancelDelete(deleting)}/>
        <DialogActionKey testID="command-delete-confirm" label={saving?'删除中…':'删除'} primary destructive disabled={saving} onPress={()=>remove(deleting)}/>
      </>}>
        <View style={s.dialogBody}>
          <Text accessibilityRole="header" style={[Type.title,{color:ink.ink}]}>删除 LoRA 风格？</Text>
          <Text testID="command-delete-name" style={[Type.label,{color:ink.ink}]}>「{deleting.name}」</Text>
          <Text style={[Type.body,{color:ink.muted}]}>只删除这条本机风格，不改动已写入的描述和命令。</Text>
          {!!deleteError&&<Text testID="command-delete-error" accessibilityLiveRegion="polite" style={[Type.caption,{color:ink.red}]}>{deleteError}</Text>}
        </View>
      </DialogFrame>
    </GoSheet>}
  </>;
}

const s=StyleSheet.create({
  content:{gap:9,paddingTop:6},card:{borderWidth:StyleSheet.hairlineWidth,borderRadius:16},
  checkRow:{flexDirection:'row',alignItems:'center',minHeight:46,paddingVertical:6,paddingHorizontal:12,gap:10},
  check:{width:19,height:19,flexShrink:0,borderRadius:5,borderWidth:1,alignItems:'center',justifyContent:'center'},
  checkCopy:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:8},
  section:{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',columnGap:8,paddingTop:6},
  styleRow:{flexDirection:'row',flexWrap:'nowrap',alignItems:'center',paddingHorizontal:10,gap:8},
  styleCheck:{flex:1,minWidth:44,gap:6,paddingHorizontal:0},styleName:{flex:1,minWidth:0},
  token:{fontVariant:['tabular-nums']},
  weight:{flex:1.25,minWidth:71,flexDirection:'row',flexWrap:'nowrap',alignItems:'center',gap:6},
  readout:{fontVariant:['tabular-nums'],fontWeight:'600',textAlign:'right',width:39,flexShrink:0},
  slider:{flex:1,minWidth:26,minHeight:44,justifyContent:'center'},
  track:{height:4,borderRadius:2,marginHorizontal:SLIDER_INSET},fill:{height:4,borderRadius:2},
  thumb:{position:'absolute',width:SLIDER_INSET*2,height:SLIDER_INSET*2,borderRadius:SLIDER_INSET,borderWidth:2,top:'50%',marginTop:-SLIDER_INSET},
  manageRow:{flexDirection:'row',alignItems:'center',paddingHorizontal:10,gap:8},
  dialogBody:{gap:8},
  form:{padding:12,gap:8},field:{borderRadius:12,borderWidth:1,paddingHorizontal:10,paddingVertical:8,minHeight:44},
  formActions:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',flexWrap:'wrap',gap:6},loadError:{flex:1},
  footer:{gap:4},footerRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:5,flexWrap:'wrap'},
  footerActions:{marginLeft:'auto',flexDirection:'row',justifyContent:'flex-end',flexWrap:'wrap',gap:5,flexShrink:1},
  buttonHit:{minHeight:44,minWidth:44,justifyContent:'center',flexShrink:1},square:{width:44,height:44,justifyContent:'center'},
  buttonFace:{minHeight:38,borderRadius:999,borderWidth:1,alignItems:'center',justifyContent:'center',paddingHorizontal:6,paddingVertical:4},
  buttonText:{textAlign:'center'},disabledButton:{opacity:.5},
});
