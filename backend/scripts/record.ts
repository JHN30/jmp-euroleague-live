// Turns live recording folders (`recordings/monitor-E2026-66-live-only`) into playback recordings in `data/`.
// Offline: reads only the folders it is given. Usage: npm run record -- <folder> [folder ...]
import {existsSync,mkdirSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {endpoints,type Endpoint,type Recording,type RecordingEvent} from '../../shared/model.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
const isEndpoint=(x:string):x is Endpoint=>(endpoints as readonly string[]).includes(x);
/** The bundled fixture that the tests read; never overwritten. */
export const PROTECTED='E2026-66';
/** Splits CSV text into rows of fields: quoted fields may hold commas, line breaks, and doubled quotes. */
export function parseCsv(text:string){
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false,any=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];any=true;
  if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else quoted=false;}else field+=c;}
  else if(c==='"')quoted=true;
  else if(c===','){row.push(field);field='';}
  else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);rows.push(row);row=[];field='';any=false;}
  else field+=c;
 }
 if(any||field||row.length){row.push(field);rows.push(row);}
 return rows;
}
/**
 * One event per observation row, in file order. A row the monitor marked as changed or as the first observation took the
 * next saved snapshot of its endpoint (the monitor writes a snapshot on the first valid body and on every change); the
 * other rows carry no body. Any mismatch means the folder is damaged, so it throws rather than guessing.
 */
export function rowsToEvents(csv:string,snapshots:Record<Endpoint,unknown[]>):RecordingEvent[]{
 const [head,...rows]=parseCsv(csv).filter(r=>r.some(f=>f!==''));
 if(!head||!rows.length)throw Error('observations.csv has no rows');
 const col=(name:string)=>{const i=head.indexOf(name);if(i<0)throw Error(`observations.csv has no ${name} column`);return i;};
 const [at,ep,status,changed,first,error]=['timestamp','endpoint','http_status','changed','first_observation','error'].map(col);
 const used:Record<string,number>={},events:RecordingEvent[]=[];
 for(const [n,r] of rows.entries()){
  const name=r[ep]??'',endpoint=name.replace(/^live_/,'');
  if(!name.startsWith('live_')||!isEndpoint(endpoint))throw Error(`row ${n+2} names an unknown endpoint "${name}"`);
  const time=Date.parse(r[at]??''),httpStatus=Number(r[status]);
  if(!Number.isFinite(time)||!Number.isFinite(httpStatus))throw Error(`row ${n+2} has an invalid timestamp or status`);
  const event:RecordingEvent={at:time,endpoint,httpStatus};
  if(r[error])event.error=r[error];
  if(r[changed]==='true'||r[first]==='true'){
   const i=used[endpoint]??0;
   if(i>=snapshots[endpoint].length)throw Error(`${endpoint} has ${snapshots[endpoint].length} snapshots but row ${n+2} needs another`);
   event.data=snapshots[endpoint][i];used[endpoint]=i+1;
  }
  events.push(event);
 }
 for(const e of endpoints)if((used[e]??0)!==snapshots[e].length)throw Error(`${e} has ${snapshots[e].length} snapshots but only ${used[e]??0} rows need one`);
 return events;
}
/** Reads one live recording folder into a Recording. */
export function fromFolder(folder:string):Recording{
 const name=basename(resolve(folder)).match(/^monitor-(E\d{4})-(\d{1,4})-live-only$/);
 if(!name)throw Error('folder name must look like monitor-E2026-66-live-only');
 const csv=join(folder,'observations.csv'),dir=join(folder,'snapshots');
 if(!existsSync(csv))throw Error('no observations.csv');
 if(!existsSync(dir)||!statSync(dir).isDirectory())throw Error('no snapshots/ folder');
 const snapshots=Object.fromEntries(endpoints.map(e=>[e,[] as unknown[]])) as Record<Endpoint,unknown[]>;
 for(const file of readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
  const endpoint=file.match(/^live_([a-z]+)-/)?.[1];
  if(!endpoint||!isEndpoint(endpoint))throw Error(`snapshot ${file} is not one of the seven endpoints`);
  try{snapshots[endpoint].push(JSON.parse(readFileSync(join(dir,file),'utf8')));}catch{throw Error(`snapshot ${file} is not valid JSON`);}
 }
 return {season:name[1],game:name[2],events:rowsToEvents(readFileSync(csv,'utf8'),snapshots)};
}
/** Converts each folder into `<outDir>/<season>-<game>.json.gz`. A bad folder is reported and skipped; the others still convert. */
export function run(folders:string[],outDir=join(root,'data')){
 if(!folders.length)throw Error('Usage: npm run record -- <folder> [folder ...]');
 const done:string[]=[],failed:string[]=[];
 for(const folder of folders){
  try{
   const r=fromFolder(folder),file=`${r.season}-${r.game}`;
   if(file===PROTECTED)throw Error(`${file} is the bundled fixture and is not overwritten`);
   mkdirSync(outDir,{recursive:true});
   const out=join(outDir,`${file}.json.gz`),body=gzipSync(JSON.stringify(r));
   writeFileSync(out,body);
   const snaps=r.events.filter(e=>e.data!==undefined).length,iso=(t:number)=>new Date(t).toISOString();
   done.push(`${file}: ${r.events.length} events, ${snaps} snapshots, ${iso(r.events[0].at)} to ${iso(r.events.at(-1)!.at)}, ${(body.length/1e3).toFixed(0)} kB -> ${out}`);
  }catch(e){failed.push(`${folder}: ${e instanceof Error?e.message:String(e)}`);}
 }
 return {done,failed};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const r=run(process.argv.slice(2));
  for(const line of r.done)console.log(line);
  for(const line of r.failed)console.error(line);
  if(r.failed.length)process.exitCode=1;
 }catch(e){console.error(e instanceof Error?e.message:String(e));process.exitCode=1;}
}
