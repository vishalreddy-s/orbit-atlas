const test=require('node:test');
const assert=require('node:assert/strict');
const {mergeRecords,createCelesTrakFeed,epochMs}=require('../src/combined-feed');
const {latestDate,createGibsFeed}=require('../src/gibs-feed');
const t=Date.UTC(2026,11,26);
test('merges by ID and newest epoch while retaining radar classification',()=>{
  const a={NORAD_CAT_ID:42,EPOCH:'2026-12-26T00:00:00Z',_source:'SatNOGS'};
  const b={NORAD_CAT_ID:42,EPOCH:'2026-12-25T12:00:00',_source:'CelesTrak',_group:'sar'};
  const [r]=mergeRecords([[a],[b]]);
  assert.equal(r._source,'SatNOGS');assert.equal(r._group,'sar');
  assert.equal(epochMs(b.EPOCH),Date.UTC(2026,11,25,12));
});
test('CelesTrak failures do not repeatedly query',async()=>{
  let time=t,calls=0;
  const f=createCelesTrakFeed({now:()=>time,warn:()=>{},fetchImpl:async()=>{calls++;return {ok:false,status:403};}});
  assert.equal((await f.load()).status,'unavailable');
  await f.load();assert.equal(calls,3);
  time+=2*3600000;await f.load();assert.equal(calls,6);
});
test('NASA date is read from the requested layer only and cached',async()=>{
  const xml='<Layer><ows:Identifier>VIIRS_SNPP_CorrectedReflectance_TrueColor</ows:Identifier><Default>2026-12-25</Default></Layer>';
  assert.equal(latestDate(xml),'2026-12-25');assert.equal(latestDate('<Layer/>'),null);
  let calls=0;
  const feed=createGibsFeed({now:()=>t,fetchImpl:async()=>{calls++;return {ok:true,text:async()=>xml};}});
  assert.equal((await feed.load()).date,'2026-12-25');await feed.load();assert.equal(calls,1);
});
