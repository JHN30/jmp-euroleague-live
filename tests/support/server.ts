// Spawns the real server (live mode uses mock-upstream.ts, so nothing reaches EuroLeague) and captures its terminal log.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
export const root=fileURLToPath(new URL('../../',import.meta.url));
export const randomPort=()=>32000+Math.floor(Math.random()*12000);
export type RunningServer={base:string;port:number;output:()=>string;stop:()=>Promise<void>};
export async function startServer(args:string[],{env={},port=randomPort(),gracefulStop=false}:{env?:Record<string,string>;port?:number;gracefulStop?:boolean}={}):Promise<RunningServer>{
 // Plain playback loads only the default game; tests that name no games get every recording, as they were written for.
 const games=args.includes('--live')||args.includes('--games')||args.includes('--help')?[]:['--games','all'];
 const child=spawn(process.execPath,['--import','tsx','--import','./tests/support/mock-upstream.ts','server/index.ts',...args,...games,'--port',String(port)],{cwd:root,env:{...process.env,...env},stdio:gracefulStop?['ignore','pipe','pipe','ipc']:['ignore','pipe','pipe']});
 let output='';child.stdout!.on('data',d=>output+=d);child.stderr!.on('data',d=>output+=d);
 const stop=async()=>{if(child.exitCode===null&&child.signalCode===null){const exit=once(child,gracefulStop?'close':'exit');if(gracefulStop)child.send('shutdown');else child.kill('SIGTERM');await exit;}};
 const base=`http://127.0.0.1:${port}`;
 for(let i=0;;i++){
  try{if((await fetch(base+'/api/games')).ok)break;}catch{}
  if(child.exitCode!==null||i>200){await stop();throw Error(`Server did not start:\n${output}`);}
  await delay(100);
 }
 return {base,port,output:()=>output,stop};
}
