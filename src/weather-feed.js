const FRESH_MS=15*60*1000;
const MAX_STALE_MS=24*60*60*1000;
const RETRY_MS=60*1000;

function createWeatherFeed({fetchImpl=globalThis.fetch,now=Date.now,warn=console.warn}={}) {
  const cache=new Map(), pending=new Map();
  let providerRetryAt=0;
  function result(entry) {
    const good=entry?.good;
    if(good && now()-good.at<=MAX_STALE_MS) {
      return {hours:good.hours,fetchedAt:good.fetchedAt,
        status:entry.error || now()-good.at>=FRESH_MS?'stale':'fresh',error:entry.error||null,retryAt:entry.retryAt||null};
    }
    return {hours:[],fetchedAt:good?.fetchedAt||null,status:'unavailable',
      error:entry?.error||null,retryAt:entry?.retryAt||null};
  }
  async function load(lat,lon) {
    const key=lat.toFixed(2)+','+lon.toFixed(2);
    const entry=cache.get(key);
    if(pending.has(key))return pending.get(key);
    if(entry?.good && !entry.error && now()-entry.good.at<FRESH_MS)return result(entry);
    if((entry?.retryAt||0)>now() || providerRetryAt>now()) {
      if(!entry)return {hours:[],fetchedAt:null,status:'unavailable',error:'HTTP 429',retryAt:providerRetryAt};
      return result(providerRetryAt>now()?{...entry,error:entry?.error||'HTTP 429',retryAt:providerRetryAt}:entry);
    }
    const task=Promise.resolve().then(async()=>{
      let error=null, retryAt=null, good=entry?.good;
      try {
        const url=new URL('https://api.open-meteo.com/v1/forecast');
        url.search=new URLSearchParams({latitude:lat,longitude:lon,hourly:'cloud_cover',timezone:'GMT',forecast_days:3});
        const response=await fetchImpl(url,{signal:AbortSignal.timeout(9000)});
        if(!response.ok) {
          if(response.status===429)providerRetryAt=now()+FRESH_MS;
          throw Object.assign(Error('HTTP '+response.status),{weatherCode:'HTTP '+response.status});
        }
        const json=await response.json(), times=json.hourly?.time, clouds=json.hourly?.cloud_cover;
        if(!Array.isArray(times)||!Array.isArray(clouds)||times.length!==clouds.length||!times.length)
          throw Object.assign(Error('Invalid forecast response'),{weatherCode:'Invalid response'});
        const hours=times.map((t,i)=>({time:Date.parse(t+'Z'),cloud:clouds[i]}))
          .filter(h=>Number.isFinite(h.time) && Number.isFinite(h.cloud) && h.cloud>=0 && h.cloud<=100);
        if(!hours.length)throw Object.assign(Error('No valid forecast hours'),{weatherCode:'Invalid response'});
        good={hours,at:now(),fetchedAt:new Date(now()).toISOString()};
      } catch(e) {
        error=e.weatherCode || e.cause?.code || (e.name==='TimeoutError'?'Connection timeout':'Fetch failed');
        retryAt=Math.max(now()+RETRY_MS,providerRetryAt);
        warn('Open-Meteo forecast failed:',error);
      }
      const updated={good,error,retryAt};
      if(!cache.has(key) && cache.size>=256)cache.delete(cache.keys().next().value);
      cache.set(key,updated);
      return result(updated);
    }).finally(()=>pending.delete(key));
    pending.set(key,task);
    return task;
  }
  return {load};
}
module.exports={createWeatherFeed};
