import test from 'node:test';
import assert from 'node:assert/strict';
import {studio,work,deferred} from './support/studioMounted.mjs';
import {cleanSettings,capabilities,buildInput} from '../src/ui/model.js';

function saved(ticket,text){
  const id='agnes',cfg=cleanSettings({}),profile=cfg.providers[id],mode=capabilities(id,profile,cfg.modes[id]).mode;
  return {ticket,createdAt:1234,snapshot:{id,profile,mode,input:buildInput({prompt:text,profile,mode,refs:[]}),refs:[],parentId:''}};
}

test('legacy unpaid rows can be cancelled individually without submitting any other row on relaunch',async t=>{
  const net=deferred(),cancelled='cancelled-ticket',kept='kept-ticket';
  const u=await studio(t,{key:true,waiting:[saved(cancelled,'撤销的草稿'),saved(kept,'保留的草稿')],generate:()=>net.promise});
  await u.press('tab-results');
  await u.press(`results-cancel-queued-${cancelled}`);
  assert.equal(u.id(`results-queued-${cancelled}`).length,0);
  assert.deepEqual(u.journal.waiting.map(x=>x.ticket),[kept]);
  await u.restart();await u.appState('active');await u.press('tab-results');
  assert.equal(u.calls.post.length,0);assert.equal(u.id(`results-queued-${kept}`).length,1);
  await u.press(`results-resume-${kept}`,{awaitHandler:false});await u.clickAlert('确认提交');
  assert.deepEqual(u.calls.post.map(x=>x.ticket),[kept]);
  await u.act(async()=>net.resolve({status:'ready',item:work}));await u.appState('active');
  assert.ok(u.node(`results-work-${work.id}`));assert.equal(u.calls.post.length,1);
});

test('cold-start receipt only GETs after action; neither that GET nor foreground submits two old waiting rows',async t=>{
  const waiting=[saved('first-unpaid','待恢复第一笔'),saved('second-unpaid','待恢复第二笔')];
  const id='legacy-download';
  const jobs=[{id,phase:'download',meta:{provider:'agnes',model:work.model,prompt:'只取回旧订单'},provider:'agnes',startedAt:1000,canRetrieve:true}];
  const u=await studio(t,{key:true,waiting,jobs,retrieve:async()=>work,generate:async()=>({status:'download'})});
  await u.restart();await u.appState('active');await u.press('tab-results');
  assert.match(String(u.node(`results-job-state-${id}`).props.children),/待取回/);
  assert.equal(u.calls.post.length,0);assert.deepEqual(u.calls.get,[]);
  await u.press(`results-pending-${id}`);await u.press('pending-retrieve');await u.appState('active');
  assert.deepEqual(u.calls.get,[id]);assert.equal(u.calls.post.length,0);assert.equal(u.journal.waiting.length,2);
  await u.press('tab-home');await u.appState('background');await u.appState('active');await u.press('tab-results');
  assert.equal(u.calls.post.length,0);assert.equal(u.journal.waiting.length,2);
});
