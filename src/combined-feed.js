const satellite=require('satellite.js');
const {createOrbitalFeed}=require('./orbital-feed');
const HOUR=3600000, MAX_AGE=14*24*HOUR;
const GROUPS=['resource','sar','stations'];
const epochMs=s=>Date.parse(typeof s==='string'&&!/(Z|[+-]\d\d:\d\d)$/.test(s)?s+'Z':s);

function mergeRecords(collections) {
  const merged=new Map();
  for(const rows of collections)for(const row of rows){
    const id=Number(row.NORAD_CAT_ID), epoch=epochMs(row.EPOCH);
    if(!Number.isSafeInteger(id)||id<=0||!Number.isFinite(epoch))continue;
    const old=merged.get(id);
    if(!old){merged.set(id,{...row});continue;}
    const group=old._group==='sar'||row._group==='sar'?'sar':old._group||row._group;
    const winner=epoch>epochMs(old.EPOCH)?row:old;
    merged.set(id,{...winner,...(group?{_group:group}:{})});
  }
  return [...merged.values()];
}

function createCelesTrakFeed({fetchImpl=globalThis.fetch,now=Date.now,warn=console.warn}={}) {
  const cache=new Map();let pending=null;
  async function load(){
    if(pending)return pending;
    pending=Promise.resolve().then(async()=>{
      await Promise.all(GROUPS.map(async group=>{
        const item=cache.get(group)||{};
        if(now()<(item.next||0))return;
        try{
          const url='https://celestrak.org/NORAD/elements/gp.php?GROUP='+group.toUpperCase()+'&FORMAT=json';
          const response=await fetchImpl(url,{signal:AbortSignal.timeout(8000),redirect:'manual'});
          if(!response.ok)throw Error('HTTP '+response.status);
          const rows=await response.json();
          if(!Array.isArray(rows))throw Error('Invalid response');
          const valid=rows.filter(r=>{
            if(!r || !Number.isSafeInteger(Number(r.NORAD_CAT_ID)))return false;
            const t=epochMs(r.EPOCH);
            if(!Number.isFinite(t)||t>now()+24*HOUR||now()-t>MAX_AGE)return false;
            try {const sat=satellite.json2satrec(r);return !sat.error&&Number.isFinite(sat.jdsatepoch);}catch{return false;}
          }).map(r=>({...r,_source:'CelesTrak',_group:group}));
          if(!valid.length)throw Error('No recent elements');
          cache.set(group,{rows:valid,at:now(),next:now()+2*HOUR,live:true});
        }catch(e){
          const delay=e.message.startsWith('HTTP ') ? 2*HOUR : 30*60000;
          cache.set(group,{...item,next:now()+delay,live:false});
          warn('CelesTrak '+group+' refresh failed:',e.message);
        }
      }));
      const entries=[...cache.values()];
      return {live:entries.some(e=>e.live),records:entries.flatMap(e=>e.rows||[]),
        fetchedAt:entries.some(e=>e.at)?new Date(Math.max(...entries.filter(e=>e.at).map(e=>e.at))).toISOString():null,
        status:entries.some(e=>e.live)?(entries.every(e=>e.live)?'live':'partial'):entries.some(e=>e.rows)?'cached':'unavailable'};
    }).finally(()=>{pending=null;});
    return pending;
  }
  return {load};
}

function createCombinedFeed(options={}) {
  const sat=createOrbitalFeed(options),cel=createCelesTrakFeed(options);
  let satAt=null,lastResult=null,lastSat=null,lastCel=null,inflight=null;
  async function load(){
    if(inflight)return inflight;
    inflight=Promise.resolve().then(async()=>{
      const [s,c]=await Promise.all([sat.load(),cel.load()]);
      if(s.live && s.records!==lastSat){satAt=new Date((options.now||Date.now)()).toISOString();lastSat=s.records;}
      const key=JSON.stringify([s.live,satAt,c.status,c.fetchedAt,c.records.length]);
      if(lastResult && lastCel===c.records.length && lastResult.key===key && lastResult.satRef===s.records)return lastResult.value;
      lastCel=c.records.length;
      const sr=(s.records||[]).map(r=>({...r,_source:'SatNOGS'}));
      const records=mergeRecords([sr,c.records]);
      const sources=[{name:'SatNOGS',status:s.live?'live':s.records?'cached':'unavailable',fetchedAt:satAt},
        {name:'CelesTrak',status:c.status,fetchedAt:c.fetchedAt}];
      const value={live:s.live||c.live,records:records.length?records:null,sources};
      lastResult={key,satRef:s.records,value};
      return value;
    }).finally(()=>{inflight=null;});
    return inflight;
  }
  return {load};
}
module.exports={createCombinedFeed,createCelesTrakFeed,mergeRecords,epochMs};
