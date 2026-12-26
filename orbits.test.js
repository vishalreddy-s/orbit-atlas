const test=require('node:test');
const assert=require('node:assert/strict');
const {makeSat,look,subpoint,sunElevation,findPasses,gaps}=require('../src/orbits');
const {classify}=require('../src/catalog');
const records=require('../data/resource.json');
test('classifies known optical and radar families conservatively',()=>{
  assert.equal(classify({NORAD_CAT_ID:39084}),'Optical');
  assert.equal(classify({NORAD_CAT_ID:39634,_group:'sar'}),'SAR');
  assert.equal(classify({NORAD_CAT_ID:999999}),'Unclassified');
});
test('propagates a real public orbital element set',()=>{
  const sat=makeSat(records.find(r=>r.NORAD_CAT_ID===39084));
  assert.ok(sat);
  const t=Date.parse(sat.epoch+'Z');
  const point=subpoint(sat,t);
  assert.ok(point && Math.abs(point.lat)<=90 && Math.abs(point.lon)<=180);
  const overhead=look(sat,point.lat,point.lon,t);
  assert.ok(overhead.elevation>89);
  assert.ok(overhead.range>100);
});
test('finds and refines geometric passes within a time window',()=>{
  const sat=makeSat(records.find(r=>r.NORAD_CAT_ID===39084));
  const start=Date.parse(sat.epoch+'Z');
  const passes=findPasses(sat,28.6139,77.209,start,start+86400000);
  assert.ok(passes.length>0);
  for(const p of passes){
    assert.ok(p.start>=start && p.end<=start+86400000);
    assert.ok(p.peak>=p.start && p.peak<=p.end && p.elevation>=10);
    if(!p.clippedStart)assert.ok(Math.abs(look(sat,28.6139,77.209,p.start).elevation-10)<0.02);
    if(!p.clippedEnd)assert.ok(Math.abs(look(sat,28.6139,77.209,p.end).elevation-10)<0.02);
  }
});
test('merges overlapping intervals when finding gaps',()=>{
  assert.deepEqual(gaps([{start:10,end:30,type:'SAR'},{start:20,end:40,type:'Optical'},{start:60,end:70,type:'SAR'}],0,100),
    [{start:0,end:10},{start:40,end:60},{start:70,end:100}]);
});
test('solar elevation is plausible at equatorial noon and midnight',()=>{
  assert.ok(sunElevation(0,0,Date.UTC(2026,2,20,12))>85);
  assert.ok(sunElevation(0,0,Date.UTC(2026,2,20,0))< -85);
});
test('sensor screening respects daylight and weather assumptions',()=>{
  const {screenPass,offNadir}=require('../src/orbits');
  const sat=makeSat(records.find(r=>r.NORAD_CAT_ID===39084));
  const peak=Date.parse(sat.epoch+'Z');
  const point=subpoint(sat,peak);
  const pass={start:peak-1000,end:peak+1000,peak,sun:30,cloud:10};
  assert.equal(screenPass(sat,pass,point.lat,point.lon).screen,'Potential');
  assert.equal(screenPass(sat,{...pass,sun:-5},point.lat,point.lon).screen,'Outside bounds');
  assert.equal(screenPass(sat,{...pass,cloud:90},point.lat,point.lon).screen,'Cloud limited');
  assert.equal(screenPass(sat,{...pass,cloud:null},point.lat,point.lon).screen,'Weather unknown');
  assert.ok(Math.abs(offNadir(90,500))<0.001);
});
test('includes unclassified passes when calculating conservative gaps',()=>{
  const passes=[{start:10,end:30,type:'Unclassified'},{start:20,end:40,type:'SAR'}];
  assert.deepEqual(gaps(passes,0,50,true),[{start:0,end:10},{start:40,end:50}]);
});
