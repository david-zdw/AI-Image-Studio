import {DEFAULT_PROVIDER,PROVIDER_ORDER,getProvider,resolveProviderConfig,effectivePreset,sizesForProvider,ratiosForProvider,fixedPixelSizesFor,qualitiesForProvider,complexitiesForProvider,outputFormatsForProvider,maxReferenceImagesFor,MAX_REFERENCE_BYTES,MAX_REFERENCE_TOTAL_BYTES,validateProviderPatch} from '../core/providers.js';

import {serviceEndpoint} from '../core/requestPlan.js';
import {appendBeforePromptCommands,splitPromptCommandTail} from './promptCommands.js';

export const IMAGE_SAMPLE_TITLE='云海边缘';
export const baseMode={complexity:'auto',outputFormat:'png',frameCount:9,frameDurationMs:200};
export const defaultScene='';
const validModel=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(id.trim());
const safeMode=(m={})=>({complexity:['auto','low','medium','high'].includes(m.complexity)?m.complexity:'auto',outputFormat:['png','jpeg','webp','gif'].includes(m.outputFormat)?m.outputFormat:'png',frameCount:bounded(m.frameCount,2,16,9),frameDurationMs:bounded(m.frameDurationMs,20,2000,200)});
const bounded=(value,min,max,def)=>Number.isInteger(+value)&&+value>=min&&+value<=max?+value:def;
export function cleanSettings(raw={}) {
  // Whitelist all persisted fields. No secret or key-named field can be copied into settings.
  const src=raw&&typeof raw==='object'?raw:{}, providers={}, modes={};
  for(const id of PROVIDER_ORDER){const p=getProvider(id),base=id==='agnes'?{ratio:'16:9'}:{};
    providers[id]=resolveProviderConfig(p,{...base,...(src.providers?.[id]||{})});
    modes[id]=safeMode(src.modes?.[id]||{});
  }
  return {version:1,provider:getProvider(src.provider)?src.provider:DEFAULT_PROVIDER,providers,modes,palette:['mist','slate','sand'].includes(src.palette)?src.palette:'mist',appearance:['light','dark','system'].includes(src.appearance)?src.appearance:'system',reduceMotion:src.reduceMotion===true,fluidMotion:src.fluidMotion!==false,wheelSoundEnabled:src.wheelSoundEnabled!==false};
}
export function capabilities(id,cfg,requestedMode={}){
  const p=getProvider(id),ef=effectivePreset(p,cfg),sizes=sizesForProvider(ef,cfg.model),qualities=qualitiesForProvider(ef,cfg.model),complexities=complexitiesForProvider(ef,cfg.model),formats=outputFormatsForProvider(ef,cfg.model);
  const opts=safeMode(requestedMode), mode={...opts,complexity:complexities.includes(opts.complexity)?opts.complexity:'auto',outputFormat:formats.includes(opts.outputFormat)?opts.outputFormat:'png'};
  const pixelSize=fixedPixelSizesFor(ef,cfg.model).length>0;
  const maxRefs=ef.kind==='openai'&&/^dall-e-3$/i.test(cfg.model)?0:maxReferenceImagesFor(ef,cfg.model);
  return {preset:p,ef,sizes,ratios:ratiosForProvider(ef,cfg.model),qualities,complexities,formats,mode,pixelSize,maxRefs,models:[...new Set([...(cfg.models.length?cfg.models:p.models),cfg.model])]};
}
export function modeConfig(old,id,patch){const all=cleanSettings(old);const p=getProvider(id);all.providers[id]=resolveProviderConfig(p,{...all.providers[id],...patch});return all;}
export function endpointParts(id,draft){
  const preset=getProvider(id);const path=String(draft.endpointPath||'').trim();
  const u=serviceEndpoint(id,draft.baseUrl);
  if(!/^\/(?!\/)/.test(path)||/[?#\\\x00-\x20\x7f]/.test(path)||path.length>200)throw Error('接口路径须以 / 开头，不含主机、查询参数或片段。');
  return {baseUrl:u.origin+u.pathname.replace(/\/+$/,''),endpointPath:path,...(preset.schemas?{schema:draft.schema}:{})};
}
export function validatedProfile(id,previous,draft){
  const fields=endpointParts(id,draft);const model=(draft.model||'').trim();if(!validModel(model))throw Error('请填写有效的模型 ID（最多 120 个英文、数字或 . _ : / -）。');
  const models=[...new Set([...(draft.models||[]),model])]; if(models.length>50)throw Error('每个通道最多保留 50 个模型。');
  return validateProviderPatch(getProvider(id),previous,{...fields,models,model});
}
export function modelPage(rows){return [...new Set((Array.isArray(rows)?rows:[]).filter(validModel).map(v=>v.trim()))].sort();}
export function shortModel(id){if(!id)return '未选择';const m=id.match(/^agnes-image-([\d.]+)-(\w+)$/i);if(m)return `${m[1]} ${m[2][0].toUpperCase()+m[2].slice(1)}`;return id.replace(/^gpt-image-/i,'GPT ').replace(/^grok-imagine-image-?/i,'Imagine ').replace(/^doubao-seedream-(\d)-(\d)(?:-pro)?-\d+$/i,'Seedream $1.$2').replace(/^MiniMax-H3-Image/i,'H3').replace(/^gemini-/,'Gemini ').replace(/-image-preview|-image$/,'');}
export function mediaSource(media,original=false){const uri=original?media?.uri:media?.thumb||media?.uri;return uri?{uri}:undefined;}
export function legalMedia(media){
  return !!(media && typeof media.file==='string' && media.file && typeof media.uri==='string' && (media.uri.startsWith('file:')||media.uri.startsWith('content:')) && ['image/png','image/jpeg','image/webp'].includes(media.mime) && Number.isSafeInteger(media.bytes)&&media.bytes>0&&media.bytes<=MAX_REFERENCE_BYTES);
}
export function appendRefs(current,incoming,max){
  let next=[...current],duplicates=0,unsupported=0,full=0;let total=next.reduce((n,r)=>n+(r.bytes||0),0);
  for(const r of incoming||[]){if(next.some(n=>n.file===r?.file)){duplicates++;continue;}if(!legalMedia(r)){unsupported++;continue;}if(next.length>=max||total+r.bytes>MAX_REFERENCE_TOTAL_BYTES){full++;continue;}next.push(r);total+=r.bytes;}
  const added=next.length-current.length;const message=[added?`已加入 ${added} 张参考图`:null,duplicates?`${duplicates} 张已在草稿中`:null,unsupported?`${unsupported} 张不符合静态图片或 12 MB 限制`:null,full?`${full} 张超出数量或 48 MB 总量限制`:null].filter(Boolean).join('；');
  return {refs:next,added,message};
}
export function mergeMarked(current,marked,origin,notes,max){
  // Never overwrite a manual reference. Replace only a prior annotated derivative of this source.
  const index=current.findIndex(m=>m.originFile===origin&&m.isMarked);
  const copy={...marked,originFile:origin,isMarked:true,notes:notes.map(n=>String(n.text).trim())};
  let src=[...current]; if(index>=0)src.splice(index,1);const res=appendRefs(src,[copy],max);
  if(!res.added)throw Error('标注版未能加入草稿。请先腾出参考图名额或减小图片，再重试；手工参考不会被覆盖。');
  if(index>=0){res.refs.pop();res.refs.splice(index,0,copy);}return {refs:res.refs,media:copy};
}
export function buildInput({prompt,profile,mode,refs}){
  // Camera directions already live in the editable text. Never regenerate a line
  // that the user changed or removed when placing the paid request.
  const text=String(prompt||'').trim();
  // The editor may contain a paid prompt returned from a previous task.
  // Match each complete numbered block, not just a matching heading or note.
  const {body}=splitPromptCommandTail(text);
  const lines=[text,body].map(value=>`\n${value.replace(/\r\n/g,'\n')}\n`);
  const notes=refs.flatMap((r,i)=>{
    if(!Array.isArray(r.notes)||!r.notes.length)return [];
    const block=[`@参考图${i+1} 的编号为局部修改位置（不要在成图中保留编号）：`,...r.notes.map((n,j)=>`${j+1}. ${n}`)].join('\n');
    return lines.some(full=>full.includes(`\n${block.replace(/\r\n/g,'\n')}\n`))?[]:[block];
  });
  if(!text&&!notes.length)throw Error('请先写下想生成或修改的画面。');
  // Catch dangling @ references before a paid action rather than silently binding another image.
  const mention=/@参考图\s*(\d+)/g; let m;
  while((m=mention.exec(text))!==null)if(+m[1]<1 || +m[1]>refs.length)throw Error(`描述中的 @参考图${m[1]} 不存在，请调整编号或重新添加图片。`);
  const compiled=notes.length?appendBeforePromptCommands(text,`${body?'\n':''}${notes.join('\n')}`):text;
  return {prompt:compiled,model:profile.model,size:profile.size,ratio:profile.ratio,quality:profile.quality,complexity:mode.complexity,outputFormat:mode.outputFormat,frameCount:mode.frameCount,frameDurationMs:mode.frameDurationMs};
}
export function dropRef(prompt,index){return String(prompt||'').replace(/@参考图\s*(\d+)/g,(all,n)=>+n===index+1?'（已移除的参考图）':+n>index+1?`@参考图${+n-1}`:all);}
export function frameBox(w,h,iw,ih){if(!w||!h||!iw||!ih)return {x:0,y:0,w:0,h:0};const k=Math.min(w/iw,h/ih);return {w:iw*k,h:ih*k,x:(w-iw*k)/2,y:(h-ih*k)/2};}
export function pointAt(px,py,b){if(!b.w||!b.h||px<b.x||px>b.x+b.w||py<b.y||py>b.y+b.h)return null;return {x:Math.max(0,Math.min(1,(px-b.x)/b.w)),y:Math.max(0,Math.min(1,(py-b.y)/b.h)),text:''};}
export function timeLabel(ms){return Number.isFinite(+ms)&&ms!=null?`${(+ms/1000).toFixed(1)} 秒`:'—';}
export function dateLabel(at){const d=new Date(at);if(!Number.isFinite(d.getTime()))return '日期未知';const pad=v=>String(v).padStart(2,'0');return `${d.getFullYear()}.${pad(d.getMonth()+1)}.${pad(d.getDate())}  ${pad(d.getHours())}:${pad(d.getMinutes())}`;}
export function summarizeError(error,fallback='操作没有完成，请重试。'){
  let s=typeof error?.message==='string'?error.message:'';
  if(!s || s.length>450 || /https?:\/\/|Bearer\s+\S+|sk-[\w-]+|AIza[\w-]+|api[_-]?key\s*[:=]|[A-Za-z0-9+/=_-]{45,}|[<>]{1,2}(html|head|body)/i.test(s))return fallback;
  return s.replace(/[\r\n]+/g,' ').slice(0,180);
}
