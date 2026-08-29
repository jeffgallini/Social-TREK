# Social TREK

Save Instagram, TikTok, and YouTube travel posts on a trip — browse them on a full-bleed map or a feed, with hover/tap previews.

![screenshot](./docs/screenshot.png)

## What it does

Social TREK adds a **Social** tab inside every trip planner. Paste a Reel, TikTok, or YouTube link, look up metadata (title + thumbnail), optionally pin a place, and save it to the trip.

Browse posts in two modes:

- **Map** — OpenFreeMap basemap with circular photo pins (Plan-style), category chips, and a glass side rail
- **Feed** — A taller media list for scrolling through saves

On desktop, hovering a YouTube thumbnail plays a proxied animated preview when available. On mobile, tapping opens a preview sheet. Full playback opens on the platform (TREK’s plugin CSP blocks third-party video iframes).

Located posts also appear as pins on TREK’s native Plan map via `mapMarkerProvider`.

## Screenshots

![Social map and feed](./docs/screenshot.png)

## Permissions

| Permission | Why |
|---|---|
| `db:own` | Store saved social posts in the plugin SQLite database |
| `db:read:trips` | Verify trip membership for the acting user |
| `db:read:users` | Show who saved a post |
| `db:read:categories` | Category filter chips matching TREK place categories |
| `db:write:places` | Optional promote-to-place (when used) |
| `db:meta` | Attach social metadata to promoted places |
| `hook:map-marker-provider` | Draw post pins on the Plan map |
| `hook:place-detail-provider` | Place-detail contributions |
| `ws:broadcast:trip` | Refresh open Social tabs when posts change |
| `geolocation:read` | Optional “near me” / location helpers |
| `http:outbound:www.youtube.com` | YouTube oEmbed |
| `http:outbound:youtube.com` | YouTube oEmbed host variant |
| `http:outbound:youtu.be` | Short YouTube links |
| `http:outbound:www.tiktok.com` | TikTok oEmbed |
| `http:outbound:tiktok.com` | TikTok host variant |
| `http:outbound:www.instagram.com` | Instagram metadata (best-effort) |
| `http:outbound:instagram.com` | Instagram host variant |
| `http:outbound:i.ytimg.com` | YouTube thumbnails + animated previews |
| `http:outbound:nominatim.openstreetmap.org` | Place geocoding |
| `http:outbound:tiles.openfreemap.org` | MapLibre basemap tiles |

## Setup

1. Pack: `npm install && npm run pack`
2. In TREK: Admin → Plugins → install the `.zip` / `.tgz`, review permissions, activate
3. Open a trip → **Social** tab
4. Add posts, switch Map / Feed, hover or tap for previews

No API keys required. Instagram title/thumbnail enrichment is best-effort (Meta often blocks anonymous oEmbed).

## Development

```bash
npm install
npm test
npm run dev
npx trek-plugin-sdk validate
npx trek-plugin-sdk pack
```

## License

MIT
