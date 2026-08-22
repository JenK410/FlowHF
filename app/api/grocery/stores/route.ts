type OverpassElement = { lat?:number; lon?:number; center?:{lat:number;lon:number}; tags?:Record<string,string> };

const distanceMiles = (lat1:number, lon1:number, lat2:number, lon2:number) => {
  const rad=(value:number)=>value*Math.PI/180;
  const a=Math.sin(rad(lat2-lat1)/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lon2-lon1)/2)**2;
  return 3958.8*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
};

export async function GET(request:Request) {
  const url=new URL(request.url);
  const latitude=Number(url.searchParams.get("lat"));
  const longitude=Number(url.searchParams.get("lon"));
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180){
    return Response.json({stores:[],error:"A valid location is required."},{status:400});
  }
  const query=`[out:json][timeout:12];(nwr[shop=supermarket](around:16000,${latitude},${longitude});nwr[shop=grocery](around:16000,${latitude},${longitude}););out center tags 35;`;
  try{
    const response=await fetch("https://overpass-api.de/api/interpreter",{
      method:"POST",
      headers:{"content-type":"application/x-www-form-urlencoded","user-agent":"FlowHF/1.0 (flowhf.com)"},
      body:new URLSearchParams({data:query}),
      signal:AbortSignal.timeout(15000),
    });
    if(!response.ok) throw new Error("Store lookup unavailable");
    const body=await response.json() as {elements?:OverpassElement[]};
    const seen=new Set<string>();
    const stores=(body.elements||[]).map(element=>{
      const lat=element.lat??element.center?.lat;
      const lon=element.lon??element.center?.lon;
      const name=element.tags?.name?.trim();
      if(!name||lat===undefined||lon===undefined)return null;
      const address=[element.tags?.["addr:housenumber"],element.tags?.["addr:street"],element.tags?.["addr:city"]].filter(Boolean).join(" ");
      return {name,address,latitude:lat,longitude:lon,distance:Math.round(distanceMiles(latitude,longitude,lat,lon)*10)/10};
    }).filter((store):store is NonNullable<typeof store>=>!!store).filter(store=>{
      const key=`${store.name.toLowerCase()}-${store.address.toLowerCase()}`;
      if(seen.has(key))return false;seen.add(key);return true;
    }).sort((a,b)=>a.distance-b.distance).slice(0,8);
    return Response.json({stores,source:"OpenStreetMap",checkedAt:new Date().toISOString()},{headers:{"cache-control":"public, max-age=900"}});
  }catch{
    return Response.json({stores:[],error:"Nearby stores could not be loaded right now."},{status:200});
  }
}
