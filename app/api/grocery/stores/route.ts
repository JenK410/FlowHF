import {requirePremium} from "../../../../lib/entitlement-server";
import {parseLocationCoordinate,validateProviderCoordinate} from "../../../../lib/store-location.mjs";
import {readBoundedText,qualifiedJson} from "../../../../lib/request-admission.mjs";

type OverpassElement = { id:number; type:"node"|"way"|"relation"; lat?:number; lon?:number; center?:{lat:number;lon:number}; tags?:Record<string,string> };
type ReverseResult={display_name?:string;address?:{city?:string;town?:string;village?:string;county?:string;state?:string;postcode?:string}};

const distanceMiles = (lat1:number, lon1:number, lat2:number, lon2:number) => {
  const rad=(value:number)=>value*Math.PI/180;
  const a=Math.sin(rad(lat2-lat1)/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lon2-lon1)/2)**2;
  return 3958.8*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
};

const overpassServers=["https://overpass.kumi.systems/api/interpreter","https://overpass-api.de/api/interpreter","https://overpass.nchc.org.tw/api/interpreter"];
const PRIVATE_NO_STORE={"cache-control":"private, no-store"};
async function googlePlaces(latitude:number,longitude:number){
  const key=process.env.GOOGLE_MAPS_API_KEY;
  if(!key)return null;
  try{
    const response=await fetch("https://places.googleapis.com/v1/places:searchNearby",{method:"POST",headers:{"content-type":"application/json","x-goog-api-key":key,"x-goog-fieldmask":"places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.businessStatus"},body:JSON.stringify({includedTypes:["supermarket","grocery_store"],maxResultCount:20,rankPreference:"DISTANCE",locationRestriction:{circle:{center:{latitude,longitude},radius:16000}}}),signal:AbortSignal.timeout(12000)});
    if(!response.ok)return null;
    const data=qualifiedJson(await readBoundedText(response,512*1024,8000)) as {places?:Array<{id:string;displayName?:{text?:string};formattedAddress?:string;location?:{latitude:number;longitude:number};googleMapsUri?:string;businessStatus?:string}>};
    return (data.places||[]).filter(place=>place.location&&place.displayName?.text&&place.businessStatus!=="CLOSED_PERMANENTLY"&&validateProviderCoordinate(place.location.latitude,"latitude")&&validateProviderCoordinate(place.location.longitude,"longitude")).map(place=>({name:place.displayName!.text!,address:place.formattedAddress||"",latitude:place.location!.latitude,longitude:place.location!.longitude,distance:Math.round(distanceMiles(latitude,longitude,place.location!.latitude,place.location!.longitude)*10)/10,mapUrl:place.googleMapsUri||`https://www.google.com/maps/search/?api=1&query=${place.location!.latitude},${place.location!.longitude}`,osmId:`google/${place.id}`}));
  }catch{return null}
}
async function lookupStores(query:string){
  for(const endpoint of overpassServers){
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded","user-agent":"FlowHF/1.0 (flowhf.com)"},body:new URLSearchParams({data:query}),signal:AbortSignal.timeout(18000)});
      if(response.ok)return qualifiedJson(await readBoundedText(response,2*1024*1024,18000)) as {elements?:OverpassElement[]};
    }catch{}
  }
  return null;
}

async function geocodePlace(place:string){
  if(place.length<3||place.length>120)return null;
  try{
    const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=${encodeURIComponent(place)}`,{headers:{"user-agent":"FlowHF/1.0 (flowhf.com)",Accept:"application/json"},signal:AbortSignal.timeout(12000)});
    if(!response.ok)return null;
    const rows=qualifiedJson(await readBoundedText(response,128*1024,8000)) as Array<{lat?:string;lon?:string;display_name?:string}>;
    const row=Array.isArray(rows)?rows[0]:null,latitude=Number(row?.lat),longitude=Number(row?.lon);
    return row&&validateProviderCoordinate(latitude,"latitude")&&validateProviderCoordinate(longitude,"longitude")?{latitude,longitude,area:String(row.display_name||place).slice(0,240)}:null;
  }catch{return null;}
}

export async function GET(request:Request) {
  const entitlement=await requirePremium(request);if(!entitlement.ok)return entitlement.response;
  const url=new URL(request.url);
  let latitude:number,longitude:number,manualArea="";
  try{
    const place=url.searchParams.get("place")?.trim();
    if(place){const resolved=await geocodePlace(place);if(!resolved)return Response.json({stores:[],error:"That ZIP code or city could not be located. Check it and try again."},{status:400,headers:PRIVATE_NO_STORE});latitude=resolved.latitude;longitude=resolved.longitude;manualArea=resolved.area;}
    else{latitude=parseLocationCoordinate(url.searchParams.get("lat"),"latitude");longitude=parseLocationCoordinate(url.searchParams.get("lon"),"longitude");}
  }catch{
    return Response.json({stores:[],error:"A valid location is required."},{status:400,headers:PRIVATE_NO_STORE});
  }
  const accuracy=Math.max(0,Number(url.searchParams.get("accuracy"))||0);
  const places=await googlePlaces(latitude,longitude);
  if(places?.length)return Response.json({stores:places.slice(0,12),area:manualArea,accuracyMeters:accuracy||null,source:"Google Places + provided location",distanceMethod:"straight-line",checkedAt:new Date().toISOString()},{headers:{"cache-control":"private, max-age=300"}});
  const query=`[out:json][timeout:15];(nwr[shop=supermarket](around:16000,${latitude},${longitude});nwr[shop=grocery](around:16000,${latitude},${longitude});nwr[shop=wholesale](around:16000,${latitude},${longitude}););out center tags 55;`;
  try{
    const [body,reverseResponse]=await Promise.all([lookupStores(query),fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=12&addressdetails=1`,{headers:{"user-agent":"FlowHF/1.0 (flowhf.com)",Accept:"application/json"},signal:AbortSignal.timeout(12000)}).catch(()=>null)]);
    const reverse=reverseResponse?.ok?qualifiedJson(await readBoundedText(reverseResponse,256*1024,8000)) as ReverseResult:null;
    const area=manualArea||(reverse?.address?[reverse.address.city||reverse.address.town||reverse.address.village||reverse.address.county,reverse.address.state,reverse.address.postcode].filter(Boolean).join(", "):"");
    if(!body)return Response.json({stores:[],area,accuracyMeters:accuracy||null,error:"The live map services did not respond. Your location is saved; tap refresh to retry."},{status:200,headers:PRIVATE_NO_STORE});
    const seen=new Set<string>();
    const stores=(body.elements||[]).map(element=>{
      const lat=element.lat??element.center?.lat;
      const lon=element.lon??element.center?.lon;
      const name=element.tags?.name?.trim();
      if(!name||lat===undefined||lon===undefined||!validateProviderCoordinate(lat,"latitude")||!validateProviderCoordinate(lon,"longitude"))return null;
      if(element.tags?.disused==="yes"||element.tags?.abandoned==="yes")return null;
      const street=[element.tags?.["addr:housenumber"],element.tags?.["addr:street"]].filter(Boolean).join(" ");
      const locality=[element.tags?.["addr:city"]||element.tags?.["addr:town"],element.tags?.["addr:state"],element.tags?.["addr:postcode"]].filter(Boolean).join(", ");
      const address=[street,locality].filter(Boolean).join(", ");
      return {name,address,latitude:lat,longitude:lon,distance:Math.round(distanceMiles(latitude,longitude,lat,lon)*10)/10,mapUrl:`https://www.openstreetmap.org/${element.type}/${element.id}`,osmId:`${element.type}/${element.id}`};
    }).filter((store):store is NonNullable<typeof store>=>!!store).filter(store=>{
      const key=`${store.name.toLowerCase()}-${store.address.toLowerCase()}`;
      if(seen.has(key))return false;seen.add(key);return true;
    }).sort((a,b)=>a.distance-b.distance).slice(0,12);
    return Response.json({stores,area,accuracyMeters:accuracy||null,source:"OpenStreetMap + device location",distanceMethod:"straight-line",checkedAt:new Date().toISOString()},{headers:{"cache-control":"private, max-age=300"}});
  }catch{
    return Response.json({stores:[],error:"Nearby stores could not be loaded right now."},{status:200,headers:PRIVATE_NO_STORE});
  }
}
