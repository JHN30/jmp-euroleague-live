// Drives the real React app in headless Chrome against a live-mode server fed by mocked upstream responses.
// Every assertion is about rendered DOM and is made without reloading the page. Skips when no Chrome is installed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {findChrome,launchBrowser,waitFor,type Browser} from './support/browser.ts';
import {startServer,root,randomPort} from './support/server.ts';
import {fileURLToPath} from 'node:url';
import {gameMoments,loadRecording,loadRecordings} from '../backend/src/recordings.ts';
import {GameStore} from '../backend/src/state.ts';
import {hasLocation,isFieldGoal} from '../frontend/src/lib/zones.ts';
import {advancedStats} from '../frontend/src/lib/boxstats.ts';
import {freeThrows,selectShots,shooters,shootingFigures,shootingLine} from '../frontend/src/lib/shots.ts';
import {playerName} from '../frontend/src/lib/events.ts';
import {PENALTY_FOULS,periodFouls,timeoutLimit,timeoutsLeft} from '../frontend/src/lib/quarters.ts';
const chrome=findChrome();
const skip=chrome?false:'Chrome/Edge/Chromium not found (set CHROME_PATH)';
type Row={checked:string;valid:string;changed:string;next:string};
// Back to the games list with the header's Games control, then open the game `key` from its card.
const openFromList=async(b:Browser,key:string)=>{
 await b.evaluate(`document.querySelector('[data-testid=games-back]').click(),true`);
 await waitFor<boolean>(b,`!!document.querySelector('[data-testid=game-tile][data-key="${key}"]')`,v=>v,10000,'the games list');
 await b.evaluate(`document.querySelector('[data-testid=game-tile][data-key="${key}"]').click(),true`);
 await waitFor<boolean>(b,`!!document.querySelector('[data-testid=tabs]')&&new URLSearchParams(location.search).get('game')===${JSON.stringify(key.replace(':','-'))}`,v=>v,20000,`game ${key}`);
};
const tab=(b:Browser,name:string)=>b.evaluate(`[...document.querySelectorAll('[data-testid=tabs] [role=tab]')].find(b=>b.textContent.startsWith(${JSON.stringify(name)})).click(),true`);
// A dashboard panel's button (found by its panel, `from`) opens a tab, which is then chosen and focused.
const openTab=async(b:Browser,from:string,name:string)=>{
 await b.evaluate(`document.querySelector('[data-testid=detail-open][data-from=${from}]').click(),true`);
 const chosen=`document.querySelector('[role=tab][aria-selected=true]')`;
 await waitFor<boolean>(b,`${chosen}.textContent.startsWith(${JSON.stringify(name)})&&document.activeElement===${chosen}`,v=>v,5000,`the ${name} tab from ${from}`);
};
// Each time cell shows an age and holds the clock time in its title; a cell without a time shows "-", and Next shows
// "stopped" when polling is halted.
const time=(i:number)=>`(r.cells[${i}].title||r.cells[${i}].textContent)`;
const sources=`Object.fromEntries([...document.querySelectorAll('[data-testid=sources-table] tbody tr')].map(r=>[r.cells[0].textContent,{checked:${time(3)},valid:${time(4)},changed:${time(5)},next:${time(6)}}]))`;
async function changes(b:Browser,expression:string,count:number,timeout:number,what:string){
 const seen=[await b.evaluate<string>(expression)];
 await waitFor<string>(b,expression,v=>{if(v!==seen.at(-1))seen.push(v);return seen.length>count;},timeout,`${count} ${what} updates (saw ${seen.length-1})`);
 return seen;
}
test('dev React app updates every tab and Source health from live polling without a refresh',{skip,timeout:120000},async()=>{
 // Dev mode exercises React StrictMode effect replay and Vite, as `npm run dev` does.
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3'],{env:{MOCK_UPSTREAM_PATTERN:'change,same'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-48`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  const loads=browser.state.navigations;
  // The dashboard is the default view: its header carries the scoreboard.
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=dashboard-header] [data-testid=score]')`),true);
  await tab(browser,'Play-by-play');
  // Play-by-play: scoreboard (Header) and the event list (PlaybyPlay).
  await changes(browser,`document.querySelector('[data-testid=score]').textContent+'|'+(document.querySelector('[data-testid=pbp-count]')?.textContent??'')`,2,20000,'Play-by-play');
  await tab(browser,'Source health');
  assert.match(await browser.evaluate<string>(`document.querySelector('[role=tabpanel]').textContent`),/Clock as reported/);
  assert.doesNotMatch(await browser.evaluate<string>(`document.querySelector('[data-testid=score]').closest('section').textContent`),/Clock as reported/);
  // Source health: checkedAt advances on every response; changedAt only when normalized data differs.
  const rows:Row[]=[];
  await waitFor<Record<string,Row>>(browser,sources,v=>{
   const h=v.header;if(h&&h.checked!==rows.at(-1)?.checked)rows.push(h);
   return rows.some((r,i)=>i>0&&r.changed===rows[i-1].changed)&&rows.some((r,i)=>i>0&&r.changed!==rows[i-1].changed)&&rows.length>=4;
  },25000,'Header checks with and without data changes');
  assert.ok(rows.every(r=>r.next!=='-'),'Next check shown for live endpoints');
  const supplementary=await browser.evaluate<Record<string,Row>>(sources);
  await waitFor<Record<string,Row>>(browser,sources,v=>v.points.checked!==supplementary.points.checked&&v.shootinggraphic.checked!==supplementary.shootinggraphic.checked,20000,'supplementary checks');
  await tab(browser,'Box score');
  await changes(browser,`document.querySelector('[data-testid=box-table]')?.textContent??''`,1,20000,'Box score');
  // A changed stat cell is marked for its fading highlight.
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=box-table] td[data-changed]').length`,v=>v>0,5000,'a highlighted box score cell');
  await tab(browser,'Play-by-play');
  await changes(browser,`document.querySelector('[data-testid=pbp-count]')?.textContent??''`,1,20000,'Play-by-play');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=connection]').textContent`),'Live');
  // Returning to a tab opens a new stream, which starts from the authoritative state.
  const watches=()=>server.output().match(/stream \d+ opened E2026:48/g)?.length??0,before=watches();
  await browser.evaluate(`document.dispatchEvent(new Event('visibilitychange')),true`);
  for(let i=0;i<30&&watches()===before;i++)await new Promise(r=>setTimeout(r,100));
  assert.equal(watches(),before+1);
  assert.equal(browser.state.navigations,loads,'page must not reload');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('a game that has not opened shows its start without polling times, and Source health shows the opening as Next check',{skip,timeout:90000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3'],{env:{MOCK_SCHEDULE:'{"48":1500}',MOCK_UPSTREAM_PATTERN:'change'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-48`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=starts-at]')`,v=>v,30000,'the start time to render');
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=starts-at]').textContent`),/^Starts \w{3},? \d{1,2} \w{3},? \d\d:\d\d/);
  // Fans see when the game starts, never when collection opens.
  assert.doesNotMatch(await browser.evaluate<string>(`document.body.textContent`),/Polling|Awaiting feed|Upcoming/);
  assert.match(await browser.evaluate<string>(`document.body.textContent`),/Scheduled/);
  // Basic facts come from the season schedule; the page holds no stream until the opening.
  const board=await browser.evaluate<string>(`document.body.textContent`);
  for(const fact of ['Crvena Zvezda Meridianbet Belgrade','FC Bayern Munich','Round 9','BELGRADE ARENA'])assert.ok(board.includes(fact),fact);
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=connection]').textContent`),/^Starts \d\d:\d\d$/);
  assert.match(server.output(),/stream \d+ ended E2026:48 \(not-open\)/);
  assert.doesNotMatch(server.output(),/stream \d+ opened/);
  await tab(browser,'Source health');
  const next=await waitFor<Record<string,Row>>(browser,sources,v=>Object.keys(v).length>=7,10000,'Source health rows');
  const opens=Object.values(next)[0].next;
  assert.match(opens,/^\d\d:\d\d:\d\d$/);
  assert.ok(Object.values(next).every(r=>r.next===opens&&r.checked==='-'),JSON.stringify(next));
  await new Promise(r=>setTimeout(r,4000));
  assert.equal([...server.output().matchAll(/E2026:48\s+\w+\s+HTTP/g)].length,0,'no game request before the opening');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('in pregame the dashboard start time sits under the period line, clear of the period table',{skip,timeout:90000},async()=>{
 // Game 66 a few minutes before tip-off: Header and an all-zero box score, the start a couple of minutes ahead.
 const server=await startServer(['--live','--no-log','--no-record','--games','66','--interval','3'],{env:{MOCK_SCHEDULE:'{"66":150}',MOCK_UPSTREAM_START:'2026-10-22T18:43:00Z',MOCK_UPSTREAM_PATTERN:'same'}});
 const browser=await launchBrowser(chrome!);
 const box=(id:string)=>`document.querySelector('[data-testid=dashboard-header] [data-testid=${id}]')?.getBoundingClientRect()`;
 const gap=`(()=>{const s=${box('starts-at')},t=${box('period-scores')};return s&&t?Math.round(t.top-s.bottom):null;})()`;
 try{
  // 1536x700 is a 1920x1080 screen at 125% scaling, under the browser bars; at 1024 the start line used to wrap.
  for(const [width,height] of [[1536,700],[1024,700],[1366,768],[1600,900]]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   if(width===1536){
    await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
    await waitFor<number|null>(browser,gap,v=>v!==null,30000,'the start time and period table in pregame');
    assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=dashboard-header]').textContent`),/Pregame/);
    assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=starts-at]').textContent`),/^Starts \w{3},? \d{1,2} \w{3},? \d\d:\d\d/);
    // Before tip-off the start time takes the run line's row.
    assert.equal(await browser.evaluate<boolean>(`!document.querySelector('[data-testid=run-line]')`),true);
   }
   await new Promise(r=>setTimeout(r,300));
   const clear=await browser.evaluate<number>(gap);
   assert.ok(clear>=0,`${width}x${height}: the start time overlaps the period table by ${-clear}px`);
  }
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the games home screen: no stream while it shows, re-read every 15 s; a card opens one game, and Games or Back returns to the list',{skip,timeout:120000},async()=>{
 // Game 48 opens in 25 minutes; game 49 is not in the mocked schedule, so it is polled at once.
 const server=await startServer(['--live','--no-log','--no-record','--games','48,49','--interval','3'],{env:{MOCK_SCHEDULE:'{"48":1500}',MOCK_UPSTREAM_PATTERN:'change'}});
 const browser=await launchBrowser(chrome!);
 const groups=`[...document.querySelectorAll('[data-testid=games-group]')].map(g=>g.dataset.group+':'+[...g.querySelectorAll('[data-testid=game-tile]')].map(t=>t.dataset.key).join())`;
 const tile=(key:string)=>`document.querySelector('[data-testid=game-tile][data-key="${key}"]')`;
 const address=`location.search`;
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  // The list, not a game: the game in progress first, under Live, with its LIVE chip; game 48 under Upcoming.
  await waitFor<string[]>(browser,groups,v=>v.join()==='live:E2026:49,upcoming:E2026:48',30000,'both groups');
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=tabs]')`),false,'no game view');
  assert.equal(await browser.evaluate<boolean>(`!!${tile('E2026:49')}.dataset.live`),true);
  assert.match(await browser.evaluate<string>(`${tile('E2026:48')}.querySelector('[data-testid=tile-status]').textContent`),/\d\d:\d\d/,'the start time');
  assert.equal(await browser.evaluate<number>(`${tile('E2026:49')}.querySelectorAll('[data-testid=tile-team]').length`),2);
  await waitFor<string>(browser,`document.querySelector('[data-testid=connection]').textContent`,v=>v==='Live',10000,'Live in the header while a game is live');
  // No event stream while the list shows, yet the live card follows its game: the list is read again every 15 s.
  const loads=browser.state.navigations;
  await changes(browser,`${tile('E2026:49')}.textContent`,1,30000,'game 49 card');
  assert.doesNotMatch(server.output(),/stream \d+ opened/);
  // A card opens that game alone, with its address.
  await browser.evaluate(`${tile('E2026:48')}.click(),true`);
  await waitFor<string>(browser,`document.querySelector('[data-testid=connection]')?.textContent??''`,v=>/^Starts \d\d:\d\d$/.test(v),30000,'game 48 waiting for its opening');
  assert.equal(await browser.evaluate<string>(address),'?game=E2026-48');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=game-tile]').length`),0,'no list beside the game');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[role=tab][aria-selected=true]').textContent`),'Dashboard');
  // Another tab before leaving: the game reopens on its Dashboard however it opens.
  await tab(browser,'Box score');
  await waitFor<string>(browser,`document.querySelector('[role=tab][aria-selected=true]').textContent`,v=>v.startsWith('Box score'),5000,'the Box score tab');
  // The Games control returns to the list (a history step), with focus on the card just left.
  await browser.evaluate(`document.querySelector('[data-testid=games-back]').click(),true`);
  await waitFor<string>(browser,address,v=>v==='',10000,'the list address');
  await waitFor<string>(browser,`document.activeElement?.dataset.key??''`,v=>v==='E2026:48',5000,'focus on the card just left');
  // Browser Forward opens the game again, Back returns to the list.
  await browser.evaluate(`history.forward(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,20000,'the game again');
  assert.equal(await browser.evaluate<string>(address),'?game=E2026-48');
  // The view may pass through its loading state while the stream reconnects; whenever tabs show, Dashboard is chosen.
  assert.equal(await waitFor<string>(browser,`document.querySelector('[role=tab][aria-selected=true]')?.textContent??''`,v=>v!=='',20000,'the chosen tab'),'Dashboard','Forward opens on the Dashboard');
  assert.equal(await browser.evaluate<number>(`scrollY`),0);
  await browser.evaluate(`history.back(),true`);
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=game-tile]').length`,n=>n===2,10000,'the list again');
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=tabs]')`),false);
  assert.doesNotMatch(server.output(),/stream \d+ opened E2026:48/,'game 48 has not opened, so it never streamed');
  assert.equal(browser.state.navigations,loads,'page must not reload');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('a game link opens that game directly; Games then replaces the address; an unknown or malformed game shows the list with a note',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record','--games','66,86']);
 const browser=await launchBrowser(chrome!);
 const page=await server.page();
 const notice=`document.querySelector('[data-testid=games-notice]')?.textContent??''`;
 try{
  await browser.send('Page.navigate',{url:`${page}/?game=E2026-86&keep=1#here`});
  await waitFor<string>(browser,`document.querySelector('[data-testid=scoreboard]')?.dataset.game??''`,v=>v==='86',30000,'game 86 from the link');
  const length=await browser.evaluate<number>(`history.length`);
  // Opened from a link: the control replaces the address, so it never leaves the site; other parameters stay.
  await browser.evaluate(`document.querySelector('[data-testid=games-back]').click(),true`);
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=game-tile]').length`,n=>n===2,10000,'the list');
  assert.equal(await browser.evaluate<string>(`location.search+location.hash`),'?keep=1#here');
  assert.equal(await browser.evaluate<number>(`history.length`),length,'no new history entry');
  assert.equal(await browser.evaluate<string>(`document.activeElement?.dataset.key??''`),'E2026:86');
  assert.equal(await browser.evaluate<string>(notice),'');
  // A game that is not listed, a malformed or empty value, and an encoded parameter name: the list, a note, and a clean
  // address.
  for(const query of ['?game=E2026-99','?game=nonsense','?game=','?%67ame=nonsense']){
   await browser.send('Page.navigate',{url:`${page}/${query}`});
   await waitFor<string>(browser,notice,v=>v==="That game isn't available. Choose one below.",30000,`the note for ${query}`);
   assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=game-tile]').length`),2);
   assert.equal(await browser.evaluate<string>(`location.search`),'');
   assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=games-notice]').getAttribute('role')`),'status');
  }
  // Opening a game clears the note.
  await browser.evaluate(`document.querySelector('[data-testid=game-tile][data-key="E2026:66"]').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,20000,'game 66');
  await browser.evaluate(`history.back(),true`);
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=game-tile]').length`,n=>n===2,10000,'the list');
  assert.equal(await browser.evaluate<string>(notice),'');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('an older game list answering late neither closes the game opened since nor changes the address',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 try{
  // The page's first list reads (two under StrictMode) are held; the 15 s re-read passes. Released, they answer with an
  // empty list, as a list from before game 66 was listed would.
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const real=fetch,held=[];let first;
   window.fetch=(input,init)=>{const url=new URL(String(input instanceof Request?input.url:input),location.href);
    if(url.pathname==='/api/games'){first??=performance.now();if(performance.now()-first<5000)return new Promise(r=>held.push(r));}
    return real(input,init);};
   window.releaseLists=()=>{for(const r of held)r(new Response('[]',{headers:{'content-type':'application/json'}}));return held.length;};})()`});
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  const card=`document.querySelector('[data-testid=game-tile][data-key="E2026:66"]')`;
  await waitFor<boolean>(browser,`!!${card}`,v=>v,40000,'the re-read list');
  await browser.evaluate(`${card}.click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,20000,'game 66');
  const length=await browser.evaluate<number>(`history.length`);
  assert.ok(await browser.evaluate<number>(`releaseLists()`)>=1,'the first read was held');
  await browser.evaluate(`new Promise(r=>setTimeout(()=>r(true),1500))`);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=tabs]')`),true,'game 66 stays open');
  assert.equal(await browser.evaluate<string>(`location.search`),'?game=E2026-66');
  assert.equal(await browser.evaluate<number>(`history.length`),length);
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=games-notice]')?.textContent??''`),'');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('a failed re-read before the first list answers shows the retry alert, and the first list still shows when it answers',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 try{
  // The first list reads (two under StrictMode) are held; after 5 s every list and status read answers 503, so the
  // 15 s re-read fails first. Released, the held reads answer with the server's real list.
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const real=fetch,held=[];let first;
   window.fetch=(input,init)=>{const url=new URL(String(input instanceof Request?input.url:input),location.href);
    if(url.pathname==='/api/games'||url.pathname==='/api/status'){first??=performance.now();
     if(performance.now()-first>=5000)return Promise.resolve(new Response('down',{status:503}));
     if(url.pathname==='/api/games')return new Promise(r=>held.push(r));}
    return real(input,init);};
   window.releaseLists=async()=>{const body=await (await real('/api/games')).text();for(const r of held)r(new Response(body,{headers:{'content-type':'application/json'}}));return held.length;};})()`});
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  const alert=`document.querySelector('[role=alert]')?.textContent??''`;
  await waitFor<string>(browser,alert,v=>v.includes("Can't reach the live service. Retrying…"),40000,'the retry alert after the failed re-read');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=connection]').textContent`),'Reconnecting…');
  assert.ok(await browser.evaluate<number>(`releaseLists()`)>=1,'the first read was held');
  // The first list was asked for before any other list answered, so it shows, and the alert goes.
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=game-tile][data-key="E2026:66"]')`,v=>v,10000,'the first list');
  assert.equal(await browser.evaluate<string>(alert),'');
  assert.doesNotMatch(await browser.evaluate<string>(`document.querySelector('[data-testid=games-home]').textContent`),/Loading games/);
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('cards for games with no team data yet name their game numbers',{skip,timeout:60000},async()=>{
 // No schedule (503) and a feed slower than the test: the list has neither names nor codes.
 const server=await startServer(['--live','--no-log','--no-record','--games','48,49','--interval','3'],{env:{MOCK_UPSTREAM_DELAY_MS:'120000'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  const cards=`[...document.querySelectorAll('[data-testid=game-tile]')].map(t=>t.dataset.key+'|'+t.querySelector('[data-testid=tile-status]').textContent+'|'+t.querySelectorAll('button').length)`;
  const seen=await waitFor<string[]>(browser,cards,v=>v.length===2,30000,'both cards');
  assert.deepEqual(seen.map(c=>c.split('|')[0]).sort(),['E2026:48','E2026:49']);
  for(const c of seen){
   const [key,status,nested]=c.split('|');
   assert.match(status,new RegExp(`^Game ${key.split(':')[1]} · `),c);
   assert.equal(nested,'0','one button per card');
  }
  assert.notEqual(seen[0].split('|')[1],seen[1].split('|')[1]);
 }finally{await browser.close();await server.stop();}
});
test('a finished game downloads once and plays in the browser without an event stream',{skip,timeout:90000},async()=>{
 // The default mode is playback; dev mode runs it through Vite and React StrictMode as `npm run dev` does.
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 try{
  // The desktop dashboard's team columns; the phone and tablet cards have their own test.
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  const loads=browser.state.navigations;
  const text=(selector:string)=>`document.querySelector('${selector}')?.textContent??''`;
  // The score header names the round and date, not the game number.
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=dashboard-header]').textContent`),/Round 7 · 22\/10\/2026/);
  assert.doesNotMatch(await browser.evaluate<string>(`document.querySelector('[data-testid=dashboard-header]').textContent`),/Game 66/);
  assert.equal(await browser.evaluate<string>(text('[data-testid=connection]')),'Playback · downloaded');
  // The dev build lists Source health (its first text node is the name, before any badge).
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=tabs] [role=tab]')].map(t=>t.firstChild.textContent)`),['Dashboard','Overview','Box score','Game flow','Rotations','Team comparison','Shooting','Play-by-play','Source health']);
  assert.doesNotMatch(await browser.evaluate<string>(`document.querySelector('[data-testid=score]').closest('section').textContent`),/Recorded clock|Recorded at/);
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=team-column-heading]').length`),2);
  await tab(browser,'Source health');
  // Off the dashboard the page heading names the season and round, the game's day, and the day's games by phase.
  assert.deepEqual(await browser.evaluate<string[]>(`['eyebrow','title','subline'].map(t=>document.querySelector('[data-testid=page-'+t+']')?.textContent??'')`),
   ['EuroLeague 2026-27 · Round 7','Thursday 22 October.',await browser.evaluate<string>(text('[data-testid=page-subline]'))]);
  assert.match(await browser.evaluate<string>(text('[data-testid=page-subline]')),/^1 game · (live|final|upcoming)$/);
  assert.match(await browser.evaluate<string>(`document.querySelector('[role=tabpanel]').textContent`),/Recorded clock.*Recorded at/s);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=sources-table]')`),false);
  // Playback shows the data checks and the service panel.
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=data-checks] li').length`),9);
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=service-panel]')?.textContent??''`),/Modeplayback/);
  await tab(browser,'Dashboard');
  // Dashboard: the score header, then six team panels and the score evolution panel.
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=dashboard] [data-testid=dashboard-header] [data-testid=score]')`),true);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=dashboard-panel]')].map(p=>p.dataset.panel).sort()`),
   ['away-key-players','away-key-plays','away-shooting','home-key-players','home-key-plays','home-shooting','score-evolution']);
  const button=(label:string)=>`[...document.querySelectorAll('button')].find(b=>b.textContent.includes(${JSON.stringify(label)})).click(),true`;
  const moment=`document.querySelector('[data-testid=score]').textContent+'|'+document.querySelector('time').textContent`;
  const before=await browser.evaluate<string>(moment);
  // The opening wait for tip-off would outlast the test at the default speed, so play at 50x.
  await browser.evaluate(`(()=>{const s=document.querySelector('#speed');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'50');s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await browser.evaluate(button('Play'));
  await waitFor<string>(browser,moment,v=>v.split('|')[1]!==before.split('|')[1],10000,'playback to advance');
  // A basket shows +1/+2/+3 under the scoring team, drawn by CSS so the score's text never changes.
  const gain=await waitFor<string>(browser,`document.querySelector('[data-testid=score-gain]')?.dataset.gain??''`,v=>v!=='',30000,'a score gain badge');
  assert.match(gain,/^\+[123]$/);
  assert.doesNotMatch(await browser.evaluate<string>(text('[data-testid=score]')),/\+/);
  // Key players: three leaders per team. Key plays: rows, with no per-row team chip (the header names the team).
  const panel=(name:string)=>`document.querySelector('[data-panel=${name}]')`;
  for(const side of ['home','away']){
   assert.equal(await browser.evaluate<number>(`${panel(side+'-key-players')}.querySelectorAll('[data-testid=leader-row]').length`),3);
   const rows=await waitFor<number>(browser,`${panel(side+'-key-plays')}.querySelectorAll('[data-testid=event-row]').length`,n=>n>0,30000,`${side} key plays`);
   assert.ok(rows>0&&rows<=12);
   assert.equal(await browser.evaluate<number>(`${panel(side+'-key-plays')}.querySelectorAll('[data-testid=team-chip]').length`),0,'the panel header already names the team');
   assert.doesNotMatch(await browser.evaluate<string>(`${panel(side+'-key-players')}.textContent+${panel(side+'-key-plays')}.textContent`),/Coming soon/);
  }
  // Key plays opens the Play-by-play tab (no detail view, no address): new plays are revealed one at a time and
  // highlighted there, then the highlight clears once playback is paused.
  await openTab(browser,'home-key-plays','Play-by-play');
  assert.equal(await browser.evaluate<string>(`location.hash`),'');
  const fresh=`document.querySelectorAll('[data-fresh]').length`;
  await waitFor<number>(browser,fresh,n=>n>0,20000,'a highlighted new play');
  await browser.evaluate(button('Pause'));
  await waitFor<number>(browser,fresh,n=>n===0,15000,'highlights to clear');
  await browser.evaluate(button('Final state'));
  await waitFor<string>(browser,text('[data-testid=score]'),v=>/^85:82Final/.test(v),10000,'final score');
  // One Final under the score: the status chip, no FINAL clock text beside it.
  assert.doesNotMatch(await browser.evaluate<string>(text('[data-testid=score]')),/FINAL/);
  // Seeking to the end is a jump of hundreds of plays: shown at once, nothing queued or highlighted.
  assert.equal(await browser.evaluate<number>(fresh),0);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=pbp-pending]')`),false);
  // Game clock status and key moments: derived from the same plays as the lists.
  assert.equal(await browser.evaluate<string>(text('[data-testid=game-status]')),'Final');
  // Key players opens the Box score, Shooting the Shooting tab.
  await tab(browser,'Dashboard');
  await openTab(browser,'home-key-players','Box score');
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=box-table]')`),true);
  await tab(browser,'Dashboard');
  await openTab(browser,'home-shooting','Shooting');
  // Shot zones: one court per team; labelled attempts add up to the located field goals of the recording.
  const recorded=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
  const recordedStore=new GameStore(recorded.season,recorded.game,'playback');for(const e of recorded.events)recordedStore.apply(e);
  const located=recordedStore.state.data.points!.filter(isFieldGoal).filter(hasLocation).length;
  assert.equal(await browser.evaluate<number>('document.querySelectorAll("[data-testid=zone-courts] [data-testid=zone-court]").length'),2);
  assert.equal(await browser.evaluate<number>('[...document.querySelectorAll("[data-testid=zone-courts] table tbody tr td:nth-child(2)")].reduce((n,td)=>n+Number(td.textContent.split("/")[1]),0)'),located);
  // Zones show first, under each team's header from the box score; the switch swaps in the shot chart.
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=shot-chart]')`),false);
  const shotLine=(pair:string)=>{const [m,a]=pair.split('/').map(Number);return `${m}-${a} (${a?(100*m/a).toFixed(1)+'%':'-'})`;};
  const homeTotals=recordedStore.state.data.boxscore![0].totals;
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelector('[data-testid=team-shooting]').querySelectorAll('dd')].map(d=>d.textContent)`),[shotLine(homeTotals.two),shotLine(homeTotals.three),shotLine(homeTotals.ft),advancedStats(homeTotals).efgPct+'%']);
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=team-shooting]').length`),2);
  // Each: the TV code (for screen readers; full name on hover), then 2PT, 3PT, FT, and eFG%.
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=team-shooting]').textContent`),new RegExp(`^${recordedStore.state.data.header!.tvCodes[0]}2PT.*3PT.*FT.*eFG%`));
  await browser.evaluate(`[...document.querySelectorAll('[data-testid=shooting-switch] button')].find(b=>b.textContent==='Chart').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=shot-chart]')&&!document.querySelector('[data-testid=zone-courts]')`,v=>v,5000,'the shot chart after the switch');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=team-shooting]').length`),2);
  // Shot chart: a court per team, one marker per located field goal, made as dots and missed as crosses.
  // Each marker's visible mark is its last child (a pickable marker also holds a wider, invisible hit circle).
  const markers=await browser.evaluate<string[]>('[...document.querySelectorAll("[data-testid=shot-markers] > * > :last-child")].map(m=>m.tagName)');
  assert.equal(markers.length,located);
  assert.equal(await browser.evaluate<number>('document.querySelectorAll("[data-testid=shot-chart] [data-testid=shot-court]").length'),2);
  assert.ok(markers.includes('circle')&&markers.includes('path'),'made and missed markers');
  // Dashboard shooting panels: both teams' heat maps first; a click on either switches both to shot charts, and back.
  await tab(browser,'Dashboard');
  // Leaving a view this page opened goes Back in history, so the dashboard returns on the next hashchange.
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,5000,'the dashboard after the tab');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=lead-chart]').length`),1);
  // The chart caption: at rest, what only the chart knows (game 66: PAR up by 18, CZV by 4, 2 lead changes, 3 ties);
  // pointing at the chart or focusing it shows the minute readout, and leaving it goes back to the facts.
  const caption=`(document.querySelector('[data-testid=lead-facts]')??document.querySelector('[data-testid=lead-readout]')).dataset.testid+'|'+(document.querySelector('[data-testid=lead-facts]')??document.querySelector('[data-testid=lead-readout]')).textContent`;
  assert.match(await browser.evaluate<string>(caption),/^lead-facts\|Biggest lead PAR \+18 \(Q\d\) · CZV \+4 \((Q4|OT1)\) · Lead changes 2 · Ties 3$/);
  // A headless page is not focused, so focus events would not fire without focus emulation.
  await browser.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await browser.evaluate(`document.querySelector('[data-testid=lead-chart]').focus(),true`);
  assert.match(await waitFor<string>(browser,caption,v=>v.startsWith('lead-readout'),5000,'the readout on focus'),/PAR 85, CZV 82.*PAR leads by 3/);
  await browser.evaluate(`document.activeElement.blur(),true`);
  await waitFor<string>(browser,caption,v=>v.startsWith('lead-facts'),5000,'the facts after blur');
  const chartBox=await browser.evaluate<{x:number;y:number;w:number}>(`(()=>{const c=document.querySelector('[data-testid=lead-chart]');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return {x:r.left,y:r.top+r.height/2,w:r.width}})()`);
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:Math.round(chartBox.x+chartBox.w/2),y:Math.round(chartBox.y)});
  await waitFor<string>(browser,caption,v=>/^lead-readout\|\d+ min/.test(v),5000,'the readout while pointing');
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
  await waitFor<string>(browser,caption,v=>v.startsWith('lead-facts'),5000,'the facts after the pointer leaves');
  // Playback has no crests: both header badges are the framed team-code placeholders.
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=team-badge]')].map(b=>b.querySelector('img')?'crest':getComputedStyle(b).borderTopWidth+' '+b.textContent)`),['1px PAR','1px CZV']);
  // The header carries compact period scores under the TV codes; the total matches the final score.
  assert.equal(await browser.evaluate<string>(`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=period-scores] tbody th')].map(t=>t.textContent).join(',')`),recordedStore.state.data.header!.tvCodes.join(','));
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=period-scores] [data-testid=period-total]')].map(c=>c.textContent)`),['85','82']);
  // After the total: each team's fouls this quarter (OT1 counts with Q4) and timeouts left, from play-by-play; a team
  // with 4 or more is in the penalty, marked by a pill and its text.
  const fromHeader=(id:string)=>browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=${id}]')].map(c=>(c.querySelector('[data-testid=penalty]')??c).firstChild?.textContent??'')`);
  const finalPlays=recordedStore.state.data.playbyplay!.plays,finalHeader=recordedStore.state.data.header!,clubs:[string,string]=[finalHeader.homeCode,finalHeader.awayCode];
  const fouls=periodFouls(finalPlays,clubs,'OT1');
  assert.ok(fouls.some(f=>f>=PENALTY_FOULS),`game 66 ends with a team in the penalty: ${fouls}`);
  assert.deepEqual(await fromHeader('team-fouls'),fouls.map(String));
  assert.deepEqual(await browser.evaluate<boolean[]>(`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=team-fouls]')].map(c=>!!c.querySelector('[data-testid=penalty]'))`),fouls.map(f=>f>=PENALTY_FOULS));
  assert.deepEqual(await fromHeader('timeouts-left'),timeoutsLeft(finalPlays,clubs,'OT1',finalHeader.clock).map(n=>`${n}/${timeoutLimit('OT1')}`),'timeouts left over the limit: 1 in an overtime');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=run-line]').textContent`),'','no run line once the game is final');
  const rec=recordedStore.state.data;
  const shooting=(side:string)=>`document.querySelector('[data-panel=${side}-shooting] [data-testid=shooting-panel]')`;
  let zoneAttempts=0;
  for(const [side,code] of [['home',rec.header!.homeCode],['away',rec.header!.awayCode]]){
   const own=rec.points!.filter(s=>isFieldGoal(s)&&hasLocation(s)&&s.team===code).length;
   assert.equal(await browser.evaluate<string>(`${shooting(side)}.dataset.view`),'zones');
   assert.equal(await browser.evaluate<number>(`${shooting(side)}.querySelectorAll('[data-testid=zone-court]').length`),1);
   zoneAttempts+=await browser.evaluate<number>(`[...${shooting(side)}.querySelectorAll('table tbody tr td:nth-child(2)')].reduce((n,td)=>n+Number(td.textContent.split('/')[1]),0)`);
   await browser.evaluate(`${shooting(side)}.querySelector('[data-testid=shooting-court]').click(),true`);
   // Either panel's click switches both, so the other side follows.
   for(const other of ['home','away'])await waitFor<string>(browser,`${shooting(other)}.dataset.view`,v=>v==='shots',5000,`${other} shot chart after a ${side} click`);
   assert.equal(await browser.evaluate<number>(`${shooting(side)}.querySelectorAll('[data-testid=shot-markers] > *').length`),own);
   await browser.evaluate(`[...document.querySelectorAll('[data-testid=dashboard-shooting-switch] button')].find(b=>b.textContent==='Zones').click(),true`);
   for(const other of ['home','away'])await waitFor<string>(browser,`${shooting(other)}.dataset.view`,v=>v==='zones',5000,`${other} heat map after a ${side} click`);
  }
  assert.equal(zoneAttempts,located);
  assert.doesNotMatch(await browser.evaluate<string>(`document.querySelector('[data-testid=dashboard]').textContent`),/Coming soon/);
  // Eight panels, eight buttons, each naming the tab it opens.
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=detail-open]')].map(b=>b.dataset.tab+'|'+b.textContent).sort()`),
   ['Box score','Box score','Game flow','Overview','Play-by-play','Play-by-play','Shooting','Shooting'].map(t=>`${t}|${t} ›`).sort());
  // The dashboard's Score evolution chart: period dividers, and each team's biggest lead (game 66 has both leading).
  const evo=`document.querySelector('[data-testid=dashboard]')`;
  assert.deepEqual(await browser.evaluate<string[]>(`[...${evo}.querySelectorAll('[data-testid=evolution-period] text')].map(t=>t.textContent)`),['Q1','Q2','Q3','Q4','OT1']);
  // A faint line at every minute of the 45, except where a period divider already stands (10, 20, 30, 40).
  assert.equal(await browser.evaluate<number>(`${evo}.querySelectorAll('.minute-line').length`),41);
  assert.match(await browser.evaluate<string>(`${evo}.querySelector('[data-testid=lead-facts]').textContent`),/^Biggest lead PAR \+18 .* · Lead changes 2 · Ties 3$/);
  // The scoreboard's button opens the Overview, Score evolution's the Game flow tab.
  await openTab(browser,'header','Overview');
  await tab(browser,'Dashboard');
  await openTab(browser,'score-evolution','Game flow');
  await tab(browser,'Play-by-play');
  // The tab opens on Key moments; "All" lists every play.
  const show=(label:string)=>browser.evaluate(`[...document.querySelectorAll('[data-testid=pbp-shows] button')].find(b=>b.textContent===${JSON.stringify(label)}).click(),true`);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=pbp-shows] [aria-pressed=true]')].map(b=>b.textContent)`),['Key moments']);
  await show('All');
  // Readable rows: one sentence per action, scoring rows with the points added, tagged key moments, and period headings.
  const rowTexts=`[...document.querySelectorAll('[data-testid=pbp-text]')].map(p=>p.textContent)`;
  const texts=await waitFor<string[]>(browser,rowTexts,v=>v.length>100,10000,'play-by-play rows');
  assert.ok(texts.some(t=>/^A\. Pajola hits a three · assist A\. Lakic/.test(t)),'a basket with its assist in one row');
  assert.ok(texts.some(t=>/ in for /.test(t)),'grouped substitutions');
  assert.ok(texts.some(t=>/^L\. Stevens commits an offensive foul.*Fouled out/i.test(t)),'a tagged foul-out');
  assert.ok(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=pbp-row][data-level=score]').length`)>50);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=pbp-period]')].map(d=>d.textContent.slice(0,2))`),['OT','Q4','Q3','Q2','Q1']);
  assert.ok(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=pbp-tag]').length`)>0);
  assert.equal(await browser.evaluate<string>(text('[data-testid=pbp-count]')),String(texts.length));
  // The Show chips: "Key moments" lists moments, "Scoring" only scoring rows, one choice at a time.
  await show('Key moments');
  const momentTexts=await waitFor<string[]>(browser,rowTexts,v=>v.length>0&&!v.some(t=>/ in for /.test(t)),5000,'only key moments');
  assert.ok(momentTexts.length<texts.length&&momentTexts.includes('End of game'));
  assert.equal(await browser.evaluate<string>(text('[data-testid=pbp-count]')),String(momentTexts.length));
  assert.equal(await browser.evaluate<string>(text('[data-testid=pbp-total]')),`of ${texts.length}`);
  await show('Scoring');
  await waitFor<boolean>(browser,`[...document.querySelectorAll('[data-testid=pbp-row]')].every(r=>r.dataset.level==='score')`,v=>v,5000,'scoring rows only');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=pbp-shows] [aria-pressed=true]')].map(b=>b.textContent)`),['Scoring']);
  await show('All');
  await waitFor<string[]>(browser,rowTexts,v=>v.some(t=>/ in for /.test(t)),5000,'all events again');
  // Game flow and Rotations, then the team comparison and shooting views.
  const tabView=`document.querySelector('#game-view')?.textContent??''`;
  await tab(browser,'Game flow');
  await waitFor<string>(browser,tabView,v=>v.includes('Lead tracker')&&v.includes('best run'),5000,'the Game flow tab');
  await tab(browser,'Rotations');
  await waitFor<string>(browser,tabView,v=>v.includes('MIN')&&v.includes('+/-')&&v.includes('Most-used lineups'),5000,'the Rotations tab');
  await tab(browser,'Team comparison');
  await waitFor<string>(browser,tabView,v=>v.includes('Four factors')&&!v.includes('Comparison data will appear'),5000,'the team comparison');
  // Nine groups under Traditional and Advanced, the points split with TV codes, better-team dots, lead changes and ties
  // sharing one line, no overflow.
  assert.deepEqual(await waitFor<string[]>(browser,`[...document.querySelectorAll('#game-view [data-testid=comparison-group] h3')].map(h=>h.textContent)`,v=>v.length===9,5000,'nine comparison groups'),['Shooting','Rebounds','Ball and defense','Where the points came from','Starters vs bench','Efficiency','Four factors','Rates and style','Game flow']);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=column-heading]')].map(h=>h.textContent)`),['Traditional','Advanced']);
  assert.match(await browser.evaluate<string>(`document.querySelector('#game-view [data-testid=points-split]').textContent`),/PAR.*2PT \d+.*CZV.*2PT \d+/);
  assert.ok(await browser.evaluate<number>(`document.querySelectorAll('#game-view [data-testid=better]').length`)>10,'better-team markers');
  const shared=await browser.evaluate<string[]>(`[...document.querySelectorAll('#game-view [data-testid=shared-row]')].map(s=>s.textContent)`);
  assert.ok(shared.length===1&&/^Lead changes \d+ · Ties \d+$/.test(shared[0]),JSON.stringify(shared));
  assert.ok(await browser.evaluate<boolean>(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`),'no horizontal overflow');
  await tab(browser,'Shooting');
  // The choice made on the detail view carries over, and survives a trip to another tab.
  await waitFor<boolean>(browser,`!!document.querySelector('#game-view [data-testid=shot-chart]')`,v=>v,5000,'the shot chart kept from the detail view');
  await browser.evaluate(`[...document.querySelectorAll('[data-testid=shooting-switch] button')].find(b=>b.textContent==='Zones').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('#game-view [data-testid=zone-courts]')`,v=>v,5000,'zones after the switch');
  await browser.evaluate(`[...document.querySelectorAll('[data-testid=shooting-switch] button')].find(b=>b.textContent==='Chart').click(),true`);
  await tab(browser,'Overview');
  await tab(browser,'Shooting');
  await waitFor<boolean>(browser,`!!document.querySelector('#game-view [data-testid=shot-chart]')&&!document.querySelector('#game-view [data-testid=zone-courts]')`,v=>v,5000,'the chart kept across tabs');
  const requests=await browser.evaluate<string[]>(`performance.getEntriesByType('resource').map(e=>e.name)`);
  assert.equal(requests.filter(r=>r.includes('/timeline')).length,1,'timeline downloaded once');
  assert.deepEqual(requests.filter(r=>r.endsWith('/events')),[]);
  assert.doesNotMatch(server.output(),/stream \S+ opened/);
  assert.equal(browser.state.navigations,loads,'page must not reload');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('an open page follows a server restart with a different game, back to the list with a note, without a refresh',{skip:skip||(!existsSync(join(root,'frontend/dist/index.html'))&&'run npm run build first'),timeout:90000},async()=>{
 // Production mode: no Vite client, which would otherwise reload the page on restart and hide this path.
 const port=randomPort(),args=['--live','--no-log','--no-record','--interval','3','--production'];
 // Both games started 10 minutes ago, so a readable schedule leaves no service alert.
 const schedule='{"48":-600,"49":-600}';
 let server=await startServer([...args,'--games','48'],{port,env:{MOCK_UPSTREAM_PATTERN:'change,same',MOCK_SCHEDULE:schedule}});
 const browser=await launchBrowser(chrome!);
 try{
  // The production page is the fan page: no developer views, even when the address asks for debug mode.
  await browser.send('Page.navigate',{url:`http://localhost:${port}/?debug`});
  // Game 48 opened from the list, so its history entry follows the list's.
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=game-tile][data-key="E2026:48"]')`,v=>v,20000,'the games list');
  await browser.evaluate(`document.querySelector('[data-testid=game-tile][data-key="E2026:48"]').click(),true`);
  // The score header names the round and date only; the game shown is on its data-game.
  const shown=`document.querySelector('[data-testid=scoreboard]')?.dataset.game??''`;
  await waitFor<string>(browser,shown,v=>v==='48',20000,'game 48');
  const tabNames=`[...document.querySelectorAll('[data-testid=tabs] [role=tab]')].map(t=>t.firstChild.textContent)`;
  assert.equal((await browser.evaluate<string[]>(tabNames)).includes('Source health'),false);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('#tab-source-health')`),false);
  assert.doesNotMatch(await browser.evaluate<string>(`document.body.textContent`),/Replay lab|Source health/);
  // Nor developer wording: response times, polling, feed states, the demo footer, or a season / game code pair.
  assert.doesNotMatch(await browser.evaluate<string>(`document.body.textContent`),/Last valid response|Polling|Awaiting feed|experimental demo|research demo|E2026 \/ 48|Live feed/);
  // The JMP Live logo in the header and footer, loaded from the built page's public files, and the tab icons.
  const logos=`[...document.querySelectorAll('[data-testid=logo], [data-testid=footer] img')].map(i=>[i.alt,i.complete&&i.naturalWidth>0])`;
  await waitFor<[string,boolean][]>(browser,logos,v=>v.length===2&&v.every(([,ok])=>ok),10000,'logos loaded');
  assert.deepEqual(await browser.evaluate<[string,boolean][]>(logos),[['JMP Live',true],['JMP Live',true]]);
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=footer]').textContent`),'');
  const icons=await browser.evaluate<string[]>(`[...document.querySelectorAll('link[rel=icon], link[rel=apple-touch-icon]')].map(l=>new URL(l.href).pathname)`);
  assert.deepEqual(icons,['/favicon.ico','/favicon-32x32.png','/favicon-16x16.png','/apple-touch-icon.png']);
  for(const path of icons){
   const res=await fetch(server.base+path);
   assert.equal(res.status,200,path);
   assert.match(res.headers.get('content-type')??'',/^image\//,path);
  }
  const loads=browser.state.navigations;
  await server.stop();
  await waitFor<string>(browser,`document.querySelector('[data-testid=connection]').textContent`,v=>v.startsWith('Reconnecting'),10000,'disconnect');
  server=await startServer([...args,'--games','49'],{port,env:{MOCK_UPSTREAM_PATTERN:'change,same',MOCK_SCHEDULE:schedule}});
  // Game 48 has left the list: the page returns to the list, says so, and drops it from the address.
  await waitFor<string>(browser,`document.querySelector('[data-testid=games-notice]')?.textContent??''`,v=>v==="That game isn't available. Choose one below.",30000,'back on the list');
  assert.equal(await browser.evaluate<string>(`location.search`),'?debug');
  // It stepped back to the list's own entry: no second list entry sits before it, so the next Back leaves the page.
  const history=await browser.send('Page.getNavigationHistory') as {currentIndex:number;entries:{url:string}[]};
  const origin=`http://localhost:${port}/`;
  assert.equal(history.entries[history.currentIndex].url,`${origin}?debug`);
  assert.ok(!history.entries.slice(0,history.currentIndex).some(e=>e.url.startsWith(origin)),`one list entry: ${history.entries.map(e=>e.url).join(' ')}`);
  // Forward to the removed game steps back the same way: still one list entry, with the note.
  await browser.evaluate(`window.pops=0,addEventListener('popstate',()=>pops++),history.forward(),true`);
  await waitFor<boolean>(browser,`pops>=2&&location.search==='?debug'`,v=>v,10000,'the step back from the removed game');
  const after=await browser.send('Page.getNavigationHistory') as {currentIndex:number;entries:{url:string}[]};
  assert.equal(after.currentIndex,history.currentIndex);
  assert.deepEqual(after.entries.map(e=>e.url),history.entries.map(e=>e.url));
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=games-notice]').textContent`),"That game isn't available. Choose one below.");
  await browser.evaluate(`document.querySelector('[data-testid=game-tile][data-key="E2026:49"]').click(),true`);
  await waitFor<string>(browser,shown,v=>v==='49',20000,'game 49 from its card');
  assert.equal(await browser.evaluate<string|null>(`document.querySelector('[role=alert]')?.textContent??null`),null);
  assert.equal(browser.state.navigations,loads,'page must not reload');
 }finally{await browser.close();await server.stop();}
});
test('Source health in the dev build: one history mark per check, response times, data checks, the service panel, and a badge that counts problems, within 520 px',{skip,timeout:90000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--interval','3','--games','48'],{env:{MOCK_UPSTREAM_PATTERN:'change,same',MOCK_SCHEDULE:'{"48":-600}'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-48`});
  await waitFor<boolean>(browser,`!!document.querySelector('#tab-source-health')`,v=>v,30000,'the Source health tab');
  await tab(browser,'Source health');
  const header=`document.querySelector('[data-testid=sources-table] tr[data-endpoint=header]')`;
  const marks=`${header}?.querySelectorAll('[data-testid=source-history] [data-outcome]').length??0`;
  await waitFor<number>(browser,marks,n=>n>=2,20000,'Header history marks');
  // Each new check adds exactly one mark, while the strip is under its 30.
  const check=async()=>({checked:await browser.evaluate<string>(`${header}.cells[3].title`),marks:await browser.evaluate<number>(marks)});
  const first=await check();
  const next=await waitFor<{checked:string;marks:number}>(browser,`({checked:${header}.cells[3].title,marks:${marks}})`,v=>v.checked!==first.checked,15000,'the next Header check');
  assert.equal(next.marks,first.marks+1);
  assert.match(await browser.evaluate<string>(`${header}.querySelector('[data-outcome]').getAttribute('aria-label')`),/^(changed|unchanged|empty|error|blocked), \d\d:\d\d:\d\d$/);
  assert.match(await browser.evaluate<string>(`${header}.cells[7].textContent`),/^\d[\d,]* ms$/);
  assert.match(await browser.evaluate<string>(`${header}.cells[8].textContent`),/^\d+ · \d+$/);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=sources-table] th')].map(t=>t.textContent)`),
   ['Endpoint','Status','HTTP','Checked','Valid','Changed','Next','Time','Failures','Last 30','Details']);
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=data-checks] li').length`),9);
  const service=await waitFor<string>(browser,`document.querySelector('[data-testid=service-panel]')?.textContent??''`,v=>/Scheduleok/.test(v),15000,'the schedule read');
  assert.match(service,/Modemanual/);assert.match(service,/Collectionrunning/);assert.match(service,/Collecting1 of 10 · E2026:48/);
  // The badge shows the summary's problem count, and is absent when the summary says all clear.
  const counts=`[document.querySelector('[data-testid=health-summary] b').textContent,document.querySelector('[data-testid=health-badge]')?.firstChild.textContent??null]`;
  const [summary,badge]=await browser.evaluate<[string,string|null]>(counts);
  if(summary==='All clear')assert.equal(badge,null);else assert.equal(summary,`${badge} problem${badge==='1'?'':'s'}`);
  const height=await browser.evaluate<number>(`document.querySelector('[data-testid=source-health]').getBoundingClientRect().height`);
  assert.ok(height<=520,`Source health is ${height} px tall at 1600 x 900`);
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert.ok(await browser.evaluate<boolean>(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`),'no horizontal page overflow at 390 px');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
const extra=loadRecordings(join(root,'backend','data')).recordings.filter(r=>r.game!=='66');
test('playback offers every recorded game, and choosing one opens it paused at its own moment with its own teams',{skip:skip||(!extra.length&&'only game 66 is in data/ (run npm run record)'),timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 try{
  const other=extra.at(-1)!;
  const store=new GameStore(other.season,other.game,'playback');for(const e of other.events)store.apply(e);
  const header=store.state.data.header!;
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=game-tile]')`,v=>v,30000,'the games list');
  // The home screen lists every recorded game under Finished, game 66 first, and no game is open yet.
  const tiles=await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=game-tile]')].map(b=>b.dataset.key+'|'+b.querySelector('[data-testid=tile-status]').textContent+'|'+b.textContent)`);
  assert.deepEqual(tiles.map(t=>t.split('|')[0]),['E2026:66',...extra.map(r=>`${r.season}:${r.game}`)]);
  assert.ok(tiles.every(t=>t.split('|')[1]==='Final'&&!t.includes('LIVE')),'finished cards, no LIVE in playback');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=games-group]')].map(g=>g.dataset.group)`),['finished']);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=tabs]')`),false);
  await browser.evaluate(`document.querySelector('[data-testid=game-tile][data-key="${other.season}:${other.game}"]').click(),true`);
  const lab=`[...document.querySelectorAll('section')].find(x=>x.textContent.includes('Replay lab'))?.textContent??''`;
  const text=await waitFor<string>(browser,lab,v=>v.includes(header.home),20000,`${other.game}'s Replay lab`);
  assert.ok(text.includes(header.away)&&text.includes(header.date));
  assert.equal(await browser.evaluate<boolean>(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('Play'))`),true,'opens paused');
  // Final state shows the recorded final score; Tip-off goes to that game's own tip-off, not game 66's.
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  await waitFor<string>(browser,`document.querySelector('[data-testid=score]')?.textContent??''`,v=>v.startsWith(`${header.score[0]}:${header.score[1]}`),10000,`${other.game}'s final score`);
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Tip-off')).click(),true`);
  const stampOf=(at:number)=>new Date(at).toLocaleTimeString('en-GB');
  assert.ok(gameMoments(other).tipOff>0&&stampOf(gameMoments(other).tipOff).length>0);
  await waitFor<string>(browser,`document.querySelector('[data-testid=score]')?.textContent??''`,v=>!v.startsWith(`${header.score[0]}:${header.score[1]}`),10000,'tip-off moves away from the final state');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('an old detail-view address opens the games list, and a game from it on the dashboard',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/#/dashboard/players`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=game-tile][data-key="E2026:66"]')`,v=>v,30000,'the games list');
  await browser.evaluate(`document.querySelector('[data-testid=game-tile][data-key="E2026:66"]').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,30000,'the dashboard');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[role=tab][aria-selected=true]').textContent`),'Dashboard');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the Overview tab fits one screen: game facts, period table, teams, officials, headline team stats, and hints',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const facts=`Object.fromEntries([...document.querySelectorAll('[data-testid=overview] dt:not([data-testid=overview-team] dt)')].map(dt=>[dt.textContent,dt.nextElementSibling.textContent]))`;
 const scroll=`document.documentElement.scrollWidth-document.documentElement.clientWidth`;
 const overview=`document.querySelector('[data-testid=overview]')`;
 const notes=`document.querySelectorAll('[data-testid=overview] [data-testid=panel-note]')`;
 const hint=(i:number)=>`getComputedStyle(${notes}[${i}]).opacity`;
 const clipped=`[...document.querySelectorAll('[data-testid=compare-row]')].filter(r=>r.scrollWidth>r.clientWidth+1).length`;
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await tab(browser,'Overview');
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=referees]')`,v=>v,10000,'the Overview');
  // Before tip-off: no period table or team stats, and once Header gives the start time (20:42, three minutes before
  // it) a countdown to it, against the replay position.
  const result=`document.querySelector('[data-testid=overview-result]')?.textContent??null`;
  const empties=`[...document.querySelectorAll('[data-testid=overview] p')].filter(e=>e.textContent==='Appears once the game starts.').length`;
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Pregame').click(),true`);
  await waitFor<string|null>(browser,`document.querySelector('[data-testid=overview-periods]')?'table':${result}`,v=>v===null,10000,'Pregame: no table, no start time yet');
  await browser.evaluate(`(()=>{const s=document.querySelector('select');s.value=s.options[s.options.length-1].value;s.dispatchEvent(new Event('change',{bubbles:true}));[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Play')).click();return true})()`);
  const countdown=await waitFor<string|null>(browser,result,v=>!!v&&v.startsWith('Tip-off'),30000,'the countdown');
  assert.match(countdown!,/^Tip-off in [123] min$/);
  assert.equal(await browser.evaluate<number>(empties),2,'Score by quarter and Team stats wait for tip-off');
  await waitFor<string|null>(browser,result,v=>!!v&&/ lead |^Tied/.test(v),30000,'the result line from tip-off');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Pause'))?.click(),true`);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=overview-periods]')&&!!document.querySelector('[data-testid=team-stats]')`),true,'the table and stats from tip-off');
  // Final state shows the finished game.
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  await waitFor<Record<string,string>>(browser,facts,v=>v.Status==='Final',10000,'the final state');
  const f=await browser.evaluate<Record<string,string>>(facts);
  assert.deepEqual(Object.keys(f),['Status','Competition','Phase','Tip-off','Arena','Attendance']);
  assert.match(f.Competition,/^EuroLeague 20/);
  assert.match(f.Attendance,/^[\d,]+$/);
  assert.ok(f.Arena.length>1);
  // Two columns of facts from sm up.
  assert.equal(await browser.evaluate<number>(`new Set([...${overview}.querySelectorAll('dl:not([data-testid=overview-team] dl)')].map(d=>Math.round(d.getBoundingClientRect().top))).size`),1);
  // The period table: Q1 to OT1 and the total, then the score after each period, ending at the final score.
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=overview-periods] thead th')].map(t=>t.textContent)`),['Team','Q1','Q2','Q3','Q4','OT1','TOT']);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=running-scores] td')].map(t=>t.textContent).slice(3,5)`),['75–75','85–82']);
  // Teams: name, coach, starting five, and timeouts per team, then any foul incidents; referees on one line.
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=overview-team]').length`),2);
  assert.ok(await browser.evaluate<boolean>(`[...document.querySelectorAll('[data-testid=overview-coach]')].every(c=>c.textContent.length>1)`));
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=referees] [role=listitem]').length`),3);
  assert.equal(await browser.evaluate<number>(`new Set([...document.querySelectorAll('[data-testid=referees] [role=listitem]')].map(r=>Math.round(r.getBoundingClientRect().top))).size`),1,'referees on one line');
  // The result line, the timeouts per half and overtime (their lines level across both teams), and Q4's winner in the
  // away colour while the loser's cell stays plain.
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=overview-result]').innerText`),'Partizan Mozzart Bet Belgrade won 85–82 in overtime','the full name in playback, which has no abbreviated names');
  assert.equal(await browser.evaluate<string>(`getComputedStyle(document.querySelector('[data-testid=overview-result] span')).color`),await browser.evaluate<string>(`getComputedStyle(document.querySelector('[data-testid=overview-periods] tbody th')).color`),'the winner in the home colour');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=overview-timeouts]')].map(t=>t.textContent.replace(/\u00a0/g,' '))`),['1st half 2/2 · 2nd half 0/3 · OT 0/1','1st half 1/2 · 2nd half 1/3 · OT 1/1']);
  assert.equal(await browser.evaluate<number>(`new Set([...document.querySelectorAll('[data-testid=overview-timeouts]')].map(t=>Math.round(t.getBoundingClientRect().top))).size`),1,'timeouts lines level');
  // Five starters per team by initial and surname; Partizan's Lamar Stevens fouled out, and Zvezda's Fouls row reads
  // "None". Separators use a no-break space before the dot, so a wrapped line never starts with one.
  const plain=(e:string)=>`${e}.textContent.replace(/\u00a0/g,' ')`;
  assert.deepEqual(await browser.evaluate<string[][]>(`[...document.querySelectorAll('[data-testid=overview-team]')].map(t=>[...t.querySelectorAll('[data-testid=starting-five] [role=listitem] > span:last-child')].map(n=>n.textContent))`),[['C. Jones','E. Thompson','N. Tanaskovic','A. Pajola','J. Lauvergne'],['N. Weiler-Babb','J. Butler','D. Davidovac','N. Djurisic','S. Ojeleye']]);
  assert.deepEqual(await browser.evaluate<string[][]>(`[...document.querySelectorAll('[data-testid=overview-team]')].map(t=>[...t.querySelectorAll('[data-testid=foul-incidents] li')].map(l=>${plain('l')}))`),[['L. Stevens · fouled out · Q4 1:54'],[]]);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=team-incidents]')].map(d=>${plain('d')})`),['L. Stevens · fouled out · Q4 1:54','None']);
  // Labels on the left, values on the right, and each row level across both teams.
  assert.deepEqual(await browser.evaluate<string[][]>(`[...document.querySelectorAll('[data-testid=overview-team]')].map(t=>[...t.querySelectorAll('dt')].map(d=>d.textContent))`),[['Coach','Starters','Timeouts','Fouls'],['Coach','Starters','Timeouts','Fouls']]);
  const rowTops=await browser.evaluate<number[][]>(`[...document.querySelectorAll('[data-testid=overview-team]')].map(t=>[...t.querySelectorAll('dt')].map(d=>Math.round(d.getBoundingClientRect().top)))`);
  assert.deepEqual(rowTops[0],rowTops[1],'rows level across the teams');
  const q4=await browser.evaluate<{won:boolean,color:string,row:string}[]>(`[...document.querySelectorAll('[data-testid=overview-periods] tbody tr')].slice(0,2).map(r=>{const c=r.children[4];return {won:c.hasAttribute('data-won'),color:getComputedStyle(c).color,row:getComputedStyle(r.children[0]).color}})`);
  assert.deepEqual(q4.map(c=>c.won),[false,true],'CZV won Q4 25-10');
  assert.equal(q4[1].color,q4[1].row,'the away colour');
  assert.notEqual(q4[0].color,q4[0].row,'the home 10 stays plain');
  // Team stats: the headline rows only, the better side marked (the lower one for turnovers and fouls), one fouls explanation.
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=team-stats] h4')].map(h=>h.textContent)`),['Shooting','Rebounds','Playmaking and defense','Fouls and PIR']);
  const rows=await browser.evaluate<{label:string,home:number,away:number,dot:number}[]>(`[...document.querySelectorAll('[data-testid=team-stats] [data-testid=compare-row]')].map(r=>{const [l,c,a]=r.firstElementChild.children;return {label:c.querySelector('span').textContent,home:Number(l.querySelector('strong').textContent),away:Number(a.querySelector('strong').textContent),dot:l.querySelector('[data-testid=better]')?0:a.querySelector('[data-testid=better]')?1:-1}})`);
  assert.deepEqual(rows.map(r=>r.label),['Field goals %','Two-pointers %','Three-pointers %','Free throws %','Rebounds','Assists','Steals','Blocks','Turnovers','Team fouls','PIR']);
  for(const r of rows){
   const want=r.home===r.away?-1:(r.home>r.away)===!['Turnovers','Team fouls'].includes(r.label)?0:1;
   assert.equal(r.dot,want,r.label);
  }
  assert.equal((await browser.evaluate<string>(`${overview}.textContent`)).split('Includes technical and unsportsmanlike fouls').length-1,1,'the fouls explanation once');
  // The whole tab fits one screen at 1366 x 768, its columns end level, and nothing scrolls sideways.
  const height=await browser.evaluate<number>(`${overview}.getBoundingClientRect().height`);
  assert.ok(height<=744,`at most 744 px tall (${height})`);
  assert.equal(await browser.evaluate<number>(`(()=>{const [left,right]=${overview}.children;return Math.round(Math.abs(left.getBoundingClientRect().bottom-right.getBoundingClientRect().bottom))})()`),0);
  assert.equal(await browser.evaluate<number>(scroll),0);
  // Panel notes sit behind an info mark: hidden, then shown on keyboard focus and on hover, always in the page.
  assert.equal(await browser.evaluate<string>(hint(0)),'0');
  assert.match(await browser.evaluate<string>(`${notes}[0].textContent`),/Points in each period/);
  await browser.evaluate(`${notes}[0].previousElementSibling.focus(),true`);
  await waitFor<string>(browser,hint(0),v=>v==='1',3000,'the note on keyboard focus');
  await browser.evaluate(`document.activeElement.blur(),true`);
  await waitFor<string>(browser,hint(0),v=>v==='0',3000,'the note hidden again');
  const [x,y]=await browser.evaluate<[number,number]>(`(()=>{const r=${notes}[1].previousElementSibling.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
  await waitFor<string>(browser,hint(1),v=>v==='1',3000,'the note on hover');
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
  // Phones: one column, no page-wide horizontal scroll, no stat row wider than its panel.
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no page-wide horizontal scroll at 390 px');
  assert.equal(await browser.evaluate<number>(clipped),0);
  // At 390 and 320 px the period table (with its overtime) fits without its own scroll, the timeouts stay inside the
  // panel, and no starter's or referee's name breaks across lines.
  for(const width of [390,320]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
   const phone=await waitFor<{table:number,names:number[],timeouts:boolean}>(browser,`(()=>{const t=document.querySelector('[data-testid=overview-periods]');return {table:t.parentElement.scrollWidth-t.parentElement.clientWidth,names:[...document.querySelectorAll('[data-testid=overview] [role=list] [role=listitem] > span:last-child')].map(n=>n.getClientRects().length),timeouts:[...document.querySelectorAll('[data-testid=overview-timeouts]')].every(e=>e.getBoundingClientRect().right<=e.closest('[data-testid=overview-team]').getBoundingClientRect().right+0.5)}})()`,v=>v.table===0,5000,`the period table fits at ${width} px`);
   assert.deepEqual(phone,{table:0,names:Array(13).fill(1),timeouts:true},`${width} px: 10 starters and 3 referees`);
   assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=overview-result]').innerText`),'PAR won 85–82 in overtime',`the TV code at ${width} px`);
  }
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  // "Full comparison" opens the Team comparison tab, whose rows fit at 390 and 1366 px too.
  await browser.evaluate(`document.querySelector('[data-testid=full-comparison]').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=team-comparison]')`,v=>v,5000,'the Team comparison tab');
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no page-wide horizontal scroll on Team comparison at 390 px');
  assert.equal(await browser.evaluate<number>(clipped),0);
  // Phones: Traditional's panels, then Advanced's; a table of 40 px rows (44 px for the three Game flow rows whose long
  // detail takes a grey line under them), the team codes over each panel's values, and the points bars' parts as text.
  const phone=await browser.evaluate<{order:string[];row:string;codes:number;text:string[]}>(`(()=>{const q=s=>[...document.querySelectorAll(s)];return {order:q('[data-testid=comparison-group]').sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(g=>g.querySelector('h3').textContent),row:(h=>Math.min(...h)+','+h.filter(x=>x>40).length+','+(Math.max(...h)<=46))(q('[data-testid=team-comparison] [data-testid=compare-row], [data-testid=team-comparison] [data-testid=shared-row]').map(r=>Math.round(r.getBoundingClientRect().height))),codes:q('[data-testid=compare-codes]').filter(c=>c.offsetParent).length,text:q('[data-testid=points-text]').map(p=>p.textContent)}})()`);
  assert.deepEqual(phone,{order:['Shooting','Rebounds','Ball and defense','Where the points came from','Starters vs bench','Efficiency','Four factors','Rates and style','Game flow'],row:'40,3,true',codes:8,text:['2PT 52 · 3PT 21 · FT 12','2PT 38 · 3PT 24 · FT 20']});
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no horizontal scroll on Team comparison at 1366 px');
  assert.equal(await browser.evaluate<number>(clipped),0);
  // Traditional and Advanced side by side, five panels and four, ending level; every row on one line.
  const layout=`(()=>{const q=s=>[...document.querySelectorAll(s)];const r=e=>e.getBoundingClientRect();return {columns:new Set(q('[data-testid=comparison-column]').map(c=>Math.round(r(c).left))).size,perColumn:q('[data-testid=comparison-column]').map(c=>c.querySelectorAll('[data-testid=comparison-group]').length).join(),bottoms:new Set(q('[data-testid=comparison-column]').map(c=>Math.round(r(c.lastElementChild).bottom))).size,row:Math.max(...q('[data-testid=team-comparison] [data-testid=compare-row]').map(e=>Math.round(r(e).height))),split:Math.round(r(document.querySelector('[data-testid=points-split]')).height),clipped:${clipped},scroll:${scroll}}})()`;
  type Layout={columns:number;perColumn:string;bottoms:number;row:number;split:number;clipped:number;scroll:number};
  for(const [width,height] of [[1366,768],[1600,900]]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   const f=await waitFor<Layout>(browser,layout,v=>v.columns===2,5000,`two columns at ${width} px`);
   assert.ok(f.perColumn==='5,4'&&f.bottoms===1&&f.row<=23&&f.split<=52&&f.clipped===0&&f.scroll===0,`${width}: ${JSON.stringify(f)}`);
  }
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=extra-chances]').textContent`),'CZV +3 extra chances');
  // One line per team in the points bars; lead changes and ties share a line; no row keeps a second line under its label.
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=points-split] > div')].map(d=>[...d.querySelectorAll(':scope > span, span > span, strong')].map(e=>e.textContent).join('|'))`),['PAR|2PT 52|3PT 21|FT 12|85','CZV|2PT 38|3PT 24|FT 20|82']);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=team-comparison] [data-testid=shared-row]')].map(s=>s.textContent)`),['Lead changes 2 · Ties 3']);
  // "PAR vs CZV" heads the tab; starters and bench are one table; Team fouls repeats Fouls committed here, so it's
  // left out; team turnovers show beside Turnovers; the drought says when.
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=matchup]').textContent`),'PAR vs CZV');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=units] tr')].map(r=>[...r.children].map(c=>c.textContent).join('|'))`),['|Starters|Bench','|PAR|CZV|PAR|CZV','Points|43|25|42|57','Rebounds|14|11|19|20','Assists|7|6|5|7','Steals|1|2|4|4','Turnovers|8|3|7|8']);
  const labels=await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=team-comparison] [data-testid=compare-row]')].map(r=>r.firstElementChild.children[1].querySelector('span').textContent)`);
  assert.ok(['Fouls committed','Fouls drawn','Blocks against','Bench points','Net rating','Runs of 6+','Quarters won','Clutch points'].every(l=>labels.includes(l))&&!labels.includes('Team fouls'),labels.join());
  assert.match(await browser.evaluate<string>(`[...document.querySelectorAll('[data-testid=compare-row]')].find(r=>r.textContent.includes('Turnovers')).textContent`),/^15Turnovers.*3 team14(3 team)?$/);
  const drought=await browser.evaluate<string>(`[...document.querySelectorAll('[data-testid=compare-row]')].find(r=>r.textContent.includes('Longest drought')).textContent`);
  assert.ok(drought.includes('4:55from Q4 3:04')&&drought.includes('from Q3 3:02'),drought);
  // Tapping Total rebounds shows each team's top two; tapping again closes it.
  const reb=`document.querySelector('[aria-label="Total rebounds: top players"]')`;
  await browser.evaluate(`${reb}.click(),true`);
  assert.deepEqual(await waitFor<string[]>(browser,`[...document.querySelectorAll('[data-testid=leaders] span')].map(s=>s.textContent)`,v=>v.length===2,5000,'the rebounding leaders'),['K. Hayes 8 · L. Stevens 6','J. Nwora 8 · C. Jones 4']);
  assert.equal(await browser.evaluate<string>(`${reb}.getAttribute('aria-expanded')`),'true');
  await browser.evaluate(`${reb}.click(),true`);
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=leaders]').length`,v=>v===0,5000,'the leaders closed');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the Game flow tab shows one summary strip, time leading, and a lead tracker that fills the screen, with peaks, best runs and droughts in their own lanes (text on a phone), lead changes, ties, period scores, and a readout',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const scroll=`document.documentElement.scrollWidth-document.documentElement.clientWidth`;
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await tab(browser,'Game flow');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  // Game 66 final: 2 lead changes, 3 ties, PAR up by 18, RED (TV code CZV) up by 4, runs of 9-0 and 11-0 (the longest),
  // and longest droughts of 4:55 (PAR, Q4 into overtime) and 4:30 (CZV).
  const values=`[...document.querySelectorAll('[data-testid=flow-value]')].map(v=>v.textContent)`;
  await waitFor<string[]>(browser,values,v=>v.join('|')==='2|3|+18|+4|9-0|11-0|4:55|4:30',10000,'the final summary strip');
  const strip=await browser.evaluate<string>(`document.querySelector('[data-testid=flow-strip]').textContent`);
  for(const detail of ['Q3 08:55 · 56-38','OT1 02:07 · 77-81','Q2 07:58 · 38-21','Q4 05:29 · 68-64','Q4 03:04 → OT1 03:09','Q3 03:02 → Q4 08:32'])assert.ok(strip.includes(detail),detail);
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=longest-run]').closest('.min-w-0').querySelector('[data-testid=flow-value]').textContent`),'11-0');
  // The chart draws once its panel width is measured, a frame after the strip.
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=lead-tracker]')`,v=>v,5000,'the lead tracker');
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=lead-tracker]').getAttribute('aria-label')`),/PAR led by up to 18; CZV led by up to 4; 2 lead changes/);
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=time-leading]').textContent`),/PAR led \d+:\d\d.*Tied.*CZV led/);
  const chart=await browser.evaluate<string>(`document.querySelector('[data-testid=lead-tracker]').textContent`);
  for(const mark of ['+18','+4','9-0 run','11-0 run','4:55 drought','4:30 drought'])assert.ok(chart.includes(mark),mark);
  const scores=await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=period-score]')].map(t=>t.textContent)`);
  assert.equal(scores.length,5,'four quarters and OT1');
  assert.equal(scores[0],'31-21');
  assert.equal(await browser.evaluate<boolean>(`!document.querySelector('[data-testid=turning-points]')&&!document.querySelector('[data-testid=margin-row]')`),true);
  // Only each team's best run (a lane above the plot) and longest drought (a lane below it), no list of every run; 2
  // lead-change ticks and 3 tie dots on the zero line. The phone notes are hidden from sm.
  assert.deepEqual(await browser.evaluate<number[]>(`['run','drought'].map(k=>document.querySelectorAll('[data-testid='+k+'-bar]').length)`),[2,2]);
  const lanes=await browser.evaluate<{runs:number,droughts:number,plot:number}>(`(()=>{const t=s=>Math.max(...[...document.querySelectorAll(s)].map(e=>e.getBoundingClientRect().top));return {runs:t('[data-testid=run-bar]'),droughts:t('[data-testid=drought-bar]'),plot:document.querySelector('[data-testid=peak] circle').getBoundingClientRect().top}})()`);
  assert.ok(lanes.runs<lanes.plot&&lanes.droughts>lanes.plot,`runs above, droughts below: ${JSON.stringify(lanes)}`);
  assert.equal(await browser.evaluate<boolean>(`!document.querySelector('[data-testid=runs-list]')&&!document.querySelector('[data-testid=flow-notes]').offsetParent`),true);
  assert.deepEqual(await browser.evaluate<number[]>(`['change','tie'].map(k=>document.querySelectorAll('[data-testid=flow-mark-'+k+']').length)`),[2,3]);
  // The tab fills the screen below the tab strip: the chart taller than 280 px and at most 480, the tab on screen.
  for(const [width,height] of [[1600,900],[1366,768]]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   await tab(browser,'Dashboard');
   await tab(browser,'Game flow');
   const fit=await waitFor<{chart:number,bottom:number}>(browser,`(()=>{const r=e=>document.querySelector(e).getBoundingClientRect();return {chart:Math.round(r('[data-testid=lead-tracker]').height),bottom:Math.round(r('[data-testid=game-flow]').bottom)}})()`,v=>v.chart>280,5000,`a taller chart at ${width} x ${height}`);
   assert.ok(fit.chart<=480&&fit.bottom<=height,`${width} x ${height}: ${JSON.stringify(fit)}`);
   assert.equal(await browser.evaluate<number>(scroll),0);
  }
  // The readout: pointing at the chart shows the score at that basket and a guide line in place of the time-leading
  // labels; leaving brings them back. Focused, the arrow keys step through the baskets.
  const readout=`document.querySelector('[data-testid=flow-readout]')?.textContent??null`;
  await browser.evaluate(`(()=>{const s=document.querySelector('[data-testid=lead-tracker]'),r=s.getBoundingClientRect();s.dispatchEvent(new PointerEvent('pointermove',{clientX:r.left+r.width*0.55,clientY:r.top+r.height/2,bubbles:true}));return true})()`);
  assert.match(await waitFor<string|null>(browser,readout,v=>!!v,3000,'the pointer readout')??'',/^Q3 \d\d:\d\d · \d+-\d+ · PAR \+\d+$/);
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=flow-guide]')&&!document.querySelector('[data-testid=time-leading-labels]')`),true);
  await browser.evaluate(`document.querySelector('[data-testid=lead-tracker]').dispatchEvent(new PointerEvent('pointerout',{bubbles:true,relatedTarget:document.body})),true`);
  await waitFor<string|null>(browser,readout,v=>v===null,3000,'the time-leading labels back');
  await browser.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await browser.evaluate(`document.querySelector('[data-testid=lead-tracker]').focus(),true`);
  assert.equal(await waitFor<string|null>(browser,readout,v=>!!v,3000,'the readout on focus'),'OT1 00:17 · 85-82 · PAR +3','focus starts at the last basket');
  await browser.evaluate(`document.querySelector('[data-testid=lead-tracker]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})),true`);
  assert.notEqual(await waitFor<string|null>(browser,readout,v=>v!=='OT1 00:17 · 85-82 · PAR +3',3000,'a step back'),null);
  await browser.evaluate(`document.activeElement.blur(),true`);
  await waitFor<string|null>(browser,readout,v=>v===null,3000,'blurred');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no page-wide horizontal scroll at 390 px');
  // On a phone the chart has no lanes; the best runs and longest droughts are text under it, with how the score went.
  await tab(browser,'Dashboard');
  await tab(browser,'Game flow');
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=flow-notes] li').length`,v=>v===4,5000,'the phone notes');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=run-bar],[data-testid=drought-bar]').length`),0);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=flow-notes] li')].map(l=>l.textContent)`),[
   'PAR 9-0 run · Q1 00:11 → Q2 07:58 · 29-21 → 38-21','CZV 11-0 run · Q4 07:57 → Q4 05:29 · 68-53 → 68-64',
   'PAR 4:55 drought · Q4 03:04 → OT1 03:09 · 75-69 → 77-77','CZV 4:30 drought · Q3 03:02 → Q4 08:32 · 58-50 → 65-52']);
  // Before tip-off nothing has happened yet.
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Pregame').click(),true`);
  await waitFor<string[]>(browser,values,v=>v.length===8&&v.every(x=>x==='-'),10000,'empty strip before tip-off');
  assert.equal(await browser.evaluate<boolean>(`!document.querySelector('[data-testid=lead-tracker]')&&document.querySelector('[data-testid=game-flow]').textContent.includes('The lead tracker starts at tip-off.')`),true);
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the Play-by-play tab: one-line rows, team sides, a toolbar that stays in view, filters that combine, the order button, phone rows with the chip under the time, a Filters button, Key moments first, and Latest',{skip,timeout:120000},async()=>{
 const server=await startServer(['--no-log','--no-record','--games','66,86']);
 const browser=await launchBrowser(chrome!);
 const scroll=`document.documentElement.scrollWidth-document.documentElement.clientWidth`;
 const size=(width:number,height:number,mobile=false)=>browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
 const rows=`[...document.querySelectorAll('#game-view [data-testid=pbp-row]')]`;
 const texts=`${rows}.map(r=>r.querySelector('[data-testid=pbp-text]').textContent)`;
 const count=`document.querySelector('[data-testid=pbp-count]').textContent+(document.querySelector('[data-testid=pbp-total]')?' '+document.querySelector('[data-testid=pbp-total]').textContent:'')`;
 const chip=(group:string,label:string)=>browser.evaluate(`[...document.querySelectorAll('[data-testid=pbp-${group}] button')].find(b=>b.textContent===${JSON.stringify(label)}).click(),true`);
 const pick=(id:string,value:string)=>browser.evaluate(`(()=>{const s=document.querySelector('[data-testid=pbp-${id}-select]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,${JSON.stringify(value)});s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
 const order=`document.querySelector('[data-testid=pbp-order]')`;
 const search=(value:string)=>browser.evaluate(`(()=>{const i=document.querySelector('[data-testid=pbp-search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
 // Visible team chips (shown below lg only).
 const chips=`[...document.querySelectorAll('#game-view [data-testid=pbp-chip]')].filter(e=>e.getBoundingClientRect().width>0).length`;
 // The tallest row (named for a failure message) and period heading, rows on one line, and the tab's height.
 const fit=`(()=>{const h=${rows}.map(r=>r.getBoundingClientRect().height),p=[...document.querySelectorAll('[data-testid=pbp-period]')].map(d=>d.getBoundingClientRect().height);return {tall:${rows}[h.indexOf(Math.max(...h))]?.textContent??'',rows:h.length,max:Math.max(...h),oneLine:h.filter(x=>x<=28).length,period:Math.max(...p),tab:Math.round(document.querySelector('#game-view').getBoundingClientRect().height)}})()`;
 type Fit={tall:string;rows:number;max:number;oneLine:number;period:number;tab:number};
 try{
  await size(1600,900);
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await tab(browser,'Play-by-play');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  // It opens on Key moments, out of every play; "All" lists all 403 rows of game 66.
  await waitFor<string>(browser,count,v=>/^\d+ of 403$/.test(v),10000,'key moments of game 66');
  await chip('shows','All');
  await waitFor<string>(browser,count,v=>v==='403',10000,'all 403 rows of game 66');
  // One line per row at 1600 x 900 (28 px), and at 1366 x 768 for rows that fit; the whole tab within its budget.
  const wide=await waitFor<Fit>(browser,fit,v=>v.rows===403,5000,'rows at 1600 px');
  assert.ok(wide.max<=28&&wide.period<=28&&wide.tab<=12000,JSON.stringify(wide));
  await size(1366,768);
  const narrow=await waitFor<Fit>(browser,fit,v=>v.tab<=13000,5000,'the tab within 13,000 px at 1366 px');
  assert.ok(narrow.oneLine>=narrow.rows*0.9,JSON.stringify(narrow));
  await size(1600,900);
  await waitFor<Fit>(browser,fit,v=>v.max<=28,5000,'one-line rows again');
  // Team sides: home sentences end left of the centre, away sentences start right of it, game events span it; no chips.
  const sides=await browser.evaluate<Record<string,boolean>>(`(()=>{const c=document.querySelector('#game-view').getBoundingClientRect(),mid=c.left+c.width/2,ok={home:true,away:true,game:true};
   for(const r of ${rows}){const t=r.querySelector('[data-testid=pbp-text]').getBoundingClientRect(),s=r.dataset.side;
    if(s==='home'&&!(t.right<mid-40))ok.home=false;if(s==='away'&&!(t.left>mid+40))ok.away=false;if(s==='game'&&!(t.left<mid&&t.right>mid))ok.game=false;}
   return ok})()`);
  assert.deepEqual(sides,{home:true,away:true,game:true});
  assert.equal(await browser.evaluate<number>(chips),0,'no team chips beside the sides');
  // A scoring row's centre: clock, score, and the points added (with the team chip, shown below lg only).
  assert.match(await browser.evaluate<string>(`${rows}.find(r=>r.dataset.level==='score').querySelector('[data-testid=pbp-centre]').textContent`),/^\S+ \d+:\d\d[A-Z]{3}\d+–\d+\+[123]$/);
  // The toolbar sticks under the site header, and the heading of the period being read under the toolbar.
  await browser.evaluate(`window.scrollTo(0,6000),true`);
  const stuck=await waitFor<{bar:number;header:number;barBottom:number;period:string}>(browser,`(()=>{const b=document.querySelector('[data-testid=pbp-toolbar]').getBoundingClientRect(),d=[...document.querySelectorAll('[data-testid=pbp-period]')].find(d=>Math.abs(d.getBoundingClientRect().top-b.bottom)<2);return {bar:Math.round(b.top),header:Math.round(document.querySelector('header').getBoundingClientRect().bottom),barBottom:b.bottom,period:d?.textContent.slice(0,2)??''}})()`,v=>v.bar===v.header&&v.period!=='',5000,'sticky toolbar and period heading');
  const reading=await browser.evaluate<string>(`${rows}.find(r=>r.getBoundingClientRect().top>${stuck.barBottom}+28)?.querySelector('time').textContent??''`);
  assert.ok(reading.startsWith(stuck.period),`the stuck heading ${stuck.period} names the period being read (${reading})`);
  // The heading names the teams at its edges, home over the home column and away over the away column.
  const edges=await browser.evaluate<{home:string;away:string;homeLeft:number;awayRight:number}>(`(()=>{const d=document.querySelector('[data-testid=pbp-period]'),c=d.getBoundingClientRect(),h=d.querySelector('[data-testid=pbp-period-home]'),a=d.querySelector('[data-testid=pbp-period-away]');return {home:h.textContent,away:a.textContent,homeLeft:h.getBoundingClientRect().left-c.left,awayRight:c.right-a.getBoundingClientRect().right}})()`);
  assert.ok(edges.home==='PAR'&&edges.away==='CZV'&&edges.homeLeft<20&&edges.awayRight<20,JSON.stringify(edges));
  await browser.evaluate(`window.scrollTo(0,0),true`);
  // Period, Show, and team combine; the count reads "N of 403".
  await chip('periods','Q4');await chip('shows','Scoring');await chip('teams','PAR');
  const q4=await waitFor<string>(browser,count,v=>/^\d+ of 403$/.test(v)&&Number(v.split(' ')[0])<40,5000,'Q4 PAR baskets');
  assert.equal(await browser.evaluate<boolean>(`${rows}.every(r=>r.dataset.level==='score'&&r.dataset.side==='home'&&r.querySelector('time').textContent.startsWith('Q4'))`),true);
  assert.equal(Number(q4.split(' ')[0]),await browser.evaluate<number>(`${rows}.length`));
  for(const [group,label] of [['periods','All'],['shows','All'],['teams','Both']])await chip(group,label);
  await waitFor<string>(browser,count,v=>v==='403',5000,'every row again');
  // Show kinds.
  for(const [label,pattern] of [['Shots',/(hits|misses|makes) a|blocks|is blocked/],['Fouls',/foul|technical/i],['Turnovers',/steal|turns it over|turnover/i]] as const){
   await chip('shows',label);
   const shown=await waitFor<string[]>(browser,texts,v=>v.length>0&&v.length<403,5000,label);
   assert.ok(shown.every(t=>pattern.test(t)),`${label}: ${shown.find(t=>!pattern.test(t))}`);
  }
  await chip('shows','All');
  // The away team keeps its rows and the game events.
  await chip('teams','CZV');
  await waitFor<boolean>(browser,`${rows}.length<403&&${rows}.every(r=>r.dataset.side!=='home')&&${rows}.some(r=>r.dataset.side==='game')`,v=>v,5000,'CZV rows and game events');
  await chip('teams','Both');
  // Search, ignoring case, over sentence and detail.
  await search('PAJOLA');
  const pajola=await waitFor<string[]>(browser,texts,v=>v.length>0&&v.length<100,5000,'rows naming Pajola');
  assert.ok(pajola.every(t=>/pajola/i.test(t)));
  await search('timeout');
  assert.ok((await waitFor<string[]>(browser,texts,v=>v.length>0&&v.every(t=>/timeout/i.test(t)),5000,'timeouts')).length>=5);
  await search('');
  // Oldest first starts at the tip-off, its period headings in order; order is not a filter. One button flips it.
  assert.equal(await browser.evaluate<string>(`${order}.textContent+'|'+${order}.getAttribute('aria-label')`),'↓ Newest|Newest first: show oldest first');
  await browser.evaluate(`${order}.click(),true`);
  await waitFor<string>(browser,`${texts}[0]`,v=>v==='Start of Q1',5000,'the list from the tip-off');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=pbp-period]')].map(d=>d.textContent.slice(0,2))`),['Q1','Q2','Q3','Q4','OT']);
  assert.equal(await browser.evaluate<string>(count),'403');
  // Choices are labelled groups of pressed buttons, and the search box is labelled.
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=pbp-toolbar] [role=group]')].map(g=>g.getAttribute('aria-label'))`),['Period','Show','Team']);
  // From lg the toolbar is one line.
  assert.ok(await browser.evaluate<number>(`document.querySelector('[data-testid=pbp-toolbar]').offsetHeight`)<=60,'one-line toolbar');
  assert.ok(await browser.evaluate<string>(`document.querySelector('[data-testid=pbp-search]').getAttribute('aria-label')`));
  // Below lg one column with team chips, and no sideways scroll at 390 px.
  await browser.evaluate(`${order}.click(),true`);
  await waitFor<string>(browser,`${texts}[0]`,v=>v==='End of game',5000,'newest first again');
  await size(390,844,true);
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no page-wide horizontal scroll at 390 px');
  assert.ok(await browser.evaluate<number>(chips)>100,'team chips');
  // Phone rows: the team chip under the time, so every sentence starts at one left edge.
  const edge=await browser.evaluate<{lefts:number[];under:boolean}>(`(()=>{const team=${rows}.filter(r=>r.dataset.side!=='game');
   return {lefts:[...new Set(team.map(r=>Math.round(r.querySelector('[data-testid=pbp-text]').getBoundingClientRect().left)))],
    under:team.every(r=>{const c=r.querySelector('[data-testid=pbp-chip]').getBoundingClientRect(),t=r.querySelector('time').getBoundingClientRect();return c.top>=t.bottom-1&&c.right<=r.querySelector('[data-testid=pbp-text]').getBoundingClientRect().left})}})()`);
  assert.ok(edge.lefts.length===1&&edge.under,JSON.stringify(edge));
  // Phone rows: the detail on its own line under the sentence, so rows stay short (a basket, its assist, and two tags
  // at most 84 px; the old side-by-side detail made them up to 171 px).
  const phone=await browser.evaluate<{max:number;tall:string;under:boolean}>(`(()=>{const h=${rows}.map(r=>r.getBoundingClientRect().height),m=Math.max(...h);
   const under=${rows}.every(r=>{const d=r.querySelector('[data-testid=pbp-detail]');if(!d||!d.textContent)return true;const t=r.querySelector('[data-testid=pbp-text]').getBoundingClientRect(),b=d.getBoundingClientRect();return b.top>=t.bottom-1});
   return {max:m,tall:${rows}[h.indexOf(m)].textContent,under}})()`);
  assert.ok(phone.max<=84&&phone.under,JSON.stringify(phone));
  // Phone toolbar: one line with a Filters button (counting the choices away from the defaults: "All" is one); it opens
  // three dropdowns in place of the chips, and the search and order button under them.
  const filters=`document.querySelector('[data-testid=pbp-filters-button]')`;
  const closed=await browser.evaluate<{height:number;expanded:string;active:string;panel:boolean}>(`({height:document.querySelector('[data-testid=pbp-toolbar]').offsetHeight,expanded:${filters}.getAttribute('aria-expanded'),active:document.querySelector('[data-testid=pbp-active]')?.textContent??'',panel:document.getElementById(${filters}.getAttribute('aria-controls')).offsetHeight>0})`);
  assert.deepEqual(closed,{height:closed.height,expanded:'false',active:'1',panel:false});
  assert.ok(closed.height<=60,`closed toolbar ${closed.height} px`);
  await browser.evaluate(`${filters}.click(),true`);
  await waitFor<string>(browser,`${filters}.getAttribute('aria-expanded')`,v=>v==='true',5000,'Filters open');
  const bar=await browser.evaluate<{height:number;selects:string;groups:number}>(`({height:document.querySelector('[data-testid=pbp-toolbar]').offsetHeight,selects:[...document.querySelectorAll('[data-testid=pbp-selects] select')].filter(e=>e.offsetWidth>0).map(e=>e.getAttribute('aria-label')).join(),groups:[...document.querySelectorAll('[data-testid=pbp-toolbar] [role=group]')].filter(e=>e.offsetWidth>0).length})`);
  assert.deepEqual(bar,{height:bar.height,selects:'Quarter,Show,Team',groups:0});
  // Open: the title line with the Filters button, the dropdowns, then the search and order button.
  assert.ok(bar.height<=160,`open toolbar ${bar.height} px`);
  await pick('period','Q4');await pick('show','Scoring');await pick('team','PAR');
  await waitFor<boolean>(browser,`${rows}.length>0&&${rows}.every(r=>r.dataset.level==='score'&&r.dataset.side==='home'&&r.querySelector('time').textContent.startsWith('Q4'))`,v=>v,5000,'dropdowns filter like the chips');
  await pick('period','');await pick('show','All');await pick('team','');
  await waitFor<string>(browser,count,v=>v==='403',5000,'every row again on the phone');
  await browser.evaluate(`${filters}.click(),true`);
  // The period heading sticks under the site header, and Latest appears far down and returns to the newest play.
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=pbp-latest]')`),false,'no Latest at the top');
  await browser.evaluate(`window.scrollTo(0,8000),true`);
  await waitFor<boolean>(browser,`(()=>{const h=document.querySelector('header').getBoundingClientRect().bottom;return [...document.querySelectorAll('[data-testid=pbp-period]')].some(d=>Math.abs(d.getBoundingClientRect().top-h)<2)})()`,v=>v,5000,'a period heading stuck under the header at 390 px');
  await waitFor<string>(browser,`document.querySelector('[data-testid=pbp-latest]')?.getAttribute('aria-label')??''`,v=>v==='Back to the latest play',5000,'Latest after scrolling');
  await browser.evaluate(`document.querySelector('[data-testid=pbp-latest]').click(),true`);
  await waitFor<boolean>(browser,`(()=>{const t=document.querySelector('[data-testid=pbp-toolbar]').getBoundingClientRect().top;return t>=0&&t<200&&!document.querySelector('[data-testid=pbp-latest]')})()`,v=>v,8000,'back at the newest play');
  await size(1600,900);
  // Another game resets every choice.
  await chip('shows','Fouls');await search('foul');
  await openFromList(browser,'E2026:86');
  await tab(browser,'Play-by-play');
  await waitFor<boolean>(browser,`document.querySelector('[data-testid=pbp-search]')?.value===''&&document.querySelector('[data-testid=pbp-order]')?.textContent==='↓ Newest'&&[...document.querySelectorAll('[data-testid=pbp-shows] [aria-pressed=true]')].map(b=>b.textContent).join()==='Key moments'`,v=>v,10000,'choices reset to Key moments on another game');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the Rotations tab shows both teams on one screen: starters then bench, stints, plus/minus, on/off, the minutes check, the key, stint details, and lineups shown on the chart',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const scroll=`document.documentElement.scrollWidth-document.documentElement.clientWidth`;
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await tab(browser,'Rotations');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  const checks=`[...document.querySelectorAll('[data-testid=minutes-check]')].map(b=>b.textContent)`;
  await waitFor<string[]>(browser,checks,v=>v.join('|')==='Matches the box score|Matches the box score',10000,'both teams checked at the final');
  // Each row's minutes equal the box score's for that player (game 66 rebuilds exactly).
  const mins=await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=rotation-min]')].map(m=>m.textContent)`);
  assert.equal(mins.length,22+2,'every rostered player, DNP included');
  assert.ok(mins.includes('36:42')&&mins.filter(m=>m==='DNP').length===2);
  // Starters first, then a Bench row, in each team.
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=rotation-bench]').length`),2);
  // With nothing selected, the line under the chart is the key.
  const detail=`[...document.querySelectorAll('[data-testid=stint-detail]')].map(d=>d.textContent)`;
  assert.deepEqual(await browser.evaluate<string[]>(detail),Array(2).fill('Basket (bigger, more points) · Foul · Fifth foul · Hover or tap a bar or lineup for details'));
  const stint=await browser.evaluate<string>(`document.querySelector('[data-testid=stint]').getAttribute('aria-label')`);
  // Carlik Jones's first spell: 8 points, and Partizan outscored Zvezda by 10 in it.
  assert.equal(stint,'Carlik Jones: Q1 10:00 – Q1 05:29, 4:31, 8 points, +10');
  await browser.evaluate(`document.querySelector('[data-testid=stint]').click(),true`);
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=stint-detail]').textContent`),stint);
  // Plus/minus per player who played (the box score's own figure) and per lineup.
  const pm=await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=rotation-pm]')].map(m=>m.textContent)`);
  assert.equal(pm.length,22);
  assert.deepEqual(pm.slice(0,3),['+14','+10','−1']);
  // On/off: the team's margin with the player on court less without; "-" for the two who didn't play.
  const onOff=await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=rotation-onoff]')].map(m=>m.textContent)`);
  assert.deepEqual([onOff.slice(0,3),onOff.filter(v=>v==='-').length],[['+25','+17','−5'],2]);
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=lineups]').length`),2);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=lineup-pm]')].map(m=>m.textContent)`),['−2','−4','+4','+3','+3','−9','+4','−2','+2','+3']);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=lineup-score]')].map(m=>m.textContent)`),['9-11','8-12','9-5','7-4','8-5','9-18','8-4','6-8','8-6','9-6']);
  // Pointing at a lineup shades its stretches on court in its five's tracks and fades the other seven; leaving clears
  // it. A click keeps it until the next click.
  const lineup=`document.querySelector('[data-testid=lineup]')`;
  const shown=`({spans:document.querySelectorAll('[data-testid=lineup-span]').length,faded:document.querySelectorAll('[data-faded]').length,detail:document.querySelector('[data-testid=stint-detail]').textContent})`;
  type Shown={spans:number;faded:number;detail:string};
  await browser.evaluate(`${lineup}.dispatchEvent(new MouseEvent('mouseover',{bubbles:true,relatedTarget:document.body})),true`);
  assert.deepEqual(await waitFor<Shown>(browser,shown,v=>v.spans>0,5000,'a lineup shown on the chart'),{spans:10,faded:7,detail:'Pajola · Lakic · Vildoza · Hayes · Jones: 6:42 on court, 9-11, −2'});
  const out=`${lineup}.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})),true`;
  await browser.evaluate(out);
  await waitFor<Shown>(browser,shown,v=>v.spans===0&&v.faded===0,5000,'leaving the lineup clears it');
  await browser.evaluate(`${lineup}.click(),true`);
  await browser.evaluate(out);
  assert.equal((await waitFor<Shown>(browser,shown,v=>v.spans>0,5000,'a clicked lineup stays')).faded,7);
  assert.equal(await browser.evaluate<string>(`${lineup}.getAttribute('aria-pressed')`),'true');
  await browser.evaluate(`${lineup}.click(),true`);
  await waitFor<Shown>(browser,shown,v=>v.spans===0,5000,'a second click clears it');
  assert.ok(await browser.evaluate<number>(`document.querySelectorAll('[data-mark=basket]').length`)>40);
  assert.equal(await browser.evaluate<number>(scroll),0);
  // Both teams fit one screen: side by side on a wide desktop, stacked with lineups beside each chart on a laptop.
  const size=`(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();const [a,c]=[...document.querySelectorAll('[data-testid=rotations] > *')].map(p=>p.getBoundingClientRect());return {height:Math.round(b('[data-testid=rotations]').height),row:Math.round(b('[data-testid=rotation-row] > div').height),side:c.left>=a.right,clipped:[...document.querySelectorAll('[data-testid=rotations] .truncate[title]')].filter(e=>e.scrollWidth>e.clientWidth).length,scroll:${scroll}}})()`;
  type Size={height:number;row:number;side:boolean;clipped:number;scroll:number};
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  const wide=await waitFor<Size>(browser,size,v=>v.side,5000,'the two teams side by side at 1600 px');
  assert.ok(wide.height<=520&&wide.row===20&&wide.clipped===0&&wide.scroll===0,JSON.stringify(wide));
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
  const laptop=await waitFor<Size>(browser,size,v=>!v.side,5000,'the two teams stacked at 1366 px');
  // (720 px: the two Bench rows add 16 px each to a stack that was within 700.)
  assert.ok(laptop.height<=720&&laptop.row===20&&laptop.clipped===0&&laptop.scroll===0,JSON.stringify(laptop));
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no page-wide horizontal scroll at 390 px');
  // Phones: name and figures on one line, the bar under them; every figure fits the screen with no scroll box.
  const phone=await browser.evaluate<{right:number;boxes:number;below:boolean}>(`(()=>{const r=document.querySelector('[data-testid=rotation-row]');const on=r.querySelector('[data-testid=rotation-onoff]').getBoundingClientRect();return {right:Math.max(...[...document.querySelectorAll('[data-testid=rotation-onoff]')].map(e=>e.getBoundingClientRect().right)),boxes:[...document.querySelectorAll('[data-testid=rotations] *')].filter(e=>/auto|scroll/.test(getComputedStyle(e).overflowX)).length,below:r.lastElementChild.getBoundingClientRect().top>=on.bottom}})()`);
  assert.ok(phone.right<=390&&phone.boxes===0&&phone.below,JSON.stringify(phone));
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('team codes show as TV codes on every tab while plays and shots still attach to the right team',{skip,timeout:120000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 // Game 66 is PAR (TV PAR) against RED, whose TV code this season is CZV.
 const text=`document.body.innerText`;
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  await waitFor<string>(browser,text,v=>/\bCZV\b/.test(v),10000,'CZV on the dashboard');
  // Crvena zvezda's panels still have its key plays and shots, matched by the club code.
  assert.ok(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=key-plays]')[1].children.length`)>1);
  assert.ok(!(await browser.evaluate<string>(`document.querySelectorAll('[data-testid=shooting-panel]')[1].textContent`)).includes('Shots appear once'));
  for(const name of ['Dashboard','Overview','Box score','Game flow','Rotations','Play-by-play']){
   await tab(browser,name);
   await new Promise(r=>setTimeout(r,400));
   const page=await browser.evaluate<string>(text);
   assert.doesNotMatch(page,/\bRED\b/,`${name} shows no club code RED`);
   assert.match(page,/\bCZV\b/,`${name} shows CZV`);
  }
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the box score shows both teams on one desktop screen in both views, one team with a switch on a phone, and keeps the chosen view across tabs',{skip,timeout:120000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const visible=`[...document.querySelectorAll('[data-testid=box-table]')].filter(t=>t.offsetParent)`;
 const headers=`${visible}.map(t=>[...t.querySelectorAll('thead th')].map(th=>(th.querySelector('abbr,[data-testid=sort]')??th).textContent))`;
 // Each visible table's position and sideways scroll, the panel's height, and the page's sideways scroll.
 const fit=`(()=>{const tables=${visible};return {tables:tables.map(t=>({top:Math.round(t.getBoundingClientRect().top),overflow:t.parentElement.scrollWidth-t.parentElement.clientWidth})),height:tables[0].closest('section').getBoundingClientRect().height,page:document.documentElement.scrollWidth-document.documentElement.clientWidth};})()`;
 const press=(group:string,index:number)=>browser.evaluate(`[...document.querySelectorAll('[role=group][aria-label=${group}] button')][${index}].click(),true`);
 const size=(width:number,height:number,mobile=false)=>browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
 type Fit={tables:{top:number;overflow:number}[];height:number;page:number};
 const traditional=['MIN','PTS','2PT','3PT','FT','OREB','DREB','REB','AST','STL','BLK','TO','PF','PIR','+/−'];
 const advanced=['MIN','FG','FG%','eFG%','TS%','USG%','AST/TO','BLKA','FD','PIR'];
 try{
  await size(1600,900);
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  await tab(browser,'Box score');
  await waitFor<number>(browser,`${visible}.length`,v=>v===2,10000,'both teams');
  assert.deepEqual(await browser.evaluate<string[][]>(headers),[['PAR',...traditional],['CZV',...traditional]]);
  assert.equal(await browser.evaluate<boolean>(`!document.querySelector('[role=group][aria-label=Team]').offsetParent`),true,'no team switch on a desktop');
  // Game 66, PAR: short names, C. Jones's 26 the only marked points cell, Allman and Vildoza tied on steals, DNP rows last.
  const rows=`[...document.querySelector('[data-testid=box-table]').tBodies[0].rows].filter(r=>!r.matches('[data-testid=bench-row]'))`;
  const marked=(column:number)=>browser.evaluate<string[]>(`${rows}.filter(r=>r.cells[${column}].classList.contains('font-bold')).map(r=>r.cells[0].querySelector('[title]').textContent)`);
  assert.deepEqual(await marked(2),['C. Jones']);
  assert.deepEqual(await marked(10),['K. Allman','L. Vildoza']);
  assert.deepEqual(await browser.evaluate<string[][]>(`${rows}.slice(-2).map(r=>[...r.cells].slice(1).map(c=>c.textContent).filter(Boolean))`),[['DNP'],['DNP']]);
  assert.match(await browser.evaluate<string>(`${rows}.at(-1).cells[0].textContent`),/B\. Sy/);
  assert.equal(await browser.evaluate<string>(`${rows}.at(-1).cells[0].querySelector('[title]').title`),'Bandja Sy');
  // Zeros are muted; the totals row leaves its minutes cell empty.
  assert.ok(await browser.evaluate<boolean>(`${rows}.flatMap(r=>[...r.cells]).filter(c=>c.textContent==='0'||c.textContent==='0/0').every(c=>c.classList.contains('text-base-content/45'))`));
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=box-table] tfoot td:nth-child(2)').textContent`),'');
  // The legend sits behind the info mark by the title.
  assert.match(await browser.evaluate<string>(`document.querySelector('[role=tabpanel] [data-testid=panel-note]').textContent`),/On court/);
  // The starters, then a Bench row, then the bench; no on-court dots once the game is final (the feed keeps its last
  // lineup); each table's corner names its team and points.
  const order=`[...document.querySelector('[data-testid=box-table]').tBodies[0].rows].map(r=>r.matches('[data-testid=bench-row]')?'Bench':r.cells[0].querySelector('[title]').textContent)`;
  const usual=['C. Jones','E. Thompson','N. Tanaskovic','A. Pajola','J. Lauvergne','Bench','K. Allman','L. Vildoza','L. Stevens','K. Hayes','A. Lakic','M. Nakic','B. Sy'];
  assert.deepEqual(await browser.evaluate<string[]>(order),usual);
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=box-table] [aria-label="On court"]').length`),0,'no dots at Final');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=box-team]')].map(e=>e.textContent)`),['Partizan Mozzart Bet Belgrade · 85','Crvena Zvezda Meridianbet Belgrade · 82']);
  // PF: amber at 4 fouls, red with a title for L. Stevens, fouled out.
  const pf=await browser.evaluate<string[]>(`${rows}.filter(r=>r.cells[13]?.className.match(/text-(error|warning)/)).map(r=>r.cells[0].querySelector('[title]').textContent+' '+r.cells[13].textContent+' '+r.cells[13].className.match(/text-(error|warning)/)[1]+(r.cells[13].title?' '+r.cells[13].title:''))`);
  assert.deepEqual(pf,['E. Thompson 4 warning','N. Tanaskovic 4 warning','L. Stevens 5 error Fouled out','A. Lakic 4 warning']);
  // Sorting: PTS sorts both tables highest first, hides the Bench row, and marks the heading; again restores the order.
  const sortBy=(label:string)=>browser.evaluate(`[...document.querySelector('[data-testid=box-table]').querySelectorAll('[data-testid=sort]')].find(b=>b.textContent.startsWith('${label}')).click(),true`);
  await sortBy('PTS');
  const sorted=await waitFor<string[]>(browser,order,v=>v[0]==='C. Jones'&&!v.includes('Bench'),5000,'sorted by points');
  assert.deepEqual(sorted.slice(0,3),['C. Jones','L. Stevens','K. Hayes']);
  assert.deepEqual(sorted.slice(-2),['M. Nakic','B. Sy'],'who did not play stays last');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=box-table] th[aria-sort=descending]')].map(t=>t.textContent)`),['PTS ▼','PTS ▼']);
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=box-table] td[data-changed]').length`),0,'sorting highlights nothing');
  await sortBy('PTS');
  await waitFor<string[]>(browser,order,v=>v.join()===usual.join(),5000,'the usual order again');
  for(const [width,height,side] of [[1600,900,true],[1366,768,false]] as const){
   await size(width,height);
   for(const view of [0,1]){
    await press('Statistics',view);
    const {tables,height:panel,page}=await browser.evaluate<Fit>(fit);
    assert.equal(tables.length,2);
    assert.equal(tables[0].top===tables[1].top,side,`${width}: ${side?'side by side':'stacked'}`);
    assert.ok(panel<=height,`${width}x${height}, view ${view}: panel ${panel}px tall`);
    assert.deepEqual(tables.map(t=>t.overflow),[0,0],`${width}, view ${view}: no sideways table scroll`);
    assert.equal(page,0);
   }
  }
  assert.deepEqual(await browser.evaluate<string[][]>(headers),[['PAR',...advanced],['CZV',...advanced]]);
  // Nothing to divide by (and the totals' plus-minus) reads as a plain "-", never an em dash, in both views.
  for(const view of [1,0]){
   await press('Statistics',view);
   const dashes=await browser.evaluate<{em:number,plain:number}>(`(()=>{const cells=[...document.querySelectorAll('[data-testid=box-table] td')];return {em:cells.filter(c=>c.textContent.includes('—')).length,plain:cells.filter(c=>c.textContent==='-').length}})()`);
   assert.equal(dashes.em,0,`view ${view}: no em dashes`);
   assert.ok(dashes.plain>0,`view ${view}: plain dashes shown`);
  }
  await press('Statistics',1);
  // Both views at 1024 px: the tables may scroll inside the panel, the page may not.
  await size(1024,672);
  for(const view of [0,1]){
   await press('Statistics',view);
   assert.equal((await browser.evaluate<Fit>(fit)).page,0,`1024, view ${view}: no page scroll`);
  }
  // A phone shows one team, chosen with the switch.
  await size(390,844,true);
  await waitFor<number>(browser,`${visible}.length`,v=>v===1,5000,'one table on a phone');
  assert.equal((await browser.evaluate<Fit>(fit)).page,0,'no page scroll at 390 px');
  await press('Team',1);
  assert.deepEqual((await browser.evaluate<string[][]>(headers)).map(h=>h[0]),['CZV']);
  // On a phone the Traditional view reads MIN, PTS, REB, and AST first; PIR stays before +/− as on a desktop.
  await press('Statistics',0);
  assert.deepEqual((await browser.evaluate<string[][]>(headers))[0],['CZV','MIN','PTS','REB','AST','2PT','3PT','FT','OREB','DREB','STL','BLK','TO','PF','PIR','+/−']);
  // Scrolled sideways, the Bench label stays in the frozen name column with the player names.
  const benchLeft=`(()=>{const t=${visible}[0];return Math.round(t.querySelector('[data-testid=bench-row] td').getBoundingClientRect().left-t.parentElement.getBoundingClientRect().left)})()`;
  const before=await browser.evaluate<number>(benchLeft);
  await browser.evaluate(`(${visible}[0].parentElement.scrollLeft=200),true`);
  assert.ok(await browser.evaluate<number>(`${visible}[0].parentElement.scrollLeft`)>0,'the table scrolls');
  assert.equal(await browser.evaluate<number>(benchLeft),before,'the Bench label stays put');
  await press('Statistics',1);
  // A final game: switching view and team changed nothing, so nothing is highlighted.
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=box-table] td[data-changed]').length`),0);
  await tab(browser,'Dashboard');
  await tab(browser,'Box score');
  await waitFor<string[][]>(browser,headers,v=>v[0]?.includes('USG%'),5000,'the Advanced view kept');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('on a desktop a stopped scroll with the dashboard nearly in place settles it back; scrolling away is left alone',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const top=`Math.round(document.querySelector('[data-testid=dashboard]').getBoundingClientRect().top)`;
 const wheel=(deltaY:number)=>browser.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:720,y:450,deltaX:0,deltaY});
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<number>(browser,`document.querySelector('[data-testid=dashboard]')?${top}:-1`,v=>Math.abs(v-12)<=1,30000,'the dashboard at rest');
  // snapDelta accepts a 1px rest tolerance, including browser scroll rounding.
  // A wheel nudge of 8% either way settles back to rest.
  await wheel(72);
  await waitFor<number>(browser,top,v=>Math.abs(v-12)<=1,5000,'the dashboard back after a nudge down');
  await wheel(-72);
  await waitFor<number>(browser,top,v=>Math.abs(v-12)<=1,5000,'the dashboard back after a nudge up');
  // Scrolled well up to the games strip: it stays there.
  await wheel(-500);
  await waitFor<number>(browser,top,v=>v>300,5000,'scrolled up');
  await new Promise(r=>setTimeout(r,800));
  assert.ok(await browser.evaluate<number>(top)>300,'not pulled back from the strip');
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('on the narrowest and a wide desktop the longest team names stay whole inside the dashboard scoreboard, clear of the period table',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record','--games','66']);
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  for(const [width,height] of [[1024,672],[1880,900]]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard-header] [data-testid=period-scores]')&&innerWidth===${width}`,v=>v,30000,`the dashboard scoreboard at ${width}px`);
   // Game 66 has two of the longest names in the league; each is whole (not clipped), inside the panel, above the table,
   // and broken only between words (each word's text lies on one line).
   const names=await browser.evaluate<{text:string;title:string;inside:boolean;clear:boolean;whole:boolean;split:string[]}[]>(`(()=>{const sb=document.querySelector('[data-testid=dashboard-header] section').getBoundingClientRect(),table=document.querySelector('[data-testid=period-scores]').parentElement.getBoundingClientRect();return [...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=team-name]')].map(n=>{const r=n.getBoundingClientRect(),node=n.querySelector('[data-testid=name-full]').firstChild,split=[];for(const m of node.textContent.matchAll(/\\S+/g)){const range=document.createRange();range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);if(new Set([...range.getClientRects()].map(c=>Math.round(c.top))).size>1)split.push(m[0])}return {text:node.textContent,title:n.title,inside:r.left>=sb.left&&r.right<=sb.right,clear:r.bottom<=table.top,whole:n.scrollHeight<=n.clientHeight&&n.scrollWidth<=n.clientWidth,split}})})()`);
   assert.deepEqual(names.map(n=>n.text),['Partizan Mozzart Bet Belgrade','Crvena Zvezda Meridianbet Belgrade']);
   assert.deepEqual(names.map(n=>n.title),['PARTIZAN MOZZART BET BELGRADE','CRVENA ZVEZDA MERIDIANBET BELGRADE']);
   for(const n of names)assert.ok(n.inside&&n.clear&&n.whole&&n.split.length===0,`${width}px: ${JSON.stringify(n)}`);
   // Each Key players panel's totals: a small table, labels over values, inside its panel.
   assert.deepEqual(await browser.evaluate<string[][]>(`[...document.querySelectorAll('[data-testid=team-line]')].map(t=>[...t.querySelectorAll('thead th')].map(h=>h.textContent))`),
    [0,1].map(()=>['FG','3P','REB','AST','STL','BLK','TO']));
   assert.ok(await browser.evaluate<boolean>(`[...document.querySelectorAll('[data-testid=team-line]')].every(t=>{const r=t.getBoundingClientRect(),p=t.closest('[data-testid=dashboard-panel]').getBoundingClientRect();return t.querySelectorAll('tbody td').length===7&&r.left>=p.left&&r.right<=p.right})`),`${width}px: the totals fit their panels`);
  }
  // The column headings are for screen readers only, and timeouts are not headed TO.
  assert.ok(await browser.evaluate<boolean>(`[...document.querySelectorAll('[data-testid=team-column-heading]')].every(h=>h.textContent.length>0&&h.getBoundingClientRect().height<=1)`));
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=period-scores] thead th')].slice(-2).map(t=>t.textContent)`),['FLS','TOUT']);
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('an unreadable schedule shows the schedule warning above the game',{skip,timeout:90000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3'],{env:{MOCK_SCHEDULE:'fail',MOCK_UPSTREAM_PATTERN:'change,same'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-48`});
  const text=await waitFor<string>(browser,`document.querySelector('[data-testid=service-alert]')?.textContent??''`,v=>v.length>0,30000,'the schedule warning');
  assert.equal(text,"Today's games can't be loaded right now.");
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=service-alert]').className`),/text-warning/);
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('a 429 on the schedule shows the halt in plain words, with no game data',{skip,timeout:90000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3'],{env:{MOCK_SCHEDULE:'429'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  const text=await waitFor<string>(browser,`document.querySelector('[data-testid=service-alert]')?.textContent??''`,v=>v.length>0,30000,'the halt alert');
  assert.equal(text,'Live data is unavailable right now. Scores shown are the last ones received.');
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=service-alert]').className`),/text-error/);
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=service-alert]').getAttribute('role')`),'alert');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=service-alert]').length`),1,'one alert, no second per-game one');
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('--auto with no game in the window shows the next round, "No live games", and no game cards',{skip,timeout:90000},async()=>{
 // Games 60 and 61 (round 9, as every mock game) start about 2.3 and 3.5 days on, so on two days; the clubs list gives
 // them TV codes (CZV, BAY) and crests. The mock's 2027 game has no round in this round.
 const server=await startServer(['--live','--auto','--no-log','--no-record','--interval','3'],{env:{MOCK_SCHEDULE:'{"60":200000,"61":300000}',MOCK_CLUBS:'list'}});
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  const text=(selector:string)=>`document.querySelector('${selector}')?.textContent??''`;
  await waitFor<string>(browser,text('[data-testid=next-countdown]'),v=>v.length>0,30000,'the next game day panel');
  // The page is connected and simply has no game to stream.
  await waitFor<string>(browser,text('[data-testid=connection]'),v=>v==='No live games',10000,'the header label');
  const label=(d:Date)=>d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  const time=(d:Date)=>d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
  const start=new Date(Date.now()+200000*1000),second=new Date(Date.now()+300000*1000);
  const day=label(start);
  assert.equal(await browser.evaluate<string>(text('[data-testid=next-title]')),'Round 9');
  assert.match(await browser.evaluate<string>(text('[data-testid=next-countdown]')),/^First tip-off in 2 d \d\d h \d\d m$/);
  // The round's games under each of its days.
  const rows=`[...document.querySelectorAll('[data-testid=next-day]')].map(d=>[d.querySelector('[data-testid=next-day-label]').textContent,...[...d.querySelectorAll('[data-testid=next-game]')].map(r=>[r.querySelector('time').textContent,...[...r.querySelectorAll('[data-testid=next-name]')].map(n=>n.textContent)].join(' '))])`;
  const teams='Crvena Zvezda Meridianbet Belgrade FC Bayern Munich';
  assert.deepEqual(await browser.evaluate<string[][]>(rows),[[day,`${time(start)} ${teams}`],[label(second),`${time(second)} ${teams}`]]);
  // The heading: the season and next round, today, and the next game day.
  assert.deepEqual(await browser.evaluate<string[]>(`['eyebrow','title','subline'].map(t=>document.querySelector('[data-testid=page-'+t+']')?.textContent??'')`),
   ['EuroLeague 2026-27 · Round 9',`${new Date().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'})}.`,`No games today · next on ${day}`]);
  // Phones show the TV codes; nothing scrolls sideways at 320 px.
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await waitFor<string>(browser,`[...document.querySelectorAll('[data-testid=next-code]')].filter(n=>n.offsetWidth).map(n=>n.textContent).join()`,v=>v==='CZV,BAY,CZV,BAY',5000,'TV codes on a phone');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:2,mobile:true});
  await waitFor<number>(browser,`document.documentElement.scrollWidth-document.documentElement.clientWidth`,v=>v<=0,5000,'no sideways scroll at 320 px');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=game-tile],[data-testid=service-alert]').length`),0);
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});


test('team column headings keep all detail actions and recording metadata follows seeks',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  // The dev build lists Source health last (the production page never has it: see the restart test).
  const tabNames=`[...document.querySelectorAll('[data-testid=tabs] [role=tab]')].map(t=>t.firstChild.textContent)`;
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('#tab-source-health')`,v=>v,30000,'the Source health tab');
  assert.equal((await browser.evaluate<string[]>(tabNames)).at(-1),'Source health');
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,30000,'dashboard');
  for(const side of ['home','away'])for(const [name,opens] of [['key-players','Box score'],['key-plays','Play-by-play'],['shooting','Shooting']]){
   await openTab(browser,side+'-'+name,opens);
   await tab(browser,'Dashboard');
   await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,5000,'dashboard');
  }
  for(const width of [1440,390]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
   assert.ok(await browser.evaluate<boolean>(`document.documentElement.scrollWidth<=document.documentElement.clientWidth`),'no horizontal page overflow');
   await browser.evaluate(`document.querySelector('[data-testid=dashboard]').scrollIntoView(),true`);
   const shot=await browser.send('Page.captureScreenshot',{format:'png'});
   writeFileSync(join(tmpdir(),`jmp-header-cleanup-${width}.png`),Buffer.from(shot.data,'base64'));
  }
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=dashboard-shooting-switch]').length`),1);
  await browser.evaluate(`document.querySelector('[data-testid=lead-chart]').focus(),true`);
  await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Home'});
  await waitFor<string>(browser,`document.querySelector('[data-testid=lead-readout]').textContent`,v=>v.startsWith('0 min'),5000,'keyboard chart readout');
  await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight'});
  assert.notEqual(await browser.evaluate<string>(`document.querySelector('[data-testid=lead-chart]').getAttribute('aria-valuenow')`),'0');
  await tab(browser,'Source health');
  const recorded=`document.querySelector('[data-testid=recorded-at]').textContent`;
  const before=await browser.evaluate<string>(recorded);
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Final state').click(),true`);
  await waitFor<string>(browser,recorded,v=>v!==before,5000,'recording timestamp after seek');
  // The data checks follow the moment shown: at the final state every check passes, so there is no badge.
  const results=`[...document.querySelectorAll('[data-testid=data-checks] li')].map(l=>l.dataset.check+':'+l.dataset.result)`;
  await waitFor<string[]>(browser,results,v=>v.length===9&&v.every(r=>r.endsWith(':pass')),5000,'every check passing at the final state');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=health-summary] b').textContent`),'All clear');
  assert.equal(await browser.evaluate<boolean>(`!!document.querySelector('[data-testid=health-badge]')`),false);
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('below a desktop the dashboard is one card per topic with both teams: leaders, a merged key plays feed, and one court on a phone',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const size=(width:number)=>browser.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:false});
 const inCard=(name:string,selector:string)=>`[...document.querySelectorAll('[data-panel=${name}] ${selector}')]`;
 const chips=`${inCard('key-plays','[data-testid=team-chip]')}.map(c=>c.textContent)`;
 const pick=(group:string,label:string)=>browser.evaluate(`[...document.querySelectorAll('[data-testid=${group}] button')].find(b=>b.textContent===${JSON.stringify(label)}).click(),true`);
 const courts=`[...document.querySelectorAll('[data-testid=shooting-side]')].filter(s=>s.checkVisibility()).map(s=>s.dataset.side)`;
 // Long enough for an IntersectionObserver callback and a render, so a check for no change means something.
 const settleFrames=(b:Browser)=>b.evaluate(`new Promise(r=>setTimeout(()=>r(true),300))`);
 try{
  await size(390);
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,30000,'dashboard');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Final state').click(),true`);
  await waitFor<string>(browser,`document.querySelector('[data-testid=score]').textContent`,v=>v.startsWith('85:82'),10000,'the final score');
  // The scoreboard, then the four cards in order.
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=dashboard]').dataset.layout`),'cards');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=dashboard] > *')].map(e=>e.dataset.testid==='dashboard-header'?'scoreboard':e.dataset.panel)`),
   ['scoreboard','leaders','key-plays','shooting','score-evolution']);
  // The period table fits a 320 px phone without scrolling, overtime included, and carries no unplayed OT column.
  await size(320);
  await waitFor<boolean>(browser,`innerWidth===320`,v=>v,5000,'320 px');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=period-scores] thead th')].slice(1).map(t=>t.textContent)`),['Q1','Q2','Q3','Q4','OT1','TOT','FLS','TOUT']);
  assert.equal(await browser.evaluate<boolean>(`(()=>{const t=document.querySelector('[data-testid=period-scores]');return t.getBoundingClientRect().width<=t.parentElement.clientWidth&&!/auto|scroll/.test(getComputedStyle(t.parentElement).overflowX)})()`),true);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=team-name]')].map(n=>n.innerText.trim())`),['PAR','CZV']);
  await size(390);
  // Leaders: three rows, each with both teams' leader, and both teams' totals.
  assert.equal(await browser.evaluate<number>(`${inCard('leaders','[data-testid=leader-row]')}.length`),3);
  assert.deepEqual(await browser.evaluate<string[]>(`${inCard('leaders','[data-testid=team-line] tbody th')}.map(t=>t.textContent)`),['PAR','CZV']);
  // Key plays: at most five rows from both teams, whole, with nothing scrolling inside the card.
  const both=await browser.evaluate<string[]>(chips);
  assert.ok(both.length>0&&both.length<=5,`${both.length} rows`);
  assert.equal(await browser.evaluate<boolean>(`(()=>{const k=document.querySelector('[data-panel=key-plays] [data-testid=key-plays]');return k.scrollHeight<=k.clientHeight+1&&!/auto|scroll/.test(getComputedStyle(k).overflowY)})()`),true);
  await pick('key-plays-filter','CZV');
  await waitFor<string[]>(browser,chips,v=>v.length>0&&v.every(c=>c==='CZV'),5000,'only CZV key plays');
  await pick('key-plays-filter','PAR');
  await waitFor<string[]>(browser,chips,v=>v.length>0&&v.every(c=>c==='PAR'),5000,'only PAR key plays');
  await pick('key-plays-filter','All');
  await waitFor<string[]>(browser,chips,v=>v.join()===both.join(),5000,'both teams again');
  // Shooting: one court on a phone, chosen by the team switch; the Zones/Shots switch is in the card.
  assert.deepEqual(await browser.evaluate<string[]>(courts),['home']);
  await pick('shooting-team','CZV');
  await waitFor<string[]>(browser,courts,v=>v.join()==='away',5000,'the CZV court');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=zone-court][data-turned],[data-testid=shot-court][data-turned]').length`),0,'a single court is not turned');
  assert.equal(await browser.evaluate<number>(`${inCard('shooting','[data-testid=dashboard-shooting-switch]')}.length`),1);
  await pick('dashboard-shooting-switch','Shots');
  await waitFor<string[]>(browser,`[...document.querySelectorAll('[data-testid=shooting-panel]')].map(p=>p.dataset.view)`,v=>v.join()==='shots,shots',5000,'both courts on shots');
  // The pinned mini score: none while the scoreboard shows; once it has scrolled away under the header, the header
  // carries the score, and a tap brings the scoreboard back below the header.
  const mini=`(()=>{const b=document.querySelector('[data-testid=mini-score-bar]');return b?.dataset.shown&&b.checkVisibility({visibilityProperty:true})?b.textContent:''})()`;
  assert.match(await browser.evaluate<string>(`getComputedStyle(document.querySelector('[data-testid=mini-score-bar]')).transitionProperty`),/opacity/,'the mini score fades');
  await browser.evaluate(`document.querySelector('[data-testid=dashboard-header]').scrollIntoView({block:'center'}),true`);
  await settleFrames(browser);
  assert.equal(await browser.evaluate<string>(mini),'');
  await browser.evaluate(`scrollBy(0,document.querySelector('[data-testid=dashboard-header]').getBoundingClientRect().bottom+200),true`);
  assert.match(await waitFor<string>(browser,mini,v=>v!=='',5000,'the mini score'),/^PAR85–82CZV· Final$/);
  await browser.evaluate(`document.querySelector('[data-testid=mini-score]').click(),true`);
  await waitFor<string>(browser,mini,v=>v==='',5000,'the mini score to go');
  await waitFor<boolean>(browser,`document.querySelector('[data-testid=mini-score-bar]').checkVisibility({visibilityProperty:true})`,v=>!v,5000,'the hidden mini score, which cannot take focus');
  assert.equal(await browser.evaluate<boolean>(`(()=>{const b=document.querySelector('[data-testid=dashboard-header]').getBoundingClientRect(),h=document.querySelector('header').getBoundingClientRect();return b.top>=h.bottom&&b.top<innerHeight})()`),true,'the scoreboard is back in view below the header');
  assert.equal(await browser.evaluate<string>(`document.activeElement.dataset.from`),'header');
  // Each card's button opens its tab, scrolled into view below the sticky header.
  for(const [from,opens] of [['leaders','Box score'],['key-plays','Play-by-play'],['shooting','Shooting'],['score-evolution','Game flow']]){
   await openTab(browser,from,opens);
   assert.equal(await browser.evaluate<boolean>(`(()=>{const t=document.querySelector('[data-testid=tabs]').getBoundingClientRect(),h=document.querySelector('header').getBoundingClientRect();return t.top>=h.bottom-1&&t.top<innerHeight})()`),true,`the tab strip in view after ${from}`);
   await tab(browser,'Dashboard');
   await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,5000,'dashboard');
  }
  // Every tab pins the score: on Box score the bar shows once its scoreboard has scrolled away, and a tap brings the
  // scoreboard back below the header and focuses it.
  await tab(browser,'Box score');
  await waitFor<boolean>(browser,`!document.querySelector('[data-testid=dashboard]')&&!!document.querySelector('[data-testid=scoreboard]')`,v=>v,5000,'the Box score tab');
  await browser.evaluate(`scrollTo(0,0),true`);
  await settleFrames(browser);
  assert.equal(await browser.evaluate<string>(mini),'');
  await browser.evaluate(`scrollBy(0,document.querySelector('[data-testid=scoreboard]').getBoundingClientRect().bottom+200),true`);
  assert.match(await waitFor<string>(browser,mini,v=>v!=='',5000,'the mini score on Box score'),/^PAR85–82CZV· Final$/);
  await browser.evaluate(`document.querySelector('[data-testid=mini-score]').click(),true`);
  await waitFor<string>(browser,mini,v=>v==='',5000,'the mini score to go on Box score');
  assert.equal(await browser.evaluate<string>(`document.activeElement.dataset.testid`),'scoreboard');
  assert.equal(await browser.evaluate<boolean>(`(()=>{const b=document.querySelector('[data-testid=scoreboard]').getBoundingClientRect(),h=document.querySelector('header').getBoundingClientRect();return b.top>=h.bottom-1&&b.top<innerHeight})()`),true,'the Box score scoreboard back in view below the header');
  // Play-by-play adds the newest play as a second line, and the period heading being read sticks below the bar.
  await tab(browser,'Play-by-play');
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=pbp-period]').length`,n=>n>0,5000,'the play-by-play periods');
  await browser.evaluate(`scrollBy(0,document.querySelector('[data-testid=scoreboard]').getBoundingClientRect().bottom+600),true`);
  const latest=await waitFor<string>(browser,`(()=>{const l=document.querySelector('[data-testid=mini-latest]');return l?.checkVisibility({visibilityProperty:true})?l.textContent:''})()`,v=>v!=='',5000,'the latest play in the bar');
  assert.match(latest,/^(Q\d|OT\d) · /);
  await settleFrames(browser);
  assert.equal(await browser.evaluate<boolean>(`(()=>{const b=document.querySelector('[data-testid=mini-score-bar]').getBoundingClientRect();return !!document.elementFromPoint(innerWidth/2,b.bottom+4)?.closest('[data-testid=pbp-period]')})()`),true,'a period heading just below the bar');
  await tab(browser,'Dashboard');
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,5000,'dashboard');
  // A tablet shows both courts side by side, without the team switch; a desktop keeps the team columns.
  await size(768);
  await waitFor<string[]>(browser,courts,v=>v.join()==='home,away',5000,'both courts at 768 px');
  assert.deepEqual(await browser.evaluate<boolean[]>(`[...document.querySelectorAll('[data-testid=shooting-side]')].map(s=>!!s.querySelector('[data-turned]'))`),[false,true],'side by side, the away court is turned');
  assert.equal(await browser.evaluate<boolean>(`document.querySelector('[data-testid=shooting-team]').checkVisibility()`),false);
  await size(1440);
  await waitFor<string>(browser,`document.querySelector('[data-testid=dashboard]').dataset.layout??'columns'`,v=>v==='columns',5000,'the desktop layout');
  assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-panel=home-key-plays],[data-panel=away-key-plays]').length`),2);
  // A desktop never pins the score: its header scrolls away with the page.
  await browser.evaluate(`scrollTo(0,document.documentElement.scrollHeight),true`);
  await settleFrames(browser);
  assert.equal(await browser.evaluate<string>(mini),'');
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('on a desktop the away court is turned with upright labels, and Key plays rows fill their panel',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 // Each text's on-screen direction: [a, b] of its transform to the screen, rounded (1,0 is upright; 0,1 reads downward).
 const directions=(side:string)=>`[...document.querySelectorAll('[data-panel=${side}-shooting] svg text')].map(t=>{const m=t.getScreenCTM();return [Math.round(m.a/Math.hypot(m.a,m.b)),Math.round(m.b/Math.hypot(m.a,m.b))].join()})`;
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-panel=away-shooting] [data-testid=zone-court]')`,v=>v,30000,'the dashboard courts');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Final state').click(),true`);
  await waitFor<number>(browser,`document.querySelectorAll('[data-panel=away-shooting] svg text').length`,n=>n>2,10000,'zone labels');
  // Only the away court is turned: its floor turns 180 degrees, and its labels read like the home court's.
  assert.deepEqual(await browser.evaluate<boolean[]>(`['home','away'].map(s=>!!document.querySelector('[data-panel='+s+'-shooting] [data-turned]'))`),[false,true]);
  const home=await browser.evaluate<string[]>(directions('home')),away=await browser.evaluate<string[]>(directions('away'));
  assert.ok(away.length>2,'labels on the away court');
  assert.deepEqual([...new Set(away)].sort(),[...new Set(home)].sort(),'upright zone numbers and a downward Backcourt label on both courts');
  // The turned court's basket is on the right, the home court's on the left: the rim (the smallest drawn circle).
  assert.deepEqual(await browser.evaluate<boolean[]>(`['home','away'].map(s=>{const f=document.querySelector('[data-panel='+s+'-shooting] figure').getBoundingClientRect(),rim=[...document.querySelectorAll('[data-panel='+s+'-shooting] svg circle')].filter(c=>!c.closest('defs')&&c.getBoundingClientRect().width>0).map(c=>c.getBoundingClientRect()).sort((a,b)=>a.width-b.width)[0];return rim.left+rim.width/2>f.left+f.width/2})`),[false,true]);
  // The shot chart turns too.
  await browser.evaluate(`[...document.querySelectorAll('[data-testid=dashboard-shooting-switch] button')].find(b=>b.textContent==='Shots').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-panel=away-shooting] [data-testid=shot-court][data-turned]')`,v=>v,5000,'the turned shot chart');
  // At 1920 x 1080 the Key plays rows stretch to the list's bottom: no empty strip under the last whole row.
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await waitFor<boolean>(browser,`innerWidth===1920`,v=>v,5000,'1920 px');
  await new Promise(r=>setTimeout(r,300));
  const gaps=await browser.evaluate<number[]>(`[...document.querySelectorAll('[data-testid=key-plays]')].map(l=>{const rows=[...l.querySelectorAll('[data-testid=event-row]')],h=l.getBoundingClientRect().height,per=rows[0].getBoundingClientRect().height,whole=Math.round(h/per);return Math.abs(h-whole*per)})`);
  assert.equal(gaps.length,2);
  for(const g of gaps)assert.ok(g<=2,`${g} px left under the last whole row`);
  // Score evolution keeps its size after it is replaced by "Not available yet" and comes back (it used to stay at a
  // 200 x 150 frame, measured from the removed box).
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  const chartWidth=`(()=>{const c=document.querySelector('[data-testid=lead-chart]');return c?Number(c.getAttribute('viewBox').split(' ')[2]):0})()`;
  const seek=(at:number)=>browser.evaluate(`(()=>{const s=document.querySelector('input[type=range]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,String(Math.round(Number(s.min)+(Number(s.max)-Number(s.min))*${at})));s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await seek(0.5);
  const full=await waitFor<number>(browser,chartWidth,w=>w>400,5000,'the chart at full width');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Pregame').click(),true`);
  await waitFor<number>(browser,chartWidth,w=>w===0,5000,'no chart before tip-off');
  await seek(0.5);
  await waitFor<number>(browser,chartWidth,w=>w===full,5000,`the chart back at ${full} wide`);
  // The score's colon: two dots centred on the digits (their ink, measured from the font), and the text keeps ":".
  const colonOffset=`(()=>{const digit=document.querySelector('[data-testid=score] strong > span'),cs=getComputedStyle(digit),c=document.createElement('canvas').getContext('2d');c.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;const m=c.measureText('0123456789');const probe=document.createElement('span');probe.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';digit.appendChild(probe);const base=probe.getBoundingClientRect().top;probe.remove();const dots=[...document.querySelectorAll('[data-testid=score-colon] [aria-hidden] > span')].map(d=>d.getBoundingClientRect());return (dots[0].top+dots[1].bottom)/2-(base-(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2)})()`;
  const offset=await browser.evaluate<number>(colonOffset);
  assert.ok(Math.abs(offset)<=2,`the colon is ${offset.toFixed(1)} px off the digits' centre`);
  assert.match(await browser.evaluate<string>(`document.querySelector('[data-testid=score] strong').textContent`),/^\d+:\d+$/);
  // Before Header arrives (playback's pregame, once the box score is in): the box score's team names, and short labels
  // rather than full names in the quarters table.
  const early=await browser.evaluate<{th:string[];names:string[]}|null>(`(async()=>{const s=document.querySelector('input[type=range]'),min=Number(s.min),max=Number(s.max);for(let f=0.002;f<0.25;f+=0.004){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,String(Math.round(min+(max-min)*f)));s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,150));const th=[...document.querySelectorAll('[data-testid=period-scores] tbody th')].map(t=>t.textContent);if(th.length&&/Upcoming/.test(document.querySelector('[data-testid=dashboard-header]').textContent))return {th,names:[...document.querySelectorAll('[data-testid=team-name]')].map(n=>n.innerText.trim())}}return null})()`);
  assert.ok(early,'a moment with the box score but no Header');
  assert.deepEqual(early.th,['Home','Away']);
  assert.deepEqual(early.names,['Partizan Mozzart Bet Belgrade','Crvena Zvezda Meridianbet Belgrade']);
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
test('the Shooting tab fits one screen with a centre column, and its period and player filters work in both views',{skip,timeout:120000},async()=>{
 const server=await startServer(['--no-log','--no-record','--games','66,86']);
 const browser=await launchBrowser(chrome!);
 const recorded=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
 const store=new GameStore(recorded.season,recorded.game,'playback');for(const e of recorded.events)store.apply(e);
 const d=store.state.data,h=d.header!;
 const fgs=d.points!.filter(isFieldGoal);
 const codes=[h.homeCode,h.awayCode];
 const located=(i:number,period:string|null,player:string|null)=>selectShots(fgs,codes[i],period,player).filter(hasLocation).length;
 // The team line: 2PT, 3PT, FT (from play-by-play), and eFG%.
 const figures=(i:number,period:string|null,player:string|null)=>{const f=shootingFigures(selectShots(fgs,codes[i],period,player));return [shootingLine(f.two),shootingLine(f.three),shootingLine(freeThrows(d.playbyplay!.plays,codes[i],period,player)),f.efg==='-'?'-':f.efg+'%'];};
 const player=shooters(fgs,h.homeCode,'Q1')[0].player;
 const scroll=`document.documentElement.scrollWidth-document.documentElement.clientWidth`;
 const panel=`document.querySelector('[data-testid=shooting-centre]').closest('section')`;
 const courts=(view:string)=>view==='Chart'?`[...document.querySelectorAll('[data-testid=shot-chart] [data-testid=shot-court]')]`:`[...document.querySelectorAll('[data-testid=zone-courts] [data-testid=zone-court]')]`;
 const counts=(view:string)=>view==='Chart'
  ?`${courts(view)}.map(c=>c.querySelectorAll('[data-testid=shot-markers] > *').length)`
  :`${courts(view)}.map(c=>[...c.querySelectorAll('table tbody tr td:nth-child(2)')].reduce((n,td)=>n+Number(td.textContent.split('/')[1]),0))`;
 const header=(i:number)=>browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=team-shooting]')[${i}].querySelectorAll('dd')].map(d=>d.textContent)`);
 const note=`document.querySelector('[data-testid=panel-note]').textContent`;
 const click=(selector:string,label:string)=>browser.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent===${JSON.stringify(label)}).click(),true`);
 try{
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
  await tab(browser,'Shooting');
  // Before tip-off: only the empty panel, no sections and no stray "0" beneath it.
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Pregame').click(),true`);
  await waitFor<string>(browser,`document.querySelector('[data-testid=shooting-tab]')?.innerText??''`,v=>v.includes('Shot zones appear once shots are recorded.'),10000,'the empty Shooting tab at Pregame');
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelector('[data-testid=shooting-tab]').childNodes].map(n=>n.nodeName)`),['SECTION']);
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state')).click(),true`);
  await waitFor<string[]>(browser,`[...document.querySelectorAll('[data-testid=shooting-periods] button')].map(b=>b.textContent)`,v=>v.join()==='All,Q1,Q2,Q3,Q4,OT1',10000,'the period chips');
  for(const view of ['Zones','Chart']){
   await click('[data-testid=shooting-switch] button',view);
   await waitFor<number>(browser,`${courts(view)}.length`,n=>n===2,5000,`two ${view} courts`);
   // One screen: the panel within its target, the courts level, the centre column between them, one-line headers.
   for(const [width,height,limit] of [[1600,900,640],[1366,768,580]]){
    await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await waitFor<number>(browser,`Math.round(${panel}.getBoundingClientRect().height)`,v=>v<=limit,5000,`${view} within ${limit} px at ${width} x ${height}`);
    const [a,b,c]=await browser.evaluate<number[][]>(`[...${courts(view)},document.querySelector('[data-testid=shooting-centre]')].map(e=>{const r=e.getBoundingClientRect();return [r.left,r.right,r.top]})`);
    assert.equal(a[2],b[2],'the courts are level');
    assert.ok(a[1]<=c[0]&&c[1]<=b[0],'the centre column sits between the courts');
    assert.ok(await browser.evaluate<boolean>(`[...document.querySelectorAll('[data-testid=team-shooting]')].every(e=>e.getBoundingClientRect().height<=36&&new Set([...e.querySelectorAll('dl > div')].map(c=>Math.round(c.getBoundingClientRect().top))).size===1)`),'team lines: one row of four, label over value');
    assert.equal(await browser.evaluate<number>(scroll),0);
   }
   await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
   // Shooting by area: five rows; with no filter each court shows every located field goal.
   assert.equal(await browser.evaluate<number>(`document.querySelectorAll('[data-testid=shooting-areas] [data-testid=compare-row]').length`),5);
   const full=[located(0,null,null),located(1,null,null)];
   assert.deepEqual(await browser.evaluate<number[]>(counts(view)),full);
   // A period: both courts and headers keep only its shots, and the note says so.
   await click('[data-testid=shooting-periods] button','Q1');
   await waitFor<string>(browser,`${counts(view)}.join()`,v=>v===[located(0,'Q1',null),located(1,'Q1',null)].join(),5000,`${view} Q1 shots`);
   assert.deepEqual(await header(0),figures(0,'Q1',null));
   assert.deepEqual(await header(1),figures(1,'Q1',null));
   assert.match(await browser.evaluate<string>(note),/Showing Q1$/);
   // A home player: only their shots on the home court; the away court and the area rows keep the period.
   const areas=await browser.evaluate<string>(`document.querySelector('[data-testid=shooting-areas]').textContent`);
   await browser.evaluate(`document.querySelectorAll('[data-testid=shooter-list]')[0].querySelector('[data-player="${player}"]').click(),true`);
   await waitFor<string>(browser,`${counts(view)}.join()`,v=>v===[located(0,'Q1',player),located(1,'Q1',null)].join(),5000,`${view} one player's Q1 shots`);
   assert.deepEqual(await header(0),figures(0,'Q1',player));
   assert.deepEqual(await header(1),figures(1,'Q1',null));
   assert.ok((await browser.evaluate<string>(note)).endsWith(`Showing Q1, ${playerName(player)} (${h.tvCodes[0]})`));
   assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=shooting-areas]').textContent`),areas);
   // In a period without their shots a player's row dims to 0/0.
   assert.ok(await browser.evaluate<boolean>(`[...document.querySelectorAll('[data-testid=shooter]')].some(b=>b.textContent.endsWith('0/0'))`),'a 0/0 shooter in Q1');
   // Clearing both restores the whole game.
   await browser.evaluate(`document.querySelector('[data-testid=shooter-list] button').click(),true`);
   await click('[data-testid=shooting-periods] button','All');
   await waitFor<string>(browser,`${counts(view)}.join()`,v=>v===full.join(),5000,`${view} full counts`);
   assert.deepEqual(await header(0),figures(0,null,null));
   assert.doesNotMatch(await browser.evaluate<string>(note),/Showing/);
  }
  assert.match(await browser.evaluate<string>(note),/Dot made, cross missed/);
  // The shooters: one team at a time behind the switch, as name, FG, FG %, and 3PT, the team first.
  const table=`[...document.querySelectorAll('[data-testid=shooter-list] button')].slice(0,2).map(b=>[...b.children].map(c=>c.textContent).join('|'))`;
  const top=shooters(fgs,h.homeCode,null)[0];
  assert.deepEqual(await browser.evaluate<string[]>(table),[`${h.tvCodes[0]} · All players|33/65|51%|7/27`,`${playerName(top.player)}|10/17|59%|${top.three.made}/${top.three.attempted}`]);
  await click('[data-testid=shooting-team] button',h.tvCodes[1]);
  await waitFor<string>(browser,`document.querySelector('[data-testid=shooter-list] button').textContent`,v=>v.startsWith(`${h.tvCodes[1]} · All players`),5000,'the CZV shooters');
  await click('[data-testid=shooting-team] button',h.tvCodes[0]);
  // Chart: picking a shot names it under its court and rings it; picking it again clears it.
  const pick=`document.querySelector('[data-testid=shot-chart] [data-testid=pick-shot]')`;
  const shotLines=`[...document.querySelectorAll('[data-testid=picked-shot]')].map(p=>p.textContent)`;
  assert.deepEqual(await browser.evaluate<string[]>(shotLines),['Tap a shot to name it','Tap a shot to name it']);
  const label=await browser.evaluate<string>(`${pick}.getAttribute('aria-label')`);
  assert.match(label,/^[A-Z]\. \S.* · (Q[1-4]|OT\d) \d\d:\d\d · [23]PT (made|missed)$/);
  await browser.evaluate(`${pick}.dispatchEvent(new MouseEvent('click',{bubbles:true})),true`);
  await waitFor<string>(browser,`${shotLines}[0]`,v=>v===label,5000,'the picked shot named');
  assert.equal(await browser.evaluate<string>(`${pick}.getAttribute('aria-pressed')`),'true');
  await browser.evaluate(`${pick}.dispatchEvent(new MouseEvent('click',{bubbles:true})),true`);
  await waitFor<string>(browser,`${shotLines}[0]`,v=>v==='Tap a shot to name it',5000,'the pick cleared');
  // Keyboard: tabbing from the view switch onto the first marker shows its ring (the outline's stand-in).
  await browser.evaluate(`[...document.querySelectorAll('[data-testid=shooting-switch] button')].find(b=>b.textContent==='Chart').focus(),true`);
  for(const type of ['keyDown','keyUp'])await browser.send('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  assert.deepEqual(await waitFor<string[]>(browser,`[document.activeElement.getAttribute('data-testid'),getComputedStyle(document.activeElement.querySelector('[data-testid=shot-ring]')??document.body).opacity]`,v=>v[0]==='pick-shot',5000,'a focused marker'),['pick-shot','1']);
  // Zones: the colour scale's legend under the courts.
  await click('[data-testid=shooting-switch] button','Zones');
  assert.deepEqual(await waitFor<string[]>(browser,`[...document.querySelectorAll('[data-testid=zone-legend]')].filter(k=>k.offsetParent).map(k=>k.textContent)`,v=>v.length===1,5000,'the zone legend'),['ColdHot by FG%']);
  // Under the courts: zone comparison, shooting by quarter, play context, and each player's shooting.
  const rows=(id:string)=>browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=${id}] tbody tr')].map(r=>[...r.children].map(c=>c.textContent).join('|'))`);
  const zoneRows=await rows('zone-comparison');
  assert.deepEqual(zoneRows.slice(0,4),['Paint','Restricted area|18.5%|83.3%10-12|17.2%|72.7%8-11','In the paint|29.2%|68.4%13-19|35.9%|39.1%9-23','Paint total|47.7%|74.2%23-31|53.1%|50.0%17-34']);
  assert.deepEqual(await rows('quarter-shooting'),['Q1|73.3%11-15|0-2|50.0%8-16|3-4','Q2|60.0%9-15|3-7|30.8%4-13|2-7','Q3|33.3%5-15|1-8|28.6%4-14|1-7','Q4|30.8%4-13|1-6|61.5%8-13|2-4','OT1|57.1%4-7|2-4|37.5%3-8|0-2']);
  assert.deepEqual(await rows('play-context'),['Fast breaks|2|4|2|4','Second chances|6|14|3|7','Off turnovers|6|14|7|15']);
  // (The name and FG cells also hold the phone-only lines: where he made the most, and FG% under the count.)
  assert.equal((await rows('players-shooting'))[0],`${playerName(top.player)}In the paint (5-6)|10-1758.8%|58.8%|2-5|64.7%|In the paint (5-6)`);
  // A name in the players' table filters its court, like the centre table; choosing it again shows the whole team.
  const name=`[...document.querySelectorAll('[data-testid=player-shooting]')].find(b=>b.textContent===${JSON.stringify(playerName(top.player))})`;
  await browser.evaluate(`${name}.click(),true`);
  await waitFor<string>(browser,`${counts('Zones')}.join()`,v=>v===[located(0,null,top.player),located(1,null,null)].join(),5000,'one player on the home court');
  await browser.evaluate(`${name}.click(),true`);
  await waitFor<string>(browser,`${counts('Zones')}.join()`,v=>v===[located(0,null,null),located(1,null,null)].join(),5000,'the whole team again');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await waitFor<number>(browser,scroll,v=>v===0,5000,'no page-wide horizontal scroll at 390 px');
  // Phones: one court, the one the team switch picks, then By area as a one-line table.
  const shown=`[...document.querySelectorAll('[data-testid=shooting-court-column]')].filter(c=>c.offsetParent).map(c=>c.querySelector('[data-testid=team-shooting] span').textContent)`;
  assert.deepEqual(await browser.evaluate<string[]>(shown),[h.tvCodes[0]]);
  await browser.evaluate(`[...document.querySelectorAll('[data-testid=shooting-team] button')].find(b=>b.offsetParent&&b.textContent===${JSON.stringify(h.tvCodes[1])}).click(),true`);
  await waitFor<string>(browser,`${shown}.join()`,v=>v===h.tvCodes[1],5000,'the CZV court on a phone');
  assert.deepEqual(await browser.evaluate<number[]>(`[...document.querySelectorAll('[data-testid=shooting-areas] [data-testid=compare-row]')].map(r=>Math.round(r.getBoundingClientRect().height))`),[40,40,40,40,40]);
  // Phones: the tables under the courts show the switch's team only, so none of them scrolls sideways.
  const phoneTables=`[...document.querySelectorAll('[data-testid=shooting-tab] table')].filter(t=>t.offsetParent&&!t.closest('[data-testid=zone-court]')).map(t=>t.scrollWidth-t.parentElement.clientWidth)`;
  assert.deepEqual(await browser.evaluate<number[]>(phoneTables),[0,0,0,0]);
  assert.deepEqual(await browser.evaluate<string[]>(`[...document.querySelectorAll('[data-testid=quarter-shooting] thead tr:first-child th')].filter(t=>t.offsetParent).map(t=>t.textContent)`),['Period',h.tvCodes[1]]);
  await browser.send('Emulation.setDeviceMetricsOverride',{width:320,height:700,deviceScaleFactor:1,mobile:true});
  await waitFor<string>(browser,`${phoneTables}.join()`,v=>v==='0,0,0,0',5000,'the tables fit at 320 px');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  // The phone's team line stays one row of four, each percentage under its count.
  assert.equal(await browser.evaluate<number>(`new Set([...[...document.querySelectorAll('[data-testid=team-shooting]')].find(e=>e.offsetParent).querySelectorAll('dl > div')].map(c=>Math.round(c.getBoundingClientRect().top))).size`),1);
  // Filters belong to one game: opening another starts from all shots.
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await click('[data-testid=shooting-periods] button','Q1');
  await waitFor<string>(browser,`document.querySelector('[data-testid=shooting-periods] [aria-pressed=true]').textContent`,v=>v==='Q1',5000,'Q1 chosen');
  await openFromList(browser,'E2026:86');
  await tab(browser,'Shooting');
  const finalState=`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Final state'))`;
  await waitFor<boolean>(browser,`!!${finalState}`,v=>v,20000,'game 86 to load');
  await browser.evaluate(`${finalState}.click(),true`);
  // Wait for game 86's final shots, so a kept Q1 choice would show; it does not.
  await waitFor<string>(browser,`[...document.querySelectorAll('[data-testid=shooting-periods] button')].map(b=>b.textContent).join()`,v=>v.includes('Q4'),10000,'game 86 periods');
  assert.equal(await browser.evaluate<string>(`document.querySelector('[data-testid=shooting-periods] [aria-pressed=true]').textContent`),'All');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('the header toggle switches between the dark and light themes, and the choice survives a reload',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const theme=`document.documentElement.dataset.theme??''`;
 const shell=`getComputedStyle(document.querySelector('.app-shell')).backgroundColor`;
 const toggle=`document.querySelector('[data-testid=theme-toggle]')`;
 const ready=async()=>waitFor<boolean>(browser,`!window.reloading&&!!${toggle}&&!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'the page and its theme toggle');
 // A flag on the old page, so a reload is only ready once the new page has rendered.
 const reload=async()=>{await browser.evaluate(`window.reloading=true`);await browser.send('Page.reload');await ready();};
 try{
  await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
  await ready();
  // Nothing stored: the dark default, with no attribute, and the toggle offers light.
  assert.equal(await browser.evaluate<string>(theme),'');
  assert.equal(await browser.evaluate<string>(`${toggle}.getAttribute('aria-label')`),'Switch to light theme');
  const dark=await browser.evaluate<string>(shell);
  await browser.evaluate(`${toggle}.click(),true`);
  await waitFor<string>(browser,theme,v=>v==='light-euroleague',5000,'the light theme');
  assert.notEqual(await browser.evaluate<string>(shell),dark,'the page colour changes');
  assert.equal(await browser.evaluate<string>(`${toggle}.getAttribute('aria-label')`),'Switch to dark theme');
  assert.equal(await browser.evaluate<string>(`localStorage.getItem('jmp-live-theme')`),'light-euroleague');
  // The stored choice is applied before the app runs.
  await reload();
  assert.equal(await browser.evaluate<string>(theme),'light-euroleague');
  assert.equal(await browser.evaluate<string>(`${toggle}.getAttribute('aria-label')`),'Switch to dark theme');
  // Back to dark, and an unknown stored value is the dark default.
  await browser.evaluate(`${toggle}.click(),true`);
  await waitFor<string>(browser,theme,v=>v==='dark-euroleague',5000,'the dark theme');
  assert.equal(await browser.evaluate<string>(shell),dark);
  await browser.evaluate(`localStorage.setItem('jmp-live-theme','sepia'),true`);
  await reload();
  assert.equal(await browser.evaluate<string>(theme),'');
  assert.equal(await browser.evaluate<string>(shell),dark);
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('?theme=light or ?theme=dark from the main site applies and stores the theme before the body, then leaves the address; other values change nothing',{skip,timeout:90000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const theme=`document.documentElement.dataset.theme??''`;
 const label=`document.querySelector('[data-testid=theme-toggle]').getAttribute('aria-label')`;
 const stored=`localStorage.getItem('jmp-live-theme')`;
 const ready=async()=>waitFor<boolean>(browser,`!window.reloading&&!!document.querySelector('[data-testid=theme-toggle]')&&!!document.querySelector('[data-testid=tabs],[data-testid=game-tile]')`,v=>v,30000,'the page and its theme toggle');
 const open=async(path:string)=>{await browser.evaluate(`window.reloading=true`);await browser.send('Page.navigate',{url:`${page}${path}`});await ready();};
 const reload=async()=>{await browser.evaluate(`window.reloading=true`);await browser.send('Page.reload');await ready();};
 const page=await server.page();
 try{
  // Records the theme the moment <body> is parsed, before anything in it can draw.
  await browser.send('Page.addScriptToEvaluateOnNewDocument',{source:`new MutationObserver((_,o)=>{if(document.body){window.themeAtBody=document.documentElement.dataset.theme??'';o.disconnect();}}).observe(document,{childList:true,subtree:true});`});
  await open('/?theme=light&keep=1#here');
  assert.equal(await browser.evaluate<string>(`window.themeAtBody`),'light-euroleague','applied before the body');
  assert.equal(await browser.evaluate<string>(theme),'light-euroleague');
  assert.equal(await browser.evaluate<string>(label),'Switch to dark theme');
  assert.equal(await browser.evaluate<string>(stored),'light-euroleague');
  assert.equal(await browser.evaluate<string>(`location.search+location.hash`),'?keep=1#here','theme removed, the rest kept');
  await reload();
  assert.equal(await browser.evaluate<string>(theme),'light-euroleague','the choice survives a reload without the parameter');
  await open('/?theme=dark');
  assert.equal(await browser.evaluate<string>(`window.themeAtBody`),'dark-euroleague');
  assert.equal(await browser.evaluate<string>(label),'Switch to light theme');
  assert.equal(await browser.evaluate<string>(stored),'dark-euroleague');
  assert.equal(await browser.evaluate<string>(`location.href`),`${page}/`);
  // An unknown value is ignored and left in the address: the stored choice, else the default, applies.
  await browser.evaluate(`localStorage.setItem('jmp-live-theme','light-euroleague'),true`);
  await open('/?theme=blue');
  assert.equal(await browser.evaluate<string>(theme),'light-euroleague');
  assert.equal(await browser.evaluate<string>(stored),'light-euroleague');
  assert.equal(await browser.evaluate<string>(`location.search`),'?theme=blue');
  await browser.evaluate(`localStorage.clear(),true`);
  await open('/?theme=blue');
  assert.equal(await browser.evaluate<string>(theme),'');
  assert.equal(await browser.evaluate<string>(stored),null);
  await open('/');
  assert.equal(await browser.evaluate<string>(theme),'');
  assert.equal(await browser.evaluate<string>(label),'Switch to light theme');
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(browser.state.errors,[]);
 }finally{await browser.close();await server.stop();}
});
test('below 640 px the score header shows the TV codes; from 640 px the clubs list abbreviated names, else the full names',{skip,timeout:120000},async()=>{
 const names=`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=team-name]')].map(n=>n.innerText.trim())`;
 const codes=`[...document.querySelectorAll('[data-testid=dashboard-header] [data-testid=period-scores] tbody th')].map(t=>t.textContent)`;
 for(const clubs of ['list','']){
  const server=await startServer(['--live','--no-log','--no-record','--games','48','--interval','3'],{env:{MOCK_SCHEDULE:'{"48":-600}',MOCK_UPSTREAM_PATTERN:'change',...(clubs?{MOCK_CLUBS:clubs}:{})}});
  const browser=await launchBrowser(chrome!);
  try{
   await browser.send('Emulation.setDeviceMetricsOverride',{width:375,height:800,deviceScaleFactor:1,mobile:true});
   await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-48`});
   const narrow=await waitFor<string[]>(browser,names,v=>v.length===2&&v.every(Boolean),30000,'both team names');
   assert.deepEqual(narrow,await waitFor<string[]>(browser,codes,v=>v.length===2,30000,'the period table codes'),'the TV codes on a phone');
   await browser.send('Emulation.setDeviceMetricsOverride',{width:1024,height:800,deviceScaleFactor:1,mobile:false});
   await new Promise(r=>setTimeout(r,300));
   const wide=await browser.evaluate<string[]>(names);
   if(clubs)assert.deepEqual(wide.map(n=>n.toLowerCase()),['crvena zvezda','bayern munich']);
   else assert.ok(wide.every((n,i)=>n.length>narrow[i].length+6),`full names without the clubs list: ${wide.join(' | ')}`);
   assert.deepEqual(browser.state.exceptions,[]);
  }finally{await browser.close();await server.stop();}
 }
});

// Feature 40: what "usable on a small screen" means, checked in the page. Dev-only views (the Replay lab, Source health)
// and hidden elements are skipped. Returns one line per violation: rule · selector · size.
const layoutViolations=`(()=>{
 const out=[],skip=e=>!!e.closest('[data-testid=replay-lab],[data-testid=source-health]');
 const shown=e=>{const r=e.getBoundingClientRect();return r.width>1&&r.height>1&&e.checkVisibility({visibilityProperty:true,opacityProperty:false});};
 const name=e=>{const id=e.dataset.testid?'[data-testid='+e.dataset.testid+']':'';const t=(e.getAttribute('aria-label')||e.textContent||'').trim().replace(/\s+/g,' ').slice(0,30);return e.tagName.toLowerCase()+id+(t?' "'+t+'"':'');};
 const de=document.documentElement;
 if(de.scrollWidth>de.clientWidth)out.push('page overflow · html · '+de.scrollWidth+' > '+de.clientWidth+' ('+[...document.querySelectorAll('body *')].filter(e=>!skip(e)&&e.getBoundingClientRect().right>de.clientWidth+1&&getComputedStyle(e).position!=='fixed'&&![...document.querySelectorAll('*')].some(a=>a!==e&&a.contains(e)&&/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX))).slice(0,3).map(name).join(', ')+')');
 for(const e of document.querySelectorAll('body *')){
  if(skip(e)||!shown(e))continue;
  if(getComputedStyle(e).textOverflow==='ellipsis'&&e.scrollWidth>e.clientWidth+1)out.push('cut text · '+name(e)+' · '+e.scrollWidth+' > '+e.clientWidth);
 }
 // Rotations stints are chart marks sized by playing time, not controls with a fixed size: exempt from the 40 px rule
 // (each one is also reachable by keyboard, and its details show in the panel line).
 for(const e of document.querySelectorAll('button,a[href],input,select,[role=tab]')){
  if(skip(e)||!shown(e)||e.dataset.testid==='stint')continue;
  const r=e.getBoundingClientRect();
  if(Math.round(r.width)<40||Math.round(r.height)<40)out.push('tap target · '+name(e)+' · '+Math.round(r.width)+'x'+Math.round(r.height));
 }
 // Text a fixed-height box cuts off at the bottom (overflow hidden), such as wrapped lineup names.
 for(const e of document.querySelectorAll('body *')){
  if(skip(e)||!shown(e)||!e.textContent.trim())continue;
  const s=getComputedStyle(e);
  if(/hidden|clip/.test(s.overflowY)&&s.textOverflow!=='ellipsis'&&e.scrollHeight>e.clientHeight+2)out.push('clipped text · '+name(e)+' · '+e.scrollHeight+' > '+e.clientHeight);
 }
 // Rows that a box clips sideways (overflow hidden, no ellipsis), such as Key plays.
 for(const e of document.querySelectorAll('[data-testid=key-plays]')){
  if(shown(e)&&e.scrollWidth>e.clientWidth+1)out.push('clipped rows · '+name(e)+' · '+e.scrollWidth+' > '+e.clientWidth);
 }
 for(const t of document.querySelectorAll('table')){
  if(skip(t)||!shown(t)||t.closest('.sr-only'))continue;
  const box=t.parentElement;
  if(t.scrollWidth<=box.clientWidth+1)continue;
  const scrolls=/auto|scroll/.test(getComputedStyle(box).overflowX);
  const cell=t.querySelector('tbody tr > :first-child');
  const sticky=!!cell&&getComputedStyle(cell).position==='sticky';
  if(!scrolls||!sticky)out.push('wide table · '+name(t)+(t.getAttribute('aria-label')?'':' '+(t.caption?.textContent??''))+' · '+(scrolls?'':'no scroll box ')+(sticky?'':'no sticky first column'));
 }
 for(const g of document.querySelectorAll('[data-testid=rotations-timeline]')){
  if(!shown(g)||g.scrollWidth<=g.parentElement.clientWidth+1)continue;
  const first=g.firstElementChild;
  if(!first||getComputedStyle(first).position!=='sticky')out.push('wide table · rotations timeline · no sticky name column');
 }
 return out;
})()`;
const FAN_TABS=['Overview','Box score','Game flow','Rotations','Team comparison','Shooting','Play-by-play'];
test('no view shows an em dash: empty and not-yet-known values read as a plain "-" at Pregame and Final state',{skip,timeout:180000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 // Every text node on the page outside the dev-only Replay lab, plus titles and labels, that holds an em dash.
 const found=`(()=>{const out=[],skip=e=>!!e.closest('[data-testid=replay-lab],[data-testid=source-health]');const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);for(let n=w.nextNode();n;n=w.nextNode())if(n.textContent.includes('—')&&!skip(n.parentElement))out.push(n.textContent.trim().slice(0,40));for(const e of document.querySelectorAll('[title],[aria-label]'))if(!skip(e)&&((e.getAttribute('title')||'')+(e.getAttribute('aria-label')||'')).includes('—'))out.push('attr: '+(e.getAttribute('title')||e.getAttribute('aria-label')).slice(0,40));return out;})()`;
 try{
  for(const width of [1440,390]){
   await browser.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<1024});
   await browser.send('Page.navigate',{url:`${await server.page()}/?game=E2026-66`});
   await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=tabs]')`,v=>v,30000,'app to render');
   for(const moment of ['Pregame','Final state']){
    await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='${moment}').click(),true`);
    for(const name of ['Dashboard',...FAN_TABS]){
     await tab(browser,name);
     await new Promise(r=>setTimeout(r,150));
     assert.deepEqual(await browser.evaluate<string[]>(found),[],`${width} px, ${moment}, ${name}`);
    }
   }
  }
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
const WIDTHS=[320,375,425,768,1024];
const setWidth=(b:Browser,width:number)=>b.send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
const settle=()=>new Promise(r=>setTimeout(r,350));
test('small screens: every fan view at 320, 375, 425, 768, and 1024 px has no sideways scroll, no cut text, 40 px tap targets, and wide tables in their own box',{skip,timeout:300000},async()=>{
 const server=await startServer(['--no-log','--no-record']);
 const browser=await launchBrowser(chrome!);
 const found:string[]=[];
 try{
  await setWidth(browser,1024);
  const page=await server.page();
  await browser.send('Page.navigate',{url:`${page}/?game=E2026-66`});
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=dashboard]')`,v=>v,30000,'dashboard');
  // The final state, so every panel, table, and chart is full.
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Final state').click(),true`);
  await settle();
  for(const width of WIDTHS){
   await setWidth(browser,width);
   const views:[string,()=>Promise<unknown>][]=[
    ['Dashboard',async()=>{await browser.evaluate(`location.hash='',true`);await tab(browser,'Dashboard');}],
    ...FAN_TABS.map(t=>[t,()=>tab(browser,t)] as [string,()=>Promise<unknown>]),
   ];
   for(const [view,open] of views){
    await open();
    await settle();
    for(const v of await browser.evaluate<string[]>(layoutViolations))found.push(`${width} · ${view} · ${v}`);
    // Review screenshots (OS temp folder, never the repository).
    if((width===320||width===1024)&&['Dashboard','Shooting','Rotations'].includes(view)){
     const shot=await browser.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
     writeFileSync(join(tmpdir(),`jmp-small-${view.toLowerCase()}-${width}.png`),Buffer.from(shot.data,'base64'));
    }
   }
  }
  await browser.evaluate(`location.hash='',true`);
  assert.deepEqual(browser.state.exceptions,[]);
  assert.deepEqual(found,[],`${found.length} layout violations:\n${found.join('\n')}`);
 }finally{await browser.close();await server.stop();}
});
test('small screens: the games list at 320, 375, 768, and 1440 px has no sideways scroll, no cut text, and whole cards as 40 px tap targets',{skip,timeout:120000},async()=>{
 const server=await startServer(['--live','--no-log','--no-record','--games','48,49,50','--interval','3'],{env:{MOCK_SCHEDULE:'{"48":-600,"49":-300,"50":1500}',MOCK_UPSTREAM_PATTERN:'change',MOCK_CLUBS:'list'}});
 const browser=await launchBrowser(chrome!);
 const found:string[]=[];
 try{
  await setWidth(browser,320);
  await browser.send('Page.navigate',{url:`${await server.page()}/`});
  await waitFor<number>(browser,`document.querySelectorAll('[data-testid=game-tile]').length`,n=>n===3,30000,'three game cards');
  await settle();
  for(const width of [320,375,768,1440]){
   await setWidth(browser,width);
   await settle();
   for(const v of await browser.evaluate<string[]>(layoutViolations))found.push(`${width} · games list · ${v}`);
   const short=await browser.evaluate<number>(`[...document.querySelectorAll('[data-testid=game-tile]')].filter(t=>t.getBoundingClientRect().height<40).length`);
   assert.equal(short,0,`${width}: cards at least 40 px tall`);
  }
  // With a game open on a phone, the Games control is a 40 px icon button named for screen readers.
  await setWidth(browser,320);
  await browser.evaluate(`document.querySelector('[data-testid=game-tile]').click(),true`);
  await waitFor<boolean>(browser,`!!document.querySelector('[data-testid=games-back]')`,v=>v,20000,'the Games control');
  const back=await browser.evaluate<{label:string;w:number;h:number}>(`(()=>{const b=document.querySelector('[data-testid=games-back]'),r=b.getBoundingClientRect();return {label:b.getAttribute('aria-label'),w:r.width,h:r.height}})()`);
  assert.equal(back.label,'All games');
  assert.ok(back.w>=40&&back.h>=40,`${back.w}×${back.h}`);
  await settle();
  for(const v of await browser.evaluate<string[]>(layoutViolations))found.push(`320 · game header · ${v}`);
  assert.deepEqual(found,[],`${found.length} layout violations:\n${found.join('\n')}`);
  assert.deepEqual(browser.state.exceptions,[]);
 }finally{await browser.close();await server.stop();}
});
