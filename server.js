const express=require('express');
const path=require('path');
const fs=require('fs');
const {makeSat,look,subpoint,findPasses,gaps,screenPass}=require('./src/orbits');
const app=express();
const dataPath=path.join(__dirname,'data');
const snapshot=[...JSON.parse(fs.readFileSync(path.join(dataPath,'resource.json'))),...JSON.parse(fs.readFileSync(path.join(dataPath,'stations.json'))),...JSON.parse(fs.readFileSync(path.join(dataPath,'sar.json'))).map(r=>({...r,_group:'sar'}))];
const meta=JSON.parse(fs.readFileSync(path.join(dataPath,'metadata.json')));
const compile=rows=>[...new Map(rows.map(r=>[r.NORAD_CAT_ID,r])).values()].map(makeSat).filter(Boolean);
let catalog=compile(snapshot), fetchedAt=meta.downloadedAt, live=false, lastAttempt=0, inflight=null;
const TWO_HOURS=7200000;
async function refreshCatalog() {
  if(inflight)return inflight;
  if(Date.now()-lastAttempt<TWO_HOURS)return;
  lastAttempt=Date.now();
  inflight=(async()=>{
    try {
      const groups=await Promise.all(['resource','stations','sar'].map(async group=>{
        const response=await fetch('https://celestrak.org/NORAD/elements/gp.php?GROUP='+group+'&FORMAT=json',{signal:AbortSignal.timeout(12000)});
        if(!response.ok)throw Error('CelesTrak '+response.status);
        const rows=await response.json();
        if(!Array.isArray(rows)||!rows.length)throw Error('Invalid orbital feed');
        return rows.map(r=>({...r,_group:group}));
      }));
      const next=compile(groups.flat());
      if(!next.length)throw Error('Empty orbital catalog');
      catalog=next;fetchedAt=new Date().toISOString();live=true;
    } catch(error) { live=false;console.warn('Using bundled orbital snapshot:',error.message); }
    finally { inflight=null; }
  })();
  return inflight;
}
const weatherCache=new Map();
async function weather(lat,lon) {
  const key=lat.toFixed(2)+','+lon.toFixed(2), cached=weatherCache.get(key);
  if(cached && Date.now()-cached.at<900000)return cached.value;
  try {
    const url=new URL('https://api.open-meteo.com/v1/forecast');
    url.search=new URLSearchParams({latitude:lat,longitude:lon,hourly:'cloud_cover',timezone:'GMT',forecast_days:3});
    const res=await fetch(url,{signal:AbortSignal.timeout(9000)});
    if(!res.ok)throw Error('Weather '+res.status);
    const json=await res.json();
    if(!json.hourly?.time)throw Error('Invalid weather feed');
    const value={hours:json.hourly.time.map((t,i)=>({time:Date.parse(t+'Z'),cloud:json.hourly.cloud_cover[i]})),fetchedAt:new Date().toISOString()};
    if(weatherCache.size>=256)weatherCache.delete(weatherCache.keys().next().value);
    weatherCache.set(key,{at:Date.now(),value});return value;
  } catch {return {hours:[],fetchedAt:null};}
}
function cloudAt(w,t) {
  let nearest=null;
  for(const h of w.hours)if(h.cloud!==null && (!nearest || Math.abs(h.time-t)<Math.abs(nearest.time-t)))nearest=h;
  return nearest && Math.abs(nearest.time-t)<=3600000 ? nearest.cloud : null;
}
app.get('/api/dashboard',async(req,res)=>{
  const lat=Number(req.query.lat),lon=Number(req.query.lon),hours=Number(req.query.hours??24);
  if(req.query.lat===undefined||req.query.lon===undefined||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180||![6,12,24,48].includes(hours))
    return res.status(400).json({error:'Provide latitude −90 to 90, longitude −180 to 180, and 6, 12, 24 or 48 hours.'});
  try {
    const [,w]=await Promise.all([refreshCatalog(),weather(lat,lon)]);
    const start=Date.now(),end=start+hours*3600000;
    const known=catalog.filter(s=>s.type!=='Unclassified');
    const passes=known.flatMap(s=>findPasses(s,lat,lon,start,end)).sort((a,b)=>a.start-b.start);
    const byId=new Map(known.map(s=>[s.id,s]));
    for(const p of passes) {
      p.cloud=cloudAt(w,p.peak);
      Object.assign(p,screenPass(byId.get(p.id),p,lat,lon));
      p.condition=p.type==='SAR'?'Day / night':p.sun<=0?'Night':p.cloud===null?'Weather unknown':p.cloud>=70?'Cloudy':p.cloud>=40?'Partly cloudy':'Daylight';
    }
    // Unclassified means a cataloged object with no assigned sensor family.
    // These are predictions and cannot reveal uncataloged objects.
    const unknownPasses=catalog.filter(s=>s.type==='Unclassified')
      .flatMap(s=>findPasses(s,lat,lon,start,end)).sort((a,b)=>a.start-b.start);
    const alerts=unknownPasses.filter(p=>p.start<=start+15*60000);
    const blockers=[...passes.filter(p=>['Potential','Weather unknown','Unknown'].includes(p.screen)),...unknownPasses];
    const estimatedGaps=gaps(blockers,start,end,true);
    const overhead=known.map(s=>{const a=look(s,lat,lon,start);return a&&a.elevation>=10?{id:s.id,name:s.name,type:s.type,elevation:+a.elevation.toFixed(1),...subpoint(s,start)}:null}).filter(Boolean);
    res.json({catalog:known.map(({id,name,type,epoch})=>({id,name,type,epoch})).sort((a,b)=>a.name.localeCompare(b.name)),location:{lat,lon},start,end,passes,gaps:gaps(passes,start,end),estimatedGaps,alerts,overhead,
      weather:{cloud:cloudAt(w,start),fetchedAt:w.fetchedAt},
      source:{fetchedAt,live,objects:catalog.length,classified:known.length,oldestEpoch:known.length?known.reduce((a,s)=>s.epoch<a?s.epoch:a,known[0].epoch):null}});
  } catch(error){console.error(error);res.status(500).json({error:'Unable to calculate passes. Please try again.'});}
});
app.get('/api/track',async(req,res)=>{
  await refreshCatalog();
  const obj=catalog.find(s=>s.id===Number(req.query.id));
  const start=Number(req.query.start),end=Number(req.query.end);
  if(!obj||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>172800000 || !Number.isFinite(new Date(start).getTime()) || !Number.isFinite(new Date(end).getTime()))
    return res.status(400).json({error:'Invalid track interval.'});
  const points=[];
  const step=Math.max(15000,(end-start)/80);
  for(let t=start;t<end;t+=step){const p=subpoint(obj,t);if(p)points.push({...p,time:t});}
  const p=subpoint(obj,end);if(p)points.push({...p,time:end});
  res.json({points});
});
app.get('/api/map-config',(_req,res)=>res.json({key:process.env.GOOGLE_MAPS_API_KEY||'',mapId:process.env.GOOGLE_MAPS_MAP_ID||'DEMO_MAP_ID'}));
app.get('/health',(_req,res)=>res.json({status:'ok'}));
app.use('/vendor/leaflet',express.static(path.join(__dirname,'node_modules/leaflet/dist')));
app.use(express.static(path.join(__dirname,'public')));
app.listen(process.env.PORT||3000,()=>console.log('Orbit Atlas listening on port '+(process.env.PORT||3000)));
