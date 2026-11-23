// Endpoint data inventory: every field, type, and code the seven live endpoints returned in recorded games.
// Offline and read-only on its inputs: the bundled recording plus research-monitor folders (`<folder>/snapshots/live_<endpoint>-<UTC>.json`).
// Usage: npm run inventory -- [--out docs/data-inventory.md] [folder ...]
import {existsSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadRecording} from '../src/recordings.ts';
import {endpoints,type Endpoint,type Recording} from '../../shared/model.ts';
export type Snapshot={endpoint:Endpoint;body:unknown};
export type Source={key:string;source:string;snapshots:Snapshot[];skipped:number;empty:number;unreadable:string[]};
type Field={types:Set<string>;snapshots:number;games:Set<string>;examples:string[];padded:boolean;filled:boolean};
const root=fileURLToPath(new URL('../',import.meta.url));
const isEndpoint=(x:string):x is Endpoint=>(endpoints as readonly string[]).includes(x);
const type=(v:unknown)=>v===null?'null':Array.isArray(v)?'array':typeof v;
const trim=(v:unknown)=>v==null?'':String(v).trim();
/** One snapshot per recorded event that carries a response body. */
export const fromRecording=(r:Recording,source:string):Source=>({key:`${r.season}:${r.game}`,source,snapshots:r.events.filter(e=>e.data!==undefined).map(e=>({endpoint:e.endpoint,body:e.data})),skipped:0,empty:0,unreadable:[]});
/** A research-monitor folder; files are read in name order, which is capture order. Other feeds (v2_*) are skipped. */
export function fromFolder(folder:string,label=folder):Source{
 const name=basename(resolve(folder)).match(/^monitor-(E\d{4})-(\d{1,4})-/);
 if(!name)throw Error(`${label}: folder name must look like monitor-E2026-66-live`);
 const dir=join(folder,'snapshots');
 if(!existsSync(dir)||!statSync(dir).isDirectory())throw Error(`${label}: no snapshots/ folder`);
 const out:Source={key:`${name[1]}:${name[2]}`,source:label,snapshots:[],skipped:0,empty:0,unreadable:[]};
 for(const file of readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
  const endpoint=file.match(/^live_([a-z]+)-/)?.[1];
  if(!endpoint||!isEndpoint(endpoint)){out.skipped++;continue;}
  // Monitors also save empty response bodies (pregame, transient); those are counted, not parsed.
  const text=readFileSync(join(dir,file),'utf8');
  if(!text.trim()){out.empty++;continue;}
  try{out.snapshots.push({endpoint,body:JSON.parse(text)});}catch{out.unreadable.push(file);}
 }
 return out;
}
/** Drops a source whose game is already included (for example the game 66 folder next to the bundled game 66). */
export function dedupe(sources:Source[]){
 const kept:Source[]=[],duplicates:string[]=[];
 for(const s of sources)if(kept.some(k=>k.key===s.key))duplicates.push(`${s.source} (${s.key} already included)`);else kept.push(s);
 return {kept,duplicates};
}
function walk(value:unknown,path:string,visit:(path:string,value:unknown)=>void){
 if(path)visit(path,value);
 if(Array.isArray(value))for(const item of value)walk(item,`${path}[]`,visit);
 else if(value&&typeof value==='object')for(const [k,v] of Object.entries(value))walk(v,path?`${path}.${k}`:k,visit);
}
/** Field paths per endpoint with their types, presence, and examples; arrays are written as `[]`. */
export function fields(sources:Source[]){
 const result=new Map<Endpoint,{total:number;fields:Map<string,Field>}>(endpoints.map(e=>[e,{total:0,fields:new Map()}]));
 for(const s of sources)for(const snap of s.snapshots){
  const entry=result.get(snap.endpoint)!;entry.total++;const seen=new Set<string>();
  walk(snap.body,'',(path,value)=>{
   let f=entry.fields.get(path);
   if(!f)entry.fields.set(path,f={types:new Set(),snapshots:0,games:new Set(),examples:[],padded:false,filled:false});
   if(!seen.has(path)){seen.add(path);f.snapshots++;f.games.add(s.key);}
   f.types.add(type(value));
   if(Array.isArray(value)){if(value.length)f.filled=true;return;}
   if(value&&typeof value==='object'){f.filled=true;return;}
   if(typeof value==='string'&&value!==value.trim())f.padded=true;
   const trimmed=trim(value),shown=trimmed.length>40?`${trimmed.slice(0,39)}…`:trimmed;
   if(value!==null&&trimmed!==''){f.filled=true;if(f.examples.length<3&&!f.examples.includes(shown))f.examples.push(shown);}
  });
 }
 return result;
}
/** Whether the adapters read a field: a whole-word text search for its last path segment. */
export const readByApp=(path:string,adapterSource:string)=>{
 const name=path.split('.').at(-1)!.replace(/\[\]/g,'');
 return new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\b`).test(adapterSource);
};
const periodKeys={FirstQuarter:'Q1',SecondQuarter:'Q2',ThirdQuarter:'Q3',ForthQuarter:'Q4',ExtraTime:'OT'} as const;
type Row=Record<string,unknown>;
const rowsOf=(v:unknown):Row[]=>Array.isArray(v)?v.filter((x):x is Row=>!!x&&typeof x==='object'):[];
/** Every play in a game once: keyed by period array and NUMBEROFPLAY across all snapshots, the last version kept. */
export function plays(source:Source){
 const all=new Map<string,Row&{period:string}>();
 for(const snap of source.snapshots)if(snap.endpoint==='playbyplay'&&snap.body&&typeof snap.body==='object')
  for(const [key,period] of Object.entries(periodKeys))for(const p of rowsOf((snap.body as Row)[key]))all.set(`${key}:${trim(p.NUMBEROFPLAY)}`,{...p,period});
 return [...all.values()];
}
/** Every shot or free-throw row in a game once, keyed by NUM_ANOT, the last version kept. */
export function shots(source:Source){
 const all=new Map<string,Row>();
 for(const snap of source.snapshots)if(snap.endpoint==='points'&&snap.body&&typeof snap.body==='object')for(const r of rowsOf((snap.body as Row).Rows))all.set(trim(r.NUM_ANOT),r);
 return [...all.values()];
}
const cell=(v:unknown)=>String(v).replace(/\\/g,'\\\\').replace(/\|/g,'\\|').replace(/\r?\n/g,' ');
// Escaping happens once, in table().
const code=(v:string)=>v===''?'(empty)':`\`${v.replace(/`/g,"'")}\``;
const table=(head:string[],rows:unknown[][])=>[`| ${head.join(' | ')} |`,`| ${head.map(()=>'---').join(' | ')} |`,...rows.map(r=>`| ${r.map(cell).join(' | ')} |`)].join('\n');
const percent=(n:number,of:number)=>of?`${Math.round(100*n/of)}%`:'—';
/** Count of each value per game, sorted by total then value. */
function counts<T>(games:string[],items:Map<string,T[]>,key:(x:T)=>string){
 const out=new Map<string,Map<string,number>>();
 for(const g of games)for(const x of items.get(g)??[]){const k=key(x);if(!out.has(k))out.set(k,new Map());out.get(k)!.set(g,(out.get(k)!.get(g)??0)+1);}
 const total=(m:Map<string,number>)=>[...m.values()].reduce((a,b)=>a+b,0);
 return [...out.entries()].sort((a,b)=>total(b[1])-total(a[1])||a[0].localeCompare(b[0])).map(([k,m])=>({key:k,per:games.map(g=>m.get(g)??0),total:total(m)}));
}
export function render(sources:Source[],duplicates:string[],adapterSource:string,command:string){
 const games=sources.map(s=>s.key).sort();
 const ordered=[...sources].sort((a,b)=>a.key.localeCompare(b.key));
 const out:string[]=['# Endpoint data inventory','',
  `> Generated by \`${cell(command)}\` from recorded games. Do not edit by hand; re-run the command after new recordings.`,
  '> "Read by app" is a whole-word text search of `backend/src/adapters.ts` for the field name, not a proof of use. Fields read through a pattern (BoxScore `ByQuarter[].Quarter1`… via `(Quarter|Extra)\\d+`) show as not read.',
  '> Plays and shots are counted once per game across all snapshots (last version kept), so plays later corrected away are included.',
  '','## Sources','',
  table(['Game','Source','Snapshots','Endpoints','Skipped (other feeds)','Empty bodies','Unreadable'],ordered.map(s=>[s.key,s.source,s.snapshots.length,endpoints.filter(e=>s.snapshots.some(x=>x.endpoint===e)).join(', ')||'—',s.skipped,s.empty,s.unreadable.length?s.unreadable.join(', '):0]))];
 if(duplicates.length)out.push('','Skipped as duplicates: '+duplicates.map(cell).join('; '));
 const inv=fields(ordered);
 for(const e of endpoints){
  const {total,fields:f}=inv.get(e)!;
  out.push('',`## ${e}`,'');
  if(!total){out.push('No snapshots recorded.');continue;}
  out.push(`${total} snapshots.`,'',table(['Field','Types','Snapshots','Games','Examples','Always empty','Read by app'],
   [...f.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([path,x])=>[`\`${path}\``,[...x.types].sort().join(', '),`${x.snapshots} (${percent(x.snapshots,total)})`,[...x.games].sort().join(', '),
    x.examples.map(code).join(', ')+(x.padded?' (padded)':''),x.filled?'':'yes',readByApp(path,adapterSource)?'yes':''])));
 }
 const playMap=new Map(ordered.map(s=>[s.key,plays(s)]));
 const allPlays=[...playMap.values()].flat();
 out.push('','## Play-by-play codes (`PLAYTYPE`)','');
 if(!allPlays.length)out.push('No plays recorded.');
 else out.push(table(['Code',...games,'Total','Example PLAYINFO','Periods','PLAYER_ID filled','Score filled'],counts(games,playMap,p=>trim(p.PLAYTYPE)).map(c=>{
  const rows=allPlays.filter(p=>trim(p.PLAYTYPE)===c.key);
  const examples=[...new Set(rows.map(p=>trim(p.PLAYINFO)).filter(Boolean))].slice(0,2);
  const periods=[...new Set(rows.map(p=>p.period))].sort();
  return [code(c.key),...c.per,c.total,examples.join(' / ')||'—',periods.join(', '),percent(rows.filter(p=>trim(p.PLAYER_ID)).length,rows.length),percent(rows.filter(p=>p.POINTS_A!=null&&p.POINTS_A!=='').length,rows.length)];
 })));
 const shotMap=new Map(ordered.map(s=>[s.key,shots(s)]));
 const allShots=[...shotMap.values()].flat();
 out.push('','## Shot actions (`Points` `ID_ACTION`)','');
 if(!allShots.length)out.push('No shots recorded.');
 else{
  out.push(table(['Code','ACTION',...games,'Total'],counts(games,shotMap,r=>trim(r.ID_ACTION)).map(c=>[code(c.key),[...new Set(allShots.filter(r=>trim(r.ID_ACTION)===c.key).map(r=>trim(r.ACTION)))].join(' / '),...c.per,c.total])));
  out.push('','### Zones (`ZONE`)','',table(['Zone',...games,'Total'],counts(games,shotMap,r=>trim(r.ZONE)).map(c=>[code(c.key),...c.per,c.total])));
  const xy=allShots.map(r=>[Number(r.COORD_X),Number(r.COORD_Y)]);
  const sentinel=xy.filter(([x,y])=>x===-1&&y===-1).length,real=xy.filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&!(x===-1&&y===-1));
  const range=(i:number)=>real.length?`${Math.min(...real.map(p=>p[i]))} to ${Math.max(...real.map(p=>p[i]))}`:'—';
  out.push('','### Coordinates','',table(['Rows','COORD_X range','COORD_Y range','-1/-1 rows (no position)'],[[allShots.length,range(0),range(1),sentinel]]));
 }
 return out.join('\n')+'\n';
}
/** Command-line entry: the bundled recording plus each folder argument; writes the report. */
export function run(args:string[]){
 let out=join(root,'../docs/data-inventory.md');const folders:string[]=[];
 for(let i=0;i<args.length;i++){
  if(args[i]==='--out'){if(!args[i+1])throw Error('--out needs a path');out=resolve(args[++i]);}
  else if(args[i].startsWith('--'))throw Error(`Unknown option ${args[i]}`);
  else folders.push(args[i]);
 }
 const sources=[fromRecording(loadRecording(join(root,'data/E2026-66.json.gz')),'data/E2026-66.json.gz (bundled)'),...folders.map(f=>{if(!existsSync(f))throw Error(`${f}: folder not found`);return fromFolder(f,f.replace(/\\/g,'/'));})];
 const {kept,duplicates}=dedupe(sources);
 const command=['npm run inventory',...(args.length?['--',...args.map(a=>a.replace(/\\/g,'/'))]:[])].join(' ');
 writeFileSync(out,render(kept,duplicates,readFileSync(join(root,'src/adapters.ts'),'utf8'),command));
 return {out,games:kept.map(s=>s.key),duplicates};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const r=run(process.argv.slice(2));console.log(`Wrote ${r.out} (${r.games.join(', ')})${r.duplicates.length?`; skipped ${r.duplicates.join('; ')}`:''}`);}
 catch(e){console.error(e instanceof Error?e.message:String(e));process.exitCode=1;}
}
