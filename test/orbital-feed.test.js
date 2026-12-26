const test=require('node:test');
const assert=require('node:assert/strict');
const {createOrbitalFeed,normalizeTle}=require('../src/orbital-feed');
const {makeSat,subpoint}=require('../src/orbits');
const row={norad_cat_id:40960,tle0:'0 LINGQIAO VIDEO B',
  tle1:'1 40960U 15057C   26359.91370073 -.00000166  00000-0 -16326-4 0  9999',
  tle2:'2 40960  97.6740 346.5564 0017293  11.0921 349.0668 14.77702916603765'};
const time=Date.UTC(2026,11,26);
const ok=()=>({ok:true,status:200,json:async()=>[row]});

test('normalizes recent TLEs and propagates them',()=>{
  const record=normalizeTle(row,time),sat=makeSat(record);
  assert.equal(record.OBJECT_NAME,'LINGQIAO VIDEO B');
  assert.equal(sat.id,40960);assert.ok(subpoint(sat,Date.parse(sat.epoch)));
  assert.equal(normalizeTle(row,time+15*86400000),null);
  assert.equal(normalizeTle({...row,tle2:'invalid'},time),null);
});
test('shares requests and caches for two hours',async()=>{
  let t=time,calls=0;
  const feed=createOrbitalFeed({now:()=>t,fetchImpl:async()=>{calls++;return ok();}});
  const [a,b]=await Promise.all([feed.load(),feed.load()]);
  assert.equal(a.live,true);assert.equal(a.records,b.records);assert.equal(calls,1);
  t+=7200000;assert.equal((await feed.load()).live,true);assert.equal(calls,2);
});
test('retains last good elements and retries after failures',async()=>{
  let t=time,calls=0,fail=false;
  const feed=createOrbitalFeed({now:()=>t,warn:()=>{},fetchImpl:async()=>{
    calls++;if(fail)throw Error('offline');return ok();
  }});
  const first=await feed.load();t+=7200000;fail=true;
  const stale=await feed.load();assert.equal(stale.live,false);assert.equal(stale.records,first.records);
  await feed.load();assert.equal(calls,2);
  t+=900000;fail=false;assert.equal((await feed.load()).live,true);assert.equal(calls,3);
});
test('rejects invalid or empty responses',async()=>{
  const feed=createOrbitalFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>({ok:true,json:async()=>[{}]})});
  assert.deepEqual(await feed.load(),{live:false,records:null});
});
