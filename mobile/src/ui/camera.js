import {splitPromptCommandTail,appendBeforePromptCommands} from './promptCommands.js';

// Mobile wording for the desktop studio's virtual-camera choices. These are optical
// directions in the prompt, not promises about EXIF metadata or physical hardware.
export const bodies=[['arri','阿莱 Mini LF','ARRI Alexa Mini LF','保留肤色层次，使高光柔和过渡'],['canon','佳能 C500 Mk II','Canon C500 Mark II','呈现暖而自然的肤色与全画幅质感'],['sony','索尼 Venice 2','Sony Venice 2','保持干净的暗部和现代色彩'],['red','RED 科莫多 6K','RED Komodo 6K','突出细节与清晰的动态轮廓'],['pana','潘那维申 DXL2','Panavision DXL2','呈现有机的高光与大画幅电影质感'],['bmd','黑魔法 URSA 12K','Blackmagic URSA Cine 12K','保留丰富的中间调与电影层次']];
export const optics=[['arri','阿莱大师定焦','ARRI Signature Prime','柔和的对比与圆润散景'],['cooke','库克 S7/i','Cooke S7/i','温润的颜色与柔和的肤色'],['zeiss','蔡司至尊定焦','Zeiss Supreme Prime','中性色彩与清晰的微反差'],['canon','佳能 Sumire 定焦','Canon Sumire Prime','轻柔的高光与人像散景'],['wide','Cooke 变形宽银幕','Cooke Anamorphic','横向耀斑与椭圆散景'],['macro','100 mm 微距','Macro 100mm','细腻的近距离纹理与狭窄焦平面']];
export const focals=[14,18,24,35,40,50,65,85,100,135,200],apertures=[1.2,1.4,1.8,2,2.8,4,5.6,8,11,16];
export const baseLens={enabled:false,camera:'arri',optic:'arri',focal:50,aperture:4};
export function lensInfo(value={}){const d={...baseLens,...value};if(!d.enabled)return {...baseLens,label:'自由视角',line:''};const b=bodies.find(v=>v[0]===d.camera)||bodies[0],o=optics.find(v=>v[0]===d.optic)||optics[0];const focal=focals.includes(d.focal)?d.focal:50,ap=apertures.includes(d.aperture)?d.aperture:4;const perspective=focal<=24?'夸张纵深的广角':focal<=40?'自然交代环境的略广角':focal<=65?'接近人眼的标准透视':focal<=100?'略压缩背景的中长焦':'压缩空间的长焦';const dof=ap<=2?'极浅景深':ap<=2.8?'浅景深':ap<=5.6?'中等景深':'大景深';return {enabled:true,camera:b[0],optic:o[0],focal,aperture:ap,label:`${focal} mm · f/${ap}`,line:`虚拟摄影机：${b[2]}，${b[3]}；${o[2]}，${o[3]}。以 ${focal} mm ${perspective}拍摄，光圈 f/${ap}，${dof}。仅改变成像特性，保持主体和动作，不在画面中添加摄影器材。`};}
export function applyLensText(prompt,oldLens,newLens){
  const old=lensInfo(oldLens).line, line=lensInfo(newLens).line;
  // Remove only a still-verbatim generated line. A user's rewritten directions stay.
  const raw=String(prompt||''), {body,suffix}=splitPromptCommandTail(raw);
  const parts=body.split('\n'), kept=parts.filter(v=>!old||v!==old);
  const needsLine=!!line&&!kept.includes(line);
  if(kept.length===parts.length&&!needsLine)return raw;
  const head=kept.join('\n').trimEnd();
  const base=head?head+suffix:suffix.trimStart();
  return needsLine?appendBeforePromptCommands(base,head?'\n'+line:line):base;
}
