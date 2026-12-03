import {createHash} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Endpoint} from '../../shared/model.ts';
import type {FetchResult} from './live.ts';
// Research-monitor output for one game: observations.csv gets a row per request; snapshots/ gets the raw body on the
// first valid JSON response and whenever the raw body changes (sha256). An existing folder is appended to, so a restart
// mid-game continues the same CSV; the first response after a restart is a new baseline, as in the monitor.
const header='timestamp,endpoint,http_status,response_ms,changed,first_observation,seconds_since_change,bytes,age,etag,cache_control,error\n';
const csv=(value:unknown)=>`"${String(value??'').replaceAll('"','""')}"`;
export class Recorder {
 previousHash=new Map<Endpoint,string>();lastChangedAt=new Map<Endpoint,number>();
 csvFile:string;snapshotsDir:string;
 // Bytes and snapshots written by this run, for the RESOURCES log line.
 bytesWritten=0;snapshots=0;
 constructor(public folder:string,public onWrite?:(bytes:number,snapshot:boolean)=>void){
  this.snapshotsDir=join(folder,'snapshots');mkdirSync(this.snapshotsDir,{recursive:true});
  this.csvFile=join(folder,'observations.csv');if(!existsSync(this.csvFile)){writeFileSync(this.csvFile,header);this.wrote(header,false);}
 }
 private wrote(text:string,snapshot:boolean){const bytes=Buffer.byteLength(text);this.bytesWritten+=bytes;if(snapshot)this.snapshots++;this.onWrite?.(bytes,snapshot);}
 record(endpoint:Endpoint,r:FetchResult){
  const name=`live_${endpoint}`;let changed=false,first=false;
  if(r.body!==null){
   const hash=createHash('sha256').update(r.body).digest('hex');
   first=!this.previousHash.has(endpoint);changed=!first&&this.previousHash.get(endpoint)!==hash;
   if(first||changed){
    this.lastChangedAt.set(endpoint,r.completedAt);
    writeFileSync(join(this.snapshotsDir,`${name}-${new Date().toISOString().replace(/[:.]/g,'-')}.json`),r.body);this.wrote(r.body,true);
   }
   this.previousHash.set(endpoint,hash);
  }
  const last=this.lastChangedAt.get(endpoint);
  const sinceChange=last===undefined?'':Math.round((r.completedAt-last)/1000);
  const row=[new Date(r.completedAt).toISOString(),name,r.httpStatus,r.durationMs,changed,first,sinceChange,r.bytes,r.age,r.etag,r.cacheControl,r.error].map(csv).join(',')+'\n';
  appendFileSync(this.csvFile,row);this.wrote(row,false);
 }
}
