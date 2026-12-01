import {useCallback,useEffect,useRef,useState} from 'react';
import {BackHandler,Keyboard} from 'react-native';

const destinations=['home','results','inspiration','settings'];
const initial={page:'home',serial:0,direction:1,seenInspiration:false,focusKey:false};

// Changing a destination never submits work, and completion of a background
// request must not pull a user out of an editor or a credential form.
export function useDestinations(overlay,closeOverlay,showDialog,resultsBackRef){
  const [location,setLocation]=useState(initial), live=useRef(initial), guard=useRef({dirty:false,busy:false}),asking=useRef(false);
  const onDirty=useCallback((dirty,busy)=>{guard.current={dirty:!!dirty,busy:!!busy};},[]);
  const jump=useCallback((page,focusKey=false)=>{
    if(!destinations.includes(page))return;
    const old=live.current;
    Keyboard.dismiss();closeOverlay();
    if(old.page===page)return;
    const next={page,serial:old.serial+1,direction:destinations.indexOf(page)>destinations.indexOf(old.page)?1:-1,seenInspiration:old.seenInspiration||page==='inspiration',focusKey:page==='settings'&&!!focusKey};
    guard.current={dirty:false,busy:false};live.current=next;setLocation(next);
  },[closeOverlay]);
  const select=useCallback((page,focusKey=false)=>{
    const old=live.current;if(old.page===page||!destinations.includes(page))return;
    if(old.page==='settings'){
      if(guard.current.busy||asking.current)return;
      if(guard.current.dirty){
        asking.current=true;
        void showDialog({title:'离开设置？',message:'未保存的地址、模型或 Key 输入将被舍弃。',cancelLabel:'继续编辑',confirmLabel:'舍弃并离开',destructive:true}).then(ok=>{
          asking.current=false;if(ok&&live.current===old&&!guard.current.busy)jump(page,focusKey);
        });return;
      }
    }
    jump(page,focusKey);
  },[jump,showDialog]);
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',()=>{
      // Android delivers an open Modal its own onRequestClose first.
      if(overlay||live.current.page==='home')return false;
      if(live.current.page==='results'&&resultsBackRef?.current?.())return true;
      select('home');return true;
    });return()=>sub.remove();
  },[overlay,select,resultsBackRef]);
  return {...location,jump,select,onDirty};
}
