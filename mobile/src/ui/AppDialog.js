import React,{useEffect,useMemo,useRef,useState} from 'react';
import {AccessibilityInfo,findNodeHandle,Keyboard,ScrollView,StyleSheet,Text,View} from 'react-native';
import {DialogActionKey} from './FloatingActionKey';
import {GoSheet,useGoSheetActionGuard} from './GoSheet';
import {Frost,Type,useInk} from './kit';

// Ref ownership is synchronous: two taps, outside dismissal, and a stale
// closure from an older dialog cannot decide the same request twice.
export function useAppDialog(){
  const [request,setRequest]=useState(null),current=useRef(null),live=useRef(true),serial=useRef(0);
  const actions=useMemo(()=>{
    const settle=(entry,accepted)=>{
      if(!entry||entry!==current.current)return;
      current.current=null;
      if(live.current)setRequest(null);
      entry.resolve(accepted);
    };
    const show=options=>{
      if(!live.current||current.current)return Promise.resolve(false);
      Keyboard.dismiss();
      return new Promise(resolve=>{
        const entry={...options,id:++serial.current,resolve};
        current.current=entry;setRequest(entry);
      });
    };
    return {show,settle,dismiss:()=>settle(current.current,false)};
  },[]);
  useEffect(()=>{live.current=true;return()=>{live.current=false;actions.dismiss();};},[actions]);
  return {...actions,request};
}

export function AppDialog({dialog}){
  const ink=useInk(),entry=dialog.request;
  if(!entry)return null;
  const cancel=()=>dialog.settle(entry,false);
  return <GoSheet dialog ink={ink} primitives={{Frost}} testID="app-dialog" onClose={cancel}>
    <DialogContent key={entry.id} entry={entry} cancel={cancel} confirm={()=>dialog.settle(entry,true)}/>
  </GoSheet>;
}

function DialogContent({entry,cancel,confirm}){
  const t=useInk(),title=useRef(null),active=useGoSheetActionGuard();
  const {title:heading,message,confirmLabel='知道了',cancelLabel='取消',notice=false,destructive=false}=entry;
  // Put initial screen-reader focus on the explanation, never on confirmation.
  useEffect(()=>{
    if(!AccessibilityInfo.setAccessibilityFocus||!findNodeHandle)return;
    const frame=requestAnimationFrame(()=>{
      const node=title.current&&findNodeHandle(title.current);
      if(node!=null&&active())AccessibilityInfo.setAccessibilityFocus(node);
    });
    return()=>cancelAnimationFrame(frame);
  },[active]);
  return <DialogFrame actions={<>
    {!notice&&<DialogActionKey label={cancelLabel} testID="app-dialog-cancel" onPress={cancel}/>}
    <DialogActionKey label={confirmLabel} testID="app-dialog-confirm" onPress={confirm} primary destructive={destructive}/>
  </>}>
    <View ref={title} accessible accessibilityRole="header" accessibilityLabel={[heading,message].filter(Boolean).join('。')}>
      <Text testID="app-dialog-title" style={[Type.title,{color:t.ink}]}>{heading}</Text>
      {!!message&&<Text testID="app-dialog-message" style={[Type.body,s.message,{color:t.muted}]}>{message}</Text>}
    </View>
  </DialogFrame>;
}

// Keep both the copy and the action row reachable in a short window at large text sizes.
export function DialogFrame({children,actions}){
  return <ScrollView keyboardShouldPersistTaps="handled" style={s.scroll} contentContainerStyle={s.content}>
    {children}<View style={s.actions}>{actions}</View>
  </ScrollView>;
}

const s=StyleSheet.create({
  scroll:{flexGrow:0,flexShrink:1},content:{padding:20,gap:16},message:{marginTop:8},
  actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',alignItems:'center',gap:8},
});
