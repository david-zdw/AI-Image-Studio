export const DEFAULT_SOURCES=['storyboard','comfy'];
export const RECOMMENDATION_SOURCES=[...DEFAULT_SOURCES,'upma','navxd','canghe','motuart'];
export function normalizeSources(value){
  const list=Array.isArray(value)?RECOMMENDATION_SOURCES.filter(x=>value.includes(x)):[];
  return list.length?list:[...DEFAULT_SOURCES];
}
export const freshSeed=()=>Math.floor(Math.random()*4294967296);
function generator(seed){return()=>{seed=(seed+0x6D2B79F5)|0;let n=Math.imul(seed^(seed>>>15),1|seed);n^=n+Math.imul(n^(n>>>7),61|n);return ((n^(n>>>14))>>>0)/4294967296;};}
function shuffle(list,random){for(let i=list.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[list[i],list[j]]=[list[j],list[i]];}return list;}
// Draw in source rounds. Exhaust fresh rows first, then recycle oldest batches only as needed.
export function drawDiscovery(rows,seed,recent=[],limit=18){
  const random=generator(seed),rank=new Map(),pools=new Map(),seen=new Set(),result=[];
  recent.forEach((ids,i)=>ids.forEach(id=>rank.set(id,i+1)));
  for(const row of rows){if(seen.has(row.id))continue;seen.add(row.id);const age=rank.get(row.id)||0;if(!pools.has(age))pools.set(age,new Map());const pool=pools.get(age);if(!pool.has(row.source))pool.set(row.source,[]);pool.get(row.source).push(row);}
  for(let age=0;age<=recent.length&&result.length<limit;age++){
    const buckets=[...(pools.get(age)?.values()||[])].map(list=>shuffle(list,random));
    while(buckets.length&&result.length<limit){shuffle(buckets,random);for(let i=buckets.length-1;i>=0&&result.length<limit;i--){result.push(buckets[i].pop());if(!buckets[i].length)buckets.splice(i,1);}}
  }
  return result;
}
