// Each URL has one public fetch/commit at a time, even across the library and
// both discovery surfaces. Parse again per caller: detail parsers carry row metadata.
const byBridge=new WeakMap();
function share(call,kind,url,work){
  let pending=byBridge.get(call);
  if(!pending){pending=new Map();byBridge.set(call,pending);}
  const key=kind+'\n'+url;
  if(pending.has(key))return pending.get(key);
  const task=Promise.resolve().then(work).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
}
export async function readCachedCatalog(call,url,parse){
  const reply=await share(call,'disk',url,()=>call('readCachedInspirationCatalog',url));
  return reply?.body?{result:parse(reply.body),meta:reply}:null;
}
export async function readValidatedCatalog(call,url,refresh,parse){
  const meta=await share(call,'fetch',url,async()=>{
    const reply=await call('readCatalog',url,refresh);
    if(!reply.pending)return reply;
    try{parse(reply.body);}
    catch(problem){
      const cached=await call('finishCatalog',url,reply.pending,false).catch(()=>null);
      if(cached?.cached)return cached;
      throw problem;
    }
    // A rejected refresh must never replace the last validated offline copy.
    await call('finishCatalog',url,reply.pending,true).catch(()=>{});
    return reply;
  });
  return {result:parse(meta.body),meta};
}
export async function readPublicDetail(call,url,refresh,parse,canFetch=()=>true){
  if(!refresh){
    const cached=await readCachedCatalog(call,url,parse).catch(()=>null);
    if(cached)return cached;
  }
  if(!canFetch())throw new Error('已取消读取详情');
  return readValidatedCatalog(call,url,refresh,parse);
}
