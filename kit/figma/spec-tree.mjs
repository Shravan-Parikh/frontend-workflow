import fs from 'node:fs';
const [file, maxDepth='20', skipRe] = process.argv.slice(2);
const j = JSON.parse(fs.readFileSync(file,'utf8'));
const skip = skipRe ? new RegExp(skipRe) : null;
function w(n,d){
  if (d>Number(maxDepth)) return;
  if (skip && skip.test(n.name) && d>0) { console.log('  '.repeat(d)+'['+n.name+'] …'); return; }
  const p=[];
  const keys=Object.keys(n).filter(k=>!['children','name','type','x','y','w','h','id'].includes(k));
  for (const k of keys){ const v=n[k]; p.push(k+'='+(typeof v==='object'?JSON.stringify(v):v)); }
  console.log('  '.repeat(d)+`${n.name} <${n.type}> ${n.x},${n.y} ${n.w}x${n.h} `+p.join(' '));
  if (/^Icon\//.test(n.name)||n.type==='VECTOR') return;
  (n.children||[]).forEach(c=>w(c,d+1));
}
w(j.spec,0);
