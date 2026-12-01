import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Keyboard,Modal,ScrollView,StatusBar,StyleSheet,Text,View} from 'react-native';
import {AppDialog,useAppDialog} from '../ui/AppDialog';
import {GoSheetHost} from '../ui/GoSheet';
import {Action,Body,Chips,Field,Frost,IconButton,Label,useInk} from '../ui/kit';
import {STORYBOARD_PROMPTS} from './storyboard';
import {SOURCES,catalogUrl,composePrompt,filterItems,groupAngles,mergeItems,motuCategoryLabel,motuDetailUrl,parseCatalog,parseMotuDetail,sectionLabel} from './catalog';
import {applyFilter,catalogOptions,defaults,dimensions,expandTextRows,handrawSlot,isComfy,isGallery,isPack} from './dimensions';
import {Banner,Busy,Heading,OptionList,PUBLIC_PACKS,ResultList,Row,SafeFilter,Search,Shelf} from './LibraryViews';
import {CasePhotos,CasePhotoViewer,casePhotos} from './CaseStudy';
import {callResource,describeError,resetThumbs} from './native';
import {makePromptSelection,templateRatios} from './promptSelection';
import {readCachedCatalog,readPublicDetail,readValidatedCatalog} from './validatedCatalog';
import {NavxdAdvanced} from './NavxdAdvanced';
const initialSlots=()=>({styles:null,layouts:null,colors:null});
const BUILTIN=new Set(['storyboard','comfy']);
const navTitle=src=>SOURCES[src]?.[0]||'本机资源包';
let textEdition=null;function loadTextEdition(){if(!textEdition)textEdition=expandTextRows(require('./comfy-text.json'));return textEdition;}
function listKind(src){return isGallery(src)?'参考图':'提示词';}
function stamp(meta,hasItems){return meta?.stale?(hasItems?'显示符合当前条件的本机缓存':'本机没有当前条件的条目'):meta?.cached?'已读本机缓存':'已读公开目录';}
const navDates={gallery:'加入参考后才保存原图。',prompts:'选中内容可追加至当前画面描述。'};
export default function LibraryPanel({visible,initialTab='prompts',onClose,onPrompt,onReference}){return visible?<Panel initialTab={initialTab} onClose={onClose} onPrompt={onPrompt} onReference={onReference}/>:null;}
function Panel({initialTab,onClose,onPrompt,onReference}){
  const t=useInk(); const [tab,setTab]=useState(initialTab==='references'?'references':'prompts'),[page,setPage]=useState('shelf'),[src,setSrc]=useState(''),[pack,setPack]=useState(null),[packId,setPackId]=useState('');
  const [packs,setPacks]=useState([]),[sfw,setSfw]=useState(true),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const [rows,setRows]=useState([]),[query,setQuery]=useState(''),[filters,setFilters]=useState({}),[limit,setLimit]=useState(36),[dim,setDim]=useState(''),[fquery,setFquery]=useState('');
  const [pageno,setPageno]=useState(1),[pages,setPages]=useState(1),[meta,setMeta]=useState(''),[item,setItem]=useState(null),[variant,setVariant]=useState(0),[slots,setSlots]=useState(initialSlots);
  const [work,setWork]=useState(''),[detailBusy,setDetailBusy]=useState(false),[note,setNote]=useState(''),[ratio,setRatio]=useState(''),[subject,setSubject]=useState('');
  const [photo,setPhoto]=useState(null),dialog=useAppDialog(),modalBack=useRef(null);
  const live=useRef(true),loadId=useRef(0),detailId=useRef(0),workLock=useRef(false),sfwSeq=useRef(0);
  const refreshPacks=useCallback(async()=>{const r=await callResource('listPacks');if(live.current)setPacks(r);return r;},[]);
  useEffect(()=>{live.current=true;const seq=sfwSeq.current;refreshPacks().catch(e=>live.current&&setNotice(describeError(e)));callResource('getSfw').then(v=>{if(live.current&&seq===sfwSeq.current)setSfw(!!v);}).catch(()=>{});return()=>{live.current=false;loadId.current++;detailId.current++;};},[refreshPacks]);
  async function toggle(v){const seq=++sfwSeq.current;setSfw(v);try{await callResource('setSfw',v);}catch(e){if(live.current&&seq===sfwSeq.current){setSfw(!v);setNotice(describeError(e));}}}
  function clearLeaf(){setPhoto(null);detailId.current++;setDetailBusy(false);setNote('');setItem(null);setVariant(0);setRatio('');setSubject('');}
  async function load(id,sieve,n=1,force=false,append=false){const seq=++loadId.current;setError('');setLoading(true);if(!append&&!force){setRows([]);setMeta('');setPages(1);setPageno(1);}setLimit(36);let data,maxPages=1,read='';
    try{if(id==='storyboard'){data=STORYBOARD_PROMPTS;read='随附原创示例 · 无网络请求';}
      else if(id==='comfy'){data=loadTextEdition();read='随附原创文字示例 · 第三方原包按需获取';}
      else if(isPack(id)){data=await callResource('openPack',id);if(isGallery(id))data=groupAngles(data);read='本机资源包 · 无网络请求';}
      else{
        const opts=catalogOptions(id,sieve,n),url=catalogUrl(id,opts),parse=body=>parseCatalog(id,body,opts);
        const cached=force?null:await readCachedCatalog(callResource,url,parse).catch(()=>null);
        if(!live.current||seq!==loadId.current)return;
        if(cached){
          const {result,meta}=cached;
          if(!meta.stale||append){data=result.items;maxPages=result.pages;read=stamp(meta,result.items.length>0);}
          else{
            setRows(result.items);setPages(result.pages);setPageno(n);setMeta(stamp(meta,result.items.length>0));
            const fresh=await readValidatedCatalog(callResource,url,false,parse);
            data=fresh.result.items;maxPages=fresh.result.pages;read=stamp(fresh.meta,fresh.result.items.length>0);
          }
        }else{
          const fresh=await readValidatedCatalog(callResource,url,force,parse);
          data=fresh.result.items;maxPages=fresh.result.pages;read=stamp(fresh.meta,fresh.result.items.length>0);
        }
      }
      if(!live.current||seq!==loadId.current)return;setRows(prev=>append?mergeItems(prev,data):data);setPageno(n);setPages(maxPages);setMeta(read);if(append)setLimit(v=>Math.max(36,v+36));
    }catch(e){if(live.current&&seq===loadId.current)setError(describeError(e));}finally{if(live.current&&seq===loadId.current)setLoading(false);}
  }
  function openSource(id,p=null){Keyboard.dismiss();clearLeaf();setSrc(id);setPack(p);setPackId(p?.id||'');setPage('list');const f=defaults(id);setFilters(f);setQuery('');setDim('');setFquery('');setSlots(initialSlots());void load(id,f);}
  function openPack(id,p){clearLeaf();setPackId(id);setPack(p);setSrc(p?.key||'');setPage('manage');}
  function home(){Keyboard.dismiss();loadId.current++;clearLeaf();setLoading(false);setPage('shelf');setError('');setQuery('');setSrc('');setRows([]);setPack(null);}
  function back(){if(workLock.current)return;if(photo){setPhoto(null);return;}Keyboard.dismiss();if(page==='shelf')onClose?.();else if(page==='detail'){clearLeaf();setPage('list');}else if(page==='filter'){if(dim){setDim('');setFquery('');}else setPage('list');}else if(page==='compose')setPage('list');else if(page==='list'&&pack)openPack(pack.id,pack);else home();}
  function close(){if(workLock.current)return;onClose?.();}
  const filtered=useMemo(()=>filterItems(rows,{...filters,query,source:src,sfw:isGallery(src)&&sfw,comfy:isComfy(src)}),[rows,filters,query,sfw,src]);
  const dims=useMemo(()=>dimensions(src,rows,filters,sfw),[src,rows,filters,sfw]);
  function changeFilter(key,value){const f=applyFilter(src,filters,key,value);setFilters(f);setLimit(36);setDim('');setFquery('');setPage('list');if(src==='navxd'||src==='motuart')void load(src,f);}
  function reset(){const f=defaults(src);setFilters(f);setQuery('');setLimit(36);setDim('');setFquery('');setPage('list');if(src==='navxd'||src==='motuart')void load(src,f);}
  async function showItem(row,retry=false){Keyboard.dismiss();const seq=++detailId.current;setItem(row);setVariant(0);setNote('');setPage('detail');if(src!=='motuart'||row.prompt){setDetailBusy(false);return;}setDetailBusy(true);try{const {result:full,meta:reply}=await readPublicDetail(callResource,motuDetailUrl(row.category,row.detailId),retry,body=>parseMotuDetail(body,row),()=>live.current&&seq===detailId.current);if(live.current&&seq===detailId.current){setItem(full);if(!reply.noStore)setRows(old=>old.map(x=>x.id===full.id?full:x));if(reply.stale)setNote('详情来自上次本机缓存。');}}catch(e){if(live.current&&seq===detailId.current)setNote(describeError(e));}finally{if(live.current&&seq===detailId.current)setDetailBusy(false);}}
  async function guarded(label,fn){if(workLock.current)return;workLock.current=true;setWork(label);setNote('');try{await fn();}catch(e){if(live.current&&e?.code!=='cancelled')setNote(describeError(e));}finally{workLock.current=false;if(live.current)setWork('');}}
  function adoptPrompt(text,includeRatio=false){const selection=makePromptSelection({text,subject,ratio:includeRatio?ratio:undefined,choices:templateRatios(item,src)});if(!selection||!onPrompt)return;void guarded('正在加入草稿…',async()=>{const accepted=await onPrompt(selection.prompt,selection.options);if(accepted!==false&&live.current)onClose?.();else if(live.current)setNote('主草稿未接收这段提示词。');});}
  function adoptImage(path){if(!path||!onReference)return;void guarded('正在读取原图，保存到本机…',async()=>{const m=await callResource('addReference',isPack(src)?src:'',path);if(!m?.file||!m?.uri)throw new Error('原图未成功写入本机');if(!live.current)return;const accepted=await onReference(m);if(accepted!==false&&live.current)onClose?.();else if(live.current)setNote('主草稿未接收这张参考图，请检查数量或模型限制。');});}
  async function acceptPack(result){resetThumbs();await refreshPacks();if(!live.current)return;openPack(result.id,result);setNote(result.skipped?'已安装，忽略 '+result.skipped+' 个缺失内容的条目。':'资源包已保存在此应用内。');}
  function importPack(){void guarded('正在导入所选资源包…',async()=>{const result=await callResource('pickPack',tab==='prompts'?'prompts':'gallery');await acceptPack(result);});}
  async function downloadPack(){const info=PUBLIC_PACKS[packId];if(!info||workLock.current)return;
    if(!await dialog.show({title:pack?'重新下载并替换？':'下载公开资源包？',message:info.note+' 将从 GitHub Releases 下载。不会使用生图通道或密钥。',confirmLabel:pack?'替换本机版本':'下载到本机'} )||!live.current)return;
    await guarded('正在下载并校验资源包，请保持应用在前台…',async()=>acceptPack(await callResource('pullPack',packId)));
  }
  async function removePack(){if(!pack||workLock.current)return;
    if(!await dialog.show({title:'移除本机资源包？',message:'将移除“'+pack.label+'”。已加入草稿的参考图和已复制的提示词不受影响。',confirmLabel:'移除',destructive:true})||!live.current)return;
    await guarded('正在移除资源包…',async()=>{await callResource('removePack',pack.key);resetThumbs();await refreshPacks();if(live.current)home();});
  }
  const fLabels=dims.flatMap(d=>{const a=d.options.find(([k])=>k===filters[d.id]);return d.id!=='partition'&&a&&a[0]?[a[1]]:[];});
  const categoryLabel=src==='motuart'?motuCategoryLabel(item?.category):item?.category;
  const ratios=templateRatios(item,src);const photos=casePhotos(item),current=item?.variants?.[variant]||item,full=current?.full||current?.image||item?.full||item?.image||photos[0]?.full;
  const rootTitle=tab==='references'?'参考图库':'提示词库';const name=pack?.label||navTitle(src);const top=page==='shelf'?rootTitle:page==='list'?name:page==='detail'?'条目详情':page==='filter'?(dim?dims.find(d=>d.id===dim)?.label||'筛选项':'筛选目录'):page==='manage'?'资源包':page==='compose'?'手绘组合':'导入本机资源';
  const eyebrow=page==='shelf'?'本机工作台 · 素材':page==='import'?'系统文件选择器':page==='manage'?'资源管理':page==='compose'?'风格 × 版式 × 配色':BUILTIN.has(src)||isPack(src)?'离线资源':'公开来源 · '+name;
  function navTop(){return <View style={{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:9}}>{page!=='shelf'&&<IconButton name="back" label="返回上一级" onPress={back} disabled={!!work} testID="library-back"/>}<View style={{flex:1}}><Label style={{fontSize:11,fontWeight:'700',letterSpacing:1,color:t.accent}}>{eyebrow}</Label><Text accessibilityRole="header" numberOfLines={2} style={{fontSize:22,fontWeight:'700',color:t.ink}}>{top}</Text></View><IconButton name="close" label="关闭资源库" onPress={close} disabled={!!work} testID="library-close"/></View>;}
  let body,listBody,detailActions;if(page==='shelf')body=<Shelf tab={tab} onTab={v=>{setTab(v);setNote('');}} packs={packs} onSource={openSource} onPack={openPack} onImport={()=>{setNote('');setPage('import');}} sfw={sfw} toggle={toggle} notice={notice} footer={tab==='references'?navDates.gallery:navDates.prompts}/>;
  if(page==='list'||page==='detail')listBody=<><Search value={query} onChange={v=>{setQuery(v);setLimit(36);}} placeholder={isGallery(src)?'搜索名称、角度或标签':src==='motuart'?'搜索当前专题的名称或分类':'搜索名称、标签或提示词'}/><View style={{flexDirection:'row',alignItems:'center',gap:6,flexWrap:'wrap'}}><View style={{flex:1,minWidth:96}}><Text style={{fontSize:12,color:t.muted}} numberOfLines={3}>{fLabels.length?fLabels.join(' / ')+' · ':''}{filtered.length} 条{pages>1?'（已载入 '+pageno+' / '+pages+' 页）':''}</Text></View>{dims.length>0&&<Action text="筛选" icon="settings" kind="plain" compact testID="library-filters" onPress={()=>{Keyboard.dismiss();setDim('');setFquery('');setPage('filter');}}/>}{!BUILTIN.has(src)&&!isPack(src)&&<IconButton name="reset" label="刷新公开目录" testID="resource-refresh" disabled={loading} onPress={()=>void load(src,filters,1,true)}/>}</View>{src==='motuart'&&<Action text={'当前专题：'+motuCategoryLabel(catalogOptions(src,filters).partition)+' · 更换'} kind="plain" compact testID="motu-choose-partition" onPress={()=>{Keyboard.dismiss();setDim('partition');setFquery('');setPage('filter');}}/>}{meta&&<Label>{meta}</Label>}{src==='navxd'&&!!query.trim()&&<Label>关键词仅搜索已载入页；可在列表底部读取下一页。</Label>}{src==='prompts:handraw'&&<Action text={'手绘组合 · '+Object.values(slots).filter(Boolean).length+'/3'} icon="grid" kind="secondary" testID="handraw-composer" onPress={()=>{setNote('');setPage('compose');}}/>}{error&&<><Banner alert>{error}</Banner><Action text="重新读取" onPress={()=>void load(src,filters,1,true)} testID="resource-retry"/></>}{loading&&<Busy text={BUILTIN.has(src)||isPack(src)?'读取本机内容…':'读取公开来源…'}/>}<ResultList source={src} isPack={isPack(src)} items={filtered} limit={limit} onOpen={showItem} empty={loading||error?<View/>:null} footer={filtered.length>limit?<Action text={'展开更多 · 还有 '+(filtered.length-limit)+' 条'} onPress={()=>setLimit(v=>v+36)} testID="resource-more"/>:pageno<pages?<Action text={'读取下一页（'+(pageno+1)+' / '+pages+'）'} disabled={loading} onPress={()=>void load(src,filters,pageno+1,false,true)} testID="resource-next-page"/>:null}/></>;
  if(page==='filter')body=<>{src==='navxd'&&!dim&&<NavxdAdvanced/>}{src==='motuart'&&<Label>共 14 个公开专题。默认读摄影 · 电影，每次只读当前专题。</Label>}{isGallery(src)&&!dim&&<SafeFilter value={sfw} onChange={toggle}/>}<OptionList dims={dims} dim={dim} pickDim={v=>{setDim(v);setFquery('');}} pick={changeFilter} values={filters} query={fquery} setQuery={setFquery} reset={reset}/></>;
  else if(page==='detail'&&item){body=<ScrollView testID="library-detail-content" style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom:24}}><Label>{name}　/　{listKind(src)}</Label><Text accessibilityRole="header" selectable style={{fontSize:22,lineHeight:31,fontWeight:'700',color:t.ink,marginTop:4,marginBottom:9}}>{item.title}</Text><CasePhotos photos={photos} source={isPack(src)?src:''} selected={item.variants?.length>1?variant:undefined} onPreview={p=>{if(!workLock.current)setPhoto(p);}} testID="library-detail-photos"/>{!!item.variants?.length&&item.variants.length>1&&<><Heading>拍摄角度</Heading><Chips items={item.variants.map((v,i)=>[String(i),v.angle||'角度 '+(i+1)])} selected={String(variant)} onPress={v=>setVariant(+v)} idPrefix="resource-angle"/></>}{[src==='motuart'?'':item.description,categoryLabel,...(item.tags||[]).slice(0,9)].filter(Boolean).length>0&&<Label style={{marginVertical:8}}>{[src==='motuart'?'':item.description,categoryLabel,...(item.tags||[]).slice(0,9)].filter(Boolean).join(' · ')}</Label>}{!isGallery(src)&&<><Heading>完整提示词</Heading>{detailBusy?<Busy text="正在读取公开详情…"/>:item.prompt?<Body selectable>{item.prompt}</Body>:<Action text="重试读取完整提示词" testID="resource-detail-retry" onPress={()=>void showItem(item,true)}/>}{!!item.negativePrompt&&<><Heading>负面提示词</Heading><Body selectable>{item.negativePrompt}</Body><Action kind="plain" text="单独追加负面描述" onPress={()=>adoptPrompt('避免：'+item.negativePrompt)} disabled={!!work||!onPrompt}/></>}</>}{item.prompt?.includes('{prompt}')&&<Field label='风格主体（可选，留空用「画面主体」）' placeholder='例如：雨后的旧书店' value={subject} onChangeText={setSubject} maxLength={1000}/>}{ratios.length>0&&<><Heading sub='仅当前模型支持时应用，不切换模型。'>画幅参数（可选）</Heading><Chips items={[["","不改画幅"],...ratios.map(r=>[r,r])]} selected={ratio} onPress={setRatio} idPrefix="library-template-ratio" disabled={!!work}/></>}{note&&<Banner alert>{note}</Banner>}</ScrollView>;detailActions=<View testID="library-detail-actions" style={{gap:5,paddingVertical:7}}>{work&&<Busy text={work}/>}{!!item.prompt&&<Action text="追加到画面描述" icon="plus" kind="primary" disabled={!!work||!onPrompt} onPress={()=>adoptPrompt(item.prompt,true)} testID="library-use-prompt"/>}{src==='prompts:handraw'&&!!handrawSlot(item)&&<Action text={'加入组合：'+sectionLabel(handrawSlot(item))} icon="grid" onPress={()=>{setSlots(v=>({...v,[handrawSlot(item)]:item}));setNote('');setPage('compose');}} disabled={!!work||detailBusy} testID="handraw-add-slot"/>}{!!full&&<Action text={isGallery(src)?'将此图加入参考':'用示例图作参考'} icon="image" kind={isGallery(src)?'primary':'secondary'} disabled={!!work||!onReference} onPress={()=>adoptImage(full)} testID="library-use-reference"/>}</View>;}
  else if(page==='compose')body=<ScrollView contentContainerStyle={{paddingBottom:24}}><Banner>每类可选一项；顺序为风格、版式、配色。组合仅在当前资源库内保留。</Banner>{Object.entries(slots).map(([k,v])=><Row key={k} icon={v?'check':'plus'} title={sectionLabel(k)} sub={v?.title||'尚未选择，点此浏览'} onPress={()=>{setFilters({section:k});setQuery('');setPage('list');}}/>)}<Heading>组合预览</Heading><Body selectable>{composePrompt(slots)||'尚未选择条目。'}</Body>{note&&<Banner alert>{note}</Banner>}<Action text="将组合追加到草稿" kind="primary" icon="plus" disabled={!composePrompt(slots)||!!work||!onPrompt} onPress={()=>adoptPrompt(composePrompt(slots))} testID="use-composition"/><Action text="清空组合" kind="plain" disabled={!composePrompt(slots)||!!work} onPress={()=>setSlots(initialSlots())}/></ScrollView>;
  else if(page==='manage'){const off=tab==='prompts'?PUBLIC_PACKS[packId]:null;body=<ScrollView contentContainerStyle={{paddingBottom:26}}><Heading>{pack?.label||off?.name||'本机资源包'}</Heading><Body>{pack?`${pack.count} 条 · 已安装在本机`:off?.note}</Body><Label style={{marginVertical:6}}>{pack?.author?'作者：'+pack.author:off?.credit||''}</Label>{pack&&<Action text="浏览本机内容" kind="primary" icon="folder" disabled={!!work} onPress={()=>openSource(pack.key,pack)} testID="browse-installed"/>}{!pack&&<Banner>可选资源，不会自动联网或占用存储。</Banner>}{note&&<Banner>{note}</Banner>}{work&&<Busy text={work}/>}<View style={{gap:7,marginTop:10}}>{off&&<Action text={pack?'重新下载公开版本':'下载公开资源包'} icon="download" disabled={!!work} onPress={downloadPack} testID="download-pack"/>}{pack&&<Action kind="danger" text="移除本机资源包" icon="trash" disabled={!!work} onPress={removePack} testID="remove-pack"/>}</View></ScrollView>;}else if(page==='import')body=<ScrollView contentContainerStyle={{paddingBottom:22}}><Heading>{tab==='prompts'?'导入提示词包':'导入图库包'}</Heading><Body>{tab==='prompts'?'纯文字包可用 JSON；含示例图请使用 ZIP。':'使用 ZIP 同时打包清单与 PNG、JPEG 或 WebP 静态图。单独的 JSON 无法授权读取相邻文件。'}</Body><Banner>清单文件名：manifest.json、pack.json 或 index.json。包含 id 和 items；兼容同类型、同编号的包会被整体替换。</Banner><Label>{tab==='prompts'?'条目至少含 id、prompt，可选 title、section、category、ratio（如 16:9）及相对图片路径。':'条目至少含 id、image 或 full（相对包内路径），可选 title、group、angle、tags。'}</Label><Label style={{marginTop:7}}>压缩包不超过 160 MB，每张图片不超过 12 MB。只复制所选文件，不申请整个存储空间的访问权。</Label>{work&&<Busy text={work}/>}{note&&<Banner alert>{note}</Banner>}<View style={{marginTop:12}}><Action text="从系统文件中选择" icon="folder" kind="primary" disabled={!!work} onPress={importPack} testID="pick-resource-pack"/></View></ScrollView>;
  return <Modal testID="library-modal" visible animationType="none" statusBarTranslucent={false} hardwareAccelerated onRequestClose={()=>{if(!modalBack.current?.())back();}}>
    {/* The window, not a sheet or the first page's content size, bounds the library. */}
    <View style={StyleSheet.absoluteFillObject} collapsable={false} testID="library-window">
      <GoSheetHost reducedMotion={t.reduced} fluidMotion={t.fluid} modalBackRef={modalBack}>
        <StatusBar barStyle={t.dark?'light-content':'dark-content'} backgroundColor={t.sheet}/>
        <View style={[layout.center,{backgroundColor:t.bg}]}>
          <View style={[layout.panel,{backgroundColor:t.acrylicSheet}]}>
            <Frost variant="sheet" radius={0} strength={.19}/>
            <View style={layout.fill} importantForAccessibility={photo?'no-hide-descendants':'auto'} accessibilityElementsHidden={!!photo} pointerEvents={photo?'none':'auto'}>
              {navTop()}
              <View style={{height:StyleSheet.hairlineWidth,backgroundColor:t.acrylicEdge,marginBottom:8}}/>
              <View testID="library-viewport" style={layout.fill} collapsable={false}>
                {listBody&&<View testID="library-list-state" style={[StyleSheet.absoluteFillObject,page!=='list'&&{opacity:0}]} pointerEvents={page==='list'?'auto':'none'} accessibilityElementsHidden={page!=='list'} importantForAccessibility={page==='list'?'auto':'no-hide-descendants'}>{listBody}</View>}
                {body}{detailActions}
              </View>
            </View>
            {!!photo&&<CasePhotoViewer photo={photo} title={item?.title} source={isPack(src)?src:''} onClose={()=>setPhoto(null)} testID="library-photo-viewer"/>}
          </View>
        </View>
        <AppDialog dialog={dialog}/>
      </GoSheetHost>
    </View>
  </Modal>;
}

const layout=StyleSheet.create({
  center:{flex:1,alignItems:'center'},panel:{flex:1,width:'100%',maxWidth:640,paddingHorizontal:17},
  fill:{flex:1,minHeight:0},
});
