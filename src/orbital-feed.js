const satellite=require('satellite.js');
const UPDATE_MS=2*60*60*1000;
const RETRY_MS=15*60*1000;
const MAX_EPOCH_AGE_MS=14*86400000;
const URL='https://db.satnogs.org/api/tle/?format=json';

function normalizeTle(row,time) {
  if(!row || !Number.isSafeInteger(row.norad_cat_id)||row.norad_cat_id<=0||
     typeof row.tle1!=='string'||typeof row.tle2!=='string'||
     !row.tle1.startsWith('1 ')||!row.tle2.startsWith('2 ')||
     row.tle1.slice(2,7)!==row.tle2.slice(2,7))return null;
  try {
    const sat=satellite.twoline2satrec(row.tle1,row.tle2);
    const epochMs=(sat.jdsatepoch-2440587.5)*86400000;
    if(sat.error||!Number.isFinite(epochMs)||epochMs>time+86400000||time-epochMs>MAX_EPOCH_AGE_MS)return null;
    return {NORAD_CAT_ID:row.norad_cat_id,OBJECT_NAME:String(row.tle0||row.norad_cat_id).replace(/^0 /,'').trim(),
      TLE_LINE1:row.tle1,TLE_LINE2:row.tle2,EPOCH:new Date(epochMs).toISOString()};
  } catch {return null;}
}

function createOrbitalFeed({fetchImpl=globalThis.fetch,now=Date.now,warn=console.warn}={}) {
  let nextAttempt=0,inflight=null,latest=null,isLive=false;
  async function load() {
    if(inflight)return inflight;
    if(now()<nextAttempt)return {live:isLive,records:latest};
    inflight=Promise.resolve().then(async()=>{
      try {
        const response=await fetchImpl(URL,{signal:AbortSignal.timeout(20000)});
        if(!response.ok)throw Error('HTTP '+response.status);
        const rows=await response.json();
        if(!Array.isArray(rows)||!rows.length)throw Error('Invalid SatNOGS response');
        const records=rows.map(r=>normalizeTle(r,now())).filter(Boolean);
        if(!records.length)throw Error('No recent valid SatNOGS elements');
        latest=records;isLive=true;nextAttempt=now()+UPDATE_MS;
        return {live:true,records:latest};
      } catch(error) {
        isLive=false;nextAttempt=now()+RETRY_MS;
        warn('SatNOGS refresh failed:',error.message,error.cause?.code||'');
        return {live:false,records:latest};
      }
    }).finally(()=>{inflight=null;});
    return inflight;
  }
  return {load};
}
module.exports={createOrbitalFeed,normalizeTle};
