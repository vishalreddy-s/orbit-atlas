// Optional Google Maps integration. The Leaflet map remains available without a key.
window.setupGoogleMaps=async function({getTarget,onTarget,getLayer,getData}){
  const el=id=>document.getElementById(id);
  let googleMap, pano, service, AdvancedMarkerElement, targetMarker, circles=[], satellites=[], lines=[], street=false, ready=false, search=0, config;
  const message=text=>{el('map-message').textContent=text;el('map-message').hidden=!text;};
  const position=pair=>({lat:pair[0],lng:pair[1]});
  function showMap(){
    street=false;search++;if(pano)pano.setVisible(false);
    el('panorama').hidden=true;el('google-map').hidden=!ready;el('map').hidden=ready;
    el('street-view').textContent='Street View';message('');
  }
  function markerNode(kind){
    const node=document.createElement('div');node.className=kind;return node;
  }
  function clearTrack(){for(const line of lines)line.setMap(null);lines=[];}
  function setTarget(pair,recenter){
    if(!ready)return;
    targetMarker.position=position(pair);
    circles.forEach(c=>c.setCenter(position(pair)));
    if(street)showMap();
    if(recenter)recenterAt(pair);
  }
  function recenterAt(pair){
    if(!ready)return;
    showMap();googleMap.setCenter(position(pair));googleMap.setZoom(8);
  }
  function setLayer(layer){
    if(!ready)return;
    googleMap.setMapTypeId(layer==='Satellite'?'satellite':'roadmap');
    showMap();
  }
  function updateSatellites(items){
    if(!ready)return;
    for(const m of satellites)m.map=null;
    satellites=(items||[]).filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)).map(s=>new AdvancedMarkerElement({
      map:googleMap,position:{lat:s.lat,lng:s.lon},title:s.name,
      content:markerNode('google-sat '+(s.type==='SAR'?'google-sar':'google-optical'))
    }));
  }
  async function streetView(){
    if(!ready){message('Google Maps key required. Set GOOGLE_MAPS_API_KEY on the server and restart.');return;}
    if(street){showMap();return;}
    const seq=++search;message('Looking for nearby Street View imagery…');
    try{
      const response=await service.getPanorama({location:position(getTarget()),radius:1000});
      if(seq!==search)return;
      street=true;el('panorama').hidden=false;el('google-map').hidden=true;el('street-view').textContent='Ground map';
      if(!pano)pano=new google.maps.StreetViewPanorama(el('panorama'),{visible:true,disableDefaultUI:false});
      pano.setPano(response.data.location.pano);pano.setPov({heading:0,pitch:0});pano.setVisible(true);
      message('');
    }catch{if(seq===search)message('No Street View panorama found within 1 km, or the service is unavailable.');}
  }
  el('street-view').onclick=streetView;
  try{
    config=await (await fetch('/api/map-config')).json();
    if(!config.key)return;
    window.gm_authFailure=()=>{ready=false;showMap();message('Google Maps could not authenticate. Check the configured API key and API access.');};
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const timeout=setTimeout(()=>reject(Error('Google Maps timed out')),15000);
      window.orbitMapsLoaded=()=>{clearTimeout(timeout);resolve();};
      script.onerror=()=>{clearTimeout(timeout);reject(Error('Google Maps failed to load'));};
      const params=new URLSearchParams({key:config.key,v:'weekly',loading:'async',callback:'orbitMapsLoaded'});
      script.src='https://maps.googleapis.com/maps/api/js?'+params;document.head.appendChild(script);
    });
    const [mapsLib,markerLib,streetLib]=await Promise.all([
      google.maps.importLibrary('maps'),google.maps.importLibrary('marker'),google.maps.importLibrary('streetView')
    ]);
    AdvancedMarkerElement=markerLib.AdvancedMarkerElement;
    googleMap=new mapsLib.Map(el('google-map'),{center:position(getTarget()),zoom:8,mapTypeId:getLayer()==='Satellite'?'satellite':'roadmap',mapId:config.mapId,streetViewControl:false,mapTypeControl:false});
    targetMarker=new AdvancedMarkerElement({map:googleMap,position:position(getTarget()),title:'Target location',content:markerNode('target-marker')});
    circles=[20000,40000].map(radius=>new google.maps.Circle({map:googleMap,center:position(getTarget()),radius,strokeColor:'#49d9e6',strokeOpacity:.55,strokeWeight:1,fillOpacity:0,clickable:false}));
    service=new streetLib.StreetViewService();
    googleMap.addListener('click',e=>{if(e.latLng)onTarget(e.latLng.lat(),e.latLng.lng());});
    ready=true;showMap();
    window.googleView={setTarget,recenter:recenterAt,setLayer,satellites:updateSatellites,clearTrack,
      drawTrack(points,pair,name){
        if(!ready)return;
        clearTrack();showMap();
        if(points.length)lines.push(new google.maps.Polyline({map:googleMap,path:points.map(p=>({lat:p.lat,lng:p.lon})),geodesic:true,strokeColor:'#ac99ff',strokeOpacity:1,strokeWeight:3}));
        googleMap.setCenter(position(pair));googleMap.setZoom(6);
      }
    };
    updateSatellites(getData()?.overhead);
  }catch{ready=false;showMap();message('Google Maps is unavailable. The fallback map remains active.');}
};
