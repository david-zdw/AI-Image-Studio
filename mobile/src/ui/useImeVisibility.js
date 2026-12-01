import {useSyncExternalStore} from 'react';
import {AppState,DeviceEventEmitter,Keyboard,NativeModules,Platform} from 'react-native';

// One window observer shared by the writing pane, navigation and results search.
// Focus survives Android Back; neither focus nor a late IME text update implies visibility.
const subscribers=new Set();
let visible=false,stop;
const snapshot=()=>visible;
function publish(value){
  if(typeof value!=='boolean'||value===visible)return;
  visible=value;for(const callback of subscribers)callback();
}
function start(){
  const native=Platform.OS==='android'?NativeModules?.StudioImeWindow:null;
  const actual=!!(native?.observeWindow&&DeviceEventEmitter?.addListener);
  const off=[];
  if(actual){
    // Subscribe before the initial snapshot is emitted. Native samples are ordered on the UI thread.
    off.push(DeviceEventEmitter.addListener('studioImeVisibility',publish));
    native.observeWindow();
  }else publish(!!Keyboard.isVisible?.());
  const reread=()=>native?.refreshWindow?.();
  const ios=Platform.OS==='ios';
  off.push(Keyboard.addListener?.(ios?'keyboardWillShow':'keyboardDidShow',actual?reread:()=>publish(true)),
    Keyboard.addListener?.(ios?'keyboardWillHide':'keyboardDidHide',actual?reread:()=>publish(false)),
    AppState?.addEventListener?.('change',state=>{
      if(state==='active'){if(actual)reread();else publish(!!Keyboard.isVisible?.());}
      else publish(false);
    }));
  return ()=>{for(const entry of off)entry?.remove?.();if(actual)native.stopWindow?.();visible=false;};
}
function subscribe(callback){
  subscribers.add(callback);if(subscribers.size===1)stop=start();
  return ()=>{subscribers.delete(callback);if(!subscribers.size){stop?.();stop=undefined;}};
}
export function useImeVisibility(){return useSyncExternalStore(subscribe,snapshot,snapshot);}
