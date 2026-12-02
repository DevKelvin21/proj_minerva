const p=JSON.parse(require('fs').readFileSync(process.argv[2]))
const byId=new Map(p.nodes.map(n=>[n.id,n])); const parent=new Map()
for(const n of p.nodes) for(const c of n.children||[]) parent.set(c,n.id)
const self=new Map(); p.samples.forEach((id,i)=>self.set(id,(self.get(id)||0)+(p.timeDeltas[i]||0)))
const incl={}
for(const [id,us] of self){ const seen=new Set(); let cur=id; while(cur!==undefined){ const n=byId.get(cur); const k=n.callFrame.functionName||'(anon)'; if(!seen.has(k)){ seen.add(k); incl[k]=(incl[k]||0)+us } cur=parent.get(cur) } }
const want=process.argv.slice(3)
const list = want.length? want.map(w=>[w,incl[w]||0]) : Object.entries(incl).sort((a,b)=>b[1]-a[1]).slice(0,60)
for(const [k,v] of list) console.log((v/1000).toFixed(0).padStart(6),'ms',k)
