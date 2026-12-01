import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import renderer from 'react-test-renderer';
import {loadSource,makeRN} from './support/studioMounted.mjs';

const h=React.createElement,{act}=renderer;
const style=s=>Object.assign({},...[s].flat(Infinity).filter(Boolean));
function setup(t,height=730){
  const {rn}=makeRN();
  rn.useWindowDimensions=()=>({width:height<=350?568:390,height,fontScale:1});
  const [preview,camera]=loadSource(rn,['ui/LensPreview.js','ui/camera.js']);
  let tree;
  t.after(()=>{if(tree)act(()=>tree.unmount());});
  return {...preview,...camera,
    show(props={}){act(()=>{
      const element=h(preview.default,props);
      if(tree)tree.update(element);else tree=renderer.create(element);
    });},
    id(testID){return tree.root.find(n=>typeof n.type==='string'&&n.props.testID===testID);},
    text(){return tree.root.findAllByType('Text').map(n=>n.props.children).join(' ');},
  };
}

test('all wheel options resolve an offline still; eleven framings by five depth bands',t=>{
  const {lensPreviewSelection,focals,apertures,baseLens}=setup(t);
  const assets=new Set();
  for(const focal of focals)for(const aperture of apertures){
    const v=lensPreviewSelection(focal,aperture);
    assert.equal(v.mm,focal);assert.equal(v.fNumber,aperture);
    assert.match(v.source,new RegExp(`^asset:window_${focal}_[a-z]+\\.jpg$`));
    assets.add(v.source);
  }
  assert.equal(assets.size,55);
  assert.deepEqual(apertures.map(a=>lensPreviewSelection(50,a).depth),[0,0,1,1,1,2,2,3,3,4]);
  assert.deepEqual(lensPreviewSelection(null,'no'),lensPreviewSelection(baseLens.focal,baseLens.aperture));
});

test('mounted preview reacts on each axis without a user image or runtime blur',t=>{
  const f=setup(t);assert.equal(f.default,f.LensPreview);
  f.show({focal:14,aperture:1.2});
  const photo=()=>f.id('lens-preview-photo').props,preview=()=>f.id('lens-preview').props;
  assert.equal(photo().source,'asset:window_14_open.jpg');
  assert.equal(photo().fadeDuration,0);assert.equal(photo().blurRadius,undefined);
  assert.equal(photo().resizeMode,'contain');assert.equal(photo().accessible,false);
  assert.match(preview().accessibilityLabel,/14 毫米.*宽广取景.*极浅景深.*共五档/);
  assert.match(f.text(),/五档景深近似.*不代表实际出图/);
  f.show({focal:200,aperture:1.2});
  assert.equal(photo().source,'asset:window_200_open.jpg');
  assert.match(f.text(),/局部特写.*极浅景深/);
  f.show({focal:200,aperture:16});
  assert.equal(photo().source,'asset:window_200_closed.jpg');
  assert.match(f.text(),/局部特写.*大景深/);
});

for(const [height,photoHeight,verticalPadding] of [[500,66,undefined],[320,50,4]]){
  test(`compact ${height}dp keeps the image and status side by side`,t=>{
    const f=setup(t,height);f.show({compact:true});
    const view=f.id('lens-preview'),photo=f.id('lens-preview-photo');
    assert.equal(style(view.props.style).flexDirection,'row');
    assert.equal(style(view.props.style).paddingVertical,verticalPadding);
    assert.equal(style(photo.parent.props.style).height,photoHeight);
    assert.match(f.text(),/50 mm · f\/4.*(?:不代表实际出图|非实际出图)/);
    assert.match(view.props.accessibilityLabel,/中等景深.*第 3 档.*不代表实际出图/);
  });
}
