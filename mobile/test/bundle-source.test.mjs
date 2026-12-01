import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SourceMapGenerator } from 'source-map';
import verify from '../tools/verify-bundle-sources.cjs';

const ui = name => `src/ui/${name}.js`;
const library = name => `src/library/${name}.js`;
const props = {
  [ui('Home')]: {id: 'home-options home-lens home-mention home-run home-channel home-inspiration', testID: 'home-dock-summary home-submit-actions'},
  [ui('HomeSides')]: {testID: 'home-channel-list'},
  [ui('HomeMentions')]: {testID: 'home-mention-suggestions'},
  [ui('Studio')]: {testID: 'home-channel-sheet home-inspiration-sheet'},
  [ui('GoSheet')]: {testID: 'go-sheet-host-overlay go-sheet-backdrop'},
  [ui('AppDialog')]: {testID: 'app-dialog app-dialog-title app-dialog-message', id: 'app-dialog-cancel app-dialog-confirm'},
  [ui('OutputPanel')]: {testID: 'output-sheet output-apply'},
  [ui('LensPanel')]: {testID: 'lens-preview-slot lens-controls lens-pinned-wheels lens-wheels lens-apply'},
  [ui('ResultTaskStrip')]: {testID: 'results-task-scroll results-task-veil results-task-strip results-task-feather'},
  [ui('Panels')]: {testID: 'pending-sheet pending-retrieve'},
  [ui('Results')]: {testID: 'results-works-scroll results-search-float results-search-count'},
  [ui('Viewer')]: {testID: 'viewer-info', buttonTestID: 'viewer-zoom'},
  [ui('ZoomPhoto')]: {testID: 'zoom-photo-touch'},
  [ui('SettingsPanel')]: {testID: 'settings-base-url settings-path settings-key settings-save settings-wheel-sound'},
  [library('InspirationPage')]: {testID: 'inspiration-filters inspiration-detail-photos inspiration-photo-viewer'},
  [library('LibraryPanel')]: {testID: 'library-filters library-detail-photos library-photo-viewer'},
};
const files = [...Object.keys(props), ...['useImeVisibility','LensPreview','wheelFeedback','GoSegmented','TabBar','GoHub','ResultWorkActions'].map(ui),
  ...['CaseGrid','CardFavorite','CaseStudy','dimensions','LibraryViews'].map(library), 'index.js','App.js','src/bridge/studio.js'];
const markerCount = 24 + Object.values(props).flatMap(group => Object.values(group).flatMap(ids => ids.split(' '))).length;
const form = (prop, id) => `jsxRuntime.jsx(Control, { ${prop}: ${JSON.stringify(id)} });`;
const release = {
  [ui('Studio')]: `(0, jsxRuntime.jsx)(load(dep[0]).AppDialog, { dialog });
    jsxRuntime.jsx(_Home.default, {onOpen:open,onMain:safeAction(prepare)});
    jsxRuntime.jsx(Sheet,{testID:"home-channel-sheet",children:jsxRuntime.jsx(ChannelPage,{})});
    jsxRuntime.jsx(Sheet,{testID:"home-inspiration-sheet",children:jsxRuntime.jsx(InspirationPage,{})});
    jsxRuntime.jsx(_Results.default,{onDeleteWorks:deleteWorks,onShareWork:api.shareImage,onCopyPrompt:api.copyText});
    function accept(snapshot){return api.submitConfirmed(snapshot);} function deleteWorks(ids){return api.removeWorks(ids);}`,
  [ui('Home')]: `var KEY_FACE=36,p=StyleSheet.create({run:{height:KEY_FACE},roundKey:{height:KEY_FACE}});
    jsxRuntime.jsx(RoundKey,{id:"home-channel",onPress:()=>openDestination('channel')});
    jsxRuntime.jsx(RoundKey,{id:"home-inspiration",onPress:()=>openDestination('inspiration')});
    jsxRuntime.jsx(HomeKey,{id:"home-run",faceStyle:[p.run],onPress:()=>onMain()});
    function RoundKey({id,onPress}){return jsxRuntime.jsx(HomeKey,{id,onPress,faceStyle:[p.roundKey]});}`,
  [ui('Results')]: `jsxRuntime.jsx(FlatList,{testID:"results-works-scroll",renderItem:({item})=>jsxRuntime.jsx(WorkTile,{item,multi,selected,onPress:()=>actions.onPressPhoto(item.id),onLongPress:canMenu?()=>actions.onLongPress(item.id):undefined})});
    jsxRuntime.jsx(WorkSelectionBar,{onCancel:actions.exitSelection,onDelete:()=>actions.requestDelete()});`,
  [ui('ResultWorkActions')]: `jsxRuntime.jsx(Sheet,{testID:"results-work-menu",onClose:dismissMenu,children:jsxRuntime.jsx(WorkMenu,{onDelete:()=>requestDelete(menu),onShare:()=>runMenuAction(menu,'share'),onCopy:()=>runMenuAction(menu,'copy'),onMulti:dismissMenu})});
    jsxRuntime.jsx(Action,{testID:"results-selection-delete",onPress:onDelete});
    jsxRuntime.jsx(AppDialog,{dialog});
    option('results-menu-delete','Delete','trash',true,onDelete);
    option('results-menu-share','Share','share',true,onShare);
    option('results-menu-copy-prompt','Copy','copy',true,onCopy);
    option('results-menu-multiselect','Select','check',true,onMulti);
    function requestDelete(ids){return c.onDeleteWorks(ids);}`,
  [ui('SettingsPanel')]: `jsxRuntime.jsx(Disclosure,{testID:"settings-profile-section",compact:true});
    function Disclosure({compact}){return jsxRuntime.jsx(HubRow,{compact});}`,
  [ui('GoHub')]: 'jsxRuntime.jsx(Text,{testID:compact?`${testID}-meta`:undefined,numberOfLines:compact?1:undefined,ellipsizeMode:"tail"});',
  [library('InspirationPage')]: `var s=StyleSheet.create({button:{width:36,height:36}});
    ${['filters','favorites','recommendations'].map(key => `jsxRuntime.jsx(HubTarget,{testID:"inspiration-${key}",face:[s.button],onPress:open});`).join(' ')}`,
  [library('LibraryPanel')]: `var layout=StyleSheet.create({fill:{flex:1}});
    var body=jsxRuntime.jsx(Shelf,{onSource:open});
    jsxRuntime.jsx(Modal,{testID:"library-modal",onRequestClose:close,children:jsxRuntime.jsx(View,{testID:"library-viewport",style:layout.fill,children:body})});`,
  [library('LibraryViews')]: 'jsxRuntime.jsx(ScrollView,{testID:"library-shelf-scroll",style:StyleSheet.absoluteFillObject});',
  'src/bridge/studio.js': `function removeWorks(ids){return json('removeWorks',JSON.stringify(ids));} function submitConfirmed(snapshot){return json('submitConfirmed',JSON.stringify(snapshot));}`,
};
const covered = new Set(['home-channel','home-inspiration','home-run','home-channel-sheet','home-inspiration-sheet','results-works-scroll','inspiration-filters']);
const executable = file => [...Object.entries(props[file] || {}).flatMap(([prop, ids]) =>
  ids.split(' ').filter(id => !covered.has(id)).map(id => form(prop, id))), release[file] || ''].join(' ').replace(/\n/g, ' ');

const preview16Files = [...files, ...['FloatingActionKey','Acrylic','PromptCommandSheet'].map(ui)];
const acrylicExport = '_Acrylic.ACRYLIC_COMPACT_CONTACT_OUTSET';
const v16 = {
  [ui('Home')]: `
    var KEY_FACE=36,p=StyleSheet.create({roundKey:{height:KEY_FACE},
      floatShadow:{position:'absolute',top:-_Acrylic.ACRYLIC_CONTACT_OUTSET,right:-_Acrylic.ACRYLIC_CONTACT_OUTSET,bottom:-_Acrylic.ACRYLIC_CONTACT_OUTSET,left:-_Acrylic.ACRYLIC_CONTACT_OUTSET},
      compactShadow:{position:'absolute',top:-${acrylicExport},right:-${acrylicExport},bottom:-${acrylicExport},left:-${acrylicExport}}});
    function HomeShadow({compact=false}){return (0, jsxRuntime.jsx)(_Acrylic.default,{variant:compact?'compactContactShadow':'contactShadow',style:compact?p.compactShadow:p.floatShadow});}
    function HomeKey({id,material}){return jsxRuntime.jsx(Pressable,{children:()=>jsxRuntime.jsx(View,{testID:\x60\x24{id}-face\x60,children:[material==='dock'&&jsxRuntime.jsx(HomeShadow,{compact:true})]})});}
    function RoundKey({id,onPress,raised}){return jsxRuntime.jsx(HomeKey,{id,onPress,faceStyle:[p.roundKey],material:raised?'dock':undefined});}
    function PagePill({onPress}){return jsxRuntime.jsx(HomeKey,{id:'home-options',material:'dock',onPress});}
    function Home(){return jsxRuntime.jsxs(View,{children:[
      jsxRuntime.jsx(RoundKey,{id:'home-inspiration',onPress:()=>openDestination('inspiration')}),
      jsxRuntime.jsx(GenerateActionKey,{testID:'home-run',floating:false,onPress:()=>onMain()}),
      jsxRuntime.jsxs(View,{testID:'home-dock-row',children:[
        jsxRuntime.jsx(RoundKey,{id:'home-channel',raised:true,onPress:()=>openDestination('channel')}),
        jsxRuntime.jsx(PagePill,{onPress:()=>sheet('options')}),
        jsxRuntime.jsx(RoundKey,{id:'home-lens',raised:true,onPress:()=>sheet('lens')})]}),
      jsxRuntime.jsx(View,{testID:'home-writing-pane',children:jsxRuntime.jsx(HomeShadow,{depth:.46})}),
      commandsOpen&&jsxRuntime.jsx(_PromptCommandSheet.default,{prompt,onChange:s.setPrompt,onClose:closeCommands})]});}`,
  [ui('Acrylic')]: `var ACRYLIC_CONTACT_OUTSET=exports.ACRYLIC_CONTACT_OUTSET=8;
    var ACRYLIC_COMPACT_CONTACT_OUTSET=exports.ACRYLIC_COMPACT_CONTACT_OUTSET=ACRYLIC_CONTACT_OUTSET/2;
    var knownVariant=new Set(['panel','contactShadow','compactContactShadow']);
    function AcrylicLayer({variant}){var material=knownVariant.has(variant)?variant:'panel';
      return jsxRuntime.jsx(NativeAcrylic,Object.assign({}, hidden, {variant:material}));}`,
  [ui('FloatingActionKey')]: `var FACE=36,OUTSET=${acrylicExport};
    var s=StyleSheet.create({generate:{height:FACE},shadow:{position:'absolute',top:-OUTSET,right:-OUTSET,bottom:-OUTSET,left:-OUTSET}});
    function ActionKey({danger,floating=true,faceStyle}){var color=danger?t.red:t.onSoft;
      return jsxRuntime.jsx(Pressable,{children:({pressed})=>jsxRuntime.jsxs(View,{style:[s.face,s.generate,{backgroundColor:danger?t.red:pressed?t.panel:t.on},faceStyle],
        children:[floating&&jsxRuntime.jsx(_Acrylic.default,{variant:'compactContactShadow',tone:t.tone,dark:t.dark,style:s.shadow}),jsxRuntime.jsx(Icon,{color})]})});}
    function GenerateActionKey({text,...props}){return jsxRuntime.jsx(ActionKey,Object.assign({},props,{text,icon:'spark'}));}
    function RoundActionKey(props){return jsxRuntime.jsx(ActionKey,props);}`,
  [ui('Panels')]: `var z=StyleSheet.create({verificationActions:{alignItems:'center'},verificationRow:{flexDirection:'row',justifyContent:'center'}});
    function PendingVerificationActions({onRefresh,onRefill,onForget}){
      var slot=_FloatingActionKey.ACTION_KEY_TARGET,split=available<3*slot,middle=Math.max(slot,split?available:available-2*(slot+gap));
      var refresh=jsxRuntime.jsx(_FloatingActionKey.RoundActionKey,{testID:'pending-refresh',icon:'reset',onPress:onRefresh});
      var refill=jsxRuntime.jsx(_FloatingActionKey.GenerateActionKey,{testID:'pending-regenerate',onPress:onRefill,wrapLabel:true,style:{width:middle}});
      var forget=jsxRuntime.jsx(_FloatingActionKey.RoundActionKey,{testID:'pending-forget',icon:'trash',danger:true,onPress:onForget});
      return jsxRuntime.jsx(View,{testID:'pending-actions',style:z.verificationActions,children:split?
        jsxRuntime.jsxs(Fragment,{children:[refill,jsxRuntime.jsxs(View,{testID:'pending-secondary-row',children:[refresh,forget]})]}):
        jsxRuntime.jsxs(View,{testID:'pending-action-row',style:[z.verificationRow,{gap}],children:[refresh,refill,forget]})});}
    function PendingPanel({pending,onRefresh,onRefill,onForget}){var refill=(0, jobs.canRefillJob)(pending);
      var actions=refill?jsxRuntime.jsx(PendingVerificationActions,{onRefresh,onRefill,onForget}):null;
      return jsxRuntime.jsx(Sheet,{testID:'pending-sheet',footer:actions});}`,
  [ui('PromptCommandSheet')]: `var s=StyleSheet.create({styleRow:{flexDirection:'row',flexWrap:'nowrap'},weight:{flexDirection:'row',flexWrap:'nowrap'},readout:{textAlign:'right'}});
    function WeightSlider({value}){var text=(0, commands.weightText)(value);
      return jsxRuntime.jsxs(View,{style:s.weight,children:[jsxRuntime.jsx(View,{accessibilityRole:'adjustable',onResponderMove:update}),jsxRuntime.jsx(Text,{style:[Type.caption,s.readout],children:text})]});}
    function PromptCommandSheet(){
      var requestDelete=styleName=>{var ticket={name:styleName};setDeleting(ticket);};
      var persist=next=>_reactNative.NativeModules.StudioResources.savePromptCommandStyles(JSON.stringify(next));
      var remove=ticket=>persist(entries.filter(entry=>entry.name!==ticket.name),()=>{choice.delete(ticket.name);finishDelete();});
      var footer=jsxRuntime.jsx(View,{children:jsxRuntime.jsx(SheetButton,{id:'command-new-style',onPress:()=>setManaging(true)})});
      return jsxRuntime.jsxs(Fragment,{children:[
        jsxRuntime.jsx(GoSheet,{testID:'home-command-sheet',footer,children:entries.map(({name})=>jsxRuntime.jsxs(View,{testID:\x60command-style-row-\x24{name}\x60,style:[s.card,s.styleRow,cardTone],children:[
          jsxRuntime.jsx(CheckRow,{id:\x60command-toggle-style-\x24{name}\x60,onToggle:()=>choose(name),onLongPress:()=>requestDelete(name)}),
          jsxRuntime.jsx(WeightSlider,{name,onChange:value=>choose(name,value)})]}))}),
        managing&&jsxRuntime.jsx(GoSheet,{testID:'command-style-manager',children:entries.map(({name})=>jsxRuntime.jsx(SheetButton,{id:\x60command-delete-style-\x24{name}\x60,onPress:()=>requestDelete(name)}))}),
        !!deleting&&jsxRuntime.jsxs(GoSheet,{testID:'command-style-delete-confirmation',dialog:true,onClose:()=>cancelDelete(deleting),children:[
          jsxRuntime.jsx(SheetButton,{id:'command-delete-cancel',onPress:()=>cancelDelete(deleting)}),
          jsxRuntime.jsx(SheetButton,{id:'command-delete-confirm',onPress:()=>remove(deleting)})]})]});}`,
};
const executable16 = file => {
  const older = file === ui('Home') ? ['home-dock-summary','home-submit-actions'].map(id => form('testID',id)).join(' ') + form('id','home-mention') :
    file === ui('Panels') ? form('testID','pending-retrieve') : executable(file);
  return `${older} ${v16[file] ?? ''}`.replace(/\n/g, ' ');
};

const preview17Files = [...new Set([...preview16Files, ui('Panels')])];
const heartAssets = ['edge','fill','outline'];
const heartFactories = heartAssets.map((name,i) =>
  `__d(function() { module.exports=load(dep[0]).registerAsset({__packager_asset:true,httpServerLocation:'/assets/src/library',width:24,height:24,scales:[1,2,3,4],name:'heart-${name}',type:'png'}); }, ${9001+i}, [9000]);`).join('\n');
const v17 = {
  [ui('Home')]: `${form('testID','home-dock-summary')} ${form('id','home-mention')}
    ${v16[ui('Home')].split('function Home(){')[0]
      .replace('roundKey:{height:KEY_FACE}',`roundKey:{width:36,height:KEY_FACE},keyTarget:{width:44},dockTarget:{width:52},dockFace:{width:44},
       dockRow:{flexDirection:'row',flexWrap:'nowrap',direction:'ltr',columnGap:4},pillHit:{flex:1},
       toolbar:{flexDirection:'row',flexWrap:'nowrap'},stackedToolbar:{flexDirection:'column'},submitGroup:{marginLeft:'auto'},stackedSubmit:{alignSelf:'flex-end'},runTarget:{marginLeft:4}`)
      .replace('style:compact?p.compactShadow:p.floatShadow','style:compact?p.compactShadow:p.floatShadow,lifted:compact')
      .replace("material:'dock',onPress", "material:'dock',style:p.pillHit,onPress")}
    function Home(){var promptCommands=jsxRuntime.jsx(RoundKey,{id:'home-commands',onPress:()=>setCommandsOpen(true)});
      return jsxRuntime.jsxs(View,{testID:'home-page',children:[jsxRuntime.jsx(ScrollView,{testID:'home-scroll',horizontal:false,children:
        jsxRuntime.jsxs(View,{testID:'home-composer',children:[
          jsxRuntime.jsxs(View,{testID:'home-writing-pane',children:[jsxRuntime.jsx(HomeShadow,{depth:.46}),
            jsxRuntime.jsxs(View,{testID:'home-submit-zone',style:[p.toolbar,layout.split&&p.stackedToolbar],children:[
              jsxRuntime.jsx(View,{testID:'home-input-actions',children:!layout.commandWithSubmit&&promptCommands}),
              jsxRuntime.jsxs(View,{testID:'home-submit-actions',style:[p.submitGroup,layout.split&&p.stackedSubmit],children:[
                layout.commandWithSubmit&&promptCommands,
                jsxRuntime.jsx(RoundKey,{id:'home-inspiration',onPress:()=>openDestination('inspiration')}),
                jsxRuntime.jsx(GenerateActionKey,{testID:'home-run',floating:false,style:[p.runTarget,{width:layout.runWidth,minWidth:layout.runWidth}],onPress:()=>onMain()})]})]})]}),
          jsxRuntime.jsxs(View,{testID:'home-dock-row',style:[p.dockRow,layout.smallDock&&{columnGap:layout.dockGap}],children:[
            jsxRuntime.jsx(RoundKey,{id:'home-channel',raised:true,smallDock:layout.smallDock,onPress:()=>openDestination('channel')}),
            jsxRuntime.jsx(PagePill,{smallDock:layout.smallDock,onPress:()=>sheet('options')}),
            jsxRuntime.jsx(RoundKey,{id:'home-lens',raised:true,smallDock:layout.smallDock,onPress:()=>sheet('lens')})]})]})}),
       commandsOpen&&jsxRuntime.jsx(_PromptCommandSheet.default,{prompt,onChange:s.setPrompt,onClose:closeCommands})]});}`,
  [ui('Studio')]: `function Studio(){
    var floating=page==='inspiration'||page==='results',dialog=useAppDialog(),
      confirm=(title,message,confirmLabel,destructive=false,scope=dialog)=>scope.show({title,message,confirmLabel,destructive});
    async function forget(id){if(!(await confirm(title,message,label,true)))return;
      var latest=await seek(id);if(liveJob(latest))return;await api.forgetJob(id);}
    var showViewer=(media,item,initialMark,back,album)=>open('viewer',{media,item,initialMark,back,album});
    ${executable16(ui('Studio')).replace('onDeleteWorks:deleteWorks', 'onView:(item,album)=>showViewer(item.media,item,false,null,album),onDeleteWorks:deleteWorks')}
    jsxRuntime.jsx(Viewer,{album:route.album,item:route.item,onEdit:editItem,onClose:back});
    jsxRuntime.jsx(PendingPanel,{onForget:()=>forget(selected.id)});jsxRuntime.jsx(TabBar,{floating});}`,
  [ui('Results')]: `function useResultAlbum(items){const store={publish(next){listeners.forEach(listener=>listener());}};
      useLayoutEffect(()=>{store.publish(items);},[store,items]);
      useLayoutEffect(()=>()=>store.publish(EMPTY),[store]);return store;}
    function Results(){const items=rows.filter(filter),album=useResultAlbum(items);
      const openWork=item=>{if(album.getSnapshot().some(entry=>entry.item===item))onView(item,album);};
      return jsxRuntime.jsx(FlatList,{testID:'results-works-scroll',data:items,renderItem:({item})=>jsxRuntime.jsx(WorkTile,{item,multi,selected,onPress:()=>actions.onPressPhoto(item.id,openWork),onLongPress:canMenu?()=>actions.onLongPress(item.id):undefined})});}
    ${executable16(ui('Results')).replace(release[ui('Results')].split('\n')[0], '')}`,
  [ui('Viewer')]: `const neighbor=(list,id,position,direction)=>{const index=albumIndex(list,id);return list[index+direction];};
    function Viewer({album,item,media}){
      const list=useSyncExternalStore(album?.subscribe??idleSubscribe,album?.getSnapshot??emptySnapshot);
      const step=direction=>{if(!album||workLock.current||activeId.current!==selected||dialog.request)return;
        const next=neighbor(album.getSnapshot(),selected,position.current,direction);if(!next)return;
        activeId.current=next.item.id;select(next.item.id);};
      const isCurrent=()=>{if(!album)return true;if(activeId.current!==selected||!entry)return false;
        return album.getSnapshot().find(record=>record.item.id===selected)?.item===entry.item;};
      const shownItem=album?entry?.item:item,shownMedia=album?entry?.item.media:media;
      const navigation=album?{step}:null;
      return jsxRuntime.jsx(ViewerBody,{item:shownItem,media:shownMedia,navigation,isCurrent},album?JSON.stringify([selected,shownMedia?.file]):'single');}
    function ViewerBody(){
      const called=(name,fn,ok)=>async()=>{if(!alive.current||!isCurrent()||workLock.current)return;await fn();};
      const originalAction=(name,fn,ok)=>originalReady?()=>{if(originalReadyRef.current)return called(name,fn,ok)();}:undefined;
      const step=direction=>{if(alive.current&&isCurrent()&&active())navigation?.step(direction);};
      ${form('testID','viewer-info')}
      marking?jsxRuntime.jsx(AnnotationImage,{source:annotationSource}):jsxRuntime.jsx(ZoomPhoto,{buttonTestID:'viewer-zoom',onPageSwipe:controls&&!busy?step:undefined});
      return jsxRuntime.jsx(GenerateActionKey,{testID:'viewer-continue',icon:'pen',wrapLabel:true,floating:false,disabled:!!busy||!originalReady,onPress:originalAction('use',()=>onEdit(item))});}`,
  [ui('ZoomPhoto')]: `function Photo({onPageSwipe}){
    const begin=e=>{const touches=touchesOf(e),start=current.current;session.current={axis:onPageSwipe&&touches.length===1&&start.scale===MIN?'pending':'blocked'};};
    const rebase=(g,touches)=>{g.touches=touches;g.axis='blocked';};
    const adjustTouches=e=>{if(needsRebase(e))rebase(session.current,touchesOf(e));};
    const move=e=>{const g=session.current,touches=touchesOf(e);if(!sameTouches(touches,g.touches)){rebase(g,touches);return;}
      if(touches.length>=2)write(bounded(spread(...touches)));else if(g.start.scale>MIN)write(bounded(g.start.scale));};
    const release=e=>{const g=session.current;session.current=null;
      if(g&&g.axis!=='blocked'&&onPageSwipe&&current.current.scale===MIN){
        if(g.axis==='horizontal'&&Math.abs(g.dx)>=swipeDistance(layout.width)&&Math.abs(g.dx)>=1.4*Math.abs(g.dy)){
          lastTap.current=0;onPageSwipe(g.dx<0?1:-1);return;}}
      toggle();};
    return jsxRuntime.jsx(View,{testID:'zoom-photo-touch',onResponderGrant:begin,onResponderStart:adjustTouches,onResponderEnd:adjustTouches,onResponderMove:move,onResponderRelease:release});}`,
  [ui('AppDialog')]: `function AppDialog({dialog}){var cancel=()=>dialog.settle(entry,false);
    return jsxRuntime.jsx(GoSheet,{testID:'app-dialog',dialog:true,ink,primitives:{Frost},onClose:cancel,children:
      jsxRuntime.jsx(DialogContent,{cancel,confirm:()=>dialog.settle(entry,true)})});}
    function DialogContent({cancel,confirm,destructive}){return jsxRuntime.jsx(DialogFrame,{actions:jsxRuntime.jsxs(Fragment,{children:[
      !notice&&jsxRuntime.jsx(DialogActionKey,{testID:'app-dialog-cancel',onPress:cancel}),
      jsxRuntime.jsx(DialogActionKey,{testID:'app-dialog-confirm',onPress:confirm,primary:true,destructive})]}),children:[
      ${form('testID','app-dialog-title').slice(0,-1)},${form('testID','app-dialog-message').slice(0,-1)}]});}
    function DialogFrame({actions,children}){return jsxRuntime.jsxs(ScrollView,{children:[children,jsxRuntime.jsx(View,{children:actions})]});}`,
  [ui('PromptCommandSheet')]: executable16(ui('PromptCommandSheet'))
    .replace("dialog:true,onClose:()=>cancelDelete(deleting),children:[", "dialog:true,ink,primitives:{Frost},onClose:()=>cancelDelete(deleting),children:jsxRuntime.jsx(DialogFrame,{actions:[")
    .replace("SheetButton,{id:'command-delete-cancel'", "DialogActionKey,{testID:'command-delete-cancel'")
    .replace("SheetButton,{id:'command-delete-confirm'", "DialogActionKey,{testID:'command-delete-confirm',primary:true,destructive:true")
    .replace('remove(deleting)})]})]', 'remove(deleting)})]})})]'),
  [ui('FloatingActionKey')]: `${v16[ui('FloatingActionKey')]
    .replace('function GenerateActionKey({text,...props})', "function GenerateActionKey({text,icon='spark',...props})")
    .replace("{text,icon:'spark'}", '{text,icon}')
    .replace('var color=danger?t.red:t.onSoft;', "var active=useGoSheetActionGuard(), color=danger?t.red:dialogRole==='primary'?t.primaryInk:dialogRole==='neutral'?t.ink:t.onSoft;")
    .replace('Pressable,{children:', 'Pressable,{onPress:()=>{if(active())onPress();},children:')
    .replace('backgroundColor:danger?t.red:pressed?t.panel:t.on', "backgroundColor:danger?t.red:dialogRole==='primary'?t.accent:dialogRole==='neutral'?t.panel:pressed?t.panel:t.on")}
    function DialogActionKey({label,primary,destructive,...props}){return jsxRuntime.jsx(ActionKey,Object.assign({},props,{label,text:label,wrapLabel:true,danger:destructive,dialogRole:primary?'primary':'neutral'}));}`,
  [ui('LensPanel')]: `${executable16(ui('LensPanel'))}
    var DETENT_INTERVAL=60;
    function Wheel(){var choose=i=>{var changed=previous!==i;onPick(items[i][0],changed);};
      var follow=(e,phase)=>{if(!live())return;var i=lensWheelIndex(offset,rows,count);if(i!==current)choose(i);};
      return jsxRuntime.jsx(ScrollView,{testID:\x60lens-wheel-\x24{name}\x60,onScrollBeginDrag:()=>{drag.current={phase:'drag'};},
        onScroll:e=>follow(e,'scroll'),onScrollEndDrag:e=>follow(e,'release'),onMomentumScrollBegin:e=>follow(e,'momentum'),onMomentumScrollEnd:e=>follow(e,'settle')});}
    function LensPanel(){useEffect(()=>releaseWheelFeedback,[]);useEffect(()=>prepareWheelFeedback(wheelSoundEnabled),[]);
      var patch=(key,value,changed)=>{if(changed){if(now-elapsed>=DETENT_INTERVAL)wheelDetent(key,wheelSoundEnabled);}return true;};
      return jsxRuntime.jsx(Wheel,{onPick:(v,changed)=>patch(key,v,changed)});}`,
  [ui('wheelFeedback')]: `function prepareWheelFeedback(soundEnabled){bridge.prepareWithSound(soundEnabled!==false);}
    function wheelDetent(key,soundEnabled){bridge.detentFromWheel(key,soundEnabled!==false);} function releaseWheelFeedback(){bridge.release();}`,
  [library('CardFavorite')]: `function Heart({filled,onPhoto}){return jsxRuntime.jsxs(View,{children:[
      onPhoto&&jsxRuntime.jsx(Image,{source:_$$_REQUIRE(_dependencyMap[0])}),
      jsxRuntime.jsx(Image,{source:filled?_$$_REQUIRE(_dependencyMap[1]):_$$_REQUIRE(_dependencyMap[2])})]});}
    function CardFavorite(){async function press(){return await onFavorite(item);}
      return jsxRuntime.jsx(Pressable,{accessibilityRole:'togglebutton',onPress:press,children:jsxRuntime.jsx(Heart,{filled:saved,onPhoto:shown})});}`,
};
const executable17 = file => (v17[file] ?? executable16(file)).replace(/\n/g, ' ');

function fixture(t, code = 16) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-bundle-test-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const js = path.join(root, 'bundle.js'), map = path.join(root, 'bundle.map');
  function write({names = code >= 18 ? preview17Files : code === 17 ? preview16Files : files,
    body = code >= 18 ? executable17 : code === 17 ? executable16 : executable, trailer = '', flat = false,
    assets = heartFactories, deps = [9001,9002,9003]} = {}) {
    const sm = new SourceMapGenerator();
    const lines = names.map((file, i) => {
      const text = `// ${file} · 雾青\n`;
      fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
      fs.writeFileSync(path.join(root, file), text);
      sm.addMapping({generated:{line:i+1,column:0}, original:{line:1,column:0}, source:file});
      sm.setSourceContent(file, text);
      const dependencies = code >= 18 && file === library('CardFavorite') ? deps : [];
      return `__d(function() { ${body(file)} }, ${i}, ${JSON.stringify(dependencies)});`;
    });
    fs.writeFileSync(js, lines.join('\n') + '\n' + (code >= 18 ? assets + '\n' : '') + trailer);
    const raw = sm.toJSON();
    fs.writeFileSync(map, JSON.stringify(flat ? raw : {version:3,sections:[{offset:{line:0,column:0},map:raw}]}));
  }
  write();
  return {root, js, write, run: (version = code) => verify(root, js, map, version), runDefault: () => verify(root, js, map)};
}

test('release gate matches UTF-8 application sources and real factories in indexed or flat maps', t => {
  const f = fixture(t);
  for (const flat of [false, true]) {
    f.write({flat});
    assert.deepEqual(f.run(), {sourceModules: files.length, interactionMarkers: markerCount});
  }
  fs.appendFileSync(path.join(f.root, ui('Home')), '// 横屏布局变更\n');
  assert.throws(f.run, /Metro source differs from working tree: src\/ui\/Home\.js/);
});

test('current source map cannot bless a stale executable parameter module or pinned lens', t => {
  const f = fixture(t);
  for (const [file, id] of [['OutputPanel','output-sheet'],['LensPanel','lens-pinned-wheels']]) {
    f.write({body: source => executable(source).replace(form('testID', id), `const bait = {testID:"${id}"};`)});
    assert.throws(f.run, new RegExp(`Stale executable Metro factory: missing testID=${id} in src/ui/${file}\\.js`));
  }
});

test('new Home, sheet, switch and dialog JSX must be mapped to their actual factories', t => {
  const f = fixture(t);
  for (const [file, prop, id] of [['Home','id','home-channel'],['Home','id','home-inspiration'],['Home','testID','home-submit-actions'],
    ['Studio','testID','home-channel-sheet'],['Studio','testID','home-inspiration-sheet'],['SettingsPanel','testID','settings-wheel-sound'],
    ['AppDialog','testID','app-dialog']]) {
    const control = form(prop, id);
    const literal = new RegExp(`\\b${prop}:\\s*"${id}"`);
    f.write({body: source => executable(source).replace(literal,`${prop}:"wrong"`) + (source === ui('Results') ? ` ${control}` : ''), trailer:control});
    assert.throws(f.run, new RegExp(`missing ${prop}=${id} in src/ui/${file}\\.js`));
  }
  f.write({body: source => executable(source).replace('load(dep[0]).AppDialog','LegacyAlert')});
  assert.throws(f.run, /missing AppDialog mount in src\/ui\/Studio\.js/);
});

test('Metro prop merging proves only effective top-level JSX properties', t => {
  const f = fixture(t), id = 'home-channel-list', literal = '{testID:"home-channel-list"}';
  const withProps = props => f.write({body: source => executable(source).replace(form('testID', id), `jsxRuntime.jsx(Control, ${props});`)});
  withProps(`Object.assign({}, pan.panHandlers, ${literal}, {children:child})`);
  assert.deepEqual(f.run(), {sourceModules: files.length, interactionMarkers: markerCount});
  for (const bait of [`Object.assign(${literal}, {testID:other})`, `Object.assign(${literal}, pan.panHandlers)`,
    `Object.assign({}, {child:${literal}})`, `Other.assign({}, ${literal})`, `Object.assign(destination, ${literal})`]) {
    withProps(bait);
    assert.throws(f.run, /missing testID=home-channel-list in src\/ui\/HomeSides\.js/);
  }
});

test('matching sources and unchanged IDs do not bless broken 0.14 behavior', t => {
  const f = fixture(t);
  for (const [file, before, after, error] of [
    [ui('Studio'), '_Home.default', 'Empty', /missing direct Home mount/],
    [ui('Studio'), 'api.submitConfirmed(snapshot)', 'api.enqueueWaiting(snapshot)', /missing single native handoff/],
    ['src/bridge/studio.js', "json('submitConfirmed',JSON.stringify(snapshot))", "json('enqueueWaiting',JSON.stringify(snapshot))", /missing single native handoff/],
    [ui('Studio'), 'children:jsxRuntime.jsx(ChannelPage,{})', 'children:null', /missing home-channel-sheet content mount/],
    [ui('Home'), "openDestination('inspiration')", "openDestination('channel')", /missing home-inspiration destination action/],
    [ui('Home'), 'run:{height:KEY_FACE}', 'run:{height:48}', /generate and book must have the same visible height/],
    [library('InspirationPage'), 'width:36,height:36', 'width:48,height:48', /must wire a 36dp action face/],
    [library('LibraryViews'), 'style:StyleSheet.absoluteFillObject', 'style:StyleSheet.absoluteFillObject,scrollEnabled:false', /missing scrollable vertical library-shelf-scroll/],
    [library('LibraryPanel'), 'style:layout.fill', 'style:layout.unbounded', /missing interactive Shelf or bounded library Modal viewport/],
    [ui('Results'), 'actions.onLongPress(item.id)', 'undefined', /missing WorkTile long-press/],
    [ui('Results'), 'actions.requestDelete()', 'undefined', /missing mounted selection bar/],
    [ui('ResultWorkActions'), "runMenuAction(menu,'copy')", "runMenuAction(menu,'share')", /missing mounted work menu/],
    [ui('ResultWorkActions'), "'share',true,onShare", "'share',true,onCopy", /missing work menu option wired to onShare/],
    ['src/bridge/studio.js', "json('removeWorks',JSON.stringify(ids))", "json('removeWorks','[]')", /missing Results delete, share or copy bridge/],
    [ui('SettingsPanel'), 'compact:true', 'compact:false', /missing compact setting/],
    [ui('GoHub'), 'numberOfLines:compact?1', 'numberOfLines:compact?2', /single ellipsized line/],
  ]) {
    assert.ok(executable(file).includes(before), `fixture must contain ${before}`);
    f.write({body: source => source === file ? executable(source).replace(before, after) : executable(source)});
    assert.throws(f.run, error, file);
  }
});

test('obsolete pager source, handlers, gestures and gallery markers cannot ship', t => {
  const f = fixture(t);
  for (const name of ['HomePager','CreationPager']) {
    f.write({names:[...files, ui(name)]});
    assert.throws(f.run, new RegExp(`Obsolete application source in Metro graph: src/ui/${name}\\.js`));
  }
  f.write({body: source => executable(source).replace('_Home.default','CreationPager')});
  assert.throws(f.run, /Obsolete executable Metro interaction: CreationPager/);
  for (const id of ['HomePager','home-pager','home-pager-track','showInspiration','showChannels','home-gesture-region','home-swipe-hint',
    'home-page-inspiration','home-side-gesture-channel','home-side-return-inspiration','home-drawer-channel','results-latest']) {
    f.write({body: source => executable(source) + (source === ui('HomeSides') ? ` ${form('testID', 'home-channel-provider-agnes')} ${form('testID', id)}` : '')});
    assert.throws(f.run, new RegExp(`Obsolete executable Metro interaction: ${id}`));
  }
});

test('an incomplete application graph is rejected even when the executable markers match', t => {
  const f = fixture(t);
  f.write({names:files.filter(file => file !== library('CardFavorite'))});
  assert.throws(f.run, /Missing application source in Metro graph: src\/library\/CardFavorite\.js/);
});

test('0.16 explicit gate adds executable checks without dropping the existing checks', t => {
  const f = fixture(t, 17);
  for (const flat of [false, true]) {
    f.write({flat});
    const result = f.run();
    assert.equal(result.sourceModules, preview16Files.length);
    assert.ok(result.preview16Checks > 0);
    assert.equal(result.interactionMarkers - result.preview16Checks, markerCount);
  }
  f.write({names:preview16Files.filter(file => file !== ui('FloatingActionKey'))});
  assert.throws(f.run, /Missing application source in Metro graph: src\/ui\/FloatingActionKey\.js/);
});

test('matching Metro sources and retained IDs cannot bless regressed 0.16 behavior', t => {
  const f = fixture(t, 17);
  for (const [file, before, after, error] of [
    [ui('Home'), "id:'home-channel',raised:true", "id:'home-channel',raised:false", /three dock controls must mount the compact shadow path/],
    [ui('Home'), "id:'home-lens',raised:true", "id:'home-lens',raised:false", /three dock controls must mount the compact shadow path/],
    [ui('Home'), "id:'home-options',material:'dock'", "id:'home-options',material:'flat'", /three dock controls must mount the compact shadow path/],
    [ui('Home'), 'HomeShadow,{depth:.46}', 'HomeShadow,{depth:.46,compact:true}', /writing pane keeps full shadow/],
    [ui('Acrylic'), 'ACRYLIC_CONTACT_OUTSET/2', 'ACRYLIC_CONTACT_OUTSET', /four half-range insets/],
    [ui('Home'), 'variant:compact?', 'variant:!compact?', /matching compact material/],
    [ui('PromptCommandSheet'), "styleRow:{flexDirection:'row'", "styleRow:{flexDirection:'column'", /must stay on one row/],
    [ui('PromptCommandSheet'), "weight:{flexDirection:'row',flexWrap:'nowrap'", "weight:{flexDirection:'row',flexWrap:'wrap'", /must stay on one row/],
    [ui('PromptCommandSheet'), 'onLongPress:()=>requestDelete(name)', 'onLongPress:()=>remove(name)', /cancellable delete confirmation/],
    [ui('PromptCommandSheet'), 'onPress:()=>cancelDelete(deleting)', 'onPress:()=>remove(deleting)', /cancellable delete confirmation/],
    [ui('PromptCommandSheet'), 'entry.name!==ticket.name', 'entry.name===ticket.name', /must filter and persist/],
    [ui('PromptCommandSheet'), 'savePromptCommandStyles(JSON.stringify(next))', 'savePromptCommandStyles(JSON.stringify([]))', /must filter and persist/],
    [ui('Panels'), "testID:'pending-sheet',footer:actions", "testID:'pending-sheet',children:actions", /sheet footer only/],
    [ui('Panels'), 'available-2*(slot+gap)', 'available-slot-gap', /symmetric side slots/],
    [ui('Panels'), 'children:[refresh,refill,forget]', 'children:[refill,refresh,forget]', /symmetric side slots/],
    [ui('Panels'), 'onPress:onRefill,wrapLabel:true', 'onPress:onRefresh,wrapLabel:true', /miswired pending footer action pending-regenerate/],
    [ui('Panels'), "icon:'trash',danger:true", "icon:'trash',danger:false", /miswired pending footer action pending-forget/],
    [ui('FloatingActionKey'), "tone:t.tone,dark:t.dark", "tone:'mist',dark:t.dark", /share the themed floating ActionKey face/],
  ]) {
    assert.ok(executable16(file).includes(before), `fixture must contain ${before}`);
    f.write({body: source => source === file ? executable16(source).replace(before, after) : executable16(source)});
    assert.throws(f.run, error, file);
  }
});

test('0.18 default and explicit 0.17 retain all interaction gates and follow Metro asset IDs', t => {
  const f = fixture(t, 19);
  const emittedViewer = executable17(ui('Viewer'))
    .replace('const originalAction=(name,fn,ok)=>originalReady?()=>{if(originalReadyRef.current)return called(name,fn,ok)();}:undefined;',
      'var originalAction=function originalAction(name,fn,ok){return originalReady?function(){if(originalReadyRef.current)return called(name,fn,ok)();}:undefined;};')
    .replace("originalAction('use',()=>onEdit(item))", "originalAction('use',function(){return onEdit(item);})");
  assert.ok(emittedViewer.includes('function originalAction(name,fn,ok)') && emittedViewer.includes('function(){return onEdit(item);}'));
  for (const flat of [false, true]) for (const viewerBody of [executable17(ui('Viewer')), emittedViewer]) {
    f.write({flat, body: source => source === ui('Viewer') ? viewerBody : executable17(source)});
    const result = f.runDefault();
    assert.deepEqual(result, f.run(18));
    assert.equal(result.sourceModules, preview17Files.length);
    assert.ok(result.preview16Checks > 0 && result.preview17Checks > 0);
    assert.equal(result.interactionMarkers - result.preview16Checks - result.preview17Checks, markerCount);
  }
  f.write({names:preview17Files.filter(file => file !== ui('wheelFeedback'))});
  assert.throws(f.runDefault, /Missing application source in Metro graph: src\/ui\/wheelFeedback\.js/);
  f.write({deps:[9001,9003,9002]});
  assert.throws(f.runDefault, /Heart must render outline/);
  f.write({assets:heartFactories.replace('scales:[1,2,3,4]','scales:[1,2,3]')});
  assert.throws(f.runDefault, /Heart must render outline/);
});

test('matching app sources cannot bless code18 layout, destructive action, or feedback regressions', t => {
  const f = fixture(t, 18);
  for (const [file, before, after, error] of [
    [ui('Home'), "testID:'home-scroll',horizontal:false", "testID:'home-scroll',horizontal:true", /vertical scrolling and no lateral swipe/],
    [ui('Home'), 'function Home(){var promptCommands=', 'function Home(){PanResponder.create({});var promptCommands=', /no lateral swipe handler/],
    [ui('Home'), "columnGap:4},pillHit", "columnGap:6},pillHit", /matching visible gaps/],
    [ui('Home'), "marginLeft:'auto'", "marginLeft:0", /rightmost paired action/],
    [ui('Home'), 'runTarget:{marginLeft:4}', 'runTarget:{marginLeft:0}', /rightmost paired action/],
    [ui('FloatingActionKey'), "icon='spark'", "icon='pen'", /footer controls must share/],
    [ui('FloatingActionKey'), '{text,icon}', "{text,icon:'spark'}", /footer controls must share/],
    [ui('Home'), '!layout.commandWithSubmit&&promptCommands', 'layout.commandWithSubmit&&promptCommands', /rightmost paired action/],
    [ui('Home'), 'lifted:compact', 'lifted:true', /without lifting the writing pane/],
    [ui('Studio'), "page==='inspiration'||page==='results'", "page==='home'||page==='results'", /bottom navigation must be in flow/],
    [ui('Studio'), 'if(!(await confirm(title,message,label,true)))return;', 'if(!(await confirm(title,message,label,false)))return;', /await a destructive dialog/],
    [ui('Studio'), 'if(liveJob(latest))return;', 'if(liveJob(row))return;', /before removing a current job/],
    [ui('Results'), 'data:items,renderItem', 'data:rows,renderItem', /same live, filtered sequence/],
    [ui('Results'), 'store.publish(EMPTY)', 'store.publish(items)', /same live, filtered sequence/],
    [ui('Studio'), 'album:route.album,item:route.item', 'album:undefined,item:route.item', /Works route must pass its album/],
    [ui('Viewer'), 'neighbor(album.getSnapshot(),selected,position.current,direction);if(!next)return;', 'neighbor(list,selected,position.current,direction);if(!next)return;', /subscribed Works album/],
    [ui('Viewer'), "testID:'viewer-continue',icon:'pen',wrapLabel:true,floating:false", "testID:'viewer-continue',icon:'pen',wrapLabel:true,floating:true", /same generate face/],
    [ui('Viewer'), 'onEdit(item))', 'onEdit(originalItem))', /currently loaded original/],
    [ui('Viewer'), '=>originalReady?()=>', '=>available?()=>', /currently loaded original/],
    [ui('Viewer'), 'if(originalReadyRef.current)return called(name,fn,ok)();', 'if(true)return called(name,fn,ok)();', /currently loaded original/],
    [ui('Viewer'), 'return called(name,fn,ok)();', 'return fn();', /currently loaded original/],
    [ui('Viewer'), "called(name,fn,ok)();}:undefined;", "called(name,fn,ok)();}:fn;", /currently loaded original/],
    [ui('Viewer'), 'onPageSwipe:controls&&!busy?step:undefined', 'onPageSwipe:step', /only the live Works album/],
    [ui('ZoomPhoto'), "g.touches=touches;g.axis='blocked';", "g.touches=touches;g.axis='pending';", /one unzoomed horizontal gesture/],
    [ui('ZoomPhoto'), 'onResponderRelease:release', 'onResponderRelease:move', /one unzoomed horizontal gesture/],
    [ui('ZoomPhoto'), 'Math.abs(g.dx)>=1.4*Math.abs(g.dy)', 'Math.abs(g.dx)>=0.1*Math.abs(g.dy)', /one unzoomed horizontal gesture/],
    [ui('AppDialog'), 'primitives:{Frost}', 'primitives:{Frost:Plain}', /separate cancel and affirmative actions/],
    [ui('AppDialog'), 'confirm:()=>dialog.settle(entry,true)', 'confirm:()=>dialog.settle(entry,false)', /separate cancel and affirmative actions/],
    [ui('FloatingActionKey'), "dialogRole==='primary'?t.accent", "dialogRole==='primary'?t.red", /semantic teal/],
    [ui('LensPanel'), "onScrollEndDrag:e=>follow(e,'release')", "onScrollEndDrag:e=>follow(e,'scroll')", /actual native scroll/],
    [ui('LensPanel'), 'DETENT_INTERVAL=60', 'DETENT_INTERVAL=0', /shared cadence/],
    [ui('wheelFeedback'), 'detentFromWheel(key,soundEnabled!==false)', 'detentFromWheel(key,true)', /native bridge with its mute bit/],
  ]) {
    assert.ok(executable17(file).includes(before), `fixture must contain ${before}`);
    f.write({body: source => source === file ? executable17(source).replace(before, after) : executable17(source)});
    assert.throws(f.run, error, file);
  }
});
