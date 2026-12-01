import assert from 'node:assert/strict';
import test from 'node:test';
import {studio,sample,inspirationPrompt} from './support/studioMounted.mjs';

function noPageCapture(u){
  for(const id of ['creation-pager','creation-pager-track','creation-page-home','creation-page-channel','creation-page-inspiration']){
    assert.equal(u.all(n=>n.props.testID===id,{includeHidden:true}).length,0);
  }
  for(let p=u.node('home-prompt');p;p=p.parent){
    const q=p.props;
    assert.equal(q.onMoveShouldSetPanResponderCapture,undefined,'no page-level gesture interception above the editor');
    assert.equal(q.onPanResponderMove,undefined,'no horizontal page track');
  }
}

test('home has no lateral page or responder; only the two buttons open their sheets, Back preserves the editor',async t=>{
  const u=await studio(t,{draft:{prompt:'这份草稿留在原处',refs:[{file:sample.file}]}});
  const editor=u.node('home-prompt'),before=structuredClone(u.journal.draft),writes=u.calls.draft.length;
  noPageCapture(u);await u.press('home-channel');assert.equal(u.id('home-channel-list').length,1);
  assert.equal(u.id('home-inspiration-sheet').length,0);await u.back();assert.equal(u.node('home-prompt'),editor);
  await u.press('home-inspiration');assert.equal(u.id('fixture-inspiration-page').length,1);
  await u.press('fixture-inspiration-library');assert.equal(u.id('fixture-library-prompts').length,1);
  await u.press('fixture-library-close');assert.equal(u.id('fixture-inspiration-page').length,1);
  await u.back();noPageCapture(u);assert.equal(u.node('home-prompt'),editor);
  assert.deepEqual(u.journal.draft,before);assert.equal(u.calls.draft.length,writes);assert.equal(u.calls.post.length,0);
  await u.press('home-inspiration');await u.press('fixture-inspiration-case');await u.press('fixture-inspiration-adopt');
  assert.equal(u.node('home-prompt'),editor);assert.equal(editor.props.value,inspirationPrompt);
  assert.deepEqual(u.journal.draft.refs,before.refs);assert.equal(u.calls.post.length,0);
});

test('channel settings keep their complete accessible label and dedicate the remaining width to one line',async t=>{
  const u=await studio(t,{viewport:{width:330,height:720,fontScale:1.4,scale:2}});
  await u.press('tab-settings');const row=u.node('settings-profile-section'),meta=u.node('settings-profile-section-meta');
  assert.equal(row.props.accessibilityLabel,'通道连接，服务地址、Key 与模型');
  assert.equal(meta.props.children,'服务地址、Key 与模型');assert.equal(meta.props.numberOfLines,1);
  assert.equal(Object.assign({},...meta.props.style).flex,1);assert.equal(Object.assign({},...meta.props.style).maxWidth,undefined);
  assert.equal(row.props.accessibilityState.expanded,false);await u.press('settings-profile-section');
  assert.equal(u.node('settings-profile-section').props.accessibilityState.expanded,true);assert.ok(u.node('settings-base-url'));
});
