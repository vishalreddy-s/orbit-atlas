// CelesTrak GP updates every two hours. Retain each successful group so a
// failed request does not cause the other groups to be downloaded again.
const UPDATE_MS=2*60*60*1000;
const NETWORK_RETRY_MS=15*60*1000;
const GROUPS=['resource','stations','sar'];

function createOrbitalFeed({fetchImpl=globalThis.fetch, now=Date.now, warn=console.warn}={}) {
  const cache=new Map();
  let nextAttempt=0, inflight=null, blocked=false, latest=null, isLive=false;
  async function load() {
    if(inflight)return inflight;
    if(now()<nextAttempt || blocked)return {live:isLive,records:latest};
    inflight=Promise.resolve().then(async()=>{
      try {
        for(const group of GROUPS) {
          const saved=cache.get(group);
          if(saved && now()-saved.at<UPDATE_MS)continue;
          const url='https://celestrak.org/NORAD/elements/gp.php?GROUP='+group.toUpperCase()+'&FORMAT=json';
          const response=await fetchImpl(url,{signal:AbortSignal.timeout(12000),redirect:'manual'});
          if(response.status!==200) {
            blocked=true;
            throw Error('HTTP '+response.status+' for '+group+'; refresh paused until restart. Check CelesTrak usage policy.');
          }
          const rows=await response.json();
          if(!Array.isArray(rows)||!rows.length)throw Error('Invalid orbital feed for '+group);
          cache.set(group,{at:now(),rows:rows.map(r=>({...r,_group:group}))});
        }
        latest=GROUPS.flatMap(group=>cache.get(group).rows);
        nextAttempt=Math.min(...GROUPS.map(group=>cache.get(group).at+UPDATE_MS));
        isLive=true;
        return {live:true,records:latest};
      } catch(error) {
        isLive=false;
        nextAttempt=now()+NETWORK_RETRY_MS;
        const cause=error.cause?.code || error.cause?.message || error.code || error.name;
        warn('CelesTrak refresh failed:',error.message,'cause:',cause);
        return {live:false,records:latest};
      }
    }).finally(()=>{inflight=null;});
    return inflight;
  }
  return {load};
}
module.exports={createOrbitalFeed};
