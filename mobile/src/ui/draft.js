import {baseLens, lensInfo} from './camera.js';
import {dropRef, legalMedia} from './model.js';
import {appendBeforePromptCommands,splitPromptCommandTail} from './promptCommands.js';

export const PROMPT_LIMIT = 12000;
export const emptyDraft = () => ({prompt: '', refs: [], lens: {...baseLens}, parentId: '', focusId: ''});

// Only opaque file IDs and editing metadata are stored. Never store signed URLs, API
// settings, keys or image bytes here. Native re-describes each private file on load.
export function packDraft(draft) {
  const {enabled, camera, optic, focal, aperture} = lensInfo(draft.lens);
  return {prompt: draft.prompt, lens: {enabled, camera, optic, focal, aperture}, parentId: draft.parentId,
    focusId: draft.focusId, ...(typeof draft.undoPrompt==='string' ? {undoPrompt:draft.undoPrompt} : {}), refs: draft.refs.map(({file, originFile, notes, isMarked}) => ({file,
      ...(isMarked ? {isMarked: true, originFile, notes} : {})}))};
}

export function restoreDraft(raw, history = []) {
  const draft = emptyDraft(), available = id => history.some(item => item.id === id) ? id : '';
  draft.prompt = typeof raw?.prompt === 'string' ? raw.prompt : '';
  draft.lens = lensInfo(raw?.lens);
  draft.parentId = available(raw?.parentId); draft.focusId = available(raw?.focusId);
  const slots = Array.isArray(raw?.refs) ? raw.refs : [];
  // Descending order matters: @参考图3 must continue to mean original slot 3 even
  // when more than one earlier file expired or a history original was removed.
  const missing = [];
  for (const [i, media] of slots.entries()) {
    if (legalMedia(media)) draft.refs.push(media); else missing.push(i);
  }
  if (typeof raw?.undoPrompt === 'string' && raw.undoPrompt.length <= PROMPT_LIMIT) draft.undoPrompt=raw.undoPrompt;
  for (const i of missing.slice().reverse()) {
    draft.prompt = dropRef(draft.prompt, i);
    if(typeof draft.undoPrompt==='string')draft.undoPrompt=dropRef(draft.undoPrompt,i);
  }
  return {draft, missing: missing.length};
}

export function withText(draft, prompt) {
  // An older submitted prompt may also include generated reference notes. Don't truncate it
  // or prevent the user from shortening it in ordinary, single-character edits.
  if (prompt.length > Math.max(PROMPT_LIMIT, draft.prompt.length)) throw Error('画面描述超过 12000 字，请缩短后再加入。');
  if (draft.prompt === prompt) return draft;
  // Ordinary typing or a new explicit edit consumes the one-step replacement undo.
  const {undoPrompt, ...next} = draft;
  return {...next, prompt};
}
export function adoptInspiration(draft, text) {
  const prompt=typeof text==='string'?text.trim():'';
  if (!prompt) throw Error('此案例没有可填入的提示词。');
  if (prompt===draft.prompt) return draft;
  return {...withText(draft,prompt),undoPrompt:draft.prompt};
}
export function undoInspiration(draft) {
  if (typeof draft.undoPrompt!=='string')return draft;
  const {undoPrompt,...next}=draft;return {...next,prompt:undoPrompt};
}
export function appendText(draft, text) {
  const addition = String(text || '').trim();
  if (!addition) throw Error('没有可追加的文字。');
  const raw=draft.prompt.trimEnd(), {body}=splitPromptCommandTail(raw);
  return withText(draft, appendBeforePromptCommands(raw, (body ? '\n' : '') + addition));
}
export function withoutRef(draft, index) {
  if (!Number.isInteger(index) || index < 0 || index >= draft.refs.length) return draft;
  const refs = draft.refs.filter((_, i) => i !== index);
  return {...draft, refs, prompt: dropRef(draft.prompt, index), ...(typeof draft.undoPrompt==='string'?{undoPrompt:dropRef(draft.undoPrompt,index)}:{}), ...(refs.length ? {} : {parentId: ''})};
}

// Debounce typing, but flush discrete edits and background transitions. Single-file
// writes are serialized; a previous failure must not suppress all subsequent edits.
export function createDraftWriter(write, onError, delay = 350) {
  let wanted = null, timer = null, tail = Promise.resolve(), version = 0, saved = 0;
  function flush() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (wanted === null || saved === version) return tail;
    const snapshot = wanted, id = version;
    tail = tail.catch(() => {}).then(async () => {
      if (id <= saved) return;
      await write(snapshot); saved = id;
    });
    // Observe background errors even when the caller isn't explicitly awaiting this write.
    tail.catch(e => { if (id === version) onError?.(e); });
    return tail;
  }
  return {change(draft, immediate = false) {
    wanted = packDraft(draft); version++;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (immediate) return flush();
    timer = setTimeout(flush, delay);
  }, flush};
}
