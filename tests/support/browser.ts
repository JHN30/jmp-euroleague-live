// Minimal Chrome DevTools Protocol client for driving the real React app headlessly. No extra dependencies:
// uses an installed Chrome/Edge/Chromium (or CHROME_PATH) and Node's built-in WebSocket.
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
export function findChrome(){
 const candidates=[process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
 return candidates.find((p):p is string=>!!p&&existsSync(p));
}
export type Browser=Awaited<ReturnType<typeof launchBrowser>>;
export async function launchBrowser(executable:string){
 const profile=mkdtempSync(join(tmpdir(),'jmp-live-chrome-'));
 const proc=spawn(executable,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','about:blank'],{stdio:'ignore'});
 const close=async()=>{proc.kill();await delay(300);try{rmSync(profile,{recursive:true,force:true});}catch{}};
 try{
  let port=0;
  for(let i=0;i<100&&!port;i++){try{port=Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);}catch{await delay(100);}}
  let target:{type:string;webSocketDebuggerUrl:string}|undefined;
  for(let i=0;i<100&&!target;i++){try{target=(await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t:{type:string})=>t.type==='page');}catch{}if(!target)await delay(100);}
  if(!target)throw Error('Chrome did not expose a page target');
  const ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let id=0;const pending=new Map<number,(m:{result?:any;error?:{message:string}})=>void>();
  const state={navigations:0,exceptions:[] as string[],errors:[] as string[]};
  ws.onmessage=e=>{
   const m=JSON.parse(String(e.data));
   if(m.id&&pending.has(m.id)){pending.get(m.id)!(m);pending.delete(m.id);return;}
   if(m.method==='Page.frameNavigated'&&!m.params.frame.parentId)state.navigations++;
   if(m.method==='Runtime.exceptionThrown')state.exceptions.push(m.params.exceptionDetails.exception?.description??m.params.exceptionDetails.text);
   if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')state.errors.push(m.params.args.map((a:{value?:unknown;description?:string})=>a.value??a.description).join(' '));
  };
  const send=(method:string,params:object={})=>new Promise<any>((resolve,reject)=>{const i=++id;pending.set(i,m=>m.error?reject(Error(`${method}: ${m.error.message}`)):resolve(m.result));ws.send(JSON.stringify({id:i,method,params}));});
  const evaluate=async<T>(expression:string):Promise<T>=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value as T;};
  await send('Page.enable');await send('Runtime.enable');
  return {send,evaluate,state,close:async()=>{ws.close();await close();}};
 }catch(e){await close();throw e;}
}
// Polls a page expression until the predicate accepts its value; returns the accepted value.
export async function waitFor<T>(browser:Browser,expression:string,accept:(v:T)=>boolean,timeout:number,what:string):Promise<T>{
 const end=Date.now()+timeout;let last:T|undefined;
 while(Date.now()<end){try{last=await browser.evaluate<T>(expression);if(accept(last))return last;}catch{}await delay(200);}
 throw Error(`Timed out waiting for ${what}; last value ${JSON.stringify(last)}`);
}
