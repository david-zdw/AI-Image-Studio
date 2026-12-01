// Topic pills cut across source categories; summaries are not generated or transmitted.
export const discoveryThemes=[['','全部'],['portrait','人像'],['landscape','风景'],['story','叙事'],['illustration','插画'],['design','设计'],['3d','3D']];
const keywords={portrait:/人像|人物|角色|肖像|portrait|character|headshot|person/i,landscape:/风景|全景|山水|景观|自然|landscape|panoram|scenic|mountain|seascape/i,story:/分镜|漫画|叙事|剧情|故事|storyboard|narrative|comic|manga/i,illustration:/插画|绘画|手绘|水彩|illustrat|watercolor|painting|sketch/i,design:/设计|海报|排版|产品|版式|design|poster|typography|branding/i,'3d':/三维|立体|渲染|\b3d\b|low poly|isometric|octane|clay render/i};
const index=new WeakMap();
export function inDiscoveryTheme(card,theme){
  if(!theme||!keywords[theme])return true;
  let text=index.get(card);
  if(text===undefined){text=[card.title,card.category,card.caseCategory,card.groupLabel,card.section,card.description,...(card.tags||[]),...(card.styles||[]),...(card.scenes||[]),(card.prompt||'').slice(0,1200)].filter(Boolean).join(' ');index.set(card,text);}
  return keywords[theme].test(text);
}
