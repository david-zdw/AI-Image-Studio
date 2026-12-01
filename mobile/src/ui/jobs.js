import {summarizeError} from './model.js';

// Native owns the requests. JavaScript observes receipts and only submits from
// a one-use confirmation. Polls, mounts and tab changes cannot issue a POST.
export function liveJob(row) {
  if (!row) return false;
  if (typeof row.active === 'boolean') return row.active;
  return !row.canRetrieve && !row.error && ['queued','generating','remote','downloading','local'].includes(row.phase);
}
export function canClaim(row) {
  return !!row && !liveJob(row) && row.canRetrieve === true && ['remote','download','downloading','local'].includes(row.phase);
}
export function journalJobs(state) {
  // On upgrade native assigns stable IDs before publishing its first snapshot.
  const source=Array.isArray(state.jobs)?state.jobs:state.pending?[state.pending]:[];
  const seen=new Set((state.history||[]).map(x=>x.id));
  return source.filter(r=>{if(!r?.id||seen.has(r.id))return false;seen.add(r.id);return true;});
}
export function describeJob(row) {
  const active=liveJob(row),can=canClaim(row);
  const message=summarizeError({message:row.error},'');
  if(active){
    switch(row.phase){
      case 'queued': return {label:'已接单 · 等待执行',icon:'spark',detail:'本机已记录。执行名额空出时提交这笔已确认的任务。'};
      case 'remote': return {label:'服务商处理中',icon:'spark',detail:'已取得任务回执，只查询这笔任务，不会再下单。'};
      case 'downloading':case 'download': return {label:'正在取回原图',icon:'download',detail:'正在读取已有原图并保存到相册页，不会再次生成。'};
      case 'local': return {label:'正在保存作品',icon:'image',detail:'原图已到本机，正在写入作品记录。'};
      default: return {label:'正在生成',icon:'spark',detail:'正在等待本次请求的响应，可返回首页继续提交其他作品。'};
    }
  }
  if(can){
    const remote=row.phase==='remote',local=row.phase==='local';
    const detail=remote?'已有任务单号及查询地址，只续查这笔任务，不会再次生成。':local?'原图已保存在本机，可以重新加入作品相册。':'已有原图地址，只取回原图，不会再次生成。';
    return {label:remote?'有单号 · 可续查':local?'原图已在本机':'原图待取回',icon:'download',primary:remote?'续查':local?'入册':'取回',detail:[detail,message].filter(Boolean).join('\n')};
  }
  if(row.phase==='remote')return {label:'仅有单号 · 无法续查',icon:'info',tone:'warn',primary:'查看',detail:'服务商已返回任务单号，但没有可安全查询的状态地址。请凭单号向服务商核对；应用不会自动重发。'};
  const failed=row.phase==='failed';
  const detail=failed?'请查看这笔任务的记录；应用不会自动重新提交。':'没有拿到可查询的回执或原图地址，无法确认是否已接单或计费。请向服务商核对；应用不会自动重发。';
  return {label:failed?'任务未完成':'提交结果未知',icon:'info',tone:'warn',primary:failed?'查看':'核实',detail:[detail,message].filter(Boolean).join('\n')};
}
export function sameJobs(before,after){
  return before.length===after.length&&before.every((a,i)=>{const b=after[i];return a.id===b.id&&a.phase===b.phase&&a.active===b.active&&a.canRetrieve===b.canRetrieve&&a.autoBlocked===b.autoBlocked&&a.remoteId===b.remoteId&&a.error===b.error&&a.requestMs===b.requestMs;});
}
