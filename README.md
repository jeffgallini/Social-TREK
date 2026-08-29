# Social TREK

Save Instagram, TikTok, and YouTube travel posts on a trip tab, then pin them on TREK’s Plan map.

![screenshot](./docs/screenshot.png)

## What it does

Social TREK adds a **Social** tab inside every trip. Paste a reel, TikTok, or YouTube link, optionally attach a location, and the post is stored on that trip.

Posts that have coordinates appear as markers on the Plan map (via TREK’s `mapMarkerProvider` hook). From the Social tab you can also **Add to Plan**, which creates a real TREK place so the stop participates in day planning and routing.

## How to use

1. Install the plugin in Admin → Plugins (upload a pack, or link the folder in development).
2. Grant the listed permissions when prompted.
3. Open a trip → **Social** tab.
4. Paste an Instagram / TikTok / YouTube URL.
5. Search for a place to pin it (required for map markers).
6. Switch to **Plan** to see pins on the map. Tap a pin’s link to open the post.
7. Optional: **Add to Plan** turns a saved post into a native place.

## Screenshots

![Social trip tab](./docs/screenshot.png)

## Permissions

| Permission | Why |
|---|---|
| `db:own` | Store saved social posts in the plugin’s SQLite database |
| `db:read:trips` | Verify the acting user can access the open trip |
| `db:write:places` | Promote a post into a native Plan place |
| `db:write:itinerary` | Optionally assign a promoted place to a day |
| `db:meta` | Attach the social URL to a promoted place |
| `hook:map-marker-provider` | Draw post pins on the Plan map |
| `hook:place-detail-provider` | Show the social link on promoted places |
| `ws:broadcast:trip` | Refresh open Social tabs when posts change |
| `http:outbound:www.youtube.com` | Fetch YouTube oEmbed titles |
| `http:outbound:www.tiktok.com` | Fetch TikTok oEmbed titles |
| `http:outbound:nominatim.openstreetmap.org` | Geocode place names for map pins |

## Limits & notes

- Plugin iframes cannot embed Instagram / TikTok / YouTube players (TREK CSP). Posts open externally via `trek.openExternal`.
- Map markers are host-drawn: label, popup text, and link only — no in-map video.
- Instagram public oEmbed needs a Meta app token; titles may be blank until you edit them.
- Location is usually manual (search) because social platforms rarely expose coordinates in public metadata.
- Marker icons use Lucide names (`Youtube`, `Camera`, `Music2`), not brand logos.

## Setup

1. Pack the plugin: `npm install && npm run pack`.
2. In TREK: Admin → Plugins → Install from file (the `.tgz`), or link the folder with `npx trek-plugin-sdk link` while developing.
3. Review and accept the permissions (SQLite storage, trip access, map markers, outbound hosts for oEmbed/geocoding).
4. Open any trip — the **Social** tab appears in the planner bar.

No API keys are required. YouTube/TikTok titles use public oEmbed; place search uses OpenStreetMap Nominatim.

## Development

```bash
npm install
npm run dev          # trek-plugin-sdk local preview
npm test             # parse / platform unit tests
npx trek-plugin-sdk validate
npx trek-plugin-sdk pack
```

## License

MIT
