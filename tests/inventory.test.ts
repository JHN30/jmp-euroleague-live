import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadRecording} from '../backend/src/recordings.ts';
import {dedupe,fields,fromFolder,fromRecording,plays,readByApp,render,shots} from '../backend/scripts/inventory.ts';
const recording=loadRecording(fileURLToPath(new URL('../backend/data/E2026-66.json.gz',import.meta.url)));
const adapters=readFileSync(fileURLToPath(new URL('../backend/src/adapters.ts',import.meta.url)),'utf8');
const bundled=fromRecording(recording,'bundled');
// A research-monitor folder holding real Header and PlaybyPlay bodies from the recording, a v2 file, and a broken file.
function folder(name:string){
 const dir=mkdtempSync(join(tmpdir(),'jmp-inventory-')),game=join(dir,name),snaps=join(game,'snapshots');mkdirSync(snaps,{recursive:true});
 const header=recording.events.find(e=>e.endpoint==='header'&&e.data)!.data,pbp=recording.events.filter(e=>e.endpoint==='playbyplay'&&e.data).at(-1)!.data;
 writeFileSync(join(snaps,'live_header-2026-10-14T16-00-00-000Z.json'),JSON.stringify(header));
 writeFileSync(join(snaps,'live_playbyplay-2026-10-14T18-00-00-000Z.json'),JSON.stringify(pbp));
 writeFileSync(join(snaps,'v2_game-2026-10-14T16-00-00-000Z.json'),'{}');
 writeFileSync(join(snaps,'live_boxscore-2026-10-14T16-00-00-000Z.json'),'{not json');
 writeFileSync(join(snaps,'live_points-2026-10-14T15-00-00-000Z.json'),'');
 return {dir,game};
}
test('every play code of the recorded game is counted once per play',()=>{
 const final=recording.events.filter(e=>e.endpoint==='playbyplay'&&e.data).at(-1)!.data as Record<string,{PLAYTYPE:string;NUMBEROFPLAY:number}[]|null>;
 const expected=new Map<string,number>();
 for(const k of ['FirstQuarter','SecondQuarter','ThirdQuarter','ForthQuarter','ExtraTime'])for(const p of final[k]??[])expected.set(p.PLAYTYPE.trim(),(expected.get(p.PLAYTYPE.trim())??0)+1);
 const counted=new Map<string,number>();for(const p of plays(bundled))counted.set(String(p.PLAYTYPE).trim(),(counted.get(String(p.PLAYTYPE).trim())??0)+1);
 // The union across snapshots holds every final play; a correction can only add codes, never lose one.
 for(const [code,n] of expected)assert.ok((counted.get(code)??0)>=n,`${code}: ${counted.get(code)} < ${n}`);
 assert.ok(expected.has('EG'));
 const md=render([bundled],[],adapters,'npm run inventory');
 for(const code of expected.keys())assert.match(md,new RegExp(`^\\| \`${code}\` \\|`,'m'),code);
});
test('fields report types, presence, sentinels, and whether the app reads them',()=>{
 const inv=fields([bundled]);
 assert.deepEqual([...inv.get('header')!.fields.get('ScoreA')!.types],['string']);
 assert.equal(inv.get('header')!.total,157);
 const x=shots(bundled).filter(r=>r.COORD_X===-1&&r.COORD_Y===-1);
 assert.ok(x.length>0,'free throws carry -1/-1');
 const md=render([bundled],[],adapters,'npm run inventory');
 assert.match(md,new RegExp(`\\| ${shots(bundled).length} \\| -?\\d+ to -?\\d+ \\| -?\\d+ to -?\\d+ \\| ${x.length} \\|`));
 // The shots' play context flags are read (fast breaks, second chances, off turnovers); UTC and ID_PLAYER are not.
 for(const used of ['ScoreA','FirstQuarter[].PLAYTYPE','Rows[].COORD_X','Stats[].PlayersStats[].Valuation','Rows[].FASTBREAK','Rows[].SECOND_CHANCE','Rows[].POINTS_OFF_TURNOVER'])assert.ok(readByApp(used,adapters),used);
 for(const unused of ['Rows[].UTC','Rows[].ID_PLAYER','FirstQuarter[].DORSAL'])assert.equal(readByApp(unused,adapters),false,unused);
 assert.match(md,/\| `Rows\[\]\.FASTBREAK` \|[^\n]*\| yes \|$/m);
 assert.match(md,/\| `Rows\[\]\.UTC` \|[^\n]*\|  \|$/m);
 assert.match(md,/\| `ScoreA` \| string \|[^\n]*\| yes \|$/m);
});
test('folders: other feeds skipped, unreadable files counted, duplicates skipped, bad names refused',()=>{
 const {dir,game}=folder('monitor-E2026-66-live-only');
 const other=folder('monitor-E2026-45-live');
 try{
  const s=fromFolder(game,'g66');
  assert.equal(s.key,'E2026:66');assert.equal(s.snapshots.length,2);assert.equal(s.skipped,1);assert.equal(s.empty,1);assert.deepEqual(s.unreadable,['live_boxscore-2026-10-14T16-00-00-000Z.json']);
  const {kept,duplicates}=dedupe([bundled,s,fromFolder(other.game,'g45')]);
  assert.deepEqual(kept.map(k=>k.key),['E2026:66','E2026:45']);assert.deepEqual(duplicates,['g66 (E2026:66 already included)']);
  const md=render(kept,duplicates,adapters,'npm run inventory -- g66 g45');
  assert.match(md,/^\| E2026:45 \| g45 \| 2 \| header, playbyplay \| 1 \| 1 \| live_boxscore-2026-10-14T16-00-00-000Z\.json \|$/m);
  assert.match(md,/Skipped as duplicates: g66 \(E2026:66 already included\)/);
  assert.equal(render(kept,duplicates,adapters,'x'),render(kept,duplicates,adapters,'x'),'deterministic');
  assert.throws(()=>fromFolder(dir,'bad'),/folder name must look like monitor-E2026-66-live/);
  const empty=join(dir,'monitor-E2026-47-live');mkdirSync(empty);
  assert.throws(()=>fromFolder(empty,'nosnaps'),/no snapshots\/ folder/);
 }finally{rmSync(dir,{recursive:true,force:true});rmSync(other.dir,{recursive:true,force:true});}
});
test('table cells escape pipes and newlines from recorded text',()=>{
 const s=fromRecording({season:'E2026',game:'1',events:[{at:0,endpoint:'comparison',httpStatus:200,data:{Label:'a|b\nc'}}]},'x');
 const md=render([s],[],'','x');
 assert.match(md,/`a\\\|b c`/);assert.doesNotMatch(md,/a\|b\n/);
});
