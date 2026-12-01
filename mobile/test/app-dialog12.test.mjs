import assert from 'node:assert/strict';
import test from 'node:test';
import {studio} from './support/studioMounted.mjs';

const first={id:'job-to-forget',remoteId:'order-100',phase:'remote',active:false,canRetrieve:false,meta:{provider:'agnes',model:'fixture-1',prompt:'保留这笔原订单直到明确放弃'}};
const other={id:'job-to-keep',remoteId:'order-200',phase:'download',active:false,canRetrieve:true,meta:{provider:'agnes',model:'fixture-2',prompt:'另一笔原订单'}};
const running={id:'job-in-progress',remoteId:'order-300',phase:'remote',active:true,canRetrieve:false,meta:{provider:'agnes',model:'fixture-3',prompt:'仍在续查'}};
const raw=(u,id)=>u.all(n=>n.props.testID===id,{includeHidden:true});
const ids=u=>u.journal.jobs.map(x=>x.id);

test('任务详情上的放弃确认复用单一遮罩；取消、Back、空白和后台切换都保留原单',async t=>{
  const u=await studio(t,{jobs:[first,other,running],settings:{appearance:'dark',reduceMotion:true}});
  await u.press('tab-results');
  assert.deepEqual(u.all(n=>n.props.testID?.startsWith('results-job-state-')).map(n=>n.props.children),['服务商处理中','仅有单号 · 无法续查','原图待取回']);
  await u.press('results-pending-job-to-forget');
  const orderTexts=u.node('pending-sheet').findAll(n=>n.type==='Text').map(n=>[n.props.children].flat().join(''));
  assert.ok(orderTexts.includes('服务商单号：order-100'));
  const open=async()=>{
    await u.press('pending-forget',{awaitHandler:false});
    assert.equal(u.node('app-dialog-title').props.children,'放弃这笔本机任务？');
    assert.match(u.node('app-dialog-message').props.children,/只移除本机记录.*不撤销服务商订单，也不会退款。.*不能再用这条本机记录取回原图/);
    assert.equal(u.node('app-dialog-confirm').props.accessibilityLabel,'放弃记录');
    assert.equal(u.node('app-dialog-cancel').props.accessibilityLabel,'取消');
    const style=n=>Object.assign({},...[n.props.style].flat(Infinity).filter(Boolean));
    const confirm=u.node('app-dialog-confirm'),cancel=u.node('app-dialog-cancel');
    for(const key of [confirm,cancel]){assert.ok(style(key).minHeight>=48);assert.equal(key.props.accessibilityRole,'button');}
    const dangerFace=style(u.node('app-dialog-confirm-face')),neutralFace=style(u.node('app-dialog-cancel-face'));
    assert.equal(dangerFace.borderRadius,999);assert.equal(neutralFace.borderRadius,999);
    assert.equal(dangerFace.backgroundColor,'#e69089','uses the dark theme destructive role, not a white system dialog');
    assert.notEqual(neutralFace.backgroundColor,dangerFace.backgroundColor);
    assert.notEqual(style(u.node('app-dialog')).backgroundColor,'#ffffff');
    assert.equal(raw(u,'go-sheet-backdrop').length,1);
    assert.equal(raw(u,'pending-sheet')[0].props.pointerEvents,'none');
    assert.equal(u.id('pending-forget').length,0);
    assert.equal(u.all(n=>n.type==='Modal').length,0);
    assert.equal(u.calls.forget,0);
  };
  const assertNotForgotten=()=>{
    assert.equal(u.id('app-dialog').length,0);
    assert.equal(u.id('pending-sheet').length,1);
    assert.deepEqual(ids(u),[first.id,other.id,running.id]);
    assert.deepEqual(u.calls.post,[]);
    assert.deepEqual(u.calls.get,[]);
    assert.equal(u.calls.forget,0);
  };
  await open();await u.press('app-dialog-cancel');assertNotForgotten();
  await open();assert.equal(await u.back(),true);assertNotForgotten();
  await open();await u.press('go-sheet-backdrop');assertNotForgotten();
  await open();const staleConfirm=u.node('app-dialog-confirm').props.onPress;
  await u.appState('background');await u.appState('active');
  await u.act(async()=>staleConfirm());assertNotForgotten();
});

test('确认期间原订单恢复运行时，旧确认不得放弃它',async t=>{
  const u=await studio(t,{jobs:[first,other]});
  await u.press('tab-results');await u.press('results-pending-job-to-forget');
  await u.press('pending-forget',{awaitHandler:false});
  const receipt=u.journal.jobs.find(row=>row.id===first.id);
  receipt.active=true;
  await u.appState('active');
  await u.press('app-dialog-confirm');
  assert.equal(u.calls.forget,0);
  assert.deepEqual(ids(u),[first.id,other.id]);
  assert.deepEqual(u.calls.post,[]);assert.deepEqual(u.calls.get,[]);
  assert.equal(u.id('pending-forget').length,0);
  assert.equal(u.id('pending-sheet').length,1);
});

test('仅显式危险按钮移除所选本机记录；重复触发不重复放弃或提交',async t=>{
  const u=await studio(t,{jobs:[first,other]});
  await u.press('tab-results');await u.press('results-pending-job-to-forget');
  const start=u.node('pending-forget').props.onPress;
  await u.act(async()=>{void start();void start();});
  const commit=u.node('app-dialog-confirm').props.onPress;
  await u.act(async()=>{void commit();void commit();});
  assert.equal(u.calls.forget,1);
  assert.deepEqual(ids(u),[other.id]);
  assert.equal(u.journal.jobs[0].remoteId,other.remoteId);
  assert.deepEqual(u.calls.post,[]);assert.deepEqual(u.calls.get,[]);
  assert.equal(u.id('app-dialog').length,0);
  assert.equal(u.id(`results-pending-${first.id}`).length,0);
  assert.equal(u.id(`results-pending-${other.id}`).length,1);
});
