'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMockHost } = require('trek-plugin-sdk/testing');

const GRANTS = [
  'db:own',
  'db:read:trips',
  'db:write:places',
  'db:write:itinerary',
  'db:meta',
  'hook:map-marker-provider',
  'hook:place-detail-provider',
  'ws:broadcast:trip',
  'http:outbound:www.youtube.com',
  'http:outbound:www.tiktok.com',
  'http:outbound:nominatim.openstreetmap.org',
];

const MARKER_SQL =
  `SELECT id, platform, url, title, author, place_name, lat, lng
           FROM posts
           WHERE trip_id = ? AND lat IS NOT NULL AND lng IS NOT NULL
           LIMIT 200`;

test('loads, rejects bad URLs, and serves map markers', async () => {
  const host = createMockHost({
    grants: GRANTS,
    actingUserId: 1,
    trips: {
      42: {
        members: [1],
        data: { id: 42, title: 'Europe', user_id: 1 },
        canEditPlaces: true,
      },
    },
    users: {
      1: { id: 1, username: 'jeff', display_name: 'Jeff' },
    },
    queryResults: {
      [MARKER_SQL]: [
        {
          id: 7,
          platform: 'youtube',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          title: 'Test hike',
          author: 'tester',
          place_name: 'Innsbruck',
          lat: 47.27,
          lng: 11.4,
        },
      ],
    },
  });

  const plugin = require('../server/index.js');
  const app = host.run(plugin);
  await app.load();

  const bad = await app.route(
    { method: 'POST', path: '/posts' },
    {
      body: { tripId: 42, url: 'https://example.com/x' },
      user: { id: 1, username: 'jeff', isAdmin: true },
    },
  );
  assert.equal(bad.status, 400);

  const missingTrip = await app.route(
    { method: 'GET', path: '/posts' },
    {
      query: {},
      user: { id: 1, username: 'jeff', isAdmin: true },
    },
  );
  assert.equal(missingTrip.status, 400);

  const platforms = await app.route(
    { method: 'GET', path: '/platforms' },
    { user: { id: 1, username: 'jeff', isAdmin: true } },
  );
  assert.equal(platforms.status, 200);
  const body = JSON.parse(String(platforms.body));
  assert.equal(body.platforms.length, 3);

  const markers = await app.hook('mapMarkerProvider', 'getMarkers', 42);
  assert.equal(markers.length, 1);
  assert.equal(markers[0].id, 'social-7');
  assert.equal(markers[0].lat, 47.27);
  assert.equal(markers[0].lng, 11.4);
  assert.equal(markers[0].icon, 'Youtube');
  assert.equal(markers[0].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  await app.unload();
});
