// A tiny neutral, premultiplier-safe radial stamp; color and animation are runtime tokens.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const n=65,mid=(n-1)/2,row=4*n+1,raw=Buffer.alloc(n*row);
for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const r=Math.min(1,Math.hypot(x-mid,y-mid)/mid);
  // Inverse smoothstep: flat at the center and edge, with no internal stops.
  const a=(1-r)**2*(1+2*r),offset=y*row+1+4*x;
  raw.fill(255,offset,offset+3);raw[offset+3]=Math.round(255*a);
}
function chunk(name,data){const type=Buffer.from(name),len=Buffer.alloc(4),end=Buffer.alloc(4);len.writeUInt32BE(data.length);let hash=0xffffffff;for(const c of Buffer.concat([type,data])){hash^=c;for(let i=0;i<8;i++)hash=hash&1?(hash>>>1)^0xedb88320:hash>>>1;}end.writeUInt32BE((hash^0xffffffff)>>>0);return Buffer.concat([len,type,data,end]);}
const head=Buffer.alloc(13);head.writeUInt32BE(n);head.writeUInt32BE(n,4);head[8]=8;head[9]=6;
fs.writeFileSync(path.resolve(__dirname,'../src/ui/art/go-glow.png'),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',z.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
