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
export function taskPrompt(row) {
  const prompt=row?.meta?.prompt;
  return typeof prompt==='string'&&prompt.trim()?prompt:'';
}
export function canRefillJob(row) {
  return !liveJob(row)&&!canClaim(row)&&row?.canRetrieve!==true&&['failed','unknown','remote'].includes(row?.phase)&&!!taskPrompt(row);
}
export function journalJobs(state) {
  // On upgrade native assigns stable IDs before publishing its first snapshot.
  const source=Array.isArray(state.jobs)?state.jobs:state.pending?[state.pending]:[];
  const seen=new Set((state.history||[]).map(x=>x.id));
  return source.filter(r=>{if(!r?.id||seen.has(r.id))return false;seen.add(r.id);return true;});
}
export function jobDiagnostic(row) {
  const source=row?.errorSource;
  const rawCode=typeof row?.errorCode==='string'?row.errorCode.trim():'';
  const labels={upstream_http:'上游 HTTP 错误',upstream_response:'上游回包报错',upstream_task:'上游任务未成功',no_response:'未收到可用上游回执',local:'本机失败'};
  const hasSource=Object.prototype.hasOwnProperty.call(labels,source);
  // Only the native classified fields describe an upstream response. The legacy
  // error is useful local context, but cannot establish where a failure came from.
  const reason=(hasSource&&typeof row.errorReason==='string'?row.errorReason.trim():'')||summarizeError({message:row?.error},'');
  const http=/^(?:HTTP\s+)?([1-5][0-9]{2})$/i.exec(rawCode);
  const code=source==='upstream_http'&&http?`HTTP ${http[1]}`:
    (source==='upstream_response'||source==='upstream_task')&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(rawCode)?`上游代码：${rawCode}`:'';
  return hasSource||reason?{label:hasSource?labels[source]:'本机记录',reason,code}:null;
}
export function describeJob(row) {
  const active=liveJob(row),can=canClaim(row),diagnostic=jobDiagnostic(row);
  if(active){
    switch(row.phase){
      case 'queued': return {label:'已接单 · 等待执行',icon:'spark',detail:'本机已记录。执行名额空出时提交这笔已确认的任务。'};
      case 'remote': return {label:'服务商处理中',icon:'spark',detail:'已取得服务商回执，会按服务商要求的间隔查询原单。查到原图就自动下载并保存，无需停留在此页。'};
      case 'downloading':case 'download': return {label:'正在取回原图',icon:'download',detail:'正在读取已有原图并保存到相册页，不会再次生成。'};
      case 'local': return {label:'正在保存作品',icon:'image',detail:'原图已到本机，正在写入作品记录。'};
      default: return {label:'正在生成',icon:'spark',detail:'正在等这一次生成返回，耗时可能达到 5 分钟。可以切到后台；收到原图会自动保存，不必再点生成。'};
    }
  }
  if(can){
    const remote=row.phase==='remote',local=row.phase==='local';
    const detail=remote?'已有任务单号及查询地址，只续查这笔任务，不会再次生成。':local?'原图已保存在本机，可以重新加入作品相册。':'已有原图地址，只取回原图，不会再次生成。';
    return {label:remote?'有单号 · 可续查':local?'原图已在本机':'原图待取回',icon:'download',primary:remote?'续查':local?'入册':'取回',detail,diagnostic};
  }
  if(row.phase==='remote')return {label:'仅有单号 · 无法续查',icon:'info',tone:'warn',primary:'查看',detail:'服务商已返回任务单号，但没有可安全查询的状态地址。请凭单号向服务商核对；应用不会自动重发。',diagnostic};
  const failed=row.phase==='failed';
  const detail=failed?'这笔任务未完成；应用不会自动重新提交。':'无法从这笔记录确认是否已接单或计费，请向服务商核对；应用不会自动重发。';
  const unrecorded={label:'本机记录',reason:'未保存具体原因，无法判定是否收到上游回执。',code:''};
  return {label:failed?'任务未完成':'提交结果未知',icon:'info',tone:'warn',primary:failed?'查看':'核实',detail,diagnostic:diagnostic||unrecorded};
}
const jobFields=['id','phase','provider','active','canRetrieve','autoBlocked','retryScheduled','remoteId','error','errorSource','errorReason','errorCode','requestMs','startedAt'];
const metaFields=['prompt','model','provider','referenceCount','startedAt','at'];
export function sameJobs(before,after){
  return before.length===after.length&&before.every((a,i)=>{const b=after[i];return jobFields.every(k=>a[k]===b[k])&&metaFields.every(k=>a.meta?.[k]===b.meta?.[k]);});
}
