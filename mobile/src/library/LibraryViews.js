import React from 'react';
import {ActivityIndicator,FlatList,ScrollView,StyleSheet,Switch,Text,View} from 'react-native';
import {Action,Icon,Label,SearchBox,Type,useInk} from '../ui/kit';
import {HubCard,HubRow,HubSection,HubTarget} from '../ui/GoHub';
import {selectionClick} from '../ui/goHaptics';
import {SOURCES,sectionLabel} from './catalog';
import {CaseGrid} from './CaseGrid';
import {casePhotos,Thumb} from './CaseStudy';

export const PUBLIC_PACKS={
  comfyui:{name:'ComfyUI 风格库（第三方原包）',tag:'风格 · 情绪卡',credit:'第三方资源整理：黑鹤',note:'公开 v2 原图包（约 83 MB）不随应用安装，按需获取；与应用随附的雾青原创文字示例是不同的内容。下载后可在本机浏览。'},
  handraw:{name:'手绘提示词库',tag:'风格 · 版式 · 配色',credit:'原作者：yang0',note:'手动下载 v1 资源包。风格、版式、配色可单独追加，也可组合后一次加入草稿。'},
};

function SectionHeading({children,sub,style}){
  const t=useInk();
  return <View style={[v.heading,style]}>
    <Text accessibilityRole="header" style={[Type.section,{color:t.ink}]}>{children}</Text>
    {!!sub&&<Label>{sub}</Label>}
  </View>;
}

export function Heading({children,sub}){
  return <SectionHeading sub={sub} style={v.headingMargins}>{children}</SectionHeading>;
}

export function Banner({children,alert=false}){
  const t=useInk();
  return <HubCard style={v.banner}>
    <Icon name="info" size={18} color={alert?t.warn:t.hint}/>
    <Text accessibilityLiveRegion="polite" style={[Type.caption,v.grow,{color:alert?t.warn:t.muted}]}>{children}</Text>
  </HubCard>;
}
export function Busy({text}){
  const t=useInk();
  return <View style={v.busy}>
    {t.reduced?<Icon name="info" size={17} color={t.accent}/>:<ActivityIndicator size="small" color={t.accent}/>}
    <Label style={v.grow}>{text}</Label>
  </View>;
}

export function Search({value,onChange,placeholder='搜索名称、标签或提示词',id='library-search'}){
  return <SearchBox testID={id} placeholder={placeholder} value={value} onChangeText={onChange} maxLength={180}/>;
}

export function Row({title,sub,meta,icon='book',onPress,testID,selected=false}){
  return <HubCard><HubRow title={title} sub={sub} meta={meta} icon={icon} onPress={onPress} testID={testID} selected={selected}/></HubCard>;
}

export function FamilyTabs({tab,onChange}){
  const t=useInk();
  return <View accessibilityRole="tablist" style={[v.tabs,{backgroundColor:t.panel}]}>
    {[['prompts','提示词','book'],['references','参考图','image']].map(([key,text,icon])=>{
      const selected=tab===key,color=selected?t.accent:t.muted;
      return <HubTarget key={key} testID={'library-tab-'+key} accessibilityRole="tab" accessibilityLabel={text} accessibilityState={{selected}} onPress={()=>onChange(key)} style={v.grow} face={[v.tab,selected&&{backgroundColor:t.paper}]}>
        <Icon name={icon} color={color} size={18}/><Text style={[Type.caption,v.tabText,{color,fontWeight:selected?'600':'400'}]}>{text}</Text>
      </HubTarget>;
    })}
  </View>;
}

export function SafeFilter({value,onChange}){
  const t=useInk();
  return <View style={v.safe}>
    <Icon name="image" size={20} color={t.muted}/>
    <View style={v.grow}>
      <Text style={[Type.body,{color:t.ink}]}>安全模式</Text>
      <Label>隐藏标记为敏感的分类；不是图像识别。</Label>
    </View>
    <Switch value={value} onValueChange={v=>{selectionClick();onChange(v);}} accessibilityLabel="图库安全模式" testID="library-sfw" trackColor={{false:t.line,true:t.accent}} thumbColor={t.paper}/>
  </View>;
}
export function Shelf({tab,onTab,packs,onSource,onPack,onImport,sfw,toggle,notice,footer}){
  const prompt=tab==='prompts',rows=packs.filter(p=>p.kind===(prompt?'prompts':'gallery'));
  const source=(k,index,icon='book')=><HubRow separator={index>0||!prompt} key={k} title={SOURCES[k][0]} sub={SOURCES[k][1]} icon={icon}
    testID={'source-'+k} onPress={()=>onSource(k)}/>;
  // This page has no input fields or competing vertical scroller. Let Android
  // take over row touches as native drags, even if an old keyboard is closing.
  return <ScrollView testID="library-shelf-scroll" style={StyleSheet.absoluteFillObject}
    keyboardShouldPersistTaps="always" contentContainerStyle={v.shelf}>
    <FamilyTabs tab={tab} onChange={onTab}/>
    {notice&&<Banner alert>{notice}</Banner>}
    {prompt?<>
      <HubSection title="随身工具" sub="打包在应用内，无需登录或联网。">
        <HubRow title={SOURCES.storyboard[0]} sub={SOURCES.storyboard[1]} icon="grid" testID="source-storyboard" onPress={()=>onSource('storyboard')}/>
        <HubRow separator title={SOURCES.comfy[0]} sub={SOURCES.comfy[1]} icon="text" testID="source-comfy" onPress={()=>onSource('comfy')}/>
      </HubSection>
      <HubSection title="公开提示词" sub="打开来源才联网；各站点可独立刷新。">
        {['navxd','upma','canghe','motuart'].map((k,index)=>source(k,index))}
      </HubSection>
    </>:<HubSection title="在线参考图库" sub="只读取公开目录，选中的原图才会加入本机草稿。">
      <SafeFilter value={sfw} onChange={toggle}/>
      {['pose','costume','portrait'].map((k,index)=>source(k,index,'image'))}
    </HubSection>}
    <HubSection title="本机资源包" sub="只保存在此应用内。移除资源包不会移除已加入的参考图。">
      {rows.map((p,index)=><HubRow separator={index>0} key={p.key} title={p.label} sub={p.author||'本机资源'} meta={p.count+' 条'} icon="folder" testID={'pack-'+p.id} onPress={()=>onPack(p.id,p)}/>)}
      <HubRow separator={rows.length>0} title={prompt?'导入提示词包':'导入图库包'} sub={prompt?'系统文件选择器 · ZIP / JSON':'系统文件选择器 · 图片与清单 ZIP'} icon="plus" onPress={onImport} testID="library-import"/>
    </HubSection>
    {prompt&&<HubSection title="可选公开资源包" sub="不内置大型图片包。可查看说明，再决定是否下载。">
      {Object.entries(PUBLIC_PACKS).filter(([k])=>!rows.some(p=>p.id===k)).map(([k,p],index)=>
        <HubRow key={k} separator={index>0} title={p.name} sub={p.tag} icon="download" testID={'pack-offer-'+k} onPress={()=>onPack(k,null)}/>
      )}
      {Object.keys(PUBLIC_PACKS).every(k=>rows.some(p=>p.id===k))&&<Label style={v.paneNote}>两个公开资源包均已保存在本机。</Label>}
    </HubSection>}
    <Label style={v.shelfFooter}>{footer}</Label>
  </ScrollView>;
}

export function ResultList({items,source,isPack,onOpen,footer,empty,limit}){
  return <CaseGrid listKey={source} showsVerticalScrollIndicator={false} items={items.slice(0,limit)} onOpen={onOpen} footer={footer} empty={empty||<Banner>没有符合条件的条目。试试减少关键词，或重置筛选。</Banner>} renderImage={(item,options)=>{
    const path=casePhotos(item)[0]?.preview;
    return path?<Thumb source={isPack?source:''} path={path} size={106} cover onReady={options?.onReady}/>:null;
  }}/>;
}

export function OptionList({dims,dim,pickDim,pick,values,query,setQuery,reset}){
  if(!dim)return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={v.dimensions}>
    {dims.map(obj=><Row key={obj.id} title={obj.label} sub={obj.options.find(([k])=>k===values[obj.id])?.[1]||'全部'} onPress={()=>pickDim(obj.id)} testID={'dimension-'+obj.id} icon="sliders"/>)}
    <Action text="重置全部筛选" icon="reset" onPress={reset}/>
  </ScrollView>;
  const obj=dims.find(o=>o.id===dim),qs=query.trim().toLowerCase();
  const opts=(obj?.options||[]).filter(([k,label])=>!qs||label.toLowerCase().includes(qs)||k.toLowerCase().includes(qs));
  return <>
    <Search value={query} onChange={setQuery} placeholder={'查找'+(obj?.label||'分类')} id="library-filter-search"/>
    <FlatList showsVerticalScrollIndicator={false} style={v.grow} contentContainerStyle={v.options} data={opts} keyExtractor={r=>r[0]||'__all__'} initialNumToRender={12}
      maxToRenderPerBatch={10} windowSize={5} keyboardShouldPersistTaps="handled" ListEmptyComponent={<Label>没有此选项。</Label>}
      renderItem={({item})=><HubCard><HubRow testID={'library-option-'+dim+'-'+(item[0]||'all')} title={item[1]} selected={item[0]===(values[dim]||'')} onPress={()=>pick(dim,item[0])} chevron={false}/></HubCard>}/>
  </>;
}

export const sectionName=(id)=>sectionLabel(id)||'未分类';

const v=StyleSheet.create({
  grow:{flex:1,minWidth:0},heading:{gap:4},headingMargins:{marginTop:24,marginBottom:8},
  banner:{padding:16,flexDirection:'row',alignItems:'flex-start',gap:8},busy:{minHeight:52,flexDirection:'row',alignItems:'center',gap:8},
  shelf:{gap:24,paddingBottom:24},shelfFooter:{textAlign:'center',paddingVertical:8},paneNote:{padding:16},tabs:{flexDirection:'row',padding:3,borderRadius:24},
  tab:{minHeight:44,borderRadius:22,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,paddingHorizontal:8,paddingVertical:6},
  tabText:{textAlign:'center',flexShrink:1},safe:{minHeight:56,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:16,paddingVertical:8},
  thumb:{borderRadius:14,overflow:'hidden',alignItems:'center',justifyContent:'center'},dimensions:{gap:12,paddingBottom:24},options:{gap:8,paddingTop:12,paddingBottom:24},
});