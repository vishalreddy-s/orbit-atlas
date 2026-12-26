const test=require('node:test');
const assert=require('node:assert/strict');
const {createOrbitalFeed}=require('../src/orbital-feed');
const ok=()=>({status:200,json:async()=>[{NORAD_CAT_ID:1}]});

test('shares concurrent refreshes and caches successful groups for two hours',async()=>{
  let time=1000,calls=0;
  const feed=createOrbitalFeed({now:()=>time,fetchImpl:async()=>{calls++;return ok();}});
  const [a,b]=await Promise.all([feed.load(),feed.load()]);
  assert.equal(a.live,true);assert.equal(a.records,b.records);assert.equal(calls,3);
  assert.equal((await feed.load()).live,true);assert.equal(calls,3);
  time+=7200000;
  assert.equal((await feed.load()).live,true);assert.equal(calls,6);
});
test('retries a network failure without downloading successful groups again',async()=>{
  let time=1000,calls=0,warnings=[];
  const feed=createOrbitalFeed({now:()=>time,warn:(...x)=>warnings.push(x),fetchImpl:async()=>{
    calls++;if(calls===2)throw Object.assign(Error('fetch failed'),{cause:{code:'ENOTFOUND'}});
    return ok();
  }});
  assert.equal((await feed.load()).live,false);
  assert.match(warnings[0].join(' '),/ENOTFOUND/);
  await feed.load();assert.equal(calls,2);
  time+=900000;
  assert.equal((await feed.load()).live,true);assert.equal(calls,4);
});
test('stops querying after an HTTP error',async()=>{
  let time=1000,calls=0;
  const feed=createOrbitalFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>{calls++;return {status:403};}});
  assert.equal((await feed.load()).live,false);
  time+=86400000;
  assert.equal((await feed.load()).live,false);assert.equal(calls,1);
});
