import React from 'react';
import {Platform, requireNativeComponent, StyleSheet, UIManager, View} from 'react-native';

// Expanded shadow sibling; keep in sync with AcrylicMaterial.SHADOW_OUTSET_DP.
export const ACRYLIC_SHADOW_OUTSET = 32;
export const ACRYLIC_CONTACT_OUTSET = 8;
export const ACRYLIC_COMPACT_CONTACT_OUTSET = ACRYLIC_CONTACT_OUTSET / 2;
const name = 'StudioAcrylicView';
const NativeAcrylic = Platform.OS === 'android' && typeof requireNativeComponent === 'function' &&
  typeof UIManager?.getViewManagerConfig === 'function' && UIManager.getViewManagerConfig(name)
  ? requireNativeComponent(name) : null;

// Safe static fills for previews/hosts without the native renderer; no baked screenshots or textures.
const palettes = {
  mist: {ambient:['#f0f4fd','#1c1f28'], dock:['#fbfcfff5','#292e39f7'], sheet:['#f6f9fe','#232832'],
    primary:['#4b67b4','#97b1f0'], thumb:['#dee8ff','#2e3c5f'], ink:'#1e232e', shadow:'#0b152d'},
  daiqing: {ambient:['#edf5fb','#192026'], dock:['#fafcfef5','#253037f7'], sheet:['#f5fafd','#202930'],
    primary:['#236185','#8cb9d7'], thumb:['#dbeaf5','#274152'], ink:'#1a252c', shadow:'#001928'},
  amber: {ambient:['#f8f3ed','#231f18'], dock:['#fdfcfaf5','#332d25f7'], sheet:['#fbf8f5','#2d2720'],
    primary:['#8d6636','#ccac87'], thumb:['#f2e6d9','#4c3a25'], ink:'#28221a', shadow:'#201302'},
};
const tones = {mist:'mist', daiqing:'daiqing', amber:'amber', slate:'daiqing', sand:'amber'};
const knownVariant = new Set(['panel','primary','dock','sheet','button','thumb','ambient','shadow','contactShadow','compactContactShadow']);
const bodyAlpha = {panel:['b8','0f'], button:['a8','12']};
const strokeAlpha = {panel:['0f','1e'], primary:['1f','14'], dock:['14','17'], sheet:['12','14'],
  button:['12','14'], thumb:['0f','12']};
const hidden = {
  pointerEvents:'none', accessible:false, accessibilityElementsHidden:true,
  importantForAccessibility:'no-hide-descendants',
};

export default function AcrylicLayer({variant = 'panel', tone = 'mist', dark = false, radius = 0, shadowDepth, style, layer, lifted = false}) {
  const mode = dark ? 1 : 0;
  const corner = Number.isFinite(radius) ? Math.max(0, radius) : 0;
  const fill = [StyleSheet.absoluteFillObject, style];
  const material = knownVariant.has(variant) ? variant : 'panel';
  const toneKey = Object.prototype.hasOwnProperty.call(tones,tone) ? tones[tone] : 'mist';
  const depth = Number.isFinite(shadowDepth) ? Math.max(0, Math.min(1, shadowDepth)) : 1;
  const part = material === 'panel' && (layer === 'face' || layer === 'edge') ? layer : undefined;
  const contact = material === 'contactShadow' || material === 'compactContactShadow';
  if (NativeAcrylic) {
    const shadowProps = material === 'shadow' || contact ? {shadowDepth:depth} : null;
    const liftProps = material === 'compactContactShadow' && lifted ? {lifted:true} : null;
    return <NativeAcrylic {...hidden} {...shadowProps} {...liftProps} variant={material} tone={toneKey} dark={dark} radius={corner} layer={part} style={fill}/>;
  }
  // The contact blur needs native gradients. Leave it clear in a static preview, never a hard ring.
  if (contact) return null;
  const palette = palettes[toneKey];
  if (material === 'shadow') {
    // No filter in the fallback: 1dp outside line, no opaque center or raised platform frame.
    const inset = ACRYLIC_SHADOW_OUTSET - 1;
    return <View {...hidden} style={fill}>{depth > 0 && <View style={{position:'absolute',
      top:inset,left:inset,right:inset,bottom:inset,borderRadius:corner + 1,borderWidth:1,
      borderColor:dark ? '#00000032' : `${palette.shadow}0f`,opacity:depth}}/>}</View>;
  }
  const backgroundColor = part === 'edge' ? undefined : palette[material]?.[mode] ?? `#ffffff${bodyAlpha[material][mode]}`;
  const pixel = StyleSheet.hairlineWidth || 1;
  // An inset uniform RN border keeps one closed AA contour independent of the face.
  // Without the native shader we retain the perimeter only; no hard bands or edge masks.
  const border = part !== 'face' && strokeAlpha[material] ? {
    position:'absolute',top:pixel,right:pixel,bottom:pixel,left:pixel,
    borderRadius:Math.max(0,corner-pixel),borderWidth:Math.max(.5,pixel),
    borderColor:`${dark ? '#ffffff' : material === 'primary' ? palette.ink : palette.shadow}${strokeAlpha[material][mode]}`,
  } : null;
  return <View {...hidden} style={[fill,{borderRadius:corner,backgroundColor}]}>
    {border && <View {...hidden} style={border}/>}
  </View>;
}
