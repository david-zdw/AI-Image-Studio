import {SOURCES,comfySection,filterItems,motuCategoryLabel,publicImage,sectionLabel} from './catalog';
import {expandTextRows} from './dimensions';
import {STORYBOARD_PROMPTS} from './storyboard';
import {inDiscoveryTheme} from './discoveryThemes';

export const caseNames={storyboard:SOURCES.storyboard[0],comfy:SOURCES.comfy[0],upma:'UPMA 灵感图谱',navxd:'NavXD',canghe:'苍何图集',motuart:'墨图 AI'};
export const onlineCaseSources=['upma','navxd','canghe','motuart'];
export const sourceOptions=[['','全部来源'],['upma','UPMA'],['navxd','NavXD'],['canghe','苍何'],['motuart','墨图'],['storyboard','雾青分镜'],['comfy','雾青风格与情绪']];
export const maxFavorites=150,maxFavoriteChars=3000000;
const short=(s,max)=>typeof s==='string'?s.trim().slice(0,max):'';
const labels=a=>Array.isArray(a)?a.slice(0,30).map(x=>short(x,120)).filter(Boolean):[];
export function cardFor(source,row){
  const caseCategory=source==='comfy'?sectionLabel(comfySection(row)):source==='motuart'?motuCategoryLabel(row.category)||row.category:row.category||sectionLabel(row.section||row.groupLabel)||'未分类';
  const author=short(row.author,120);
  const sourceLabel=caseNames[source]||SOURCES[source]?.[0]||'本机资源包';
  return {...row,id:source+':'+row.id,rawId:row.id,source,caseCategory,sourceLabel,author,credit:author?sourceLabel+' · '+author:sourceLabel};
}
let comfyRows;
export function loadTextEdition(){if(!comfyRows)comfyRows=expandTextRows(require('./comfy-text.json'));return comfyRows;}
let builtIn;
export function builtInCases(){if(!builtIn)builtIn={storyboard:STORYBOARD_PROMPTS.map(x=>cardFor('storyboard',x)),comfy:loadTextEdition().map(x=>cardFor('comfy',x))};return builtIn;}

export function snapshot(card){
  if(card?.noStore)return null;
  if(!caseNames[card.source]||!short(card.rawId,180)||!short(card.prompt,40000))return null;
  return cardFor(card.source,{id:short(card.rawId,180),title:short(card.title,300)||short(card.rawId,180),category:short(card.category,300),section:short(card.section||card.groupLabel,120),group:short(card.group,120),styleSet:short(card.styleSet,120),description:short(card.description,600),prompt:short(card.prompt,40000),styles:labels(card.styles),scenes:labels(card.scenes),tags:labels(card.tags),author:short(card.author,120),image:publicImage(card.source,card.image)});
}
export function restoreFavorites(input){
  const out=new Map();if(!Array.isArray(input))return out;
  for(const entry of input.slice(0,maxFavorites)){
    if(!entry||typeof entry!=='object')continue;
    const card=snapshot(entry);if(card)out.set(card.id,card);
  }
  return out;
}
export function selectCases(groups,saved,{source='',category='',style='',scene='',favorites=false,query='',theme=''}={}){
  const all=[];
  if(favorites)all.push(...Array.from(saved.values()).reverse());
  else{
    // Interleave sources so a large offline library doesn't bury the others.
    const sources=(source?[source]:['upma','storyboard','canghe','comfy','navxd','motuart']).map(key=>groups[key]||[]);
    const seen=new Set();for(let i=0,n=Math.max(...sources.map(list=>list.length),0);i<n;i++)for(const list of sources)if(list[i]){all.push(list[i]);seen.add(list[i].id);}
    for(const [key,card] of saved)if(!seen.has(key))all.push(card);
  }
  const base=all.filter(row=>(!source||row.source===source)&&inDiscoveryTheme(row,theme));
  const byCategory=base.filter(x=>!category||x.caseCategory===category);
  const values=(rows,key)=>[...new Set(rows.flatMap(x=>x[key]||[]))].filter(Boolean).sort((a,b)=>a.localeCompare(b));
  // Labels are not a shared taxonomy. Never build a filter vocabulary from a mixed feed.
  const categoryOptions=source?values(filterItems(base,{style,scene}),'caseCategory').filter(x=>x!=='未分类'):[];
  const styleOptions=source?values(filterItems(byCategory,{scene}),'styles'):[];
  const sceneOptions=source?values(filterItems(byCategory,{style}),'scenes'):[];
  const items=filterItems(byCategory,{query,style,scene});
  return {items,categoryOptions,styleOptions,sceneOptions};
}
