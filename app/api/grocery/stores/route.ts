import { requireAccountAccess } from "../../../../lib/account-access-server";

type OverpassElement = {
  id: number;
  type: "node" | "way" | "relation";
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};
type ReverseResult = {
  display_name?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    postcode?: string;
  };
};

const distanceMiles = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
) => {
  const rad = (value: number) => (value * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) *
      Math.cos(rad(lat2)) *
      Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const overpassServers = [
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.nchc.org.tw/api/interpreter",
];
async function googlePlaces(latitude: number, longitude: number) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return null;
  try {
    const response = await fetch(
      "https://places.googleapis.com/v1/places:searchNearby",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": key,
          "x-goog-fieldmask":
            "places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.businessStatus",
        },
        body: JSON.stringify({
          includedTypes: ["supermarket", "grocery_store"],
          maxResultCount: 20,
          rankPreference: "DISTANCE",
          locationRestriction: {
            circle: { center: { latitude, longitude }, radius: 16000 },
          },
        }),
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
        googleMapsUri?: string;
        businessStatus?: string;
      }>;
    };
    return (data.places || [])
      .filter(
        (place) =>
          place.location &&
          place.displayName?.text &&
          place.businessStatus !== "CLOSED_PERMANENTLY",
      )
      .map((place) => ({
        name: place.displayName!.text!,
        address: place.formattedAddress || "",
        latitude: place.location!.latitude,
        longitude: place.location!.longitude,
        distance:
          Math.round(
            distanceMiles(
              latitude,
              longitude,
              place.location!.latitude,
              place.location!.longitude,
            ) * 10,
          ) / 10,
        mapUrl:
          place.googleMapsUri ||
          `https://www.google.com/maps/search/?api=1&query=${place.location!.latitude},${place.location!.longitude}`,
        osmId: `google/${place.id}`,
      }));
  } catch {
    return null;
  }
}
async function lookupStores(query: string) {
  for (const endpoint of overpassServers) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "FlowHF/1.0 (flowhf.com)",
        },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(18000),
      });
      if (response.ok)
        return (await response.json()) as { elements?: OverpassElement[] };
    } catch {}
  }
  return null;
}

export async function GET(request: Request) {
  const entitlement = await requireAccountAccess(request);
  if (!entitlement.ok) return entitlement.response;
  const url = new URL(request.url);
  const latitude = Number(url.searchParams.get("lat"));
  const longitude = Number(url.searchParams.get("lon"));
  const accuracy = Math.max(0, Number(url.searchParams.get("accuracy")) || 0);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return Response.json(
      { stores: [], error: "A valid location is required." },
      { status: 400 },
    );
  }
  const places = await googlePlaces(latitude, longitude);
  if (places?.length)
    return Response.json(
      {
        stores: places.slice(0, 12),
        area: "",
        accuracyMeters: accuracy || null,
        source: "Google Places + device location",
        distanceMethod: "straight-line",
        checkedAt: new Date().toISOString(),
      },
      { headers: { "cache-control": "private, max-age=300" } },
    );
  const query = `[out:json][timeout:15];(nwr[shop=supermarket](around:16000,${latitude},${longitude});nwr[shop=grocery](around:16000,${latitude},${longitude});nwr[shop=wholesale](around:16000,${latitude},${longitude}););out center tags 55;`;
  try {
    const [body, reverseResponse] = await Promise.all([
      lookupStores(query),
      fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=12&addressdetails=1`,
        {
          headers: {
            "user-agent": "FlowHF/1.0 (flowhf.com)",
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(12000),
        },
      ).catch(() => null),
    ]);
    const reverse = reverseResponse?.ok
      ? ((await reverseResponse.json()) as ReverseResult)
      : null;
    const area = reverse?.address
      ? [
          reverse.address.city ||
            reverse.address.town ||
            reverse.address.village ||
            reverse.address.county,
          reverse.address.state,
          reverse.address.postcode,
        ]
          .filter(Boolean)
          .join(", ")
      : "";
    if (!body)
      return Response.json(
        {
          stores: [],
          area,
          accuracyMeters: accuracy || null,
          error:
            "The live map services did not respond. Your location is saved; tap refresh to retry.",
        },
        { status: 200 },
      );
    const seen = new Set<string>();
    const stores = (body.elements || [])
      .map((element) => {
        const lat = element.lat ?? element.center?.lat;
        const lon = element.lon ?? element.center?.lon;
        const name = element.tags?.name?.trim();
        if (!name || lat === undefined || lon === undefined) return null;
        if (
          element.tags?.disused === "yes" ||
          element.tags?.abandoned === "yes"
        )
          return null;
        const street = [
          element.tags?.["addr:housenumber"],
          element.tags?.["addr:street"],
        ]
          .filter(Boolean)
          .join(" ");
        const locality = [
          element.tags?.["addr:city"] || element.tags?.["addr:town"],
          element.tags?.["addr:state"],
          element.tags?.["addr:postcode"],
        ]
          .filter(Boolean)
          .join(", ");
        const address = [street, locality].filter(Boolean).join(", ");
        return {
          name,
          address,
          latitude: lat,
          longitude: lon,
          distance:
            Math.round(distanceMiles(latitude, longitude, lat, lon) * 10) / 10,
          mapUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
          osmId: `${element.type}/${element.id}`,
        };
      })
      .filter((store): store is NonNullable<typeof store> => !!store)
      .filter((store) => {
        const key = `${store.name.toLowerCase()}-${store.address.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 12);
    return Response.json(
      {
        stores,
        area,
        accuracyMeters: accuracy || null,
        source: "OpenStreetMap + device location",
        distanceMethod: "straight-line",
        checkedAt: new Date().toISOString(),
      },
      { headers: { "cache-control": "private, max-age=300" } },
    );
  } catch {
    return Response.json(
      { stores: [], error: "Nearby stores could not be loaded right now." },
      { status: 200 },
    );
  }
}
