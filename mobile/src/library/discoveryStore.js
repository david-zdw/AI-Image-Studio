import {useSyncExternalStore} from 'react';
import {catalogUrl,mergeItems,motuDetailUrl,parseCatalog,parseMotuDetail} from './catalog';
import {builtInCases,cardFor,maxFavoriteChars,maxFavorites,onlineCaseSources,restoreFavorites,snapshot} from './inspirationData';
import {DEFAULT_SOURCES,normalizeSources} from './discovery';
import {callResource,describeError} from './native';
import {readCachedCatalog,readPublicDetail,readValidatedCatalog} from './validatedCatalog';
import {catalogOptions,catalogQueryKey} from './dimensions';

const isOnline=id=>onlineCaseSources.includes(id);
const catalogRows=(id,result,meta)=>result.items.map(row=>({...cardFor(id,row),noStore:meta.noStore===true}));
const keepRows=items=>items.length>2500?items.slice(-2500):items;
const firstPaintPages=8;

// State belongs to the JS app, not a tab. Local view state (filters, batch,
// detail and source draft) lives in each page. Native storage owns durability.
let view={groups:{},online:{},saved:new Map(),ready:false,saving:false,favoriteNotice:'',sources:DEFAULT_SOURCES,sourceReady:false,sourceBusy:false,sourceError:''};
const listeners=new Set(),consumers=new Set();
export function registerDiscoveryConsumer(wantsSource){
  consumers.add(wantsSource);
  return()=>consumers.delete(wantsSource);
}
const wantsSource=id=>[...consumers].some(wants=>wants(id));
const subscribe=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
const getSnapshot=()=>view;
export const useDiscoveryStore=()=>useSyncExternalStore(subscribe,getSnapshot,getSnapshot);
function publish(patch){view={...view,...patch};for(const listener of listeners)listener();}
let loadingSources,loadingFavorites;
export function loadDiscovery(){
  if(!view.groups.storyboard)publish({groups:{...builtInCases(),...view.groups}});
  if(!view.ready&&!loadingFavorites)loadingFavorites=callResource('readInspirationFavorites').then(json=>publish({saved:restoreFavorites(json),ready:true,favoriteNotice:''})).catch(()=>publish({favoriteNotice:'暂时无法读取本机收藏，仍可浏览发现。'})).finally(()=>{loadingFavorites=null;});
  if(!view.sourceReady&&!loadingSources)loadingSources=callResource('readInspirationSources').then(json=>publish({sources:normalizeSources(json)})).catch(()=>publish({sourceError:'未能读取保存的推荐来源，使用离线来源。'})).finally(()=>{loadingSources=null;publish({sourceReady:true});});
}
export async function writeDiscoverySources(sources){
  if(view.sourceBusy)return false;
  publish({sourceBusy:true,sourceError:''});
  try{await callResource('writeInspirationSources',JSON.stringify(sources));publish({sources});return true;}
  finally{publish({sourceBusy:false});}
}

const onlineTasks=new Map();
const update=(key,delta)=>publish({online:{...view.online,[key]:{...view.online[key],...delta}}});
const replace=(id,key,result,meta,page,append)=>{
  const rows=catalogRows(id,result,meta),old=view.groups[key]||[];
  publish({groups:{...view.groups,[key]:keepRows(append?mergeItems(old,rows):rows)},
    online:{...view.online,[key]:{loaded:true,loading:true,page,pages:result.pages,stale:!!meta.stale}}});
};
export function loadDiscoverySource(id,{filters={},refresh=false,next=false}={}){
  if(!isOnline(id))return;
  const key=catalogQueryKey(id,filters);
  if(onlineTasks.has(key))return onlineTasks.get(key);
  const old=view.online[key];
  if(!refresh&&!next&&(old?.loaded||old?.error))return;
  if(next&&(!old?.loaded||old.page>=old.pages))return;
  const request=n=>{const opts=catalogOptions(id,filters,n);return [catalogUrl(id,opts),body=>parseCatalog(id,body,opts)];};
  const cachedPage=async n=>{const [url,parse]=request(n);return readCachedCatalog(callResource,url,parse).catch(()=>null);};
  const task=Promise.resolve().then(async()=>{
    update(key,{loading:true,error:''});
    try{
      const page=next?old.page+1:1,[url,parse]=request(page);
      const local=refresh?null:await cachedPage(page);
      if(local){
        replace(id,key,local.result,{...local.meta,stale:(next&&old.stale)||local.meta.stale},page,next);
        if(!next&&!old?.loaded&&id==='navxd'){
          // Restore only contiguous pages from this exact condition; never prefetch.
          for(let n=2;n<=Math.min(firstPaintPages,local.result.pages)&&wantsSource(key);n++){
            const cached=await cachedPage(n);
            if(!cached||!cached.result.items.length)break;
            replace(id,key,{...cached.result,pages:local.result.pages},{...cached.meta,stale:view.online[key].stale||cached.meta.stale},n,true);
          }
        }
        if(!local.meta.stale||next)return;
      }
      if(!wantsSource(key))return;
      const {result,meta}=await readValidatedCatalog(callResource,url,refresh,parse);
      // A failed revalidation may return the old cached page one: keep its cached tail.
      if(!next&&meta.stale&&view.online[key]?.loaded)update(key,{stale:true});
      else replace(id,key,result,{...meta,stale:(next&&old.stale)||meta.stale},page,next);
    }catch(error){update(key,{error:describeError(error)});}
    finally{onlineTasks.delete(key);update(key,{loading:false});}
  });
  onlineTasks.set(key,task);
  return task;
}

export async function fetchDiscoveryDetail(card,refresh=false,canFetch){
  if(card.prompt)return card;
  const saved=view.saved.get(card.id);
  if(saved?.prompt)return saved;
  if(card.source!=='motuart')throw new Error('此案例暂时没有可用提示词。');
  const {result,meta}=await readPublicDetail(callResource,motuDetailUrl(card.category,card.detailId),refresh,body=>parseMotuDetail(body,{...card,id:card.rawId}),canFetch);
  const data={...cardFor(card.source,result),noStore:card.noStore||meta.noStore===true};
  if(!data.prompt)throw new Error('此案例暂时没有可用提示词。');
  return data;
}
export async function toggleDiscoveryFavorite(card){
  // Serialize the whole read/modify/write across surfaces, including detail
  // hydration. React disables the other targets while this operation is pending.
  if(!view.ready||view.saving)return;
  publish({saving:true,favoriteNotice:''});
  try{
    const next=new Map(view.saved);
    const added=!next.delete(card.id);
    if(added){
      if(card.noStore)throw new Error('该来源不允许离线保存，可以在线查看或填入。');
      const detail=await fetchDiscoveryDetail(card);
      if(detail.noStore)throw new Error('该来源不允许离线保存，可以在线查看或填入。');
      const stored=snapshot(detail);
      if(!stored)throw new Error('读取完整提示词后才能离线收藏。');
      if(next.size>=maxFavorites)throw new Error('收藏已满，请先移除不再使用的案例。');
      next.set(card.id,stored);
    }
    const json=JSON.stringify([...next.values()]);
    if(json.length>maxFavoriteChars)throw new Error('收藏容量已满，请先移除不再使用的案例。');
    if(await callResource('writeInspirationFavorites',json)!==true)throw new Error('收藏未保存，请稍后重试。');
    publish({saved:next});
    return added?'added':'removed';
  }catch(error){publish({favoriteNotice:describeError(error)});}
  finally{publish({saving:false});}
}
