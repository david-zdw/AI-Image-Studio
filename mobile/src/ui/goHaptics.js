import {NativeModules,Platform} from 'react-native';

// Semantic selection tick only. No vibrator permission, timers, or fallback buzz.
export function selectionClick(){
  if(Platform.OS==='android')NativeModules.Studio?.selectionClick?.();
}
