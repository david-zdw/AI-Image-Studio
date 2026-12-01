import {NativeModules} from 'react-native';

export async function callResource(method,...args){
  const api=NativeModules.StudioResources;
  if(typeof api?.[method]!=='function')throw new Error('当前构建没有加载 Android 资源模块；随附原创示例仍可离线使用。');
  const value=await api[method](...args);
  return typeof value==='string'?JSON.parse(value):value;
}
export const describeError=(error)=>String(error?.message||'操作未完成，请稍后重试').replace(/https?:\/\/\S+/gi,'公开来源').slice(0,240);
// Thumbnails are private local JPEGs. Keep only small URI strings, and coalesce virtual-list requests.
const known=new Map(),waiting=new Map();const id=(key,path)=>key+'\n'+path;
export function forgetThumb(key,path){known.delete(id(key,path));}
export function resetThumbs(){known.clear();}
export function cachedCaseThumb(path){
  const key=id('',path),lookup='disk\n'+key;
  const knownUri=known.get(key);if(knownUri)return Promise.resolve(knownUri);
  if(waiting.has(lookup))return waiting.get(lookup);
  const pending=callResource('cachedInspirationThumbnail',path).then(value=>{
    if(typeof value?.uri!=='string'||!value.uri.startsWith('file://'))throw new Error('预览未缓存');
    remember(key,value.uri);return value.uri;
  }).finally(()=>waiting.delete(lookup));
  waiting.set(lookup,pending);return pending;
}
function remember(key,uri){known.set(key,uri);if(known.size>140)known.delete(known.keys().next().value);}
export function thumbFor(key,path){const k=id(key,path);if(known.has(k))return Promise.resolve(known.get(k));if(waiting.has(k))return waiting.get(k);const p=callResource('thumbnail',key,path).then(r=>{if(typeof r?.uri!=='string'||!(r.noStore?r.uri.startsWith('data:image/jpeg;base64,'):r.uri.startsWith('file://')))throw new Error('缩略图不可用');if(!r.noStore)remember(k,r.uri);return r.uri;}).finally(()=>waiting.delete(k));waiting.set(k,p);return p;}
