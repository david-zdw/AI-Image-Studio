import {MOTU,NAV_STYLES,NAV_TYPES,NAV_MODELS,NAV_ORIGINS,catalogUrl,sectionLabel,comfySection,sensitive} from './catalog.js';
const map=(key,label,options)=>({id:key,label,options});
function values(rows,key,toLabel=x=>x){const a=new Set();for(const r of rows){const val=r[key];if(Array.isArray(val)){for(const v of val)if(v)a.add(v);}else if(val)a.add(val);}return a.size?[['','全部'],...Array.from(a).sort().map(v=>[v,toLabel(v)])]:[];}
export const isComfy=src=>src==='comfy'||src==='prompts:comfyui';
export const isGallery=src=>['pose','costume','portrait'].includes(src)||src.startsWith('gallery:');
export const isPack=src=>src.startsWith('gallery:')||src.startsWith('prompts:');
export const defaults=src=>src==='motuart'?{partition:'cinematic'}:isComfy(src)?{section:'base'}:{};
export function providerDimensions(src){
  if(src==='navxd')return [map('serverStyle','风格',NAV_STYLES),map('serverModel','适用模型',NAV_MODELS),map('serverType','生成方式',NAV_TYPES),map('serverOrigin','收录性质',NAV_ORIGINS)];
  if(src==='motuart')return [map('partition','提示词专题',MOTU)];
  return [];
}
export function dimensions(src,rows,filters,sfw){
  const provider=providerDimensions(src);if(provider.length)return provider;
  if(src==='storyboard')return [map('section','工具分类',[['','全部'],['分镜','分镜'],['全景','全景'],['工具','工具']])];
  const base=sfw&&isGallery(src)?rows.filter(r=>!sensitive(r)):rows,comfy=isComfy(src),parts=base.filter(x=>!filters.section||(comfy?comfySection(x):x.section)===filters.section);
  const result=[];const add=(k,l,opts)=>{if(opts?.length>1)result.push(map(k,l,opts));};
  if(comfy)add('section','文字分区',[['base','风格'],['moodboard','情绪卡']]);else if(isPack(src))add('section','分区',values(base,'section',sectionLabel));
  if(isGallery(src))add('group','体系 / 分组',values(parts,'group'));
  add('category','分类',values(parts,'category'));
  if(comfy)add('styleSet','风格套系',values(parts,'styleSet'));
  add('style','风格标签',values(parts,'styles'));add('scene','场景',values(parts,'scenes'));
  if(isGallery(src))add('tag','描述标签',values(parts,'tags'));return result;
}
export function applyFilter(src,old,key,value){if(key==='section')return {...defaults(src),section:value};return {...old,[key]:value};}
export function catalogOptions(src,filters={},page=1){
  if(src==='navxd')return {style:filters.serverStyle||'',model:filters.serverModel||'',type:filters.serverType||'',origin:filters.serverOrigin||'',page};
  if(src==='motuart')return {partition:filters.partition||defaults(src).partition};
  return {};
}
// Page one URL is a stable identity for the source and all its server-side filters.
export const catalogQueryKey=(src,filters)=>catalogUrl(src,catalogOptions(src,filters));
export function handrawSlot(row){const k=row?.section;return ['styles','layouts','colors'].includes(k)?k:({'风格':'styles','版式':'layouts','配色':'colors'})[k]||'';}
export function expandTextRows(tuples){return tuples.map(([id,title,description,prompt,negativePrompt,group,category,styleSet,styles])=>({id,title,description,prompt,negativePrompt,group,category,styleSet,styles}));}
