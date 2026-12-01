import { getProvider, effectivePreset, resolveProviderConfig, buildEndpointUrl, buildRequestBody, buildModelsEndpointUrl } from './providers.js';

// Contains no secret and makes no network call. Android binds the chosen provider's
// encrypted credential to credentialOrigin. Never silently substitute another key.
const PRESET_HOSTS=new Set(['apihub.agnes-ai.cn','api.openai.com','api.x.ai','api.minimax.io','ark.cn-beijing.volces.com','generativelanguage.googleapis.com']);
export function serviceEndpoint(id,raw) {
  const value=typeof raw==='string'?raw.trim():'';
  const authority=/^https?:\/\/([^/]+)/i.exec(value)?.[1];
  let u;
  try { u = new URL(value); } catch { throw new Error('请填写完整的 HTTPS 地址，或在自定义通道中输入 HTTP 地址。'); }
  const host=u.hostname.replace(/\.$/,'');
  if (!getProvider(id)||!authority||authority.includes('@')||authority.endsWith(':')||/[?#\\\x00-\x20\x7f]/.test(value)||value.length>16384||!host||u.port==='0'||host==='api.example.com'||
      (u.protocol!=='https:'&&(u.protocol!=='http:'||PRESET_HOSTS.has(host)))) throw new Error('地址无效：官方服务必须使用 HTTPS，地址不能含凭据、查询或片段。');
  return u;
}
function resolveMobile(id, settings = {}) {
  const preset = getProvider(id);
  if (!preset) throw new Error('请选择有效的生图通道。');
  const base = serviceEndpoint(id,settings.baseUrl ?? preset.baseUrl);
  if (settings.endpointPath !== undefined && (!/^\/(?!\/)/.test(settings.endpointPath) || /[?#\\\x00-\x20\x7f]/.test(settings.endpointPath) || settings.endpointPath.length > 200)) throw new Error('接口路径应为以 / 起始的路径，不包含查询、片段或主机。');
  const config = resolveProviderConfig(preset, settings);
  const resolved = effectivePreset(preset, config);
  return {preset, config, resolved, base};
}
function makeTarget(id, base, url, resolved) {
  const target = serviceEndpoint(id,url);
  if (target.origin !== base.origin) throw new Error('请求目标不属于此通道。');
  const auth = resolved.kind !== 'gemini' ? 'bearer' : base.hostname === 'generativelanguage.googleapis.com' ? 'google' : 'google+bearer';
  return {provider:id, credentialOrigin:base.origin, url:target.href, auth};
}
export function generationPlan(id, settings, input) {
  const {preset,config,resolved,base} = resolveMobile(id,settings);
  const built = buildRequestBody(preset,config,input);
  // These two historical fields participate in the frozen waiting-order fingerprint. Do not
  // use them as JS timers or change them across upgrades: StudioHttp owns the actual native
  // budgets (15 min for generation/status windows, 5 min for the complete download window).
  return {...makeTarget(id,base,buildEndpointUrl(config,built.endpointPath),resolved), method:'POST', body:built.body, files:built.files||[], encoding:built.mode||'json', model:built.model, size:built.size, ratio:built.ratio, quality:built.quality, referenceCount:built.referenceCount, generationTimeoutMs:300_000, retrievalTimeoutMs:120_000, retryGeneration:false};
}
export function modelListPlan(id, settings) {
  const {config,resolved,base} = resolveMobile(id,settings);
  const url=resolved.kind==='gemini' ? buildEndpointUrl(config,'/v1beta/models') : buildModelsEndpointUrl(config);
  return {...makeTarget(id,base,url,resolved),method:'GET'};
}
// For a native downloader: evaluate again per redirect; never pass unrelated credentials.
// Query strings on signed CDN URLs are allowed, but must never enter diagnostics.
export function retrievalAuth(plan, raw, hop=0) {
  let u; try {u = new URL(raw);} catch {throw new Error('无效的返回图片地址。');}
  if (u.protocol!=='https:'||u.username||u.password||u.hash) throw new Error('返回图片必须使用 HTTPS。');
  return hop===0&&u.origin===plan.credentialOrigin ? plan.auth : 'none';
}
