// Only explicitly selected, portable proportions enter the Studio callback.
const portableRatio = /^(?:1:1|1:2|2:1|4:1|1:4|2:3|3:2|3:4|4:3|4:5|5:4|9:16|16:9|9:21|21:9)$/;
const panoRatios = {
  'panorama.spherical':['2:1'], 'panorama.imageFallback':['2:1'],
  'panorama.textFallback':['2:1'], 'panorama.cylindrical':['4:1','2:1'],
};

export function templateRatios(row, source) {
  if (source === 'storyboard') return panoRatios[row?.id] || [];
  return typeof row?.ratio === 'string' && portableRatio.test(row.ratio) ? [row.ratio] : [];
}

export function makePromptSelection({text, subject='', ratio='', choices=[]}) {
  const input = typeof text === 'string' ? text.trim() : '';
  if (!input) return null;
  const prompt = input.replace(/\{prompt\}/g, () => subject.trim() || '画面主体');
  return {prompt, options: ratio && choices.includes(ratio) ? {ratio} : undefined};
}
