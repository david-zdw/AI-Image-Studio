import assert from 'node:assert/strict';
import test from 'node:test';
import {getProvider,resolveProviderConfig,validateProviderPatch,gptImageGifRatios} from '../src/core/providers.js';
import {generationPlan} from '../src/core/requestPlan.js';
import {capabilities,buildInput} from '../src/ui/model.js';

const common=['1:1','3:4','4:3','16:9','9:16','2:3','3:2','21:9'];
const baseUrl='https://relay.invalid';
const gpt=['1024x1024','1536x1024','1024x1536','auto'];
const d3=['1024x1024','1792x1024','1024x1792'];
const gb=[...common,'4:5','5:4'], gf=[...gb,'1:4','4:1','1:8','8:1'];
const legacyGrok=[...common,'5:2'];
const grok=[...legacyGrok,'2:1','1:2','19.5:9','9:19.5','20:9','9:20','auto'];
const rows=[
  ['agnes','agnes-image-2.5-flash',null,common,['1K','2K','3K','4K'],'agnes'],
  ['agnes','agnes-image-2.1-flash',null,common,['1K','2K','3K','4K'],'agnes'],
  ['agnes','agnes-image-2.0-flash',null,common,['1K','2K','4K'],'pixel'],
  ...['gpt-image-2','gpt-image-2.5-flare','gpt-image-2.5-sunburst','gpt-image-2.6-flare','gpt-image-2.6-sunburst'].map(m=>['openai',m,null,common,['1K','2K','3K','4K','auto'],'pixel']),
  ...['gpt-image-1','gpt-image-1.5','gpt-image-1-mini','chatgpt-image-latest'].map(m=>['openai',m,null,[],gpt,'fixed']),
  ['openai','dall-e-3',null,[],d3,'fixed'],
  ['grok','grok-imagine-image-2.0',null,grok,['1K','2K'],'grok'],
  ['grok','grok-imagine-image-quality',null,grok,['1K','2K'],'grok'],
  ['grok','grok-imagine-image',null,legacyGrok,['1K','2K'],'grok'],
  ['grok','grok-2-image',null,[],[],'none'],
  ...['MiniMax-H3-Image','MiniMax-H3-Image-Highspeed'].map(m=>['minimax',m,null,[...common,'9:21','3:1','1:3','auto'],['1K','2K','4K'],'h3']),
  ...['doubao-seedream-5-5-261028','doubao-seedream-5-0-pro-260628','doubao-seedream-5-0-flash-example'].map(m=>['seedream',m,null,common,['1K','1.5K','2K'],'pixel']),
  ['seedream','doubao-seedream-4-0-250828',null,common,['1K','2K','4K'],'pixel'],
  ['seedream','doubao-seedream-3-0-t2i-250415',null,common,['1K','2K'],'pixel'],
  ['nanobanana','gemini-2.5-flash-image','gemini',gb,['1K'],'gemini25'],
  ['nanobanana','gemini-3-pro-image','gemini',gb,['1K','2K','4K'],'gemini'],
  ['nanobanana','gemini-3-pro-image-preview','gemini',gb,['1K','2K','4K'],'gemini'],
  ['nanobanana','gemini-3.1-flash-image','gemini',gf,['512','1K','2K','4K'],'gemini'],
  ['nanobanana','gemini-3.1-flash-lite-image','gemini',gf,['512','1K'],'gemini'],
  ['nanobanana','gemini-3.1-flash-image','openai',common,['1K','2K','3K','4K'],'pixel'],
  ['openai-compatible','dall-e-3','openai',[],d3,'fixed'],
  ['openai-compatible','gpt-image-1','openai',[],gpt,'fixed'],
  ['openai-compatible','unknown-image','openai',common,['1K','2K','3K','4K','auto'],'pixel'],
  ['openai-compatible','MiniMax-H3-Image','minimax',common,['1K','2K','4K'],'h3'],
];
const ordered=xs=>[...xs].sort();
test('seven channels: every UI ratio and size survives normalized draft and emits the right POST field',()=>{
  let checked=0;
  for(const [id,model,schema,ratios,sizes,kind] of rows){
    const preset=getProvider(id), initial=resolveProviderConfig(preset,{model,baseUrl,...(schema&&{schema})});
    const cap=capabilities(id,initial);
    assert.deepEqual(ordered(cap.ratios),ordered(ratios),model);
    assert.deepEqual(ordered(cap.sizes),ordered(sizes),model);
    assert.equal(cap.pixelSize,kind==='fixed',model);
    const seen=new Set();
    for(const ratio of ratios.length?ratios:[null])for(const size of sizes.length?sizes:[null]){
      const draft=validateProviderPatch(preset,initial,{...(ratio&&{ratio}),...(size&&{size})});
      const cfg=resolveProviderConfig(preset,JSON.parse(JSON.stringify(draft)));
      assert.equal(cfg.ratio,ratio??'',model);assert.equal(cfg.size,size??'',model);
      const plan=generationPlan(id,cfg,buildInput({prompt:'离线契约',profile:cfg,mode:cap.mode,refs:[]}));
      const b=plan.body; assert.equal(plan.method,'POST'); checked++;
      if(kind==='agnes'){assert.equal(b.ratio,ratio);assert.equal(b.size,size);}
      if(kind==='grok'){assert.equal(b.aspect_ratio,ratio);assert.equal(b.resolution,size.toLowerCase());assert.ok(!('size' in b));}
      if(kind==='h3'){assert.equal(b.aspect_ratio,ratio);assert.equal(b.area,size);assert.equal(b.size,'auto');}
      if(kind==='gemini'||kind==='gemini25'){
        assert.deepEqual(b.generationConfig.imageConfig,{aspectRatio:ratio,...(kind==='gemini'&&{imageSize:size})});
        assert.ok(plan.url.endsWith(`/v1beta/models/${model}:generateContent`));
      }
      if(kind==='fixed'||kind==='pixel'){
        assert.ok(!('ratio' in b)&&!('aspect_ratio' in b));
        if(kind==='fixed'||size==='auto') assert.equal(b.size,size);
        else {
          assert.match(b.size,/^[1-9]\d+x[1-9]\d+$/);
          const [w,h]=b.size.split('x').map(Number),[a,c]=ratio.split(':').map(Number);
          assert.ok(Math.abs(w/h/(a/c)-1)<0.025,`${model}: ${ratio}/${size} → ${b.size}`);
          assert.ok(!seen.has(b.size),`${model}: duplicated ${b.size}`);seen.add(b.size);
          if(model.includes('seedream-3-0')) assert.ok(w<=2048&&h<=2048&&w*h>=512**2);
        }
      }
      if(kind==='none') assert.ok(!('size' in b)&&!('resolution' in b)&&!('aspect_ratio' in b));
    }
  }
  assert.ok(checked>500,`checked ${checked} combinations`);
});

test('custom H3 ratios and documented Seedream/H3 pixels are exclusive, validated and preserved',()=>{
  for(const [id,model,good,bad] of [
    ['minimax','MiniMax-H3-Image','2500x1250',['400x400','9000x3000','3200x1000']],
    ['seedream','doubao-seedream-5-5-261028','3840x2160',['1000x500','3840x2170','18000x500']],
    ['seedream','doubao-seedream-5-0-pro-260628','2000x2000',['3840x2160','1000x500']],
    ['seedream','doubao-seedream-4-0-250828','4096x4096',['4096x4097','800x600']],
  ]){
    const p=getProvider(id),cfg=resolveProviderConfig(p,{model});
    const draft=validateProviderPatch(p,cfg,{size:good});
    const out=generationPlan(id,draft,{prompt:'本地校验'});
    assert.equal(out.body.size,good);assert.equal(out.ratio,'');
    assert.ok(!('area' in out.body)&&!('aspect_ratio' in out.body));
    for(const size of bad){assert.throws(()=>validateProviderPatch(p,cfg,{size}),/尺寸/);assert.throws(()=>generationPlan(id,cfg,{prompt:'本地校验',size}),/尺寸/);}
  }
  const p=getProvider('minimax'),cfg=resolveProviderConfig(p,{});
  assert.equal(generationPlan('minimax',validateProviderPatch(p,cfg,{ratio:'300:121'}),{prompt:'测试'}).body.aspect_ratio,'300:121');
  for(const ratio of ['301:121','3:0','1:8','1.5:2']) assert.throws(()=>validateProviderPatch(p,cfg,{ratio}),/比例/);
  assert.equal(resolveProviderConfig(getProvider('agnes'),{model:'agnes-image-2.0-flash',size:'3K'}).size,'2K');
  assert.equal(resolveProviderConfig(getProvider('openai-compatible'),{model:'dall-e-3',size:'2K',ratio:'9:16'}).size,'1024x1792');
});

const p=getProvider('openai');
test('custom still-image pixels survive profile save, restore and the request without opening other providers',()=>{
  for(const model of ['gpt-image-2','gpt-image-2.5-flare','gpt-image-2.6-sunburst']){
    const cfg=validateProviderPatch(p,resolveProviderConfig(p,{model}),{size:'1280x896'});
    const restored=resolveProviderConfig(p,JSON.parse(JSON.stringify(cfg)));
    assert.equal(restored.size,'1280x896');
    assert.equal(generationPlan('openai',restored,{prompt:'雾与玻璃',size:restored.size}).body.size,'1280x896');
    for(const size of ['1281x896','256x256','4096x1024','3072x3072','3840x768'])assert.throws(()=>validateProviderPatch(p,restored,{size}),/尺寸/);
  }
  for(const [id,model] of [['openai-compatible','gpt-image-2.6-sunburst'],['seedream','opaque-ark-id'],['openai','gpt-image-1']]){
    const preset=getProvider(id),cfg=resolveProviderConfig(preset,{model});assert.throws(()=>validateProviderPatch(preset,cfg,{size:'1280x896'}),/尺寸/);
  }
});
test('each displayed GIF aspect maps to real frame pixels, independently of the still-image resolution',()=>{
  const expected={'1:1':'512x512','4:3':'592x448','3:4':'448x592','16:9':'896x512','9:16':'512x896','3:2':'768x512','2:3':'512x768','21:9':'1024x448'};
  assert.deepEqual([...gptImageGifRatios].sort(),Object.keys(expected).sort());
  for(const [ratio,size] of Object.entries(expected)){
    const req=generationPlan('openai',{model:'gpt-image-2.6-flare'},{prompt:'雾与玻璃',outputFormat:'gif',size:'4K',ratio});assert.equal(req.body.size,size);
  }
});

test('legacy Seedream text-only and GPT 2.6 GIF restrictions agree with the request path',()=>{
  const referenceImages=['data:image/png;base64,AAAA'];
  const s=getProvider('seedream');
  const legacy=resolveProviderConfig(s,{model:'doubao-seedream-3-0-t2i-250415'});
  assert.equal(capabilities('seedream',legacy).maxRefs,0);
  assert.equal(capabilities('seedream',resolveProviderConfig(s,{model:'doubao-seedream-4-0-250828'})).maxRefs,14);
  assert.throws(()=>generationPlan('seedream',legacy,{prompt:'雾',referenceImages}),/Seedream 3\.0 只支持文生图/);
  const not26=resolveProviderConfig(p,{model:'gpt-image-2.60-unknown'});
  assert.deepEqual(capabilities('openai',not26).formats,[]);
  const still=generationPlan('openai',not26,{prompt:'雾',outputFormat:'gif'}).body;
  assert.ok(!('output_format' in still)&&!('frame_count' in still));
  assert.throws(()=>generationPlan('openai',{model:'gpt-image-2.6-flare'},{prompt:'雾',outputFormat:'gif',referenceImages}),/GIF 动图只支持文生图/);
});
