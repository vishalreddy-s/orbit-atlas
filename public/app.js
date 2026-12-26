const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=t=>new Date(t).toLocaleTimeString('en-GB',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hour12:false});
const stamp=t=>t?new Date(typeof t==='string'&&!/[Z+-]$/.test(t)?t+'Z':t).toLocaleString('en-GB',{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'})+' UTC':'Unavailable';
let data=null, map, base, labels, marker, tracks, satLayer, rings=[], timer, request=0, trackRequest=0, currentLayer='Satellite', target=[28.6139,77.2090], selected=null;
function clock(){ $('clock').textContent=new Date().toISOString().slice(11,19)+' UTC'; }
clock();setInterval(clock,1000);
function setLayer(){
  if(base)map.removeLayer(base);if(labels)map.removeLayer(labels);
  if(currentLayer==='Satellite'){
    base=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri, Maxar, Earthstar Geographics'});
    labels=L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{maxZoom:19});
    base.addTo(map);labels.addTo(map);
  }else{
    labels=null;base=L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',{maxZoom:20,attribution:'© OpenStreetMap contributors © CARTO'}).addTo(map);
  }
  $('layer').textContent=currentLayer;
}
function initMap(){
  map=L.map('map',{zoomControl:false}).setView(target,8);
  L.control.zoom({position:'topright'}).addTo(map);
  setLayer();
  tracks=L.layerGroup().addTo(map);satLayer=L.layerGroup().addTo(map);
  rings=[20000,40000].map(radius=>L.circle(target,{radius,color:'#49d9e6',weight:1,opacity:.55,fill:false,dashArray:'4 6',interactive:false}).addTo(map));
  marker=L.marker(target,{icon:L.divIcon({className:'target-marker',iconSize:[30,30],iconAnchor:[15,15]})}).addTo(map);
  map.on('click',e=>{setTarget(e.latlng.lat,e.latlng.lng,false);load();});
  updateCoords();
}
function updateCoords(){ $('map-coords').textContent=target[0].toFixed(4)+'° , '+target[1].toFixed(4)+'°'; }
function setTarget(lat,lon,recenter=true){
  lon=((lon+180)%360+360)%360-180;lat=Math.max(-90,Math.min(90,lat));
  target=[+lat.toFixed(4),+lon.toFixed(4)];$('lat').value=target[0];$('lon').value=target[1];
  window.googleView?.setTarget(target,recenter);
  rings.forEach(r=>r.setLatLng(target));marker.setLatLng(target);if(recenter)map.setView(target,8);updateCoords();
  gibsKey='';
  tracks.clearLayers();window.googleView?.clearTrack();selected=null;trackRequest++;$('selected-pass').hidden=true;
  $('alert-badge').textContent='Updating';$('alert-badge').classList.remove('high-alert');$('alert-content').textContent='Calculating estimates for the new target…';
}
$('layer').onclick=()=>{currentLayer=currentLayer==='Satellite'?'Street':'Satellite';setLayer();window.googleView?.setLayer(currentLayer);};
$('recenter').onclick=()=>{map.setView(target,8);window.googleView?.recenter(target);};
$('location-form').onsubmit=e=>{e.preventDefault();setTarget(Number($('lat').value),Number($('lon').value));load();};
document.querySelectorAll('[data-lat]').forEach(b=>b.onclick=()=>{setTarget(+b.dataset.lat,+b.dataset.lon);load();});
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.view)));
function showView(view){
  for(const v of ['monitor','catalog','sources'])$(v+'-view').hidden=v!==view;
  document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  const titles={monitor:['Overpass monitor','Explore predicted satellite passes for any ground location.'],catalog:['Satellite catalog','Inspect the sensor families used in the current predictions.'],sources:['Data sources','Review feed freshness, calculation methods and coverage.']};
  $('page-title').textContent=titles[view][0];$('page-description').textContent=titles[view][1];
  if(view==='monitor')setTimeout(()=>map.invalidateSize(),30);
  if(view==='sources')loadGibs();
}
function renderTimeline(){
  if(!data)return;
  const span=data.end-data.start;
  const axis=Array.from({length:5},(_,i)=>fmt(data.start+span*i/4));
  const lane=type=>{
    const bins=Array.from({length:48},()=>[]);
    data.passes.forEach((p,i)=>{if(p.type===type)bins[Math.min(47,Math.max(0,Math.floor(48*(p.start-data.start)/span)))].push(i);});
    const max=Math.max(1,...bins.map(b=>b.length));
    return '<div class="lane-row"><span>'+esc(type)+'</span><div class="density-lane">'+bins.map((b,i)=>{
      if(!b.length)return '<span></span>';
      const opacity=.35+.65*b.length/max;
      return '<button class="'+(type==='SAR'?'sar':'optical')+'" style="opacity:'+opacity+'" data-pass="'+b[0]+'" title="'+b.length+' passes starting near '+fmt(data.start+span*i/48)+' UTC" aria-label="View first of '+b.length+' passes in this interval"></button>';
    }).join('')+'</div></div>';
  };
  $('timeline').innerHTML='<div class="time-axis">'+axis.map(t=>'<span>'+t+'</span>').join('')+'</div>'+lane('Optical')+lane('SAR')+'<div class="time-label">Pass starts per interval · UTC · Select a bar to view the first pass</div>';
  const gapList=data.gaps.filter(g=>g.end-g.start>=300000).slice(0,6);
  $('timeline').insertAdjacentHTML('beforeend','<details class="gap-details"><summary>Gaps in modeled passes · '+gapList.length+(data.gaps.length>6?'+':'')+'</summary>'+ (gapList.map(g=>'<div>'+fmt(g.start)+' – '+fmt(g.end)+' UTC <span>'+Math.round((g.end-g.start)/60000)+' min</span></div>').join('')||'<p>No gaps of at least five minutes.</p>')+'<p>Gaps reflect the curated catalog and 10° threshold only.</p></details>');
  bindPasses($('timeline'));
}
function bindPasses(root){root.querySelectorAll('[data-pass]').forEach(b=>b.onclick=()=>showTrack(+b.dataset.pass));}
function renderTable(){
  if(!data)return;
  const filter=$('filter').value;
  const rows=data.passes.map((p,i)=>({p,i})).filter(({p})=>filter==='All'||p.type===filter);
  $('pass-table').innerHTML=rows.slice(0,50).map(({p,i})=>'<tr><td><strong>'+esc(p.name)+'</strong><span class="sensor-tag">'+esc(p.type)+' · '+p.id+'</span></td><td>'+fmt(p.start)+(p.clippedStart?' · ongoing':'')+'</td><td>'+p.elevation.toFixed(1)+'°</td><td><span class="condition">'+esc(p.condition)+'</span></td><td><span class="condition">'+esc(p.screen)+'</span></td><td><button class="row-action" data-pass="'+i+'">Track ↗</button></td></tr>').join('')||'<tr><td colspan="6">No modeled passes in this window.</td></tr>';
  $('table-footer').textContent=rows.length>50?'Showing first 50 of '+rows.length+' passes':rows.length+' modeled pass'+(rows.length===1?'':'es')+' · Times in UTC';
  bindPasses($('pass-table'));
}
$('filter').onchange=renderTable;
$('export').onclick=()=>{
  if(!data)return;
  const filter=$('filter').value;
  const rows=data.passes.filter(p=>filter==='All'||p.type===filter);
  const csvCell=v=>{let s=String(v??'');if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const header=['Satellite','NORAD ID','Sensor','Rise UTC','Peak UTC','Set UTC','Peak elevation deg','Peak range km','Peak azimuth deg','Sun elevation deg','Cloud cover percent','Condition','Screening','Off-nadir at peak deg','Element epoch'];
  const lines=[header,...rows.map(p=>[p.name,p.id,p.type,new Date(p.start).toISOString(),new Date(p.peak).toISOString(),new Date(p.end).toISOString(),p.elevation,p.range,p.azimuth,p.sun,p.cloud,p.condition,p.screen,p.offNadir,p.epoch])];
  const url=URL.createObjectURL(new Blob([lines.map(r=>r.map(csvCell).join(',')).join('\n')],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='orbit-atlas-passes.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
async function showTrack(i){
  const p=data?.passes[i];if(!p)return;
  const token=++trackRequest;
  try{
    const r=await fetch('/api/track?'+new URLSearchParams({id:p.id,start:p.start,end:p.end}));
    if(!r.ok)throw Error('Track unavailable');
    const {points}=await r.json();if(token!==trackRequest)return;
    tracks.clearLayers();window.googleView?.drawTrack(points,target,p.name);selected=p.id;
    const detail=$('selected-pass');detail.hidden=false;
    detail.innerHTML='<div class="detail-top"><strong>'+esc(p.name)+'</strong><button class="subtle" id="clear-track">Clear track</button></div><div class="detail-grid">'+
      [['Rise',p.clippedStart?'Before window':stamp(p.start)],['Peak',stamp(p.peak)],['Set',p.clippedEnd?'After window':stamp(p.end)],['Range at peak',p.range+' km'],['Azimuth at peak',p.azimuth+'°'],['Sun elevation',p.sun+'°'],['Cloud forecast',p.cloud===null?'Unavailable':p.cloud+'%'],['Off-nadir at peak',p.offNadir===null?'Unavailable':p.offNadir+'°'],['Sensor screen',p.screen],['Element epoch',stamp(p.epoch)],['Orbital source',p.source||'Unknown']].map(([k,v])=>'<div><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong></div>').join('')+'</div>';
    $('clear-track').onclick=()=>{tracks.clearLayers();window.googleView?.clearTrack();selected=null;detail.hidden=true;trackRequest++;};
    let segment=[],last=null;const segments=[];
    for(const pt of points){if(last&&Math.abs(pt.lon-last.lon)>180){if(segment.length>1)segments.push(segment);segment=[];}segment.push([pt.lat,pt.lon]);last=pt;}
    if(segment.length>1)segments.push(segment);
    for(const seg of segments)L.polyline(seg,{color:'#ac99ff',weight:3,opacity:.95,dashArray:'7 5'}).addTo(tracks);
    if(points.length){const pt=points[Math.floor(points.length/2)];L.circleMarker([pt.lat,pt.lon],{radius:6,color:'#fff',fillColor:'#ac99ff',fillOpacity:1}).bindTooltip(esc(p.name)+' · predicted ground track').addTo(tracks);}
    L.polyline([[target[0],target[1]],[target[0],target[1]]],{opacity:0}).addTo(tracks);
    map.setView(target,Math.min(map.getZoom(),6));
    $('live-text').textContent='Track: '+p.name;
    document.querySelector('.map-panel').scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(e){$('live-text').textContent=e.message;}
}
function renderAlerts(){
  const alerts=data.alerts||[], estimated=data.estimatedGaps||[];
  const next=estimated.find(g=>g.end-g.start>=300000);
  const badge=$('alert-badge');
  badge.textContent=alerts.length?'HIGH · '+alerts.length+' unclassified':'No unclassified alert';
  badge.classList.toggle('high-alert',alerts.length>0);
  const gap=next?'<strong>Next estimated gap</strong><p>'+esc(stamp(next.start))+' – '+esc(stamp(next.end))+'</p>':'<strong>No estimated gap of 5 minutes or more</strong>';
  const items=alerts.slice(0,5).map(p=>'<div class="alert-item"><strong>'+esc(p.name)+'</strong><span>NORAD '+p.id+' · '+(p.clippedStart?'Above threshold now':'Starts '+esc(stamp(p.start)))+'</span></div>').join('');
  $('alert-content').innerHTML='<div class="gap-summary">'+gap+'<p class="muted">Based on screened passes. Unclassified passes are treated as uncertain. This cannot guarantee no imaging.</p></div>'+
    (alerts.length?'<div class="alert-list"><strong>HIGH · Unclassified sensor passes within 15 minutes</strong>'+items+'</div>':'')+
    '<p class="muted alert-limit">Alerts cover cataloged objects without a sensor classification. Untracked satellites cannot be detected by this app.</p>';
}
function render(){
  renderAlerts();
  $('pass-count').textContent=data.passes.length;
  $('over-count').textContent=data.overhead.length;
  $('cloud').textContent=data.weather.cloud===null?'—':data.weather.cloud+'%';
  $('cloud-foot').textContent=data.weather.status==='stale'?'Cached forecast':data.weather.status==='unavailable'?'Forecast unavailable':'Forecast at target';
  const h=(data.end-data.start)/3600000;
  $('pass-foot').textContent='Next '+h+' hours';$('window-badge').textContent=h+' HOURS';
  $('live-text').textContent=data.source.live?'Live feed · '+fmt(data.start):'Snapshot · '+fmt(data.start);
  $('live-pill').classList.toggle('stale',!data.source.live);
  $('source-status').textContent=data.source.provider+' · '+(data.source.live?'Feed refreshed ':'Cached ')+stamp(data.source.fetchedAt)+' · '+data.source.objects+' objects · '+data.source.classified+' classified. Oldest modeled epoch '+stamp(data.source.oldestEpoch)+(data.source.sources||[]).map(s=>' · '+s.name+': '+s.status+(s.fetchedAt?' ('+stamp(s.fetchedAt)+')':'')).join('');
  const weather=data.weather;
  $('weather-status').textContent=weather.status==='fresh'?'Last forecast fetch · '+stamp(weather.fetchedAt):
    (weather.status==='stale'?'Cached forecast · '+stamp(weather.fetchedAt):'Forecast unavailable')+
    (weather.error?' · '+weather.error:'')+(weather.retryAt?' · Retry after '+stamp(weather.retryAt):'');
  $('catalog-list').innerHTML=data.catalog.map(s=>'<div class="catalog-entry"><div><strong>'+esc(s.name)+'</strong><div class="sensor-tag">NORAD '+s.id+' · '+esc(s.source)+' · Epoch '+stamp(s.epoch)+'</div></div><span class="condition">'+esc(s.type)+'</span></div>').join('');
  window.googleView?.satellites(data.overhead);
  satLayer.clearLayers();
  for(const s of data.overhead){
    if(Number.isFinite(s.lat)&&Number.isFinite(s.lon))L.circleMarker([s.lat,s.lon],{radius:5,color:'#fff',fillColor:s.type==='SAR'?'#ac99ff':'#49d9e6',fillOpacity:1,weight:1}).bindTooltip(esc(s.name)+' · '+s.elevation+'°').addTo(satLayer);
  }
  renderTimeline();renderTable();
}
async function load(){
  const seq=++request;
  $('live-text').textContent='Updating…';
  try{
    const res=await fetch('/api/dashboard?'+new URLSearchParams({lat:target[0],lon:target[1],hours:$('hours').value}));
    const result=await res.json();if(!res.ok)throw Error(result.error||'Request failed');
    if(seq!==request)return;data=result;render();
  }catch(e){
    if(seq!==request)return;$('live-text').textContent='Update failed';$('live-pill').classList.add('stale');
    $('timeline').innerHTML='<div class="empty error">'+esc(e.message)+' · Update target to retry.</div>';
    $('alert-badge').textContent='Unavailable';$('alert-badge').classList.remove('high-alert');
    $('alert-content').textContent='Current estimates are unavailable. Retry the update before relying on previous results.';
  }
}
function schedule(){clearInterval(timer);if($('auto').checked)timer=setInterval(load,60000);}
$('auto').onchange=schedule;
initMap();window.setupGoogleMaps?.({getTarget:()=>target,onTarget:(lat,lon)=>{setTarget(lat,lon,false);load();},getLayer:()=>currentLayer,getData:()=>data});schedule();load();

// GIBS is dated imagery, independent of orbital predictions.
let gibsKey='',gibsSequence=0,gibsLatest=null,gibsPending=null;
async function loadGibs(){
  if(gibsLatest){renderGibs();if(Date.now()-Date.parse(gibsLatest.fetchedAt)<21600000)return;}
  if(gibsPending)return gibsPending;
  $('gibs-status').textContent='Checking NASA imagery availability…';
  gibsPending=fetch('/api/gibs').then(r=>r.json()).then(meta=>{
    if(!meta.date)throw Error('NASA imagery metadata unavailable. Try again later.');
    gibsLatest=meta;renderGibs();
  }).catch(e=>{$('gibs-status').textContent=e.message;}).finally(()=>{gibsPending=null;});
  return gibsPending;
}
function renderGibs(){
  if(!gibsLatest)return;
  const date=$('gibs-date');
  date.max=gibsLatest.date;
  if(!date.value||date.value>date.max)date.value=gibsLatest.date;
  const key=target.join(',')+':'+date.value;
  if(key===gibsKey)return;
  gibsKey=key;const sequence=++gibsSequence,z=6,n=2**z;
  const lat=Math.max(-85,Math.min(85,target[0]))*Math.PI/180;
  const x=Math.floor((target[1]+180)/360*n);
  const y=Math.floor((1-Math.asinh(Math.tan(lat))/Math.PI)/2*n);
  const box=$('gibs-tiles');box.replaceChildren();
  let loaded=0,failed=0,total=0;
  const status=()=>$('gibs-status').textContent='VIIRS · '+date.value+' UTC · '+loaded+' loaded, '+failed+' unavailable of '+total+' tiles · Metadata '+gibsLatest.status+' · '+stamp(gibsLatest.fetchedAt);
  for(let dy=-1;dy<=0;dy++)for(let dx=-1;dx<=1;dx++){
    const col=((x+dx)%n+n)%n,row=Math.max(0,Math.min(n-1,y+dy));
    const img=document.createElement('img');total++;
    img.alt='NASA VIIRS imagery tile';
    img.onload=()=>{if(sequence===gibsSequence){loaded++;status();}};
    img.onerror=()=>{if(sequence===gibsSequence){failed++;img.classList.add('missing');status();}};
    img.src='https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/'+date.value+'/GoogleMapsCompatible_Level9/'+z+'/'+row+'/'+col+'.jpeg';
    box.append(img);
  }
  status();
}
$('gibs-date').addEventListener('change',()=>{gibsKey='';renderGibs();});
