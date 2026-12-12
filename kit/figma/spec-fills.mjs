import fs from 'node:fs';
const j=JSON.parse(fs.readFileSync(process.argv[2],'utf8')).spec; const m=new Map();
(function w(n,p){ for(const k of ['fill','stroke','effects']) if(n[k]!==undefined){const key=k+' '+JSON.stringify(n[k]); if(!m.has(key)) m.set(key,[]); const a=m.get(key); if(a.length<3) a.push(n.name+(n.text?'("'+n.text.slice(0,20)+'")':''));}
 (n.children||[]).forEach(c=>w(c,p+'/'+n.name));})(j,'');
for(const [k,v] of m) console.log(k.padEnd(70), v.join(' | '));
