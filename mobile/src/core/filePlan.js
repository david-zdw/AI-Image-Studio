import {generationPlan} from './requestPlan.js';
import {getProvider,effectivePreset,MAX_REFERENCE_BYTES,MAX_REFERENCE_TOTAL_BYTES} from './providers.js';

// Use tiny valid stand-ins ONLY to exercise the desktop's model rules. They never leave this
// function. Binary bodies are encoded/streamed from validated private file IDs on Android.
export function fileGenerationPlan(id, settings={}, input={}, refs=[]) {
  let sum=0;
  if (!Array.isArray(refs) || refs.length>16) throw Error('参考图数量无效。');
  for(const r of refs){
    if(!r || !/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(r.file) || !['image/png','image/jpeg','image/webp'].includes(r.mime))throw Error('参考图仅支持本机 PNG、JPEG 或 WebP；GIF 请先另存静帧。');
    if (!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>MAX_REFERENCE_BYTES)throw Error('单张参考图不能超过 12 MB。');
    sum+=r.bytes;
  }
  if(sum>MAX_REFERENCE_TOTAL_BYTES)throw Error('参考图合计不能超过 48 MB。');
  const plan=generationPlan(id,settings,{...input,referenceImages:refs.map(r=>`data:${r.mime};base64,AA==`)});
  if(!refs.length)return plan;
  const markers=refs.map(r=>({$studioFile:r.file,as:'data-url'}));
  const kind=effectivePreset(getProvider(id),settings).kind;
  if(plan.encoding==='multipart'){plan.files=refs.map((r,i)=>({file:r.file,mime:r.mime,filename:`reference-${i+1}.${r.file.split('.').pop()}`}));}
  else if(kind==='agnes')plan.body.extra_body.image=markers;
  else if(kind==='grok')plan.body.images=markers;
  else if(kind==='minimax')plan.body.images=markers.map(x=>({image_url:x}));
  else if(kind==='seedream')plan.body.image=markers;
  else if(kind==='gemini')plan.body.contents[0].parts.slice(1).forEach((part,i)=>{part.inlineData.data={...markers[i],as:'base64'};});
  else throw Error('当前格式尚不支持从本机传图。');
  return plan;
}
