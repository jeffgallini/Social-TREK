'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMockHost } = require('trek-plugin-sdk/testing');

// Lightweight platform helpers mirrored from server (avoid loading full plugin DB path)
function detectPlatform(url) {
  const u = String(url).toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com')) return 'instagram';
  return 'generic';
}

test('detects platforms', () => {
  assert.equal(detectPlatform('https://www.youtube.com/watch?v=x'), 'youtube');
  assert.equal(detectPlatform('https://youtu.be/x'), 'youtube');
  assert.equal(detectPlatform('https://www.tiktok.com/@a/video/1'), 'tiktok');
  assert.equal(detectPlatform('https://www.instagram.com/reel/AbC/'), 'instagram');
  assert.equal(detectPlatform('https://example.com'), 'generic');
});

const GRANTS = [
  'db:own',
  'db:read:trips',
  'db:read:users',
  'db:read:categories',
  'db:write:places',
  'db:meta',
  'hook:map-marker-provider',
  'hook:place-detail-provider',
  'ws:broadcast:trip',
  'geolocation:read',
  'http:outbound:www.youtube.com',
  'http:outbound:youtube.com',
  'http:outbound:youtu.be',
  'http:outbound:www.tiktok.com',
  'http:outbound:tiktok.com',
  'http:outbound:www.instagram.com',
  'http:outbound:instagram.com',
  'http:outbound:i.ytimg.com',
  'http:outbound:nominatim.openstreetmap.org',
  'http:outbound:tiles.openfreemap.org',
];

const MARKER_SQL =
  `SELECT id, platform, url, title, location_lat, location_lng, location_label
           FROM saved_links
           WHERE trip_id = ? AND location_lat IS NOT NULL AND location_lng IS NOT NULL
           LIMIT 200`;

test('loads and serves map markers from saved links', async () => {
  const host = createMockHost({
    grants: GRANTS,
    actingUserId: 1,
    trips: {
      1: {
        members: [1],
        data: { id: 1, title: 'Europe', user_id: 1 },
        canEditPlaces: true,
      },
    },
    users: { 1: { id: 1, username: 'jeff', display_name: 'Jeff' } },
    queryResults: {
      [MARKER_SQL]: [
        {
          id: 'abc',
          platform: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          title: 'Innsbruck hike',
          location_lat: 47.27,
          location_lng: 11.4,
          location_label: 'Innsbruck',
        },
      ],
    },
  });

  const plugin = require('../server/index.js');
  const app = host.run(plugin);
  await app.load();

  const markers = await app.hook('mapMarkerProvider', 'getMarkers', 1);
  assert.equal(markers.length, 1);
  assert.equal(markers[0].icon, 'Youtube');
  assert.equal(markers[0].lat, 47.27);

  const bad = await app.route(
    { method: 'POST', path: '/resolve' },
    {
      body: { trip_id: 1, url: 'not-a-url' },
      user: { id: 1, username: 'jeff', isAdmin: true },
    },
  );
  assert.equal(bad.status, 400);

  await app.unload();
});
