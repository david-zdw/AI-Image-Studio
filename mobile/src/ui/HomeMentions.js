import React,{useLayoutEffect,useRef,useState} from 'react';
import {Image,ScrollView,StyleSheet,Text,View} from 'react-native';
import {Frost,Icon,Type,useInk} from './kit';
import {GoTap} from './goWorkPrimitives';
import {mediaSource} from './model';

const LIMIT=12000;
const bound=(n,length)=>Math.min(length,Math.max(0,n));
const atToken=/[@＠](?:参考(?:图\d*)?)?$/u;

// Infer the immediate caret for the text-change event. Android may deliver its
// selection event later, so reading only the last selection misses a just-typed @.
function caretAfterChange(before,after,selection){
  if(selection){
    const {start,end}=selection,length=after.length-(before.length-(end-start));
    if(length>=0&&after.startsWith(before.slice(0,start))&&after.endsWith(before.slice(end)))return start+length;
  }
  let left=0,right=0;
  while(left<before.length&&left<after.length&&before[left]===after[left])left++;
  while(right<before.length-left&&right<after.length-left&&before[before.length-right-1]===after[after.length-right-1])right++;
  return after.length-right;
}

export function useHomeMentions({prompt,setPrompt,input}) {
  const [mode,setMode]=useState(null),position=useRef(null),pendingCaret=useRef(null),latest=useRef(prompt);
  latest.current=prompt;
  const updateSelection=({nativeEvent:{selection}})=>{
    if(pendingCaret.current)return;
    position.current={start:selection.start,end:selection.end};
    if(mode?.source==='typed'&&(selection.start!==selection.end||selection.end!==mode.end))setMode(null);
  };
  const onChange=value=>{
    const before=latest.current,caret=caretAfterChange(before,value,position.current),match=value.slice(0,caret).match(atToken);
    const previous=position.current;
    position.current={start:caret,end:caret};latest.current=value;
    // Only a newly typed or pasted @ opens the menu. Typing at an existing
    // @ reference later should not reopen choices unless they were already open.
    const typedAt=match&&((value.length>before.length&&/[@＠]/u.test(value.slice(match.index,caret))&&
      (!before.slice(0,previous?.start??before.length).match(atToken)||value.slice(match.index,caret).length===1))||mode?.source==='typed');
    setMode(typedAt?{source:'typed',start:match.index,end:caret}:null);
    setPrompt(value);
  };
  const toggle=()=>setMode(a=>a?.source==='button'?null:{source:'button'});
  const close=()=>setMode(null);
  const insert=index=>{
    // Resolve a typed trigger at the live location. The button instead uses the
    // actual native caret/selected range, not the end of the draft.
    const selection=mode?.source==='typed'?mode:position.current||{start:prompt.length,end:prompt.length};
    const start=bound(selection.start,prompt.length),end=bound(selection.end,prompt.length);
    const token=`@参考图${index+1}`;
    const prefix=prompt.slice(0,start),suffix=prompt.slice(end);
    const leading=prefix&&!/\s$/u.test(prefix)?' ':'',trailing=suffix&&/^\s/u.test(suffix)?'':' ';
    const insertion=leading+token+trailing;
    if(prefix.length+insertion.length+suffix.length>LIMIT)return false;
    const value=prefix+insertion+suffix,caret=start+insertion.length;
    position.current={start:caret,end:caret};
    setMode(null);
    if(value===prompt){input.current?.setSelection?.(caret,caret);return true;}
    pendingCaret.current={value,caret};
    setPrompt(value);
    return true;
  };
  useLayoutEffect(()=>{
    const change=pendingCaret.current;
    if(!change)return;
    pendingCaret.current=null;
    if(change.value===prompt)input.current?.setSelection?.(change.caret,change.caret);
  },[prompt,input]);
  return {active:!!mode,toggle,close,insert,onChange,updateSelection};
}

export default function HomeMentions({refs,onMention,onAdd,onClose,small}) {
  const t=useInk();
  return <View testID="home-mention-suggestions" style={z.panel}>
    <Frost variant="panel" radius={14} lift={0}/>
    <View style={z.heading}>
      <Text accessibilityRole="header" style={[Type.caption,z.grow,{color:t.ink}]}>{refs.length?'提及参考图':'没有参考图'}</Text>
      <GoTap testID="home-mention-close" accessibilityLabel="关闭参考图建议" onPress={onClose} style={z.close} faceStyle={z.center} radius={999}>
        <Icon name="close" size={16} color={t.muted}/>
      </GoTap>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{maxHeight:small?96:148}}>
      {refs.map((item,index)=>{
        const n=index+1,source=mediaSource(item);
        return <GoTap key={`${item.file}-${n}`} testID={`home-mention-ref-${n}`} accessibilityLabel={`插入 @参考图${n}`} onPress={()=>onMention(index)} faceStyle={z.row}>
          {source?<Image accessible={false} source={source} style={z.thumb} fadeDuration={0}/>:<Icon name="image" size={20} color={t.accent}/>}
          <Text style={[Type.body,z.grow,{color:t.ink}]}>@参考图{n}</Text>
        </GoTap>;
      })}
      {!refs.length&&<GoTap testID="home-mention-add-ref" accessibilityLabel="添加参考图" onPress={onAdd} faceStyle={z.row}>
        <Icon name="plus" size={19} color={t.accent}/><Text style={[Type.body,z.grow,{color:t.ink}]}>添加参考图</Text>
      </GoTap>}
    </ScrollView>
  </View>;
}

const z=StyleSheet.create({
  panel:{borderRadius:14,paddingHorizontal:4,paddingBottom:4},grow:{flex:1,minWidth:0},
  heading:{minHeight:40,paddingLeft:8,flexDirection:'row',alignItems:'center'},close:{height:40,width:44,flexShrink:0},center:{alignItems:'center',justifyContent:'center'},
  row:{minHeight:44,padding:6,gap:8,flexDirection:'row',alignItems:'center'},thumb:{height:32,width:32,borderRadius:8},
});