import assert from 'node:assert/strict';
import test from 'node:test';
import {studio,sample,work,libraryMedia} from './support/studioMounted.mjs';

const a={...work,id:'10000000-0000-4000-8000-000000000001'};
const b={...work,id:'20000000-0000-4000-8000-000000000002',prompt:'另一张被勾选的作品',media:libraryMedia};
const c={...work,id:'30000000-0000-4000-8000-000000000003',prompt:'不在删除范围',media:sample};
const key=item=>'results-work-'+item.id;

test('deleting a frozen selection clears only gallery ancestry, never draft photos, numbered prompt or undo (including after restart)',async t=>{
  const draft={parentId:a.id,focusId:b.id,refs:[{file:a.media.file},{file:b.media.file},{file:sample.file}],
    prompt:'保留 @参考图1 和 @参考图2 的结构，用 @参考图3 的色调',undoPrompt:'先前的 @参考图2'};
  const u=await studio(t,{history:[a,b,c],draft});
  await u.press('tab-results');await u.act(async()=>u.node(key(a)).props.onLongPress());
  await u.press('results-menu-multiselect');await u.press(key(b));
  await u.press('results-selection-delete');assert.match(u.alerts[0].title,/2 张/);
  await u.clickAlert('取消');assert.deepEqual(u.journal.draft,draft);assert.deepEqual(u.journal.history.map(x=>x.id),[a.id,b.id,c.id]);
  await u.press('results-selection-delete');await u.clickAlert('删除');assert.deepEqual(u.journal.history.map(x=>x.id),[c.id]);
  assert.equal(u.journal.draft.parentId,'');assert.equal(u.journal.draft.focusId,'');
  assert.equal(u.journal.draft.prompt,draft.prompt);assert.equal(u.journal.draft.undoPrompt,draft.undoPrompt);
  assert.deepEqual(u.journal.draft.refs,draft.refs);
  await u.restart();assert.equal(u.node('home-prompt').props.value,draft.prompt);
  await u.press('tab-results');assert.equal(u.id(key(a)).length,0);assert.equal(u.id(key(b)).length,0);assert.equal(u.id(key(c)).length,1);
  assert.equal(u.calls.post.length,0);
});
