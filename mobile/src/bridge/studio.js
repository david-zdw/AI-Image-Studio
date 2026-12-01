import {NativeModules} from 'react-native';
import {modelListPlan} from '../core/requestPlan.js';
import {fileGenerationPlan} from '../core/filePlan.js';
const s=NativeModules.Studio;
const json=async (name,...args)=>JSON.parse(await s[name](...args));
export const state=()=>json('state');
export const settings=value=>s.saveSettings(JSON.stringify(value));
export const saveConnection=(id,settings,key,confirmedOrigin)=>s.saveConnection(id,JSON.stringify(settings),key,confirmedOrigin);
export const saveDraft=value=>s.saveDraft(JSON.stringify(value));
export const loadDraft=()=>json('loadDraft');
export const keyStatus=(id,base)=>s.keyStatus(id,base);
export const saveKey=(id,base,value)=>s.saveKey(id,base,value);
export const models=(id,cfg)=>json('models',JSON.stringify(modelListPlan(id,cfg)));
export const pick=()=>json('pick');
export const sample=()=>json('sample'); // Explicit opt-in; the sample is never uploaded by default.
export const loadWaiting=()=>json('loadWaiting');
// One foreground tap hands the frozen snapshot to Android once. Do not wait for a
// JS ticket round trip before starting the confirmed work: JS may already be asleep.
export const submitConfirmed=snapshot=>json('submitConfirmed',JSON.stringify({...snapshot,plan:fileGenerationPlan(snapshot.id,snapshot.profile,snapshot.input,snapshot.refs)}));
export const cancelWaiting=ticket=>s.cancelWaiting(ticket);
async function submit(id,cfg,input,references,parentId,ticket){
  const plan=fileGenerationPlan(id,cfg,input,references);const options={};
  for(const k of ['model','size','ratio','quality','complexity','outputFormat','frameCount','frameDurationMs'])if(input[k]!==undefined)options[k]=input[k];
  const meta={provider:id,model:plan.model,prompt:input.prompt.trim(),size:plan.size,ratio:plan.ratio,quality:plan.quality,referenceCount:references.length,parentId:parentId||'',options};
  if(ticket)return json('generateQueued',JSON.stringify(plan),JSON.stringify(meta),ticket);
  return json('generate',JSON.stringify(plan),JSON.stringify(meta));
}
export const generate=(id,cfg,input,references=[],parentId='')=>submit(id,cfg,input,references,parentId,null);
export const generateQueued=(ticket,{id,profile,input,refs,parentId})=>submit(id,profile,input,refs,parentId,ticket);
// Job IDs, not a global receipt: neither of these operations submits a generation.
export const retrieveJob=id=>json('retrieveJob',id);
export const forgetJob=id=>s.forgetJob(id);
export const remove=id=>s.remove(id);
// One local journal transaction for the exact IDs captured by the confirmation.
export const removeWorks=ids=>json('removeWorks',JSON.stringify(ids));
export const annotate=(file,points)=>json('annotate',file,JSON.stringify(points));
export const exportImage=file=>s.exportImage(file);
export const shareImage=file=>s.shareImage(file);
export const copyImage=file=>s.copyImage(file);
export const copyText=text=>s.copyText(text);
