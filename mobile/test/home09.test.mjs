import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const {act}=renderer;
const styleOf=s=>Object.assign({},...[s].flat(Infinity).filter(Boolean));
async function mount(t,width=393,fontScale=1) {
  const {rn}=makeRN({});
  rn.useWindowDimensions=()=>({width,height:826,fontScale});
  const {capabilities,cleanSettings}=loadSource(rn,'ui/model.js');
  const Home=loadSource(rn,'ui/Home.js').default;
  let tree;
  t.after(async()=>{if(tree)await act(()=>tree.unmount());});
  return {
    async draw(provider,patch={},modePatch={},prompt='') {
      const {providers,modes}=cleanSettings({providers:{[provider]:patch},modes:{[provider]:modePatch}});
      const profile=providers[provider],cap=capabilities(provider,profile,modes[provider]);
      const s={refs:[],prompt,stage:'',pending:null,ready:true,booting:false,lens:{label:'默认'},mode:cap.mode,cap,provider,profile,onNewDraft(){}};
      const element=React.createElement(Home,{s,open(){},onMain(){}});
      await act(()=>{if(tree)tree.update(element);else tree=renderer.create(element);});
    },
    get(id){return tree.root.find(n=>typeof n.type==='string'&&n.props.testID===id);},
    text(id){return this.get(id).children.join('');},
    label(id){return this.get(id).props.accessibilityLabel;},
  };
}

test('Home: normal narrow phones keep generate text, circular tools and full-width dock',async t=>{
  const v=await mount(t,355);
  await v.draw('agnes');
  assert.equal(styleOf(v.get('home-prompt').props.style).height,344);
  await v.draw('agnes',{},{} ,'短描述');
  assert.equal(styleOf(v.get('home-prompt').props.style).height,344);
  const row=styleOf(v.get('home-dock-row').props.style),bar=styleOf(v.get('home-options').props.style);
  assert.equal(row.alignSelf,'stretch');assert.equal(bar.flex,1);assert.equal(bar.height,52);
  assert.deepEqual(['home-new-draft','home-add-ref','home-mention','home-lens','home-channel','home-inspiration'].map(id=>{
    const style=styleOf(v.get(id).props.style);return [style.width,style.height,v.label(id)];
  }),[[44,44,'新建草稿'],[44,44,'添加参考图'],[44,44,'提及参考图'],[52,52,'虚拟镜头，默认'],[52,52,'选择通道和模型'],[44,44,'查看灵感']]);
  const run=v.get('home-run'),runStyle=styleOf(run.props.style),toolbar=v.get('home-submit-zone');
  assert.equal(runStyle.minWidth,108);assert.equal(runStyle.minHeight,48);
  assert.equal(run.findByType('Text').children.join(''),'生成图片');
  const [left,right]=toolbar.children;
  assert.equal(styleOf(toolbar.props.style).flexDirection,'row');
  assert.equal(left.props.testID,'home-input-actions');
  assert.equal(right.props.testID,'home-submit-actions');
  assert.equal(styleOf(right.props.style).marginLeft??styleOf(right.props.style).marginStart,'auto');
  assert.equal(right.findAllByType('Pressable').at(-1),run);
});

test('Home: summary reflects resolved tier, pixel ratio and wire format without fabricated defaults',async t=>{
  const v=await mount(t,355);
  await v.draw('openai',{model:'gpt-image-2.6-sunburst',size:'2K',ratio:'16:9',quality:'high'},{outputFormat:'png',complexity:'high'});
  assert.equal(v.text('home-dock-summary'),'16:9 · 2K · PNG');
  assert.match(v.label('home-options'),/质量 高.*复杂度 高/);
  await v.draw('openai',{model:'dall-e-3',size:'1792x1024',ratio:'1:1'});
  assert.equal(v.text('home-dock-summary'),'7:4 · 1792×1024');
  await v.draw('minimax',{size:'2K',ratio:'16:9'});
  assert.equal(v.text('home-dock-summary'),'16:9 · 2K · PNG');
  await v.draw('minimax',{size:'1280x960',ratio:'16:9'});
  assert.equal(v.text('home-dock-summary'),'4:3 · 1280×960 · PNG');
  await v.draw('agnes',{size:'2K',ratio:'16:9'});
  assert.equal(v.text('home-dock-summary'),'16:9 · 2K');
  await v.draw('grok',{model:'grok-2-image-1212',size:'2K',ratio:'16:9'});
  assert.equal(v.text('home-dock-summary'),'出图参数');
  assert.equal(v.label('home-options'),'出图参数，未选择');
});

test('Home narrow large-type summary uses a text-only double line without dropping wire format',async t=>{
  const v=await mount(t,206,2);
  await v.draw('minimax',{size:'2K',ratio:'16:9'});
  const summary=v.get('home-dock-summary');
  assert.equal(v.text('home-dock-summary'),'16:9 · 2K · PNG');
  assert.equal(summary.props.numberOfLines,2);
  assert.equal(summary.props.maxFontSizeMultiplier,1.5);
  assert.equal(styleOf(summary.props.style).lineHeight,14,'two scaled lines fit inside the 44dp face');
  assert.equal(v.get('home-options-face').children.filter(n=>n?.props?.name==='sliders').length,0);
  assert.equal(v.label('home-options'),'出图参数，16:9 · 2K · PNG');
});
