const CAPABILITIES='https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml';
const LAYER='VIIRS_SNPP_CorrectedReflectance_TrueColor';
function latestDate(xml){
  const marker='<ows:Identifier>'+LAYER+'</ows:Identifier>';
  const i=xml.indexOf(marker);
  if(i<0)return null;
  const end=xml.indexOf('</Layer>',i);
  if(end<0)return null;
  const match=xml.slice(i,end).match(/<Default>(\d{4}-\d{2}-\d{2})<\/Default>/);
  return match?match[1]:null;
}
function createGibsFeed({fetchImpl=globalThis.fetch,now=Date.now,warn=console.warn}={}){
  let date=null,at=null,next=0,pending=null,status='unavailable';
  async function load(){
    if(pending)return pending;
    if(now()<next)return {date,fetchedAt:at,status};
    pending=Promise.resolve().then(async()=>{
      try{
        const response=await fetchImpl(CAPABILITIES,{signal:AbortSignal.timeout(12000)});
        if(!response.ok)throw Error('HTTP '+response.status);
        const d=latestDate(await response.text());
        if(!d)throw Error('Layer date unavailable');
        date=d;at=new Date(now()).toISOString();status='live';next=now()+6*3600000;
      }catch(e){
        status=date?'cached':'unavailable';next=now()+15*60000;
        warn('NASA GIBS metadata unavailable:',e.message);
      }
      return {date,fetchedAt:at,status};
    }).finally(()=>{pending=null;});
    return pending;
  }
  return {load};
}
module.exports={createGibsFeed,latestDate};
