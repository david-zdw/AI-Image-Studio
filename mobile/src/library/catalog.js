// Adapted from MIT-licensed public catalog adapters, Copyright (c) 2026 David.
// No DOM, Node, network, credentials or filesystem dependencies. See LICENSE.
export const SOURCES = {
  storyboard: ['雾青分镜工具箱', '随附原创示例 · 分镜、全景、修图'],
  comfy: ['雾青风格与情绪示例', '随附原创示例 · 原包按需获取'], navxd: ['NavXD', '按风格、模型与生图方式浏览'],
  upma: ['UPMA 灵感图谱', '按类型、风格与场景检索'], canghe: ['苍何图集', 'GPT Image 2 案例与完整提示词'], motuart: ['墨图 AI', '按主题浏览，点入读取完整提示词'],
  pose: ['姿势', '按姿势分组，可切换拍摄角度'], costume: ['服装', '服装搭配与造型索引'], portrait: ['人像', '人物、发型与肖像参考'],
};
// Snapshot of the anonymous provider's public navigation (2026-12-01).
export const MOTU = [['avatar','头像 · 自拍'],['infographic','信息图 · 图解'],['ui-app','UI · App 设计'],['poster','海报 · 传单'],['social','社交 · 封面'],['comic','漫画 · 分镜'],['anime','动漫 · 角色'],['product','产品 · 电商'],['cinematic','摄影 · 电影'],['3d-game','3D · 游戏'],['ink-style','中式 · 水墨'],['map','地图 · 导视'],['sticker','贴纸 · 图标'],['other','其他']];
export const motuCategoryLabel = id => MOTU.find(([key])=>key===id)?.[1]||'';
export const NAVXD_PUBLIC_FILTERS_URL = 'https://navxd.com/prompt-template-library?cat=image';
export const NAV_ORIGINS = [['','全部'],['own','自制'],['curated','收录']];
export const NAV_STYLES = [['','全部'],['cinematic','电影感'],['portrait','肖像'],['poster','海报'],['photography','摄影'],['fashion','时尚摄影'],['minimal','极简主义'],['guofeng','国风'],['cyberpunk','赛博朋克'],['cg3d','3D 渲染'],['illustration','插画'],['anime','二次元'],['product','产品图'],['handdrawn','手绘'],['retro','复古'],['flat','扁平'],['surreal','超现实']];
export const NAV_MODELS = [['','全部'],['gpt-image-2','GPT Image 2'],['gpt-image-2-5','GPT Image 2.5'],['midjourney','Midjourney'],['nano-banana-pro','Nano Banana Pro'],['seedream-4-5','Seedream 4.5']];
export const NAV_TYPES = [['','全部'],['t2i','文生图'],['i2i','图生图']];
const GALLERY = 'https://ai-pose-gallery.anhao.app';
const GALLERIES = ['pose','costume','portrait'];
const ANGLES = ['正面','斜前','侧面','斜后','背面','俯视','仰视'];
const str = (v, max=300) => (typeof v==='string'||typeof v==='number') ? String(v).trim().slice(0,max) : '';
const tags = a => Array.isArray(a) ? a.slice(0,30).map(v=>str(v,140)).filter(Boolean) : [];
const allowed = (pairs,v,def='') => pairs.some(([k])=>k===v)?v:def;
const die = message => { throw new Error(message); };
export function catalogUrl(src, opts={}) {
  if (src==='navxd') {
    const model=allowed(NAV_MODELS,opts.model), style=allowed(NAV_STYLES,opts.style), type=allowed(NAV_TYPES,opts.type), origin=allowed(NAV_ORIGINS,opts.origin);
    const page=Math.max(1,Math.min(999,Math.floor(Number(opts.page)||1)));
    // The redundant cat=image and fixed query order preserve the existing page cache keys.
    return `https://navxd.com/prompt-template-library${model?'/'+model:''}?cat=image&pg=${page}${style?'&style='+style:''}${type?'&type='+type:''}${origin?'&origin='+origin:''}`;
  }
  if (src==='canghe') return 'https://gpt-image2.canghe.ai/cases.json';
  if (src==='upma') return 'https://www.upma.cn/image-prompts';
  if (src==='motuart') return 'https://motuart.com/prompts/'+allowed(MOTU,opts.partition,'cinematic');
  if (GALLERIES.includes(src)) return `${GALLERY}/data/${src}-zh.json`;
  return die('未知公开目录');
}
export function motuDetailUrl(category,id) {
  if (!MOTU.some(([k])=>k===category) || !/^\d{1,15}$/.test(String(id))) return die('无效的墨图条目');
  return `https://motuart.com/prompts/${category}/${id}`;
}
export function decodeHtml(s) {
  const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ldquo:'“',rdquo:'”',lsquo:'‘',rsquo:'’',hellip:'…',ndash:'–',mdash:'—'};
  return str(s,180000).replace(/<br\s*\/?\s*>/gi,'\n').replace(/<\/?[a-z][^>]*>/gi,'').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(m,n)=>{
    if(n[0]!=='#')return named[n.toLowerCase()]??m;
    const code=n[1].toLowerCase()==='x'?parseInt(n.slice(2),16):Number(n.slice(1));
    return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):'�';
  }).trim();
}
function imagePath(path) {
  const v=str(path,1100).replace(/^\.?\//,'');
  return /^(thumbs|img)\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp)$/i.test(v)&&!v.includes('..')&&!v.includes('//')?v:'';
}
export function publicImage(source,v) {
  const root={navxd:'https://navxd.com',upma:'https://assets.upma.cn/website-assets/image-prompts',canghe:'https://gpt-image2.canghe.ai',motuart:'https://api.motuart.com'}[source];
  let raw=str(v,1400);if(!raw||raw.includes('\\')||/(?:^|\/|%2f)(?:\.|%2e){2}(?:\/|%2f|$)/i.test(raw)||raw.startsWith('//'))return '';
  if(!/^https:\/\//i.test(raw)) { if(/^[a-z][\w+.-]*:/i.test(raw))return ''; raw=root+'/'+raw.replace(/^\.?\//,''); }
  const exact={navxd:/^https:\/\/(?:[a-z\d-]+\.)*navxd\.com\/wp-content\/uploads\//i,upma:/^https:\/\/(?:[a-z\d-]+\.)*upma\.cn\/website-assets\/image-prompts\//i,canghe:/^https:\/\/(?:[a-z\d-]+\.)*canghe\.ai\/images\//i,motuart:/^https:\/\/api\.motuart\.com\/api\/v1\/static\/prompts\//i}[source];
  return exact?.test(raw)?raw:'';
}
function normalize(raw,source) {
  const id=str(raw.id,180); const prompt=str(raw.prompt,40000);
  if(!id||(!prompt&&source!=='motuart'))return null;
  return {id,title:str(raw.title||raw.imageAlt||id),description:str(raw.description||raw.promptPreview||raw.category,600),prompt, category:str(raw.category),styles:tags(raw.styles),scenes:tags(raw.scenes),image:publicImage(source,raw.image),detailId:str(raw.detailId,20),author:str(raw.author?.name||raw.author||raw.creator?.name||raw.creator,120)};
}
function unique(items){const used=new Set();return items.filter(row=>row&&!used.has(row.id)&&used.add(row.id));}
export function parseNavxd(html,opts={}) {
  const rows=[]; const cards=/<article\b[^>]*class=["'][^"']*\bplg-card\b[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi;let m;
  while((m=cards.exec(html))!==null){const b=m[1];const prompt=/\bdata-prompt="([^"]*)"/i.exec(b)?.[1];if(!prompt)continue;
    const href=/\bhref="([^"]*\/prompt\/[\w-]+\/?[^"]*)"/i.exec(b)?.[1]||'';
    const id=/\/prompt\/([\w-]+)/.exec(href)?.[1]||decodeHtml(prompt).slice(0,130);
    const title=decodeHtml(/<(h[1-6]|div)\b[^>]*class="[^"]*\bplg-vtitle\b[^"]*"[^>]*>([\s\S]*?)<\/\1>/i.exec(b)?.[2]);
    rows.push(normalize({id,title:title||'提示词',description:decodeHtml(/class="[^"]*plg-vdesc[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(b)?.[1]),prompt:decodeHtml(prompt),image:/<img\b[^>]*\bsrc="([^"]+)"/i.exec(b)?.[1]},'navxd'));
  }
  const pager=/<(?:div|nav)\b[^>]*(?:id="plgPager"|class="[^"]*\bplg-pager\b[^"]*")[^>]*>([\s\S]*?)<\/(?:div|nav)>/i.exec(html)?.[1]||'';
  const current=Number(/<span\b[^>]*class="[^"]*\bcur\b[^"]*"[^>]*>\s*(\d+)\s*<\/span>/i.exec(pager)?.[1])||1;
  if(pager&&opts.page&&current!==Number(opts.page))return die('NavXD 返回了不同的页码，未使用该响应。');
  let pages=current;
  for(const link of pager.matchAll(/\bhref="([^"]+)"/gi)){
    const page=/[?&]pg=(\d{1,3})(?:&|$)/.exec(decodeHtml(link[1]));
    if(page)pages=Math.max(pages,Number(page[1]));
  }
  const empty=/<div\b[^>]*class="[^"]*\bplg-empty\b[^"]*"[^>]*>/i.test(html);
  return {items:unique(rows),pages,empty};
}
function upmaCases(html){
  const parts=[]; const chunk=/self\.__next_f\.push\(\[1,\s*("(?:[^"\\]|\\.)*")\s*\]\)/g;let m;
  while((m=chunk.exec(html))){try{parts.push(JSON.parse(m[1]));}catch{}}
  const flight=parts.join('');const arrayKey=/"cases"\s*:\s*\[/.exec(flight);if(!arrayKey)return die('UPMA 页面结构已变动，未找到 cases');
  const start=arrayKey.index+arrayKey[0].length-1;let d=0,quoted=false,esc=false,end=-1;
  for(let i=start;i<flight.length;i++){const c=flight[i];if(quoted){if(esc)esc=false;else if(c==='\\')esc=true;else if(c==='"')quoted=false;} else if(c==='"')quoted=true;else if(c==='[')d++;else if(c===']'&&--d===0){end=i+1;break;}}
  if(end<0)return die('UPMA 数据不完整'); const rows=JSON.parse(flight.slice(start,end));const refs=new Set(rows.map(x=>x?.prompt).filter(x=>typeof x==='string'&&/^\$[a-f\d]+$/i.test(x)));const values=new Map();
  // A React Flight text record is length-prefixed in UTF-8 bytes, not UTF-16 units.
  const hdr=/([a-f\d]{1,10}):T([a-f\d]{1,8}),/gi;
  while(refs.size&&(m=hdr.exec(flight))){let left=parseInt(m[2],16),j=hdr.lastIndex;const a=j;
    if(left>flight.length*4)continue;
    while(left>0&&j<flight.length){const code=flight.codePointAt(j);left-=code<128?1:code<2048?2:code<=65535?3:4;j+=code>65535?2:1;}
    if(left===0){if(refs.delete('$'+m[1]))values.set('$'+m[1],flight.slice(a,j));hdr.lastIndex=j;}
  }
  return unique(rows.filter(x=>x&&typeof x==='object').map(x=>normalize({...x,prompt:typeof x.prompt==='string'&&/^\$[a-f\d]+$/i.test(x.prompt)?values.get(x.prompt):x.prompt},'upma')));
}
export function parseMotu(html,partition='cinematic'){
  const rows=[];const cards=/<a\b[^>]*\bhref="\/prompts\/([\w-]+)\/(\d+)\/?"[^>]*>([\s\S]*?)<\/a>/gi;let m;
  while((m=cards.exec(html))){if(m[1]!==partition)continue;const title=decodeHtml(/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(m[3])?.[1]);if(!title)continue;
    rows.push(normalize({id:m[1]+'-'+m[2],category:m[1],description:motuCategoryLabel(m[1]),detailId:m[2],title,image:/<img\b[^>]*\bsrc="([^"]+)"/i.exec(m[3])?.[1]},'motuart'));}
  return unique(rows);
}
export function parseMotuDetail(html,item){
  const prompt=decodeHtml(/<h2[^>]*>\s*完整提示词\s*<\/h2>\s*<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html)?.[1]);
  if(!prompt)return die('墨图详情中未找到完整提示词');
  return {...item,prompt:prompt.slice(0,40000),title:decodeHtml(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1])||item.title};
}
export function sensitive(row){return !!row.sensitive || /性感|内衣|泳装|nsfw/i.test([row.group,row.category,...(row.tags||[])].join(' '));}
export function groupAngles(list){
  const groups=new Map(); for(const item of list){const key=item.code?item.group+'|'+item.code:item.id;let g=groups.get(key);
    if(!g){g={...item,id:key,variants:[]};groups.set(key,g);}
    g.variants.push({id:item.id,angle:item.angle,thumb:item.thumb,full:item.full});if(sensitive(item))g.sensitive=true;
  }
  const order=angle=>{const n=ANGLES.indexOf(angle);return n<0?99:n;};
  return [...groups.values()].map(g=>{g.variants.sort((a,b)=>order(a.angle)-order(b.angle));g.thumb=g.variants[0].thumb;g.full=g.variants[0].full;return g;});
}
function parseGallery(json,src){const raw=Array.isArray(json)?json:json?.items;if(!Array.isArray(raw))return die('图库数据格式已变动');const list=[];
  for(const x of raw){if(!x||!str(x.id))continue;let thumb=imagePath(x['缩略图']),full=imagePath(x['原图'])||imagePath(x['预览图'])||thumb;thumb=thumb||full;if(!full)continue;
    list.push({id:str(x.id),title:str(x['姿势名称']||x['服装名称']||x['标题']||x.id),category:str(x['分类']||x['分区']),group:str(x['体系']||x['发长']),tags:tags(x['标签']),search:str(x['检索'],450),code:str(x['姿势编号']),angle:str(x['角度']),thumb:GALLERY+'/'+thumb,full:GALLERY+'/'+full});}
  return src==='pose'?groupAngles(unique(list)):unique(list);
}
export function parseCatalog(src,text,opts={}) {
  let result={items:[],pages:1};
  if(src==='navxd')result=parseNavxd(text,opts);
  else if(src==='upma')result.items=upmaCases(text);
  else if(src==='canghe'){const v=JSON.parse(text);result.items=unique((Array.isArray(v.cases)?v.cases:[]).filter(Boolean).map(x=>normalize(x,'canghe')));}
  else if(src==='motuart')result.items=parseMotu(text,allowed(MOTU,opts.partition,'cinematic'));
  else if(GALLERIES.includes(src))result.items=parseGallery(JSON.parse(text),src);
  else return die('未知来源');
  if(!result.items.length&&!result.empty)return die('本页没有可用条目，来源格式可能已变动。');return result;
}
export function sectionLabel(section){return ({base:'风格',moodboard:'情绪卡',styles:'风格',layouts:'版式',colors:'配色',themes:'配色'})[section]||section;}
export function comfySection(row){return /moodboard|emotion|情绪/i.test([row.group,row.section].join(' '))?'moodboard':'base';}
export function filterItems(rows,{query='',section='',group='',category='',tag='',style='',scene='',styleSet='',sfw=false,comfy=false,source=''}={}){
  const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return rows.filter(x=>{if(sfw&&sensitive(x)||section&&(comfy?comfySection(x):x.section||x.groupLabel)!==section||group&&group!==x.group||category&&category!==x.category||tag&&!(x.tags||[]).includes(tag)||style&&!(x.styles||[]).includes(style)||scene&&!(x.scenes||[]).includes(scene)||styleSet&&x.styleSet!==styleSet)return false;
    if(!words.length)return true;const hay=[x.title,x.description,x.prompt,x.category,(x.source||source)==='motuart'?motuCategoryLabel(x.category):'',x.section,x.styleSet,x.search,x.group,x.groupLabel,x.code,x.angle,...(x.variants||[]).map(v=>v.angle),...(x.tags||[]),...(x.scenes||[]),...(x.styles||[])].filter(Boolean).join(' ').toLowerCase();return words.every(w=>hay.includes(w));});
}
export function mergeItems(a,b){return unique([...a,...b]);}
export function composePrompt(slots){return Object.values(slots).map(x=>x?.prompt?.trim()).filter(Boolean).join('\n\n');}
