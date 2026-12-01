// Use Metro's actual source map, not every package installed for development.
const fs = require('node:fs');
const path = require('node:path');
module.exports = function writeNotices(root, mapFile, dest) {
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  const modules = new Map();
  function walk(m) {
    for (const s of m.sources || []) {
      const parts = s.replaceAll('\\', '/').split('/');
      const i = parts.lastIndexOf('node_modules');
      if (i < 0 || !parts[i+1]) continue;
      const end = i + (parts[i+1].startsWith('@') ? 3 : 2);
      const name = parts.slice(i+1, end).join('/');
      const p = s.replaceAll('\\', '/');
      const base = p.slice(0, p.lastIndexOf('node_modules/') + 'node_modules/'.length) + name;
      const dir = [path.resolve(root, base), path.resolve(root, 'node_modules', name)].find(d => fs.existsSync(path.join(d, 'package.json')));
      if (dir) modules.set(dir, name);
    }
    for (const section of m.sections || []) walk(section.map);
  }
  walk(map);
  if (![...modules.values()].includes('react-native') || ![...modules.values()].includes('react')) throw Error('Cannot derive JS notices from Metro source map');
  const lines = ['dsh-image-studio / v0.40.12', fs.readFileSync(path.join(root, 'src/core/LICENSE'), 'utf8')];
  for (const [dir,name] of [...modules.entries()].sort((a,b)=>a[1].localeCompare(b[1]))) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
    const files = fs.readdirSync(dir,{withFileTypes:true}).filter(x=>x.isFile() && /^(?:licen[sc]e|copying|notice)(?:$|[.-])/i.test(x.name)).map(x=>x.name).sort();
    lines.push(`\n---- ${name} ${pkg.version} (${typeof pkg.license==='string'?pkg.license:'see upstream license'}) ----`);
    for (const f of files) lines.push(fs.readFileSync(path.join(dir,f),'utf8'));
  }
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.writeFileSync(dest, lines.join('\n'));
  console.log(`Bundled notices: desktop port and ${modules.size} JS packages`);
};
