// Bundle all JS + drawables for a stand-alone APK and ahead-of-time compile with the matching Hermes.
const fs=require('node:fs'), path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), dest=path.join(root,'android','app','build','generated','studioBundle');
const assets=path.join(dest,'assets'),res=path.join(dest,'res'),tmp=path.join(root,'android','app','build','intermediates','studioJs');
// Metro copies current resources but does not prune assets removed since the last build.
// Clear only this task's private generated asset/resource directories, never source files.
for(const d of [assets,res])fs.rmSync(d,{recursive:true,force:true});
for(const d of [assets,res,tmp])fs.mkdirSync(d,{recursive:true});
const rn=path.dirname(require.resolve('react-native/package.json',{paths:[root]}));
const bin={win32:'win64-bin/hermesc.exe',linux:'linux64-bin/hermesc',darwin:'osx-bin/hermesc'}[process.platform];
if(!bin)throw Error('No matching host Hermes compiler');
const js=path.join(tmp,'index.android.js'), hbc=path.join(assets,'index.android.bundle');
function run(program,args){const o=spawnSync(program,args,{cwd:root,stdio:'inherit',env:{...process.env,NODE_ENV:'production'}});if(o.error)throw o.error;if(o.status!==0)process.exit(o.status??1);}
const map=path.join(tmp,'index.android.map');
// Release builds must not reuse an old transform after a metadata-preserving edit.
// Metro's sourcesContent can be current even when its emitted factory is stale.
run(process.execPath,[path.join(rn,'cli.js'),'bundle','--reset-cache','--platform','android','--dev','false','--minify','false','--max-workers','3','--entry-file','index.js','--bundle-output',js,'--sourcemap-output',map,'--assets-dest',res]);
require('./verify-bundle-sources.cjs')(root,js,map);
require('./npm-notices.cjs')(root,map,path.join(assets,'notices','JS-NOTICES.txt'));
run(path.join(rn,'sdks','hermesc',bin),['-O','-emit-binary','-max-diagnostic-width=80','-out',hbc,js]);
const fd=fs.openSync(hbc,'r'), magic=Buffer.alloc(8);try{fs.readSync(fd,magic,0,8,0);}finally{fs.closeSync(fd);}if(magic.toString('hex')!=='c61fbc03c103191f')throw Error('Missing Hermes bytecode header');
console.log('Verified offline Hermes bytecode:',fs.statSync(hbc).size,'bytes');
