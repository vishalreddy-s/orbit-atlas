const satellite=require('satellite.js');
const {classify}=require('./catalog');
const RAD=Math.PI/180;
function makeSat(record) {
  try {
    const sat=record.TLE_LINE1 ? satellite.twoline2satrec(record.TLE_LINE1,record.TLE_LINE2) : satellite.json2satrec(record);
    if(sat.error || !Number.isFinite(sat.jdsatepoch)) return null;
    return {sat, id:Number(record.NORAD_CAT_ID), name:record.OBJECT_NAME, type:classify(record), epoch:record.EPOCH, source:record._source||'CelesTrak snapshot'};
  } catch { return null; }
}
function look(obj, lat, lon, ms) {
  const date=new Date(ms);
  const pv=satellite.propagate(obj.sat,date);
  if(!pv || !pv.position || !Number.isFinite(pv.position.x)) return null;
  const gmst=satellite.gstime(date);
  const ecf=satellite.eciToEcf(pv.position,gmst);
  const a=satellite.ecfToLookAngles({latitude:lat*RAD,longitude:lon*RAD,height:0},ecf);
  if(!Number.isFinite(a.elevation)) return null;
  return {elevation:a.elevation/RAD, azimuth:a.azimuth/RAD, range:a.rangeSat, ecf};
}
function subpoint(obj,ms) {
  const date=new Date(ms), pv=satellite.propagate(obj.sat,date);
  if(!pv || !pv.position || !Number.isFinite(pv.position.x)) return null;
  const g=satellite.eciToGeodetic(pv.position,satellite.gstime(date));
  return {lat:g.latitude/RAD,lon:g.longitude/RAD,alt:g.height};
}
// Approximate solar elevation at the target, using the NOAA fractional-year equations.
function sunElevation(lat,lon,ms) {
  const d=new Date(ms), start=Date.UTC(d.getUTCFullYear(),0,0);
  const day=Math.floor((ms-start)/86400000);
  const hour=d.getUTCHours()+d.getUTCMinutes()/60+d.getUTCSeconds()/3600;
  const g=2*Math.PI/365*(day-1+(hour-12)/24);
  const eq=229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
  const dec=0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
  const ha=((hour*60+eq+4*lon)/4-180)*RAD;
  return Math.asin(Math.sin(lat*RAD)*Math.sin(dec)+Math.cos(lat*RAD)*Math.cos(dec)*Math.cos(ha))/RAD;
}
function findPasses(obj,lat,lon,start,end,minEl=10) {
  const val=t=>look(obj,lat,lon,t)?.elevation ?? -90;
  const crossing=(a,b,rising)=>{
    for(let i=0;i<15;i++){const m=(a+b)/2;if((val(m)>=minEl)===rising)b=m;else a=m;}
    return Math.round((a+b)/2);
  };
  const results=[];
  function finish(a,b,clippedStart,clippedEnd) {
    let lo=a,hi=b;
    if(b-a>1800000){
      let best=a,bestValue=val(a);
      for(let t=a+300000;t<b;t+=300000){const v=val(t);if(v>bestValue){best=t;bestValue=v;}}
      if(val(b)>bestValue)best=b;
      lo=Math.max(a,best-300000);hi=Math.min(b,best+300000);
    }
    for(let i=0;i<20;i++){const x=lo+(hi-lo)/3,y=hi-(hi-lo)/3;if(val(x)<val(y))lo=x;else hi=y;}
    const peak=Math.round((lo+hi)/2), p=look(obj,lat,lon,peak);
    if(!p || b<=a) return;
    results.push({id:obj.id,name:obj.name,type:obj.type,epoch:obj.epoch,source:obj.source,start:a,end:b,peak,
      elevation:+p.elevation.toFixed(1),range:Math.round(p.range),azimuth:Math.round(p.azimuth),
      sun:+sunElevation(lat,lon,peak).toFixed(1),clippedStart,clippedEnd});
  }
  let prev=start, above=val(start)>=minEl, rise=above?start:null, clipped=above;
  const step=60000;
  while(prev<end) {
    const t=Math.min(end,prev+step), next=val(t)>=minEl;
    if(!above && next){rise=crossing(prev,t,true);clipped=false;}
    if(above && !next && rise!==null){finish(rise,crossing(prev,t,false),clipped,false);rise=null;}
    above=next;prev=t;
  }
  if(above && rise!==null) finish(rise,end,clipped,true);
  return results;
}
// Spherical-Earth approximation of the angle from satellite nadir to the target.
// The bounds below are illustrative screening assumptions, not mission tasking.
function offNadir(angle,range) {
  const r=6371, satelliteRadius=Math.sqrt(r*r+range*range+2*r*range*Math.sin(angle*RAD));
  return Math.asin(Math.min(1,Math.max(-1,r*Math.cos(angle*RAD)/satelliteRadius)))/RAD;
}
function screenPass(obj,pass,lat,lon) {
  const peakLook=look(obj,lat,lon,pass.peak);
  if(!peakLook)return {screen:'Unknown',offNadir:null};
  const peakAngle=offNadir(peakLook.elevation,peakLook.range);
  if(obj.type==='Optical') {
    if(peakAngle>30 || pass.sun<=0)return {screen:'Outside bounds',offNadir:+peakAngle.toFixed(1)};
    if(pass.cloud===null)return {screen:'Weather unknown',offNadir:+peakAngle.toFixed(1)};
    return {screen:pass.cloud>=70?'Cloud limited':'Potential',offNadir:+peakAngle.toFixed(1)};
  }
  let potential=false;
  const step=Math.max(20000,(pass.end-pass.start)/100);
  for(let t=pass.start;t<=pass.end;t+=step){
    const a=look(obj,lat,lon,t);if(!a)continue;
    const angle=offNadir(a.elevation,a.range);
    if(angle>=20&&angle<=50){potential=true;break;}
  }
  if(peakAngle>=20&&peakAngle<=50)potential=true;
  return {screen:potential?'Potential':'Outside bounds',offNadir:+peakAngle.toFixed(1)};
}
function gaps(passes,start,end,includeUnclassified=false) {
  const intervals=passes.filter(p=>includeUnclassified||p.type!=='Unclassified').sort((a,b)=>a.start-b.start);
  let cursor=start;const out=[];
  for(const p of intervals){if(p.start>cursor)out.push({start:cursor,end:p.start});cursor=Math.max(cursor,p.end);}
  if(cursor<end)out.push({start:cursor,end});
  return out;
}
module.exports={makeSat,look,subpoint,sunElevation,findPasses,gaps,screenPass,offNadir};
