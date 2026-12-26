const test=require('node:test');
const assert=require('node:assert/strict');
const {createWeatherFeed}=require('../src/weather-feed');
const ok=()=>({ok:true,json:async()=>({hourly:{time:['2026-12-26T09:00'],cloud_cover:[72]}})});

test('caches a forecast and shares in-flight requests',async()=>{
  let time=1000,calls=0;
  const feed=createWeatherFeed({now:()=>time,fetchImpl:async()=>{calls++;return ok();}});
  const [a,b]=await Promise.all([feed.load(1,2),feed.load(1,2)]);
  assert.equal(a.status,'fresh');assert.equal(a.hours[0].cloud,72);assert.equal(b.fetchedAt,a.fetchedAt);
  time+=1000;await feed.load(1,2);assert.equal(calls,1);
});
test('retains last good forecast on failure and retries after cooldown',async()=>{
  let time=1000,calls=0,fail=false;
  const feed=createWeatherFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>{
    calls++;if(fail)throw Object.assign(Error('fetch failed'),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});
    return ok();
  }});
  const first=await feed.load(1,2);time+=900001;fail=true;
  const stale=await feed.load(1,2);
  assert.equal(stale.status,'stale');assert.equal(stale.fetchedAt,first.fetchedAt);
  assert.equal(stale.error,'UND_ERR_CONNECT_TIMEOUT');await feed.load(1,2);assert.equal(calls,2);
  time+=60001;fail=false;assert.equal((await feed.load(1,2)).status,'fresh');assert.equal(calls,3);
});
test('never uses another location or expired data as a fallback',async()=>{
  let time=1000,fail=false;
  const feed=createWeatherFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>fail?{ok:false,status:503}:ok()});
  await feed.load(1,2);fail=true;time+=86400001;
  assert.equal((await feed.load(1,2)).hours.length,0);
  assert.equal((await feed.load(3,4)).status,'unavailable');
});
test('respects provider rate limit across locations',async()=>{
  let calls=0;
  const feed=createWeatherFeed({now:()=>1000,warn:()=>{},fetchImpl:async()=>{calls++;return {ok:false,status:429};}});
  assert.equal((await feed.load(1,2)).error,'HTTP 429');
  assert.equal((await feed.load(3,4)).error,'HTTP 429');assert.equal(calls,1);
});
test('rejects malformed responses',async()=>{
  const feed=createWeatherFeed({warn:()=>{},fetchImpl:async()=>({ok:true,json:async()=>({hourly:{time:[]}})})});
  assert.equal((await feed.load(1,2)).status,'unavailable');
});
