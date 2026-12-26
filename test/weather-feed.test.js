const test=require('node:test');
const assert=require('node:assert/strict');
const {createWeatherFeed}=require('../src/weather-feed');
const ok=()=>({ok:true,status:200,headers:new Headers({'last-modified':'Fri, 25 Dec 2026 09:00:00 GMT'}),
  json:async()=>({properties:{timeseries:[{time:'2026-12-26T09:00:00Z',data:{instant:{details:{cloud_area_fraction:72}}}}]}})});

test('caches forecasts, shares requests and identifies the application',async()=>{
  let time=1000,calls=0,request;
  const feed=createWeatherFeed({now:()=>time,fetchImpl:async(url,options)=>{calls++;request={url,options};return ok();}});
  const [a,b]=await Promise.all([feed.load(1,2),feed.load(1,2)]);
  assert.equal(a.status,'fresh');assert.equal(a.hours[0].cloud,72);assert.equal(b.fetchedAt,a.fetchedAt);
  assert.match(request.url.hostname,/api.met.no/);assert.match(request.options.headers['User-Agent'],/OrbitAtlas/);
  time+=10800000-1;await feed.load(1,2);assert.equal(calls,1);
});
test('retains last forecast on failure and retries after cooldown',async()=>{
  let time=1000,calls=0,fail=false;
  const feed=createWeatherFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>{
    calls++;if(fail)throw Object.assign(Error('fetch failed'),{cause:{code:'UND_ERR_CONNECT_TIMEOUT'}});
    return ok();
  }});
  const first=await feed.load(1,2);time+=10800001;fail=true;
  const stale=await feed.load(1,2);
  assert.equal(stale.status,'stale');assert.equal(stale.fetchedAt,first.fetchedAt);
  assert.equal(stale.error,'UND_ERR_CONNECT_TIMEOUT');await feed.load(1,2);assert.equal(calls,2);
  time+=60001;fail=false;assert.equal((await feed.load(1,2)).status,'fresh');assert.equal(calls,3);
});
test('respects expiry and conditional requests',async()=>{
  let time=1000,calls=0,headers;
  const feed=createWeatherFeed({now:()=>time,fetchImpl:async(_,options)=>{
    calls++;headers=options.headers;
    if(calls===1){const r=ok();r.headers.set('expires',new Date(time+14400000).toUTCString());return r;}
    return {status:304,ok:false,headers:new Headers()};
  }});
  await feed.load(1,2);time+=10800001;await feed.load(1,2);assert.equal(calls,1);
  time+=3600000;const value=await feed.load(1,2);assert.equal(calls,2);
  assert.equal(value.status,'fresh');assert.equal(value.hours[0].cloud,72);
  assert.equal(headers['If-Modified-Since'],'Fri, 25 Dec 2026 09:00:00 GMT');
});
test('rate limits across locations and rejects malformed responses',async()=>{
  let calls=0;
  const feed=createWeatherFeed({now:()=>1000,warn:()=>{},fetchImpl:async()=>{calls++;return {ok:false,status:429};}});
  assert.equal((await feed.load(1,2)).error,'HTTP 429');
  assert.equal((await feed.load(3,4)).error,'HTTP 429');assert.equal(calls,1);
  const invalid=createWeatherFeed({warn:()=>{},fetchImpl:async()=>({ok:true,json:async()=>({})})});
  assert.equal((await invalid.load(1,2)).status,'unavailable');
});
test('does not reuse expired or other-location forecasts',async()=>{
  let time=1000,fail=false;
  const feed=createWeatherFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>fail?{ok:false,status:503}:ok()});
  await feed.load(1,2);fail=true;time+=86400001;
  assert.equal((await feed.load(1,2)).hours.length,0);
  assert.equal((await feed.load(3,4)).status,'unavailable');
});
