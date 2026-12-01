import React,{createContext,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {AccessibilityInfo,Animated,Easing,Image,Pressable,StyleSheet,Text,TextInput,useColorScheme,View} from 'react-native';
import AcrylicLayer,{ACRYLIC_SHADOW_OUTSET} from './Acrylic';
import {goTheme} from './goTheme';
import {PRESS,physical,reachAt,useGoPress} from './goPress';
import {selectionClick} from './goHaptics';
import {GoSheet,useGoSheetActionGuard} from './GoSheet';

const C=createContext({...goTheme(),fluid:false,reduced:true});
export const useInk=()=>useContext(C);
export function Ink({settings={},children}){
  const system=useColorScheme(),[reducedSystem,setReduce]=useState(true);
  useEffect(()=>{
    let live=true,changed=false;
    const sub=AccessibilityInfo.addEventListener('reduceMotionChanged',v=>{changed=true;if(live)setReduce(!!v);});
    AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(live&&!changed)setReduce(!!v);}).catch(()=>{});
    return()=>{live=false;sub.remove();};
  },[]);
  const dark=settings.appearance==='dark'||(settings.appearance!=='light'&&system==='dark');
  const reduced=reducedSystem||!!settings.reduceMotion,fluid=!reduced&&settings.fluidMotion!==false;
  const value=useMemo(()=>({...goTheme(settings.palette,dark),reduced,fluid}),[settings.palette,dark,reduced,fluid]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
const icons={home:require('./art/home.png'),history:require('./art/history.png'),settings:require('./art/settings.png'),sliders:require('./art/settings.png'),pen:require('./art/pen.png'),book:require('./art/book.png'),expand:require('./art/expand.png'),spark:require('./art/spark.png'),plus:require('./art/plus.png'),close:require('./art/close.png'),down:require('./art/down.png'),right:require('./art/right.png'),check:require('./art/check.png'),image:require('./art/image.png'),download:require('./art/download.png'),key:require('./art/key.png'),copy:require('./art/copy.png'),share:require('./art/share.png'),trash:require('./art/trash.png'),marker:require('./art/marker.png'),lens:require('./art/lens.png'),search:require('./art/search.png'),folder:require('./art/folder.png'),arrow:require('./art/arrow.png'),grid:require('./art/grid.png'),text:require('./art/text.png'),back:require('./art/back.png'),minus:require('./art/minus.png'),reset:require('./art/reset.png'),info:require('./art/info.png')};
const revealMask=require('./art/go-glow.png');
const DECORATION={pointerEvents:'none',accessible:false,importantForAccessibility:'no-hide-descendants',accessibilityElementsHidden:true};
export function Icon({name,size=20,color}){const t=useInk();return icons[name]?<Image source={icons[name]} accessible={false} importantForAccessibility="no" fadeDuration={0} resizeMode="contain" style={{width:size,height:size,tintColor:color||t.ink}}/>:null;}
export function Mark({size=34}){return <Image accessible={false} importantForAccessibility="no" source={require('./art/mark.png')} fadeDuration={0} style={{height:size,width:size}}/>;}
export function Label({children,style}){const t=useInk();return <Text style={[Type.caption,{color:t.muted},style]}>{children}</Text>;}
export function Body({children,style,...props}){const t=useInk();return <Text {...props} style={[Type.body,{color:t.ink},style]}>{children}</Text>;}
export function Head({children}){const t=useInk();return <Text accessibilityRole="header" style={[Type.section,{color:t.ink,marginTop:16,marginBottom:8}]}>{children}</Text>;}
export function Note({children,danger=false}){const t=useInk();return <Text accessibilityLiveRegion="polite" style={[Type.body,{color:danger?t.red:t.muted,marginVertical:4}]}>{children}</Text>;}

export const SHADOW_MARGIN=ACRYLIC_SHADOW_OUTSET;
const LIFT={sheet:1,dock:1};
export function Frost({radius=14,strength,variant='panel',style,lift,layer}){
  const t=useInk(),depth=lift==null?LIFT[variant]||0:lift;
  return <View {...DECORATION} style={[StyleSheet.absoluteFillObject,{borderRadius:radius},style]}>
    {depth>0&&<AcrylicLayer variant="shadow" radius={radius} tone={t.tone} dark={t.dark} shadowDepth={variant==='sheet'?1:.76} style={{position:'absolute',left:-SHADOW_MARGIN,right:-SHADOW_MARGIN,top:-SHADOW_MARGIN,bottom:-SHADOW_MARGIN}}/>}
    {/* Let Acrylic own the contour; adding another clip here can cut its corner highlights. */}
    <AcrylicLayer radius={radius} variant={variant} tone={t.tone} dark={t.dark} layer={layer} style={strength==null?undefined:{opacity:Math.max(0,Math.min(1,strength))}}/>
  </View>;
}
export const Type=StyleSheet.create({
  display:{fontSize:22,lineHeight:29,fontWeight:'600'},welcome:{fontSize:28,lineHeight:35,fontWeight:'300'},
  title:{fontSize:18,lineHeight:25,fontWeight:'600'},section:{fontSize:16,lineHeight:23,fontWeight:'600'},value:{fontSize:16,lineHeight:23,fontWeight:'600'},body:{fontSize:14,lineHeight:22,fontWeight:'400'},
  caption:{fontSize:12,lineHeight:18,fontWeight:'400'},label:{fontSize:14,lineHeight:20,fontWeight:'600',letterSpacing:.1},micro:{fontSize:11,lineHeight:15,fontWeight:'500',letterSpacing:.2},tab:{fontSize:12,fontWeight:'600'}
});
export function moveSpring(value,toValue,clamp=false){return physical(value,toValue,320,clamp?0:.15);}
export function useMotionProgress(active,duration=160){
  const {reduced}=useInk(),v=useRef(new Animated.Value(Number(active))).current;
  useEffect(()=>{if(reduced){v.setValue(Number(active));return;}const a=Animated.timing(v,{toValue:Number(active),duration,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});a.start();return()=>a.stop();},[active,duration,reduced,v]);
  return reduced?Number(active):v;
}
// Existing custom cards can keep their callback contract; kit-owned controls also
// distinguish scroll cancellation from confirmation, before calling any business action.
export function usePressMotion(disabled=false,amount=.97,_settle=false,_button=false,managed=false){const {reduced,fluid}=useInk();return useGoPress({disabled,reduced,fluid,managed,amount});}
export function Reveal({motion,radius=14,yOffset=0,xOffset=0,high=false}){
  const t=useInk(),[extent,setExtent]=useState(null);
  if(!motion.origin)return null;
  const {x,y}=motion.origin,b=motion.box?.current||extent,reach=b?reachAt(x,y,b.width,b.height):Math.min(PRESS.reach,Math.max(48,x,y,Math.hypot(x,y))),size=2*reach;
  // An app-generated soft radial mask fades at the edge. Crossfade and growth
  // are independent native values; only the clipped, non-interactive child moves.
  const opacity=motion.light.interpolate({inputRange:[0,1],outputRange:[0,high?(t.dark?.115:.030):.19],extrapolate:'clamp'});
  const scale=motion.growth.interpolate({inputRange:[0,1],outputRange:[.35,1],extrapolate:'clamp'});
  return <View {...DECORATION} onLayout={e=>{if(motion.box?.current)return;const b=e.nativeEvent.layout;if(b.width>0&&b.height>0)setExtent(old=>old?.width===b.width&&old.height===b.height?old:{width:b.width,height:b.height});}} style={[StyleSheet.absoluteFillObject,{borderRadius:radius,overflow:'hidden'}]}>
    <Animated.View testID="go-ink-glow" style={{position:'absolute',left:x+xOffset-reach,top:y+yOffset-reach,width:size,height:size,opacity,transform:[{scale}]}}>
      <Image source={revealMask} accessible={false} fadeDuration={0} resizeMode="stretch" style={{width:'100%',height:'100%',tintColor:high?t.primaryInk:t.accent}}/>
    </Animated.View>
  </View>;
}
const dimInk=(color,disabled)=>disabled?color+'73':color;
function useTouch(disabled,onPress,delay=false){
  const m=usePressMotion(disabled,.97,false,false,true),active=useGoSheetActionGuard();
  return [m,{onLayout:m.layout,onPressIn:m.pressIn,onPressOut:m.pressOut,unstable_pressDelay:delay?90:0,onPress:e=>{if(disabled||!onPress||!active())return;m.confirm();selectionClick();return onPress(e);}}];
}
function Edge({radius,pressed}){const t=useInk();return pressed?<View {...DECORATION} style={[StyleSheet.absoluteFillObject,{borderRadius:radius,borderWidth:1,borderColor:t.accent+'66'}]}/>:null;}
export function IconButton({name,label,onPress,testID,disabled=false,invert=false,expanded}){
  const t=useInk(),[m,touch]=useTouch(disabled,onPress);
  return <Pressable {...touch} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled,...(expanded==null?{}:{expanded})}} disabled={disabled} testID={testID} style={s.iconTarget}>
    {({pressed})=><Animated.View pointerEvents="none" style={[s.iconFace,{transform:[{scale:m.scale}],backgroundColor:invert?'#152030c9':undefined}]}>
      {!invert&&<Frost variant="button" radius={999}/>}<Reveal motion={m} radius={999} xOffset={-4} yOffset={-4}/><Edge radius={999} pressed={pressed&&!disabled&&t.reduced}/><Icon name={name} color={dimInk(invert?'#ffffff':t.ink,disabled)}/>
    </Animated.View>}
  </Pressable>;
}
export function Action({text,onPress,icon,kind='secondary',compact=false,disabled=false,testID,style,accessibilityLabel,selected}){
  const t=useInk(),primary=kind==='primary',plain=kind==='plain',[m,touch]=useTouch(disabled,onPress),color=dimInk(primary?t.primaryInk:kind==='danger'?t.red:plain?t.accent:t.ink,disabled),minHeight=primary?48:44;
  return <Pressable {...touch} accessibilityRole="button" accessibilityLabel={accessibilityLabel||text} accessibilityState={{disabled,...(selected!=null?{selected}:{})}} testID={testID} disabled={disabled} style={[{minWidth:44,minHeight,justifyContent:'center'},style]}>
    {({pressed})=><Animated.View pointerEvents="none" style={[s.row,{minHeight:primary?48:compact?36:44,borderRadius:999,gap:compact?4:8,paddingHorizontal:compact?10:16,transform:[{scale:m.scale}]}]}>
      {!plain&&<Frost variant={primary?'primary':selected?'thumb':'button'} radius={999}/>}<Reveal motion={m} radius={999} high={primary}/><Edge pressed={pressed&&!disabled&&t.reduced} radius={999}/>
      {icon&&<Icon name={icon} size={compact?16:18} color={color}/>}<Text style={[Type.label,{color,flexShrink:1,textAlign:'center'}]}>{text}</Text>
    </Animated.View>}
  </Pressable>;
}
export function Choice({label,onPress,selected=false,detail,icon,index,testID,disabled=false}){
  const t=useInk(),[m,touch]=useTouch(disabled,onPress,true),color=dimInk(t.ink,disabled);
  return <Pressable {...touch} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={detail} accessibilityState={{selected,disabled}} testID={testID} disabled={disabled}>
    {({pressed})=><Animated.View pointerEvents="none" style={[s.choice,{minHeight:detail?64:52,backgroundColor:selected?t.on:undefined,transform:[{scale:m.scale}]}]}>
      <Reveal motion={m} radius={14}/><Edge radius={14} pressed={pressed&&t.reduced&&!disabled}/>
      {index!=null&&<Label style={{minWidth:24,color:t.muted,fontVariant:['tabular-nums']}}>{index}</Label>}{icon&&<Icon name={icon} color={t.muted}/>}
      <View style={s.grow}><Text style={[Type.body,{color,fontWeight:selected?'600':'400'}]}>{label}</Text>{!!detail&&<Label>{detail}</Label>}</View><Icon name={selected?'check':'right'} size={18} color={dimInk(selected?t.accent:t.hint,disabled)}/>
    </Animated.View>}
  </Pressable>;
}
function Chip({label,checked,multi,disabled,testID,onPress}){
  const t=useInk(),[m,touch]=useTouch(disabled,onPress),color=dimInk(checked?t.onSoft:t.muted,disabled);
  return <Pressable {...touch} accessibilityRole={multi?'checkbox':'button'} accessibilityState={multi?{checked,disabled}:{selected:checked,disabled}} disabled={disabled} testID={testID} style={{minHeight:44,minWidth:44,justifyContent:'center',maxWidth:'100%'}}>
    {({pressed})=><Animated.View pointerEvents="none" style={[s.row,{minHeight:36,gap:5,paddingHorizontal:12,borderRadius:999,transform:[{scale:m.scale}]}]}><Frost variant={checked?'thumb':'button'} radius={999}/><Reveal motion={m} radius={999}/><Edge radius={999} pressed={pressed&&t.reduced&&!disabled}/>{checked&&<Icon name="check" size={15} color={color}/>}<Text style={[Type.caption,{fontSize:13,fontWeight:'600',color,flexShrink:1}]}>{label}</Text></Animated.View>}
  </Pressable>;
}
export function Chips({items,selected,onPress,idPrefix,disabled=false}){const multi=Array.isArray(selected);return <View style={s.chips}>{items.map(x=>{const [v,label]=Array.isArray(x)?x:[x,String(x)];return <Chip key={String(v)} label={label} checked={multi?selected.includes(v):selected===v} multi={multi} disabled={disabled} testID={idPrefix?`${idPrefix}-${v}`:undefined} onPress={()=>onPress(v)}/>;})}</View>;}
// Keep icon, editable text and clear target in real layout slots. Android's native
// EditText can otherwise draw its hint over an absolutely positioned leading icon.
export function SearchBox({testID,value,onChangeText,placeholder,accessibilityLabel,compact=false,maxLength}){
  const t=useInk(),[focused,setFocused]=useState(false),radius=compact?999:16;
  return <View style={[s.searchRow,{minHeight:compact?44:56,paddingRight:value?4:16}]}>
    <Frost variant="button" radius={radius}/>
    {focused&&<View {...DECORATION} style={[StyleSheet.absoluteFillObject,{borderRadius:radius,borderColor:t.accent,borderWidth:1}]}/>}
    <Icon name="search" size={18} color={focused?t.accent:t.hint}/>
    <TextInput testID={testID} accessibilityLabel={accessibilityLabel||placeholder} value={value} onChangeText={onChangeText} placeholder={placeholder}
      autoCorrect={false} returnKeyType="search" maxLength={maxLength} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
      placeholderTextColor={t.hint} selectionColor={t.accent} underlineColorAndroid="transparent" style={[Type.body,s.searchInput,{color:t.ink}]}/>
    {!!value&&<IconButton testID={testID+'-clear'} name="close" label="清除搜索" onPress={()=>onChangeText('')}/>}
  </View>;
}
export function Field({label,style,inputStyle,numberOfLines,multiline=false,onFocus,onBlur,error,radius=14,...props}){
  const t=useInk(),[focused,focus]=useState(false),disabled=props.editable===false;
  return <View style={[{marginTop:8},style]}><View style={[s.field,{borderRadius:radius}]}><Frost variant="button" radius={radius}/><View {...DECORATION} style={[StyleSheet.absoluteFillObject,{borderRadius:radius,borderColor:error?t.red:focused&&!disabled?t.accent:'transparent',borderWidth:1}]}/>
    {!!label&&<Text importantForAccessibility="no" accessibilityElementsHidden style={[Type.caption,{paddingHorizontal:14,paddingTop:8,color:dimInk(t.muted,disabled)}]}>{label}</Text>}
    <TextInput {...props} accessibilityLabel={props.accessibilityLabel||label} accessibilityState={{...props.accessibilityState,disabled}} accessibilityHint={error||props.accessibilityHint} onFocus={e=>{focus(true);onFocus?.(e);}} onBlur={e=>{focus(false);onBlur?.(e);}} placeholderTextColor={dimInk(t.hint,disabled)} numberOfLines={numberOfLines} multiline={multiline} selectionColor={t.accent} underlineColorAndroid="transparent" style={[Type.body,{color:dimInk(t.ink,disabled),paddingHorizontal:14,paddingTop:label?2:10,paddingBottom:8,minHeight:multiline?76:label?34:52,textAlignVertical:multiline?'top':'center'},inputStyle]}/>
    </View>{!!error&&<Note danger>{error}</Note>}</View>;
}
export function SheetGroup({label,children,style}){const t=useInk();return <View style={[{gap:8,marginBottom:16},style]}>{!!label&&<Text accessibilityRole="header" style={[Type.caption,{color:t.muted,fontWeight:'600'}]}>{label}</Text>}{children}</View>;}
const sheetKit={Action,IconButton,Body,Label,Frost,titleStyle:Type.title};
export function Sheet(props){const ink=useInk();return <GoSheet {...props} ink={ink} primitives={sheetKit}/>;}
const s=StyleSheet.create({searchRow:{flexDirection:'row',alignItems:'center',paddingLeft:16,gap:10},searchInput:{flex:1,minWidth:0,minHeight:44,paddingHorizontal:0,paddingVertical:8,textAlignVertical:'center'},grow:{flex:1,minWidth:0},row:{alignItems:'center',justifyContent:'center',flexDirection:'row',paddingVertical:6},iconTarget:{width:48,height:48,alignItems:'center',justifyContent:'center'},iconFace:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center'},choice:{borderRadius:14,paddingVertical:8,paddingHorizontal:12,flexDirection:'row',alignItems:'center',gap:12},chips:{flexDirection:'row',flexWrap:'wrap',columnGap:8,rowGap:0,marginVertical:4},field:{minHeight:56,justifyContent:'center'}});
