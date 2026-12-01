import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Keyboard,Modal,RefreshControl,ScrollView,StyleSheet,Text,useWindowDimensions,View} from 'react-native';
import {Action,Icon,SearchBox,Sheet,Type,useInk} from '../ui/kit';
import {HubCard,HubRow,HubTarget} from '../ui/GoHub';
import {CaseGrid,Heart} from './CaseGrid';
import {CasePhotos,CasePhotoViewer,caseDetailFraction,casePhotos,Thumb} from './CaseStudy';
import {Busy,Search} from './LibraryViews';
import {caseNames,onlineCaseSources,selectCases,sourceOptions} from './inspirationData';
import {drawDiscovery,freshSeed,normalizeSources,RECOMMENDATION_SOURCES} from './discovery';
import {describeError} from './native';
import {fetchDiscoveryDetail,loadDiscovery,loadDiscoverySource,registerDiscoveryConsumer,toggleDiscoveryFavorite,useDiscoveryStore,writeDiscoverySources} from './discoveryStore';
import {makePromptSelection} from './promptSelection';
import {discoveryThemes} from './discoveryThemes';
import {motuCategoryLabel} from './catalog';
import {NavxdAdvanced} from './NavxdAdvanced';
import {catalogOptions,catalogQueryKey,defaults,providerDimensions} from './dimensions';

const isOnline=source=>onlineCaseSources.includes(source);
const none=new Map(),emptyFilters={source:'',category:'',style:'',scene:'',query:'',theme:''};
const headerHit=48,headerFace=36,headerIcon=18;
function Filters({choices,value,onChange,label,id}){
  const t=useInk();
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityLabel={label} testID={id+'-rail'} contentContainerStyle={s.pills}>
    {choices.map(([key,name])=>{
      const selected=key===value;
      return <HubTarget key={key||'all'} testID={id+'-'+(key||'all')} accessibilityRole="tab" accessibilityState={{selected}} onPress={()=>onChange(key)} radius={12} face={[s.themeChip,selected&&{backgroundColor:t.panel}]}>
        <Text style={[Type.caption,{color:selected?t.accent:t.muted,fontWeight:selected?'600':'400'}]}>{name}</Text>
      </HubTarget>;
    })}
  </ScrollView>;
}
function Banner({children,alert=false,action}){
  const t=useInk();
  return <HubCard style={s.banner}>
    <View style={s.bannerMessage}><Icon name="info" size={16} color={alert?t.warn:t.hint}/><Text accessibilityLiveRegion="polite" style={[Type.caption,s.grow,{color:alert?t.warn:t.muted}]}>{children}</Text></View>
    {action}
  </HubCard>;
}
export default function InspirationPage({onPrompt,onOpenLibrary,active=true,bottomInset=0,scrollToTopRef,presentation}){
  const t=useInk(),{groups,online,saved,ready,saving,favoriteNotice,sources,sourceReady,sourceBusy,sourceError}=useDiscoveryStore();
  const [edition,setEdition]=useState(null),[editError,setEditError]=useState('');
  const [favorites,setFavorites]=useState(false);
  const [discoveryFilters,setDiscoveryFilters]=useState(emptyFilters),[favoriteFilters,setFavoriteFilters]=useState(emptyFilters);
  const [discoveryExpanded,setDiscoveryExpanded]=useState(false),[favoriteExpanded,setFavoriteExpanded]=useState(false);
  const [filters,setFilters]=favorites?[favoriteFilters,setFavoriteFilters]:[discoveryFilters,setDiscoveryFilters];
  const [expanded,setExpanded]=favorites?[favoriteExpanded,setFavoriteExpanded]:[discoveryExpanded,setDiscoveryExpanded];
  const [batch,setBatch]=useState(()=>({seed:freshSeed(),recent:[],number:0})),[refreshing,setRefreshing]=useState(false);
  const [notice,setNotice]=useState(''),[detail,setDetail]=useState(null),[applying,setApplying]=useState(false);
  const [photo,setPhoto]=useState(null);
  const state=useRef({session:null,applying:false,refresh:false});
  const listRef=useRef(null),sheetOpen=!!(edition||detail)||applying;
  useLayoutEffect(()=>{
    if(!scrollToTopRef||!active||sheetOpen)return;
    // Register a new gesture target whenever visibility or the current list changes.
    scrollToTopRef.current=()=>listRef.current?.scrollToOffset({offset:0,animated:!t.reduced});
    return()=>{scrollToTopRef.current=null;};
  },[scrollToTopRef,active,sheetOpen,favorites,t.reduced]);
  const mounted=useRef(true),enabled=useRef(active);enabled.current=active;
  const {source,query,theme}=filters;
  const requested=useMemo(()=>sources.filter(id=>isOnline(id)&&(!discoveryFilters.source||discoveryFilters.source===id)).map(id=>{
    const sieve=discoveryFilters.source===id?discoveryFilters:defaults(id);
    return {id,sieve,key:catalogQueryKey(id,sieve)};
  }),[sources,discoveryFilters]);
  const wanted=useRef(null);wanted.current=active&&!favorites?requested:null;
  useEffect(()=>registerDiscoveryConsumer(key=>wanted.current?.some(entry=>entry.key===key)),[]);
  const closeDetail=useCallback(()=>{state.current.session=null;setPhoto(null);setDetail(null);},[]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;state.current.session=null;};},[]);
  useEffect(()=>{if(active)loadDiscovery();else{closeDetail();setEdition(null);}},[active,closeDetail]);
  const read=useCallback((id,options)=>enabled.current?loadDiscoverySource(id,options):undefined,[]);
  useEffect(()=>{if(active&&sourceReady&&!favorites)requested.forEach(({id,sieve})=>void read(id,{filters:sieve}));},[active,sourceReady,favorites,requested,read]);
  const pool=useMemo(()=>Object.fromEntries(sources.map(id=>[id,groups[isOnline(id)?requested.find(x=>x.id===id)?.key:id]||[]])),[sources,groups,requested]);
  const batchScope=JSON.stringify([filters,requested.map(x=>x.key)]);
  const available=useMemo(()=>selectCases(pool,favorites?saved:none,{...filters,favorites}),[pool,saved,filters,favorites]);
  const found=useMemo(()=>(favorites?available.items:drawDiscovery(available.items,batch.seed,batch.scope===batchScope?batch.recent:[])),[favorites,available.items,batch,batchScope]);
  const refresh=async()=>{
    const m=state.current;if(!enabled.current||favorites||m.refresh)return;
    m.refresh=true;setRefreshing(true);setNotice('');
    const shown=found.map(x=>x.id);
    setBatch(old=>({scope:batchScope,seed:freshSeed(),recent:[...(old.scope===batchScope?old.recent:[]),shown].slice(-2),number:old.number+1}));
    try{await Promise.all(requested.filter(({key})=>online[key]?.error||online[key]?.stale).map(({id,sieve})=>read(id,{filters:sieve,refresh:true})));}
    finally{m.refresh=false;if(mounted.current)setRefreshing(false);}
  };
  function change(key,value){setNotice('');setFilters(old=>({...old,[key]:value}));}
  function chooseSource(id){setNotice('');setFilters(old=>({...emptyFilters,...(favorites?{}:defaults(id)),source:id,query:old.query,theme:old.theme}));}
  function toggleFavorites(){setNotice('');setFavorites(v=>!v);}
  useEffect(()=>{if(!favorites&&sourceReady)setFilters(old=>old.source&&!sources.includes(old.source)?{...emptyFilters,query:old.query,theme:old.theme}:old);},[sourceReady,sources,favorites]);
  function editSources(){Keyboard.dismiss();setEditError('');setEdition([...sources]);}
  function toggleRecommendation(id){
    if(sourceBusy||!edition)return;
    const next=edition.includes(id)?edition.filter(x=>x!==id):[...edition,id];
    if(!next.length){setEditError('请至少保留一个推荐来源。');return;}
    setEdition(normalizeSources(next));setEditError('');
  }
  async function commitSources(){
    if(!edition||sourceBusy)return;
    setEditError('');
    try{if(await writeDiscoverySources(edition)&&mounted.current)setEdition(null);}
    catch(e){if(mounted.current)setEditError(describeError(e));}
  }
  async function openDetail(card,retry=false){
    const m=state.current;if(!enabled.current||m.applying||m.session?.pending||(!retry&&m.session))return;
    Keyboard.dismiss();setNotice('');
    const token={};m.session=token;
    const cached=saved.get(card.id),pending=!card.prompt&&!cached?.prompt;
    token.pending=pending;setDetail({card,loading:pending,token});
    try{const data=await fetchDiscoveryDetail(card,retry,()=>enabled.current&&mounted.current&&m.session===token);if(enabled.current&&mounted.current&&m.session===token)setDetail({card:data,token});}
    catch(e){if(enabled.current&&mounted.current&&m.session===token)setDetail({card,error:describeError(e),token});}
    finally{token.pending=false;}
  }
  async function applyDetail(){
    const m=state.current,token=m.session,selection=makePromptSelection({text:detail?.card?.prompt});
    if(!enabled.current||!onPrompt||!token||detail?.token!==token||m.applying||detail?.error||detail?.loading||!selection)return;
    m.applying=true;setApplying(true);
    const current=()=>mounted.current&&enabled.current&&m.session===token;
    const failed=message=>{if(current())setDetail(old=>({...old,applyError:message}));};
    try{
      const accepted=await onPrompt(selection.prompt);
      if(accepted===false)failed('首页未接收此提示词，可重试。');
      else if(current())closeDetail();
    }catch(e){failed(describeError(e));}
    finally{m.applying=false;if(mounted.current)setApplying(false);}
  }
  function favorite(card){if(enabled.current)return toggleDiscoveryFavorite(card);}
  const filterChoices=favorites?sourceOptions:sourceOptions.filter(([key])=>!key||sources.includes(key)).map(([key,label])=>[key,key?label:'已启用来源']);
  const facets=!favorites&&providerDimensions(source).length?providerDimensions(source):[
    ['category','分类',available.categoryOptions],['style','风格标签',available.styleOptions],['scene','场景',available.sceneOptions],
  ].filter(([id,,opts])=>opts.length||filters[id]).map(([id,label,opts])=>({id,label,options:[['','全部'+label],...Array.from(new Set(filters[id]?[filters[id],...opts]:opts)).map(x=>[x,x])]}));
  const motuQuery=!favorites&&requested.find(x=>x.id==='motuart');
  const motuPartition=motuQuery&&motuCategoryLabel(catalogOptions('motuart',motuQuery.sieve).partition);
  const activeFacets=facets.flatMap(({id,options})=>{const choice=options.find(([key])=>key&&key===(filters[id]||defaults(source)[id]));return choice?[choice[1]]:[];});
  const previews=useCallback((card,options)=>{
    const preview=casePhotos(card)[0]?.preview;
    return preview?<Thumb path={preview} size={options?.height||104} cover onReady={options?.onReady} cacheOnly={favorites||!active}/>:null;
  },[favorites,active]);
  const loading=!favorites&&requested.some(({key})=>online[key]?.loading);
  const resetFilters=()=>{setFilters(emptyFilters);setNotice('');};
  const {width,fontScale}=useWindowDimensions(),drawer=presentation==='drawer';
  // Reserve space for the sheet and page gutters, both 48dp actions, and the field's clear button.
  const inline=drawer&&width>=352&&fontScale<1.3;
  const setQuery=v=>change('query',v);
  const tools=<>
    <HubTarget testID="inspiration-recommendations" accessibilityLabel="库设置，推荐来源" accessibilityRole="button" accessibilityState={{disabled:!sourceReady}} disabled={!sourceReady} onPress={editSources} radius={headerFace/2} style={s.headerTarget} face={[s.headerButton,{backgroundColor:t.paper,borderColor:t.line}]}>
      <Icon name="sliders" size={headerIcon} color={t.ink}/>
    </HubTarget>
    <HubTarget testID="inspiration-favorites" accessibilityLabel={favorites?'返回发现':'查看收藏'} accessibilityRole="button" accessibilityState={{selected:favorites}} onPress={toggleFavorites} radius={headerFace/2} style={s.headerTarget} face={[s.headerButton,{backgroundColor:favorites?t.on:t.paper,borderColor:t.line}]}>
      <Heart filled={favorites} size={headerIcon}/>
    </HubTarget>
  </>;
  const header=<View style={s.header}>
    {drawer?<View testID="inspiration-drawer-toolbar" style={inline?s.masthead:s.stackedToolbar}>
      <View style={inline?s.grow:undefined}>
        <SearchBox testID="inspiration-search" placeholder={favorites?'搜索收藏':'搜索灵感'} accessibilityLabel={favorites?'搜索收藏的画面、风格或提示词':'搜索画面、风格或提示词'} value={query} onChangeText={setQuery} maxLength={180} compact={inline}/>
      </View>
      <View style={[s.toolbarActions,!inline&&s.stackedActions]}>{tools}</View>
    </View>:<>
      <View style={s.masthead}>
        <Text accessibilityRole="header" style={[Type.display,s.pageTitle,{color:t.ink}]}>{favorites?'收藏':'灵感发现'}</Text>
        {tools}
      </View>
      <Search id="inspiration-search" placeholder="搜索画面、风格或提示词" value={query} onChange={setQuery}/>
    </>}
    <View style={s.libraryEntries}>
      {[['prompts','book','提示词库'],['references','image','参考图库']].map(([key,icon,label])=><HubCard key={key} style={s.grow}>
        <HubTarget testID={'inspiration-open-'+key} accessibilityLabel={label} accessibilityRole="button" onPress={()=>onOpenLibrary?.(key)} face={s.libraryEntry}>
          <Icon name={icon} size={20} color={t.accent}/><Text style={[Type.caption,s.grow,{color:t.ink,fontWeight:'600'}]}>{label}</Text><Icon name="right" size={16} color={t.hint}/>
        </HubTarget>
      </HubCard>)}
    </View>
    <View style={s.discoveryControls}>
      <View style={s.listHead}>
        <View style={s.grow}><Text accessibilityRole="header" style={[Type.section,s.listTitle,{color:t.ink}]}>{favorites?'已收藏案例':'推荐案例'}</Text><Text style={[Type.caption,{color:t.muted}]}>{found.length} 个案例</Text></View>
        <HubTarget testID="inspiration-filters" accessibilityRole="button" accessibilityLabel={expanded?'收起筛选':activeFacets.length?'筛选，已选 '+activeFacets.length+' 项':'筛选案例'} accessibilityState={{selected:expanded,expanded}} onPress={()=>setExpanded(!expanded)} radius={headerFace/2} style={s.headerTarget} face={[s.headerButton,{backgroundColor:expanded?t.on:t.paper,borderColor:t.line}]}>
          <View accessible={false} style={{width:headerIcon,height:headerIcon,alignItems:'center',justifyContent:'center',gap:3}}>
            {[15,10,5].map(width=><View key={width} style={{width,height:2,borderRadius:1,backgroundColor:expanded?t.accent:t.ink}}/>)}
          </View>
        </HubTarget>
        {!favorites&&<HubTarget testID="inspiration-shuffle" accessibilityRole="button" accessibilityState={{disabled:refreshing}} onPress={refresh} disabled={refreshing} face={s.tool}>
          <Icon name="reset" size={18} color={t.muted}/><Text style={[Type.caption,{color:t.ink}]}>换一批</Text>
        </HubTarget>}
      </View>
      <Filters choices={discoveryThemes} value={theme} onChange={v=>change('theme',v)} label="发现主题" id="inspiration-theme" />
      {expanded&&<HubCard style={s.facets}>
        <Filters choices={filterChoices} value={source} onChange={chooseSource} label="案例来源" id="inspiration-source" />
        {facets.map(({id,label,options})=><Filters key={id} choices={options} value={filters[id]||defaults(source)[id]||''} onChange={v=>change(id,v)} label={'案例'+label} id={'inspiration-'+id} />)}
        {!source&&<Text style={[Type.caption,{color:t.muted}]}>{favorites?'先选来源，再按该来源收藏中已有的分类和标签筛选。':'只显示库设置中已启用的来源；选择一个来源可查看其筛选项。'}</Text>}
        {!favorites&&source==='motuart'&&<Text style={[Type.caption,{color:t.muted}]}>共 14 个专题，每次只读当前专题。</Text>}
        {!favorites&&source==='navxd'&&<NavxdAdvanced/>}
        <Action text="清除筛选" kind="plain" onPress={resetFilters} compact style={s.inlineAction} testID="inspiration-clear"/>
      </HubCard>}
      {!!motuPartition&&<Text accessibilityLiveRegion="polite" style={[Type.caption,{color:t.muted}]}>墨图{source?'当前专题':'默认专题'}：{motuPartition}</Text>}
      {activeFacets.length>0&&<Text numberOfLines={2} accessibilityLiveRegion="polite" style={[Type.caption,{color:t.muted}]}>{activeFacets.join(' · ')}</Text>}
    </View>
    {loading&&<Busy text="正在读取所选公开来源…"/>}
    {!favorites&&requested.map(({id,key,sieve})=>{const view=online[key];return view?.error||view?.stale?<Banner key={id} alert={!!view.error} action={<Action text={'重试 '+caseNames[id]} compact style={s.inlineAction} onPress={()=>void read(id,{filters:sieve,refresh:true})} testID={'inspiration-retry-'+id}/>}>{caseNames[id]}：{view.error||(groups[key]?.length?'显示符合当前条件的本机缓存。':'本机没有当前条件的案例。')}</Banner>:null;})}
    {!!notice&&<Banner alert>{notice}</Banner>}{!!favoriteNotice&&!detail&&<Banner alert>{favoriteNotice}</Banner>}{!!sourceError&&!edition&&<Banner alert>{sourceError}</Banner>}
  </View>;
  const navQuery=requested.find(x=>x.id==='navxd'),nav=online[navQuery?.key],card=detail?.card;
  const narrowed=!!(source||query.trim()||theme||activeFacets.length);
  const empty=loading?<View/>:<Banner action={narrowed?<Action text="清除条件" compact style={s.inlineAction} onPress={resetFilters} testID="inspiration-empty-reset"/>:null}>{favorites?(narrowed?'没有符合条件的收藏。':'还没有收藏。点击案例右上角的红心即可收藏。'):'没有符合条件的发现。可清除筛选、更改推荐来源，或重试公开来源。'}</Banner>;
  const footer=!favorites&&sources.includes('navxd')&&nav?.page<nav?.pages&&(!source||source==='navxd')?<View style={s.pagination}><Action text={'纳入更多 NavXD 案例 · '+nav.page+'/'+nav.pages} icon="down" disabled={!!nav.loading} onPress={()=>void read('navxd',{filters:navQuery.sieve,next:true})} testID="inspiration-next-page"/></View>:null;
  return <View testID="inspiration-page" style={{flex:1,width:'100%',maxWidth:640,alignSelf:'center',paddingHorizontal:16}}>
    <CaseGrid masonry listRef={scrollToTopRef?listRef:undefined} showsVerticalScrollIndicator={false} bottomInset={bottomInset} testID="inspiration-grid" idPrefix="inspiration-case-" listKey={favorites?'favorites':'discovery'} items={found} onOpen={openDetail} onFavorite={favorite} saved={saved} renderImage={previews} disabled={!active||applying} starDisabled={!active||!ready||saving} header={header} footer={footer} empty={empty} refreshControl={favorites?undefined:<RefreshControl testID="inspiration-refresh-control" refreshing={refreshing} onRefresh={refresh} colors={[t.accent]} tintColor={t.accent}/>}/>
    {!!edition&&active&&<Sheet title="库设置" sub="只从选中的来源随机推荐。公开来源在保存后读取，离线时使用已有缓存。" onClose={()=>{if(!sourceBusy)setEdition(null);}} testID="inspiration-recommendation-sheet" footer={<Action text="保存来源" kind="primary" onPress={commitSources} disabled={sourceBusy} testID="inspiration-recommendations-done"/>}>
      <View style={s.sheetStack}>
        <HubCard>
          {RECOMMENDATION_SOURCES.map((id,index)=><HubRow key={id} testID={'inspiration-recommendation-'+id} role="checkbox" selected={edition.includes(id)} disabled={sourceBusy} onPress={()=>toggleRecommendation(id)} separator={index>0} chevron={false} icon={isOnline(id)?'folder':'book'} title={caseNames[id]} meta={isOnline(id)?'公开在线':'随附原创示例'}/>)}
        </HubCard>
        {!!editError&&<Banner alert>{editError}</Banner>}
      </View>
    </Sheet>}
    {!!card&&active&&<Sheet title={card.title} titleLines={2} stretch heightFraction={caseDetailFraction} dismissBackdrop dismissDrag={false} onClose={()=>photo?setPhoto(null):closeDetail()} testID="inspiration-detail" footer={<View style={s.detailFooter}><Action text="取消" kind="plain" style={{flex:1}} onPress={closeDetail} testID="inspiration-detail-cancel"/><Action text="填入首页" icon="plus" kind="primary" style={{flex:2}} onPress={applyDetail} disabled={applying||!onPrompt||detail.loading||!!detail.error||!card.prompt} testID="inspiration-detail-apply"/></View>}>
      <View style={s.detailStack}>
        <CasePhotos photos={casePhotos(card)} cacheOnly={favorites} onPreview={setPhoto} testID="inspiration-detail-photos"/>
        {!!(card.credit||card.sourceLabel)&&<Text style={[Type.caption,{color:t.muted}]}>{card.credit||card.sourceLabel}</Text>}
        <View style={s.sheetStack}>
          <View style={s.detailHeading}>
            <Text accessibilityRole="header" style={[Type.section,s.grow,{color:t.ink}]}>提示词</Text>
            <HubTarget testID="inspiration-detail-favorite" accessibilityRole="togglebutton" accessibilityLabel={saved.has(card.id)?'取消收藏':'收藏案例'} accessibilityState={{checked:saved.has(card.id),disabled:!ready||saving||detail.loading}} disabled={!ready||saving||detail.loading} onPress={()=>favorite(card)} face={[s.tool,s.favoriteTool]}>
              <Heart filled={saved.has(card.id)}/><Text style={[Type.caption,{color:saved.has(card.id)?t.heart:t.ink}]}>{saved.has(card.id)?'已收藏':'收藏'}</Text>
            </HubTarget>
          </View>
          {detail.loading&&<Busy text="正在读取完整提示词…"/>}
          {!!detail.error&&<Banner alert action={<Action text="重试读取" compact style={s.inlineAction} onPress={()=>{if(state.current.session===detail.token)return openDetail(card,true);}} testID="inspiration-detail-retry"/>}>{detail.error}</Banner>}
          {!!detail.applyError&&<Banner alert>{detail.applyError}</Banner>}{!!favoriteNotice&&<Banner alert>{favoriteNotice}</Banner>}
          {!!card.prompt&&<HubCard style={s.prompt}><Text testID="inspiration-detail-prompt" selectable style={[Type.body,{color:t.ink}]}>{card.prompt}</Text></HubCard>}
        </View>
      </View>
    </Sheet>}
    {!!(photo&&card&&active)&&<Modal visible animationType="none" statusBarTranslucent={false} hardwareAccelerated onRequestClose={()=>setPhoto(null)}><CasePhotoViewer photo={photo} title={card.title} cacheOnly={favorites} onClose={()=>setPhoto(null)} testID="inspiration-photo-viewer"/></Modal>}
  </View>;
}

const s=StyleSheet.create({
  grow:{flex:1,minWidth:0},header:{paddingTop:8,paddingBottom:12,gap:12},
  masthead:{flexDirection:'row',alignItems:'center',gap:8},pageTitle:{flex:1,minWidth:0,fontSize:26,lineHeight:34,fontWeight:'600'},
  stackedToolbar:{gap:8},toolbarActions:{flexDirection:'row',alignItems:'center',gap:8,flexShrink:0},stackedActions:{alignSelf:'flex-end'},
  headerTarget:{width:headerHit,height:headerHit,flexShrink:0,alignItems:'center',justifyContent:'center'},
  headerButton:{width:headerFace,height:headerFace,borderRadius:headerFace/2,borderWidth:StyleSheet.hairlineWidth,alignItems:'center',justifyContent:'center'},
  libraryEntries:{flexDirection:'row',gap:8},libraryEntry:{minHeight:54,flexDirection:'row',alignItems:'center',paddingVertical:10,paddingHorizontal:12,gap:8},
  discoveryControls:{marginTop:4,gap:4},listHead:{flexDirection:'row',alignItems:'center',gap:4,flexWrap:'wrap'},listTitle:{fontSize:17,lineHeight:23,fontWeight:'600'},
  tool:{minHeight:44,flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:8},pills:{flexDirection:'row',gap:4,alignItems:'center'},
  themeChip:{minHeight:40,borderRadius:12,justifyContent:'center',paddingHorizontal:12},facets:{padding:12,gap:8,marginVertical:4},
  banner:{padding:16,gap:8},bannerMessage:{flexDirection:'row',alignItems:'flex-start',gap:8},inlineAction:{alignSelf:'flex-start'},
  pagination:{paddingTop:12,alignItems:'center'},sheetStack:{gap:12},
  detailStack:{gap:16},detailHeading:{flexDirection:'row',alignItems:'center',gap:8},detailFooter:{flexDirection:'row',alignItems:'center',gap:8},favoriteTool:{minHeight:48,minWidth:48},
  prompt:{padding:16},
});