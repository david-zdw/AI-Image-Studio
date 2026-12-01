import React,{memo,useEffect,useState} from 'react';
import {FlatList,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Frost,Icon,Type,useInk} from '../ui/kit';
import {HubTarget} from '../ui/GoHub';

import {casePhotos} from './CaseStudy';
import {CardFavorite} from './CardFavorite';
export {Heart} from './CardFavorite';

const gap=12;
export function columnsFor(width,fontScale){return width<335||fontScale>=1.3?1:2;}

function idHash(id){let hash=0;for(let i=0;i<id.length;i++)hash=(Math.imul(hash,31)+id.charCodeAt(i))>>>0;return hash;}
export function coverHeight(item){return [126,153,176][idHash(item.id)%3];}
const hasVisual=item=>casePhotos(item).length>0;
export function layoutLanes(items){
  const pages=[];
  for(let start=0;start<items.length;start+=6){
    const lanes=[[],[]],heights=[0,0];
    for(const item of items.slice(start,start+6)){
      const side=heights[0]<=heights[1]?0:1;
      lanes[side].push(item);heights[side]+=hasVisual(item)?coverHeight(item)+84:184;
    }
    pages.push({id:items[start].id,lanes});
  }
  return pages;
}

const CaseCard=memo(function CaseCard({item,onOpen,onFavorite,saved,renderImage,opening,disabled,starDisabled,idPrefix,masonry=false}){
  const t=useInk();
  const [loaded,setLoaded]=useState(false);
  const preview=casePhotos(item)[0]?.preview;
  useEffect(()=>setLoaded(false),[item.id,preview]);
  const kind=item.prompt?'文字预览':item.caseCategory||item.category||item.section||item.groupLabel||'提示词';
  const excerpt=(item.prompt||item.caption||item.description||item.groupLabel||item.category||'查看条目详情').replace(/\s+/g,' ').trim();
  const provenance=item.credit||item.author||item.sourceLabel;
  const cover=renderImage?.(item,masonry?{height:coverHeight(item),onReady:setLoaded}:{onReady:setLoaded});
  const shown=!!cover&&loaded,radius=shown?14:20;
  return <View style={[s.card,{borderRadius:radius}]}>
    <HubTarget testID={idPrefix+item.id} accessibilityRole="button" accessibilityLabel={item.title+(provenance?'，'+provenance:'')} accessibilityHint={masonry?'查看案例和提示词，不会填入首页':'查看条目详情'} accessibilityState={{disabled:!!disabled,busy:!!opening}} disabled={disabled} onPress={()=>onOpen(item)} style={s.press} radius={radius} high face={[s.frame,{borderRadius:radius}]}>
      <Frost variant="panel" radius={radius} lift={0} layer={shown?'face':undefined}/>
      {cover&&<View style={shown?s.cover:s.pendingCover}>{cover}</View>}
      <View style={[s.body,shown&&s.photoBody]}>
        <View style={[s.heading,!shown&&!!onFavorite&&s.besideHeart]}>
          <Text numberOfLines={2} style={[Type.value,s.title,{color:t.ink}]}>{item.title}</Text>
        </View>
        {!shown&&<>
          <View style={s.kind}><Icon name="text" size={16} color={t.hint}/><Text numberOfLines={1} style={[Type.caption,s.kindText,{color:t.muted}]}>{kind}</Text></View>
          <Text testID={'case-preview-text-'+item.id} numberOfLines={3} style={[Type.body,s.excerpt,{color:t.muted}]}>{excerpt}</Text>
        </>}
        {!!provenance&&<Text numberOfLines={shown?1:2} style={[Type.caption,{color:t.hint}]}>{provenance}</Text>}
        {item.variants?.length>1&&<Text style={[Type.caption,{color:t.muted}]}>{item.variants.length} 个角度</Text>}
        {!!opening&&<Text style={[Type.caption,{color:t.accent}]}>正在读取提示词…</Text>}
      </View>
      {shown&&<Frost variant="panel" radius={radius} lift={0} layer="edge"/>}
    </HubTarget>
    {onFavorite&&<CardFavorite key={item.id} item={item} saved={saved} shown={shown} disabled={starDisabled||disabled} enabled={!disabled} onFavorite={onFavorite}/>}
  </View>;
});

const s=StyleSheet.create({
  card:{flex:1,minWidth:0},press:{flex:1},frame:{flex:1,overflow:'hidden'},cover:{overflow:'hidden'},pendingCover:{height:0,overflow:'hidden'},
  body:{padding:16,gap:4},photoBody:{padding:12},heading:{flexDirection:'row',alignItems:'flex-start'},besideHeart:{minHeight:32,paddingRight:32},title:{flex:1,minWidth:0,fontSize:15,lineHeight:21,fontWeight:'600'},kind:{flexDirection:'row',alignItems:'center',gap:6},kindText:{flexShrink:1},excerpt:{marginVertical:4,fontSize:14,lineHeight:20},
});

export function CaseGrid({listKey='',items,onOpen,onFavorite,saved,opening='',disabled=false,starDisabled=false,renderImage,header,footer,empty,idPrefix='resource-',testID='resource-grid',refreshControl,masonry=false,bottomInset=0,listRef,showsVerticalScrollIndicator}){
  const {width,fontScale}=useWindowDimensions();
  const cols=columnsFor(Math.min(width,640),fontScale),lanes=masonry&&cols===2;
  const draw=item=><CaseCard item={item} onOpen={onOpen} onFavorite={onFavorite} saved={saved?.has(item.id)||false} renderImage={renderImage} opening={opening===item.id} disabled={disabled} starDisabled={starDisabled} idPrefix={idPrefix} masonry={masonry}/>;
  return <FlatList key={`${listKey}-${cols}-${lanes}`} ref={listRef} testID={testID} showsVerticalScrollIndicator={showsVerticalScrollIndicator} numColumns={lanes?1:cols} refreshControl={refreshControl} style={{flex:1}} data={lanes?layoutLanes(items):items} keyExtractor={x=>x.id}
    keyboardShouldPersistTaps="handled" initialNumToRender={lanes?2:6} maxToRenderPerBatch={lanes?2:4} updateCellsBatchingPeriod={85} windowSize={4}
    contentContainerStyle={{paddingBottom:20+bottomInset}} ListHeaderComponent={header||null} ListFooterComponent={footer||null} ListEmptyComponent={empty||null}
    columnWrapperStyle={cols>1&&!lanes?{gap}:undefined} renderItem={({item,index})=>lanes?<View testID="inspiration-lanes" style={{flexDirection:'row',gap,marginBottom:gap}}>{item.lanes.map((lane,i)=><View key={i} style={{flex:1,minWidth:0,gap}}>{lane.map(x=><View key={x.id}>{draw(x)}</View>)}</View>)}</View>:<View style={{flex:1,minWidth:0,marginBottom:gap,maxWidth:cols===2&&index===items.length-1&&items.length%2===1?'49%':undefined}}>{draw(item)}</View>}/>;
}
