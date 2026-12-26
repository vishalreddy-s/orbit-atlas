const express=require('express');
const path=require('path');
const fs=require('fs');
const {makeSat,look,subpoint,findPasses,gaps,screenPass}=require('./src/orbits');
const app=express();
const dataPath=path.join(__dirname,'data');
const snapshot=[...JSON.parse(fs.readFileSync(path.join(dataPath,'resource.json'))),...JSON.parse(fs.readFileSync(path.join(dataPath,'stations.json'))),...JSON.parse(fs.readFileSync(path.join(dataPath,'sar.json'))).map(r=>({...r,_group:'sar'}))];
const meta=JSON.parse(fs.readFileSync(path.join(dataPath,'metadata.json')));
const compile=rows=>[...new Map(rows.map(r=>[r.NORAD_CAT_ID,r])).values()].map(makeSat).filter(Boolean);
const {createCombinedFeed}=require('./src/combined-feed');
const orbitalFeed=createCombinedFeed();
let sources=[];
let catalog=compile(snapshot), fetchedAt=meta.downloadedAt, live=false, provider='CelesTrak snapshot', appliedRecords=null;
async function refreshCatalog() {
  const result=await orbitalFeed.load();
  live=result.live;
  sources=result.sources||[];
  if(result.records && result.records!==appliedRecords) {
    const next=compile(result.records);
    if(!next.length) {live=false;console.warn('Empty compiled orbital catalog');return;}
    catalog=next;
    provider='Combined orbital feeds';
    fetchedAt=sources.map(s=>s.fetchedAt).filter(Boolean).sort().at(-1)||meta.downloadedAt;
    appliedRecords=result.records;
  }
}
const {createWeatherFeed}=require('./src/weather-feed');
const weatherFeed=createWeatherFeed();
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
    const [,w]=await Promise.all([refreshCatalog(),weatherFeed.load(lat,lon)]);
    const start=Date.now(),end=start+hours*3600000;
    const known=catalog.filter(s=>s.type!=='Unclassified');
    const passes=known.flatMap(s=>findPasses(s,lat,lon,start,end)).sort((a,b)=>a.start-b.start);
    const byId=new Map(known.map(s=>[s.id,s]));
    for(const p of passes) {
      p.cloud=w.status==='fresh'?cloudAt(w,p.peak):null;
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
    res.json({catalog:known.map(({id,name,type,epoch,source})=>({id,name,type,epoch,source})).sort((a,b)=>a.name.localeCompare(b.name)),location:{lat,lon},start,end,passes,gaps:gaps(passes,start,end),estimatedGaps,alerts,overhead,
      weather:{cloud:cloudAt(w,start),fetchedAt:w.fetchedAt,status:w.status,error:w.error,retryAt:w.retryAt},
      source:{fetchedAt,live,provider,sources,objects:catalog.length,classified:known.length,oldestEpoch:known.length?known.reduce((a,s)=>s.epoch<a?s.epoch:a,known[0].epoch):null}});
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
const {createGibsFeed}=require('./src/gibs-feed');
const gibsFeed=createGibsFeed();
app.get('/api/gibs',async(_req,res)=>res.json(await gibsFeed.load()));
app.get('/api/map-config',(_req,res)=>res.json({key:process.env.GOOGLE_MAPS_API_KEY||'',mapId:process.env.GOOGLE_MAPS_MAP_ID||'DEMO_MAP_ID'}));
app.get('/health',(_req,res)=>res.json({status:'ok'}));
app.use('/vendor/leaflet',express.static(path.join(__dirname,'node_modules/leaflet/dist')));
app.use(express.static(path.join(__dirname,'public')));
app.listen(process.env.PORT||3000,()=>{
  console.log('Orbit Atlas listening on port '+(process.env.PORT||3000));
  refreshCatalog().catch(error=>console.warn('Initial orbital refresh failed:',error.message));
});
