import test from 'node:test';
import assert from 'node:assert/strict';
import {baseLens,lensInfo,applyLensText} from '../src/ui/camera.js';
import {baseMode,buildInput,cleanSettings} from '../src/ui/model.js';
import {fileGenerationPlan} from '../src/core/filePlan.js';
import {appendText,emptyDraft,packDraft,restoreDraft,withText} from '../src/ui/draft.js';

test('a recalled formal prompt exceeding the normal input limit is editable without truncation or further growth',()=>{
  const formal='词'.repeat(12020)+' -prompt', draft={...emptyDraft(),prompt:formal};
  assert.equal(restoreDraft(packDraft(draft)).draft.prompt,formal);
  const shorter=withText(draft,formal.slice(1));
  assert.equal(shorter.prompt,formal.slice(1));
  assert.throws(()=>withText(shorter,formal),/12000/);
  assert.throws(()=>withText(emptyDraft(),formal),/12000/);
});
const lens=lensInfo({...baseLens,enabled:true,focal:35}), next=lensInfo({...lens,focal:85});
const tail=' -prompt -lora 天魔:0.3 MJ:0.6';

test('camera can be applied, replaced and removed without moving or duplicating the literal command tail',()=>{
  const raw='雾中的小船'+tail, composed=applyLensText(raw,baseLens,lens);
  assert.equal(composed,'雾中的小船\n'+lens.line+tail);
  const changed=applyLensText(composed,lens,next);
  assert.equal(changed,'雾中的小船\n'+next.line+tail);
  assert.equal(applyLensText(changed,next,baseLens),raw);
  assert.equal(applyLensText(changed.replace(next.line,'我改过的镜头'),next,baseLens),'雾中的小船\n我改过的镜头'+tail);
});

test('appended library text and reference mentions stay before the commands',()=>{
  const draft={...emptyDraft(),prompt:'画面'+tail};
  assert.equal(appendText(draft,'保留原色').prompt,'画面\n保留原色'+tail);
  assert.equal(appendText({...draft,prompt:'-prompt'},'@参考图1').prompt,'@参考图1 -prompt');
});

test('the actual image request keeps annotations and camera before a single command suffix',()=>{
  const profile=cleanSettings().providers.agnes;
  const refs=[{file:'00000000-0000-4000-8000-000000000001.png',mime:'image/png',bytes:1024,notes:['保留雾气']}];
  const args={profile,mode:baseMode,refs}, prompt=applyLensText('小船'+tail,baseLens,lens);
  const first=buildInput({...args,prompt}),second=buildInput({...args,prompt:first.prompt});
  assert.equal(second.prompt,first.prompt);
  const sent=fileGenerationPlan('agnes',profile,second,refs).body.prompt;
  assert.ok(sent.startsWith('小船\n'+lens.line+'\n参考图1'));
  assert.ok(sent.endsWith('1. 保留雾气'+tail));
  assert.equal(sent.split('-prompt').length,2);
});
