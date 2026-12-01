import {NativeModules,Platform} from 'react-native';

// A missing native module (including an older host) is silently unsupported.
export function prepareWheelFeedback(soundEnabled=true){
  if(Platform.OS!=='android')return;
  const bridge=NativeModules.StudioWheelFeedback;
  if(bridge?.prepareWithSound)bridge.prepareWithSound(soundEnabled!==false);
  else bridge?.prepare?.();
}

export function wheelDetent(wheel, soundEnabled=true){
  if(Platform.OS!=='android')return;
  const bridge=NativeModules.StudioWheelFeedback;
  if(bridge?.detentFromWheel)bridge.detentFromWheel(wheel??'',soundEnabled!==false);
  // Old hosts couple haptic and audio; never call that path with sound off.
  else if(soundEnabled!==false)bridge?.detent?.();
}

export function releaseWheelFeedback(){
  if(Platform.OS==='android')NativeModules.StudioWheelFeedback?.release?.();
}
