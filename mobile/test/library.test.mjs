import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalogUrl, filterItems, mergeItems, motuDetailUrl, parseCatalog, parseMotuDetail} from '../src/library/catalog.js';
import {applyFilter, catalogOptions, catalogQueryKey, defaults, dimensions, expandTextRows, providerDimensions} from '../src/library/dimensions.js';
import {makePromptSelection, templateRatios} from '../src/library/promptSelection.js';
import {STORYBOARD_PROMPTS} from '../src/library/storyboard.js';
import {readValidatedCatalog} from '../src/library/validatedCatalog.js';

const navPage = `<article class="plg-card"><a href="/prompt/ink"><img src="/wp-content/uploads/ink.webp"><h3 class="plg-vtitle">墨 &amp; 雨</h3><p class="plg-vdesc">国风摄影</p><button data-prompt="第一行&lt;br&gt;第二行&#x1F327;">详情</button></a></article><a href="?cat=image&amp;pg=999">无关链接</a><div class="plg-pager" id="plgPager"><span class="cur">1</span><a href="?cat=image&#038;pg=3&#038;style=cinematic">3</a></div>`;
const canghe = title => JSON.stringify({cases:[{id:'fixture', title, prompt:'雨天摄影', image:'/images/covers/example.webp'}]});
const parseCanghe = body => parseCatalog('canghe',body);
const cangheUrl = catalogUrl('canghe');

test('NavXD keeps its allowlisted server filters, decodes HTML, paginates and dedupes', () => {
  assert.equal(catalogUrl('navxd',{model:'gpt-image-2',style:'guofeng',type:'t2i',page:3}), 'https://navxd.com/prompt-template-library/gpt-image-2?cat=image&pg=3&style=guofeng&type=t2i');
  assert.equal(catalogUrl('navxd',{style:'x&injected=1',page:-1}),catalogUrl('navxd'));
  const {items,pages} = parseCatalog('navxd',navPage+navPage);
  assert.equal(items.length,1);
  assert.equal(pages,3);
  assert.equal(items[0].title,'墨 & 雨');
  assert.equal(items[0].prompt,'第一行<br>第二行🌧');
  assert.equal(items[0].image,'https://navxd.com/wp-content/uploads/ink.webp');
  assert.deepEqual(mergeItems(items,items),items);
});

test('NavXD response must be the requested page, explicit zero is not a parser failure', () => {
  assert.throws(()=>parseCatalog('navxd',navPage,{page:2}),/不同的页码/);
  assert.equal(parseCatalog('navxd',navPage.replace('>1</span>','>2</span>'),{page:2}).pages,3);
  assert.deepEqual(parseCatalog('navxd','<div class="plg-empty">没有符合条件的条目</div>'),{items:[],pages:1,empty:true});
  assert.throws(()=>parseCatalog('navxd','<html>maintenance</html>'),/没有可用条目/);
});

test('Provider facets and page/cache keys are isolated by source and condition', () => {
  assert.deepEqual(providerDimensions('navxd').map(d=>d.id),['serverStyle','serverModel','serverType','serverOrigin']);
  assert.deepEqual(providerDimensions('motuart').map(d=>d.id),['partition']);
  assert.equal(providerDimensions('motuart')[0].options.length,14);
  assert.equal(providerDimensions('upma').length,0);
  const sieve={serverStyle:'cinematic',serverModel:'gpt-image-2',serverType:'t2i',serverOrigin:'curated'};
  const url=catalogQueryKey('navxd',sieve);
  assert.equal(url,'https://navxd.com/prompt-template-library/gpt-image-2?cat=image&pg=1&style=cinematic&type=t2i&origin=curated');
  assert.equal(catalogUrl('navxd',catalogOptions('navxd',sieve,2)),url.replace('pg=1','pg=2'));
  assert.notEqual(catalogQueryKey('navxd',{...sieve,serverOrigin:'own'}),url);
  assert.equal(catalogQueryKey('navxd',{...sieve,partition:'anime'}),url);
  assert.equal(catalogQueryKey('motuart',{...sieve,partition:'anime'}),'https://motuart.com/prompts/anime');
  assert.notEqual(catalogQueryKey('motuart',{partition:'anime'}),catalogQueryKey('motuart',{}));
  assert.throws(()=>parseCatalog('motuart','<a href="/prompts/cinematic/1"><h2>摄影</h2></a>',{partition:'anime'}),/没有可用条目/);
});

test('UPMA Flight resolves multibyte prompt references without executing page scripts', () => {
  const prompt = '荷花🪷\n雨后 [微光]';
  const wire = '2:'+JSON.stringify({cases:[{id:'upma', title:'荷花', prompt:'$aa', category:'摄影', styles:['水墨'], scenes:['雨天'], image:'flower.webp'}]})+'\naa:T'+Buffer.byteLength(prompt).toString(16)+','+prompt;
  const html = [wire.slice(0,24),wire.slice(24)].map(s=>'<script>self.__next_f.push([1,'+JSON.stringify(s)+'])</script>').join('');
  const {items} = parseCatalog('upma',html);
  assert.equal(items[0].prompt,prompt);
  assert.equal(items[0].image,'https://assets.upma.cn/website-assets/image-prompts/flower.webp');
  assert.equal(filterItems(items,{query:'荷花 微光',category:'摄影',style:'水墨',scene:'雨天'}).length,1);
  assert.equal(filterItems(items,{style:'赛博'}).length,0);
  assert.throws(()=>parseCatalog('upma','<html>网络不可达</html>'),/cases/);
});

test('Canghe image origin and Motu list/detail are independently parsed', () => {
  const {items} = parseCanghe(canghe('苍何示例'));
  assert.match(items[0].image,/^https:\/\/gpt-image2\.canghe\.ai\/images\//);
  const external = JSON.stringify({cases:[{id:'b',prompt:'内容',image:'https://elsewhere.test/images/hello.png'}]});
  assert.equal(parseCanghe(external).items[0].image,'');
  const [item] = parseCatalog('motuart','<a href="/prompts/cinematic/123"><h2>人物摄影</h2><img src="https://api.motuart.com/api/v1/static/prompts/a.webp"></a>').items;
  assert.equal(item.prompt,'');
  assert.equal(motuDetailUrl(item.category,item.detailId),'https://motuart.com/prompts/cinematic/123');
  assert.equal(parseMotuDetail('<h1>公开详情</h1><h2>完整提示词</h2><pre>主体 &amp; 光线</pre>',item).prompt,'主体 & 光线');
  assert.throws(()=>parseMotuDetail('<h1>误页</h1>',item),/完整提示词/);
});

test('Gallery groups angles, supports angle search, and filters sensitive labels', () => {
  const row=(id, angle, tag='站姿')=>({id,'姿势名称':'双手举起','姿势编号':'A1','角度':angle,'体系':'基础','标签':[tag],'缩略图':`thumbs/${id}.webp`,'原图':`img/${id}.png`});
  const invalid = {...row('bad','正面'),'原图':'https://other.test/a.png','缩略图':'../unsafe.png'};
  const {items} = parseCatalog('pose',JSON.stringify([row('back','背面','泳装'),row('front','正面'),invalid]));
  assert.equal(items.length,1);
  assert.deepEqual(items[0].variants.map(v=>v.angle),['正面','背面']);
  assert.equal(items[0].full,'https://ai-pose-gallery.anhao.app/img/front.png');
  assert.equal(filterItems(items,{query:'背面 双手',sfw:false}).length,1);
  assert.equal(filterItems(items,{query:'背面',sfw:true}).length,0);
  for(const source of ['costume','portrait'])assert.equal(parseCatalog(source,JSON.stringify([row('one','正面')])).items.length,1);
});

test('Built-in offline text inventory and explicit Studio parameters', () => {
  assert.equal(STORYBOARD_PROMPTS.length,15);
  assert.equal(new Set(STORYBOARD_PROMPTS.map(r=>r.id)).size,15);
  for (const [section,count] of [['分镜',6],['全景',4],['工具',5]]) {
    const matches=filterItems(STORYBOARD_PROMPTS,{section});
    assert.equal(matches.length,count);
    assert.ok(matches.every(r=>r.section===section&&r.prompt&&r.description));
  }
  const pano = STORYBOARD_PROMPTS.find(r=>r.id==='panorama.cylindrical');
  assert.deepEqual(templateRatios(pano,'storyboard'),['4:1','2:1']);
  assert.deepEqual(makePromptSelection({text:' {prompt} / {prompt} ',subject:' $& ',ratio:'2:1',choices:templateRatios(pano,'storyboard')}),{prompt:'$& / $&',options:{ratio:'2:1'}});
  assert.deepEqual(makePromptSelection({text:'{prompt}',ratio:'19:1',choices:['2:1']}),{prompt:'画面主体',options:undefined});
  assert.equal(makePromptSelection({text:' '}),null);
  assert.deepEqual(templateRatios({ratio:'4:5'},'prompts:local'),['4:5']);
  assert.deepEqual(templateRatios({ratio:'bad'},'prompts:local'),[]);
  const rows = expandTextRows(JSON.parse(readFileSync(new URL('../src/library/comfy-text.json',import.meta.url))));
  assert.equal(rows.length,30);
  assert.equal(new Set(rows.map(r=>r.id)).size,30);
  assert.equal(filterItems(rows,{...defaults('comfy'),comfy:true}).length,16);
  assert.equal(filterItems(rows,{...applyFilter('comfy',{category:'previous'},'section','moodboard'),comfy:true}).length,14);
  assert.equal(dimensions('comfy',rows,defaults('comfy'),false).some(d=>d.id==='styleSet'),true);
  assert.equal(expandTextRows([['fixture','测试','','提示词','不要水印','base','','',[]]])[0].negativePrompt,'不要水印');
  assert.ok(rows.every(r=>r.prompt&&!r.image&&!r.full));
});

test('Malformed refresh requests discard and reuse the previously validated catalog', async () => {
  const calls=[];
  const call=async (...args)=>{calls.push(args);return args[0]==='readCatalog'?{body:'<html>upstream maintenance</html>',pending:'test'}:{body:canghe('旧目录'),cached:true,stale:true};};
  const {result,meta}=await readValidatedCatalog(call,cangheUrl,true,parseCanghe);
  assert.equal(result.items[0].title,'旧目录');
  assert.equal(meta.stale,true);
  assert.deepEqual(calls,[['readCatalog',cangheUrl,true],['finishCatalog',cangheUrl,'test',false]]);
});

test('Only successfully parsed candidates are committed and disk failure does not hide loaded content', async () => {
  const decisions=[];
  const call=async (name,_url,id,valid)=>{if(name==='readCatalog')return{body:canghe('新目录'),pending:'n'};decisions.push([id,valid]);throw new Error('disk unavailable');};
  const result=await readValidatedCatalog(call,cangheUrl,true,parseCanghe);
  assert.equal(result.result.items[0].title,'新目录');
  assert.deepEqual(decisions,[['n',true]]);
  await assert.rejects(readValidatedCatalog(async(name)=>name==='readCatalog'?{body:'{}',pending:'bad'}:{},cangheUrl,true,parseCanghe),/没有可用条目/);
  const stale=await readValidatedCatalog(async(name)=>{assert.equal(name,'readCatalog');return{body:canghe('本机缓存'),cached:true,stale:true};},cangheUrl,false,parseCanghe);
  assert.equal(stale.meta.stale,true);
});
