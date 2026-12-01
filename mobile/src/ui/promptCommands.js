export const BASE_STYLE_WEIGHT = 30;
export const MAX_COMMAND_STYLES = 24;
export const MAX_STYLE_NAME = 32;
const STYLE_NAME = '[A-Za-z0-9_\u3400-\u4DBF\u4E00-\u9FFF][A-Za-z0-9_.\u3400-\u4DBF\u4E00-\u9FFF-]*';
const validName = new RegExp(`^(?:${STYLE_NAME})$`, 'u');
const styleArg = new RegExp(`^(${STYLE_NAME}):(0(?:\\.\\d+)?|1(?:\\.0+)?|\\.\\d+)$`, 'u');

export function normalizeStyleName(raw) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  return name.length <= MAX_STYLE_NAME && validName.test(name) ? name : '';
}

export function clampWeight(n) {
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : BASE_STYLE_WEIGHT;
}

export const weightText = n => String(clampWeight(n) / 100);

// Track inset matches the painted thumb radius. Pointer locations may run outside the hit target during a drag.
export const SLIDER_INSET = 9;
export function weightAt(x, width) {
  return width > 2 * SLIDER_INSET && Number.isFinite(x) ? clampWeight(100 * (x - SLIDER_INSET) / (width - 2 * SLIDER_INSET)) : null;
}

export function normalizeCommandStyles(raw) {
  if (!Array.isArray(raw)) return [];
  const names = new Set(), styles = [];
  for (const entry of raw) {
    const name = normalizeStyleName(entry?.name);
    if (!name || names.has(name)) continue;
    names.add(name);
    styles.push({name, weight: clampWeight(entry.weight)});
    if (styles.length === MAX_COMMAND_STYLES) break;
  }
  return styles;
}

// Recognize only a contiguous trailing sequence. Keep offsets so edits never
// rebuild the body or touch unrelated hand-written parameters and spacing.
function readTail(text) {
  const tokens = [], word = /\S+/gu;
  for (let match; (match = word.exec(text));) tokens.push({value:match[0], start:match.index, end:word.lastIndex});
  const groups = [];
  let prompt = false, index = tokens.length;
  for (let i = tokens.length - 1; i >= 0;) {
    if (tokens[i].value === '-prompt') {prompt = true; index = i--; continue;}
    const args = [], last = i;
    for (let match; i >= 0 && (match = styleArg.exec(tokens[i].value)); i--) args.push({name:match[1], weight:Number(match[2]), index:i});
    if (!args.length || tokens[i]?.value !== '-lora') break;
    groups.push({flag:i,last,args});
    index = i--;
  }
  const start = index === tokens.length ? text.length : tokens[index-1]?.end ?? 0;
  return {start,prompt,tokens,groups};
}

export function splitPromptCommandTail(text) {
  const {start} = readTail(text);
  return {body: text.slice(0,start), suffix: text.slice(start)};
}

const joinText = (before, after) => before + (before && after && !/\s$/u.test(before) && !/^\s/u.test(after) ? ' ' : '') + after;

export function appendBeforePromptCommands(text, addition) {
  const {body, suffix} = splitPromptCommandTail(text);
  return addition ? joinText(joinText(body,addition),suffix) : text;
}

export function appendPromptCommands(text, selection) {
  const {groups,prompt,tokens}=readTail(text), selected=normalizeCommandStyles(selection.styles);
  const requested=new Map(selected.map(({name,weight})=>[name,weight]));
  const seen=new Set(), edits=[];
  const edit=(start,end,value='')=>edits.push({start,end,value});
  // Prefer the last matching parameter. Edit its numeric value in place and
  // remove earlier occurrences of that selected name; never normalize others.
  let lastStyleEnd;
  for (const {flag,last,args} of groups) {
    const kept=[], discarded=[];
    for (const {name,weight,index} of args) {
      const token=tokens[index];
      if (!requested.has(name)) {kept.push(token);continue;}
      if (seen.has(name)) {discarded.push(index);continue;}
      seen.add(name);kept.push(token);
      const next=requested.get(name);
      if (weight!==next/100) edit(token.start+name.length+1,token.end,weightText(next));
    }
    if (!kept.length) edit(tokens[flag-1]?.end??tokens[flag].start,tokens[last].end);
    else {
      lastStyleEnd??=kept[0].end;
      for (const index of discarded) edit(tokens[index-1].end,tokens[index].end);
    }
  }
  const additions=selected.filter(({name})=>!seen.has(name)).map(({name,weight})=>`${name}:${weightText(weight)}`);
  const append=[];
  if (selection.prompt&&!prompt) append.push('-prompt');
  if (additions.length) {
    if (lastStyleEnd==null) append.push('-lora',...additions);
    else edit(lastStyleEnd,lastStyleEnd,` ${additions.join(' ')}`);
  }
  let next=text;
  for (const {start,end,value} of edits.sort((a,b)=>b.start-a.start||b.end-a.end)) next=next.slice(0,start)+value+next.slice(end);
  const suffix=append.join(' ');
  return {text:joinText(next,suffix),suffix};
}
