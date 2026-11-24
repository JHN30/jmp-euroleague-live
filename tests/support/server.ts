// Spawns the real server (live mode uses mock-upstream.ts, so nothing reaches EuroLeague) and captures its terminal log.
// Both database URLs are blank unless a test passes one, so backend/.env never makes a test server connect to a database.
// `page()` gives the address to open the app at: in dev mode it starts the Vite page server (as `npm run dev` does) on
// first use, proxying /api to this backend; with --production the backend serves the built page itself.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {startPage,type PageServer} from '../../frontend/dev-server.ts';
export const root=fileURLToPath(new URL('../../',import.meta.url));
/** Seconds since the current UTC day began and until it ends: --auto lists only that day's games, so mock schedule offsets stay inside it. */
export function utcDay(now=Date.now()){const day=86_400_000,from=Math.floor(now/day)*day;return{since:Math.floor((now-from)/1000),until:Math.floor((from+day-now)/1000)};}
export const randomPort=()=>32000+Math.floor(Math.random()*12000);
export type RunningServer={base:string;port:number;page:()=>Promise<string>;output:()=>string;stop:()=>Promise<void>};
export async function startServer(args:string[],{env={},port=randomPort(),gracefulStop=false}:{env?:Record<string,string>;port?:number;gracefulStop?:boolean}={}):Promise<RunningServer>{
 // Plain playback loads only the default game; tests that name no games get every recording, as they were written for.
 const games=args.includes('--live')||args.includes('--games')||args.includes('--help')?[]:['--games','all'];
 const child=spawn(process.execPath,['--import','tsx','--import','./tests/support/mock-upstream.ts','backend/src/index.ts',...args,...games,'--port',String(port)],{cwd:root,env:{...process.env,DB_URL:'',LOCAL_DB_URL:'',...env},stdio:gracefulStop?['ignore','pipe','pipe','ipc']:['ignore','pipe','pipe']});
 let output='';child.stdout!.on('data',d=>output+=d);child.stderr!.on('data',d=>output+=d);
 let pageServer:Promise<PageServer>|null=null;
 const stop=async()=>{
  if(pageServer){const p=pageServer;pageServer=null;await (await p).close();}
  if(child.exitCode===null&&child.signalCode===null){const exit=once(child,gracefulStop?'close':'exit');if(gracefulStop)child.send('shutdown');else child.kill('SIGTERM');await exit;}
 };
 const base=`http://127.0.0.1:${port}`;
 for(let i=0;;i++){
  try{if((await fetch(base+'/api/games')).ok)break;}catch{}
  if(child.exitCode!==null||i>200){await stop();throw Error(`Server did not start (exit code ${child.exitCode}):\n${output}`);}
  await delay(100);
 }
 const page=async()=>{
  if(args.includes('--production'))return `http://localhost:${port}`;
  pageServer??=startPage({backendPort:port,port:randomPort(),watch:false});
  return `http://localhost:${new URL((await pageServer).url).port}`;
 };
 return {base,port,page,output:()=>output,stop};
}
