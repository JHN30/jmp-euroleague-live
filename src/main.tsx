import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import {endpoints,type GameState,type Header,type Player,type Comparison} from '../shared/model.ts';
import './style.css';
const socket=io({autoConnect:false});
type Summary={key:string;header?:Header;phase:GameState['phase']};
type WatchAck={ok?:boolean;error?:string;games?:Summary[]};
// Server pings every 25s and allows 20s for the reply; silence beyond this means the connection is dead even if it looks open.
const STALL_MS=60_000,ACK_MS=5_000;
const labels:Record<GameState['phase'],string>={waiting:'Awaiting feed',pregame:'Pregame','in-progress':'In progress',finalizing:'Finalizing',final:'Final'};
const stamp=(time:string|number|null)=>time?new Date(time).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
const clockAge=(time:string|null,now:number)=>time?`${Math.max(0,Math.round((now-Date.parse(time))/1000))}s ago`:'No valid data yet';
const relative=(time:string|null,now:number)=>{if(!time)return '';const s=Math.round((Date.parse(time)-now)/1000);return s>0?`in ${s}s`:s<0?`${-s}s ago`:'now';};
// Keep the selected game when the server still offers it; otherwise follow the server's current list (e.g. after a restart with other --games).
const pick=(list:Summary[])=>(current:string)=>list.some(g=>g.key===current)?current:list[0]?.key??'';
const reconnect=()=>{socket.disconnect();socket.connect();};
function App(){
 const [game,setGame]=useState<GameState|null>(null),[games,setGames]=useState<Summary[]>([]),[key,setKey]=useState(''),[connected,setConnected]=useState(false),[error,setError]=useState(''),[received,setReceived]=useState<number|null>(null);
 const [tab,setTab]=useState('Overview'),[team,setTeam]=useState(0),[period,setPeriod]=useState('All periods'),[scoring,setScoring]=useState(false),[now,setNow]=useState(Date.now());
 const heard=useRef(Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{
  let active=true;
  fetch('/api/games').then(r=>{if(!r.ok)throw Error('Cannot load games');return r.json();}).then((list:GameState[])=>{if(active){setGames(list);setKey(pick(list));}}).catch(e=>{if(active)setError(String(e));});
  const onConnect=()=>{heard.current=Date.now();setConnected(true);},onDisconnect=()=>setConnected(false),onError=()=>setConnected(false);
  const onGames=(list:Summary[])=>{setGames(list);setKey(pick(list));},onPing=()=>{heard.current=Date.now();};
  socket.on('connect',onConnect);socket.on('disconnect',onDisconnect);socket.on('connect_error',onError);socket.on('games',onGames);socket.io.on('ping',onPing);socket.connect();
  return()=>{active=false;socket.off('connect',onConnect);socket.off('disconnect',onDisconnect);socket.off('connect_error',onError);socket.off('games',onGames);socket.io.off('ping',onPing);socket.disconnect();};
 },[]);
 useEffect(()=>{
  if(!key)return;
  setGame(null);setTeam(0);setPeriod('All periods');
  // An unanswered watch while "connected" means a half-open socket (sleep, network change): force a fresh connection.
  const watch=()=>socket.timeout(ACK_MS).emit('watch',key,(err:Error|null,a?:WatchAck)=>{
   if(err){if(socket.connected)reconnect();return;}
   if(a?.error){setError(a.error);if(a.games){setGames(a.games);setKey(pick(a.games));}}
  });
  const snapshot=(s:GameState)=>{if(s.key===key){heard.current=Date.now();setReceived(Date.now());setGame(s);setError('');}};
  // Frozen or background tabs can miss updates while the socket still reports connected. Resubscribing on resume
  // returns the authoritative state immediately; the periodic check catches connections that went silent.
  const resume=()=>{if(document.visibilityState==='visible'&&socket.connected)watch();};
  const check=()=>{if(socket.connected&&Date.now()-heard.current>STALL_MS)reconnect();};
  socket.on('snapshot',snapshot);socket.on('connect',watch);if(socket.connected)watch();
  document.addEventListener('visibilitychange',resume);window.addEventListener('pageshow',resume);window.addEventListener('online',resume);
  const timer=setInterval(check,5000);
  return()=>{socket.off('snapshot',snapshot);socket.off('connect',watch);document.removeEventListener('visibilitychange',resume);window.removeEventListener('pageshow',resume);window.removeEventListener('online',resume);clearInterval(timer);};
 },[key]);
 const control=(c:unknown)=>socket.emit('replay-control',c,(a:{error?:string})=>{if(a?.error)setError(a.error);});
 const h=game?.data.header,box=game?.data.boxscore,plays=game?.data.playbyplay?.plays??[],r=game?.replay;
 const reference=game?.mode==='replay'?r?.position??now:now;
 const latestValid=game?Object.values(game.sources).map(s=>s.validAt).filter((x):x is string=>!!x).sort().at(-1)??null:null;
 const stale=!!game?.sources.header.validAt&&reference-Date.parse(game.sources.header.validAt)>90_000;
 const timeline=plays.filter(p=>(period==='All periods'||p.period===period)&&(!scoring||p.score!==null)).slice().reverse();
 const periods=[...new Set(plays.map(p=>p.period))];
 return <><header className="topbar"><a className="brand" href="/" aria-label="JMP Live home"><span className="brand-icon">J</span><b>JMP<span>LIVE</span></b><small>EUROLEAGUE</small></a><div className="connection" title="Time since this browser last received game state from the server"><i className={connected?'dot good':'dot bad'}/>{connected?'Connected':'Reconnecting…'}{connected&&received?` · updated ${Math.max(0,Math.round((now-received)/1000))}s ago`:''}</div></header>
 <main><div className="page-heading"><div><p className="eyebrow">THE GAME, AS IT HAPPENS</p><h1>Live game centre<span>.</span></h1><p className="muted">Every possession. Every number. One place.</p></div><div className="mode-tag">{game?.mode==='live'?'LIVE FEED':'RECORDED REPLAY'}<span>{game?.season??'E2026'}</span></div></div>
 {error&&<p role="alert" className="warning">{error}</p>}
 {games.length>1&&<label className="select-game">Game <select value={key} onChange={e=>setKey(e.target.value)}>{games.map(g=><option value={g.key} key={g.key}>{g.key}</option>)}</select></label>}
 {!game?<section className="panel empty">Loading game state…</section>:<>
 {game.halted&&<p className="warning" role="alert">Upstream access restriction detected. All live polling has stopped. Restart the server only after reviewing the restriction.</p>}
 <section className="scoreboard"><div className="score-top"><span><i className={game.phase==='in-progress'?'dot good':'dot'}/>{labels[game.phase]}</span><span>ROUND {h?.round||'—'} · GAME {game.game}{h?.date?` · ${h.date}`:''}</span></div>
 <div className="score-grid"><div className="team home"><div className="crest">{h?.homeCode||'A'}</div><div><span className="small-label">HOME</span><h2>{h?.home||'Home team'}</h2></div></div><div className="score"><strong>{h?.score[0]??'—'}<span>:</span>{h?.score[1]??'—'}</strong><div className="clock">{game.phase==='final'?'FINAL':h?.period||labels[game.phase]}{h?.clock&&game.phase!=='final'?` · ${h.clock}`:''}</div><small>{game.mode==='replay'?'Recorded clock':'Clock as reported'}{stale?' · Feed delayed':''}</small></div><div className="team away"><div className="crest away-crest">{h?.awayCode||'B'}</div><div><span className="small-label">AWAY</span><h2>{h?.away||'Away team'}</h2></div></div></div>
 <div className="score-footer"><span>{h?.venue||'Waiting for the live feed to initialize'}</span><span>Last valid response <b>{stamp(latestValid)}</b>{game.mode==='live'?` · ${clockAge(latestValid,reference)}`:''}</span></div></section>
 {r&&<section className="replay panel"><div className="replay-title"><b>↻ Replay lab</b><span>Hapoel–Beşiktaş · 14 Oct 2026 · shared playback</span><time>{stamp(r.position)}</time></div><div className="replay-controls"><button className="primary" disabled={!connected} onClick={()=>control({action:r.playing?'pause':'play'})}>{r.playing?'Ⅱ Pause':'▶ Play'}</button><label className="sr-only" htmlFor="seek">Replay position</label><input id="seek" type="range" min={r.start} max={r.end} value={r.position} onChange={e=>control({action:'seek',position:Number(e.target.value)})}/><label className="sr-only" htmlFor="speed">Playback speed</label><select id="speed" value={r.speed} onChange={e=>control({action:'speed',speed:Number(e.target.value)})}>{[1,30,60,300].map(n=><option key={n} value={n}>{n}× speed</option>)}</select></div><div className="replay-shortcuts"><button onClick={()=>control({action:'seek',position:r.start})}>Pregame</button><button onClick={()=>control({action:'seek',position:Date.parse('2026-10-14T16:01:00Z')})}>Tip-off</button><button onClick={()=>control({action:'seek',position:r.end})}>Final state</button><span>Times shown in your browser’s timezone · no upstream requests</span></div></section>}
 <nav className="tabs" aria-label="Game views">{['Overview','Box score','Play-by-play','Source health'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}{t==='Source health'&&<span className="count">7</span>}</button>)}</nav>
 {tab==='Overview'&&<div className="overview-grid"><section className="panel"><PanelTitle title="Score evolution" note="Cumulative points by feed minute"/><Evolution game={game}/><div className="legend"><span><i className="dot home-color"/>{h?.homeCode||'Home'}</span><span><i className="dot away-color"/>{h?.awayCode||'Away'}</span></div></section><section className="panel"><PanelTitle title="Quarter by quarter" note="Reported period totals"/><QuarterTable box={box}/></section><section className="panel"><PanelTitle title="Team comparison" note="Independent feeds can update at different times"/><Compare rows={[...(game.data.comparison??[]),...(game.data.shootinggraphic??[])]}/></section><section className="panel"><PanelTitle title="Latest possessions" note={`${plays.length} events recorded`}/><div className="events compact">{plays.slice(-6).reverse().map(p=><div className="event" key={p.id}><time>{p.period}<br/>{p.clock||'—'}</time><div><b>{p.player||p.team||'Game event'}</b><p>{p.description}</p></div><strong>{p.score?.join('–')??''}</strong></div>)}{!plays.length&&<Empty text="Play-by-play will appear when the feed initializes."/>}</div></section></div>}
 {tab==='Box score'&&<section className="panel"><div className="panel-title"><h3>Player statistics</h3><div className="segmented">{[0,1].map(i=><button className={team===i?'selected':''} key={i} onClick={()=>setTeam(i)}>{i===0?h?.homeCode||'Home':h?.awayCode||'Away'}</button>)}</div></div>{box?.[team]?<><h4>{box[team].name}</h4><div className="table-scroll"><table className="box"><thead><tr>{['Player','MIN','PTS','2PT','3PT','FT','REB','AST','STL','BLK','TO','PIR','+/−'].map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{box[team].players.map((p,i)=><PlayerRow key={p.id||i} p={p}/>)}</tbody><tfoot><PlayerRow p={box[team].totals}/></tfoot></table></div><p className="footnote">● Feed IsPlaying flag · * Starter · Team totals include team rebounds. Flags can remain set after the game.</p></>:<Empty text="Waiting for box score data. Last valid statistics are retained during interruptions."/>}</section>}
 {tab==='Play-by-play'&&<section className="panel"><div className="panel-title"><h3>Play-by-play <span className="count">{timeline.length}</span></h3><div className="filters"><label className="sr-only" htmlFor="period">Period</label><select id="period" value={period} onChange={e=>setPeriod(e.target.value)}><option>All periods</option>{periods.map(p=><option key={p}>{p}</option>)}</select><label><input type="checkbox" checked={scoring} onChange={e=>setScoring(e.target.checked)}/> Scoring only</label></div></div><div className="events">{timeline.map(p=><div className="event" key={p.id}><time>{p.period}<br/>{p.clock||'—'}</time><div><b><span className={p.team===h?.homeCode?'home-text':'away-text'}>{p.team}</span> {p.player||'Game event'}</b><p>{p.description}</p></div><strong>{p.score?.join('–')??''}</strong></div>)}{!timeline.length&&<Empty text="No events for this selection yet."/>}</div></section>}
 {tab==='Source health'&&<><section className="panel"><PanelTitle title="Live source health" note="Checked: last request, any result · Valid: last usable response, changed or not · Changed: last time the normalized data differed"/><div className="table-scroll"><table className="sources"><thead><tr><th>Endpoint</th><th>Status</th><th>HTTP</th><th>Last checked</th><th>Last valid</th><th>Data changed</th><th>Next check</th><th>Details</th></tr></thead><tbody>{endpoints.map(ep=>{const s=game.sources[ep];const delayed=!!s.validAt&&reference-Date.parse(s.validAt)>90_000;return <tr key={ep}><td>{ep}</td><td><span className={`status ${s.status}`}>{s.status}{delayed?' · stale':''}</span></td><td>{s.httpStatus??'—'}</td><td>{stamp(s.checkedAt)}{game.mode==='live'&&s.checkedAt?<small className="age">{relative(s.checkedAt,now)}</small>:null}</td><td>{stamp(s.validAt)}</td><td>{stamp(s.changedAt)}</td><td>{game.halted?'stopped':s.nextCheckAt?<>{stamp(s.nextCheckAt)}<small className="age">{relative(s.nextCheckAt,now)}</small></>:'—'}</td><td>{s.error||(s.status==='ok'?'Valid response':'Waiting for first response')}</td></tr>;})}</tbody></table></div></section><section className="panel notes"><h3>Feed notes</h3><p>200 with an empty body is a source condition, not a zero score. The interface keeps the previous valid response. A game-end event enters “Finalizing”; Header confirms the completed state.</p><p>Points currently contains {game.data.points?.length??0} recorded attempts, including free throws. Coordinate plotting is deferred until the court transform is verified. ShootingGraphic supplies scoring breakdowns.</p><p>{game.mode==='replay'?'Replay uses the original observations and saved response bodies. Playback and seeking are shared by all connected viewers.':'Core feeds poll at the configured interval; supplementary feeds at twice that interval. Empty bodies and failures back off per endpoint (doubling, up to 16× or five minutes), so pregame checks are sparse; Next check shows when each endpoint is due. 403/429 stops all polling. Final games continue for a ten-minute correction window.'}</p></section></>}
 <footer><b>JMP<span>LIVE</span></b><span>{game.mode==='replay'?'Recorded source data · not a live broadcast':'EuroLeague Live API · experimental demo'} · {game.season} / {game.game}</span><span>Standalone research demo</span></footer>
 </>}</main></>;
}
function PanelTitle({title,note}:{title:string;note:string}){return <div className="panel-title"><div><h3>{title}</h3><p>{note}</p></div></div>;}
function Empty({text}:{text:string}){return <p className="empty">{text}</p>;}
function PlayerRow({p}:{p:Player}){return <tr><td><span className="jersey">{p.number}</span>{p.playing&&<i className="dot good"/>}{p.name}{p.starter?' *':''}</td>{[p.minutes,p.points,p.two,p.three,p.ft,p.rebounds,p.assists,p.steals,p.blocks,p.turnovers,p.pir,p.plusMinus??'—'].map((v,i)=><td key={i} className={i===1?'points':''}>{v}</td>)}</tr>;}
function Compare({rows}:{rows:Comparison}){return rows.length?<div className="comparisons">{rows.map(r=><div className="compare" key={r.label}><div><strong>{r.home}</strong><span>{r.label}</span><strong>{r.away}</strong></div><div className="bars"><i style={{width:`${r.home+r.away?r.home/(r.home+r.away)*100:50}%`}}/><i/></div></div>)}</div>:<Empty text="Comparison data will appear when available."/>;}
function QuarterTable({box}:{box:GameState['data']['boxscore']}){
 if(!box?.length)return <Empty text="Waiting for period scores."/>;
 const keys=[...new Set(box.flatMap(t=>Object.keys(t.quarters)))].sort((a,b)=>{const order=(s:string)=>s.startsWith('Extra')?4+Number(s.replace('Extra','')):Number(s.replace('Quarter',''));return order(a)-order(b);});
 return <div className="table-scroll"><table className="quarters"><thead><tr><th>Team</th>{keys.map(k=><th key={k}>{k.replace('Quarter','Q').replace('Extra','OT')}</th>)}<th>TOT</th></tr></thead><tbody>{box.map(t=><tr key={t.name}><td>{t.name}</td>{keys.map(k=><td key={k}>{t.quarters[k]??'—'}</td>)}<td className="points">{t.totals.points}</td></tr>)}</tbody></table></div>;
}
function Evolution({game}:{game:GameState}){
 const e=game.data.evolution;if(!e?.minutes.length)return <Empty text="Waiting for scoring progression."/>;
 const width=600,height=220,max=Math.max(20,...e.home,...e.away),last=Math.max(40,...e.minutes);
 const points=(v:number[])=>v.map((p,i)=>`${36+(e.minutes[i]??i)/last*(width-54)},${height-28-p/max*(height-48)}`).join(' ');
 return <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Cumulative scores for the home and away teams over game minutes">{[0,.25,.5,.75,1].map(f=><g key={f}><line x1="36" y1={height-28-f*(height-48)} x2={width-18} y2={height-28-f*(height-48)}/><text x="25" y={height-24-f*(height-48)} textAnchor="end">{Math.round(f*max)}</text></g>)}{[0,10,20,30,40,...Array.from({length:Math.max(0,Math.ceil((last-40)/5))},(_,i)=>45+i*5)].map(m=><text key={m} x={36+m/last*(width-54)} y={height-7} textAnchor="middle">{m}′</text>)}<polyline points={points(e.home)} className="home-line"/><polyline points={points(e.away)} className="away-line"/></svg>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
