// MET Norway Locationforecast guidance asks clients outside the Nordic region
// to wait at least three hours between identical requests.
const MIN_CACHE_MS=3*60*60*1000;
const MAX_STALE_MS=24*60*60*1000;
const RETRY_MS=60*1000;
const USER_AGENT='OrbitAtlas/1.0 https://github.com/vishalreddy-s/orbit-atlas';

function createWeatherFeed({fetchImpl=globalThis.fetch,now=Date.now,warn=console.warn}={}) {
  const cache=new Map(), pending=new Map();
  let providerRetryAt=0;
  function result(entry) {
    const good=entry?.good;
    if(good && now()-good.at<=MAX_STALE_MS) {
      return {hours:good.hours,fetchedAt:good.fetchedAt,
        status:entry.error || now()>=good.expires?'stale':'fresh',
        error:entry.error||null,retryAt:entry.retryAt||null};
    }
    return {hours:[],fetchedAt:good?.fetchedAt||null,status:'unavailable',
      error:entry?.error||null,retryAt:entry?.retryAt||null};
  }
  async function load(lat,lon) {
    // Use the same rounded coordinates in the cache key and upstream query.
    const latitude=lat.toFixed(2),longitude=lon.toFixed(2),key=latitude+','+longitude;
    const entry=cache.get(key);
    if(pending.has(key))return pending.get(key);
    if(entry?.good && !entry.error && now()<entry.good.expires)return result(entry);
    if((entry?.retryAt||0)>now() || providerRetryAt>now()) {
      if(!entry)return {hours:[],fetchedAt:null,status:'unavailable',error:'HTTP 429',retryAt:providerRetryAt};
      return result(providerRetryAt>now()?{...entry,error:entry.error||'HTTP 429',retryAt:providerRetryAt}:entry);
    }
    const task=Promise.resolve().then(async()=>{
      let error=null,retryAt=null,good=entry?.good;
      try {
        const url=new URL('https://api.met.no/weatherapi/locationforecast/2.0/compact');
        url.search=new URLSearchParams({lat:latitude,lon:longitude});
        const headers={'User-Agent':USER_AGENT};
        if(good?.lastModified)headers['If-Modified-Since']=good.lastModified;
        const response=await fetchImpl(url,{headers,signal:AbortSignal.timeout(9000)});
        const header=name=>response.headers?.get(name)||null;
        if(response.status===429) {
          const delay=Number(header('retry-after'));
          providerRetryAt=now()+Math.max(15*60*1000,Number.isFinite(delay)?delay*1000:0);
        }
        if(response.status!==304 && !response.ok)throw Object.assign(Error('HTTP '+response.status),{weatherCode:'HTTP '+response.status});
        let hours;
        if(response.status===304 && good)hours=good.hours;
        else {
          const json=await response.json(), series=json.properties?.timeseries;
          if(!Array.isArray(series))throw Object.assign(Error('Invalid forecast response'),{weatherCode:'Invalid response'});
          hours=series.map(row=>({time:Date.parse(row.time),cloud:row.data?.instant?.details?.cloud_area_fraction}))
            .filter(h=>Number.isFinite(h.time)&&Number.isFinite(h.cloud)&&h.cloud>=0&&h.cloud<=100);
          if(!hours.length)throw Object.assign(Error('No valid forecast hours'),{weatherCode:'Invalid response'});
        }
        const expires=Date.parse(header('expires')||'');
        good={hours,at:now(),fetchedAt:new Date(now()).toISOString(),
          expires:Math.max(now()+MIN_CACHE_MS,Number.isFinite(expires)?expires:0),
          lastModified:header('last-modified')||good?.lastModified||null};
      } catch(e) {
        error=e.weatherCode||e.cause?.code||(e.name==='TimeoutError'?'Connection timeout':'Fetch failed');
        retryAt=Math.max(now()+RETRY_MS,providerRetryAt);
        warn('MET Norway forecast failed:',error);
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
