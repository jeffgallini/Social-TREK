'use strict';

const { definePlugin } = require('trek-plugin-sdk');
const {
  PLATFORMS,
  detectPlatform,
  enrichMetadata,
  geocode,
  json,
  parseBody,
  tripIdOf,
} = require('./parse');

function rowToPost(row) {
  return {
    id: row.id,
    tripId: row.trip_id,
    platform: row.platform,
    url: row.url,
    title: row.title || null,
    author: row.author || null,
    notes: row.notes || null,
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    placeName: row.place_name || null,
    placeId: row.place_id == null ? null : Number(row.place_id),
    createdBy: row.created_by == null ? null : Number(row.created_by),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertTripAccess(ctx, tripId) {
  const trip = await ctx.trips.getById(tripId);
  if (!trip) {
    const err = new Error('Trip not found or not accessible');
    err.status = 404;
    throw err;
  }
  return trip;
}

async function getPost(ctx, id) {
  const rows = await ctx.db.query('SELECT * FROM posts WHERE id = ?', id);
  return rows[0] || null;
}

async function listPosts(ctx, tripId, platform) {
  if (platform && PLATFORMS[platform]) {
    return ctx.db.query(
      'SELECT * FROM posts WHERE trip_id = ? AND platform = ? ORDER BY created_at DESC',
      tripId,
      platform,
    );
  }
  return ctx.db.query(
    'SELECT * FROM posts WHERE trip_id = ? ORDER BY created_at DESC',
    tripId,
  );
}

async function notifyTrip(ctx, tripId) {
  try {
    await ctx.ws.broadcastToTrip(tripId, 'posts-changed', { tripId });
  } catch (e) {
    ctx.log.warn('ws broadcast failed', { message: e && e.message });
  }
}

module.exports = definePlugin({
  async onLoad(ctx) {
    await ctx.db.migrate(
      '001_posts',
      `CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trip_id INTEGER NOT NULL,
        platform TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT,
        author TEXT,
        notes TEXT,
        lat REAL,
        lng REAL,
        place_name TEXT,
        place_id INTEGER,
        created_by INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(trip_id, url)
      )`,
    );
    await ctx.db.migrate(
      '002_posts_indexes',
      'CREATE INDEX IF NOT EXISTS idx_posts_trip ON posts(trip_id)',
    );
    ctx.log.info('Social TREK loaded');
  },

  routes: [
    {
      method: 'GET',
      path: '/platforms',
      auth: true,
      async handler() {
        return json(200, {
          platforms: Object.values(PLATFORMS).map((p) => ({
            id: p.id,
            label: p.label,
            icon: p.icon,
          })),
        });
      },
    },

    {
      method: 'GET',
      path: '/posts',
      auth: true,
      async handler(req, ctx) {
        const tripId = tripIdOf(req, null);
        if (!tripId) return json(400, { error: 'tripId required' });
        try {
          await assertTripAccess(ctx, tripId);
        } catch (e) {
          return json(e.status || 403, { error: e.message });
        }
        const platform = req.query.platform ? String(req.query.platform) : null;
        const rows = await listPosts(ctx, tripId, platform);
        return json(200, { posts: rows.map(rowToPost) });
      },
    },

    {
      method: 'POST',
      path: '/parse',
      auth: true,
      async handler(req, ctx) {
        const body = parseBody(req);
        const detected = detectPlatform(body.url);
        if (!detected) {
          return json(400, { error: 'URL must be an Instagram, TikTok, or YouTube link' });
        }
        const meta = await enrichMetadata(detected.id, detected.canonicalUrl);
        return json(200, {
          platform: detected.id,
          url: detected.canonicalUrl,
          title: meta.title,
          author: meta.author,
        });
      },
    },

    {
      method: 'GET',
      path: '/geocode',
      auth: true,
      async handler(req) {
        const q = req.query.q != null ? String(req.query.q) : '';
        const results = await geocode(q);
        return json(200, { results });
      },
    },

    {
      method: 'POST',
      path: '/posts',
      auth: true,
      async handler(req, ctx) {
        const body = parseBody(req);
        const tripId = tripIdOf(req, body);
        if (!tripId) return json(400, { error: 'tripId required' });
        try {
          await assertTripAccess(ctx, tripId);
        } catch (e) {
          return json(e.status || 403, { error: e.message });
        }

        const detected = detectPlatform(body.url);
        if (!detected) {
          return json(400, { error: 'URL must be an Instagram, TikTok, or YouTube link' });
        }

        let lat = body.lat == null || body.lat === '' ? null : Number(body.lat);
        let lng = body.lng == null || body.lng === '' ? null : Number(body.lng);
        if (lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
          return json(400, { error: 'lat out of range' });
        }
        if (lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
          return json(400, { error: 'lng out of range' });
        }
        if ((lat == null) !== (lng == null)) {
          return json(400, { error: 'lat and lng must be set together' });
        }

        const placeName = body.placeName != null ? String(body.placeName).slice(0, 300) : null;
        const notes = body.notes != null ? String(body.notes).slice(0, 2000) : null;
        let title = body.title != null ? String(body.title).slice(0, 300) : null;
        let author = body.author != null ? String(body.author).slice(0, 120) : null;

        if (!title || !author) {
          const meta = await enrichMetadata(detected.id, detected.canonicalUrl);
          title = title || meta.title;
          author = author || meta.author;
        }

        const now = new Date().toISOString();
        const userId = req.user && req.user.id != null ? Number(req.user.id) : null;

        try {
          await ctx.db.exec(
            `INSERT INTO posts
              (trip_id, platform, url, title, author, notes, lat, lng, place_name, place_id, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
            tripId,
            detected.id,
            detected.canonicalUrl,
            title,
            author,
            notes,
            lat,
            lng,
            placeName,
            userId,
            now,
            now,
          );
        } catch (e) {
          const msg = String(e && e.message || e);
          if (/UNIQUE/i.test(msg)) {
            return json(409, { error: 'This link is already saved on this trip' });
          }
          throw e;
        }

        const rows = await ctx.db.query(
          'SELECT * FROM posts WHERE trip_id = ? AND url = ?',
          tripId,
          detected.canonicalUrl,
        );
        await notifyTrip(ctx, tripId);
        return json(201, { post: rowToPost(rows[0]) });
      },
    },

    {
      method: 'PATCH',
      path: '/posts/update',
      auth: true,
      async handler(req, ctx) {
        const body = parseBody(req);
        const id = Number(body.id);
        if (!Number.isFinite(id)) return json(400, { error: 'id required' });
        const existing = await getPost(ctx, id);
        if (!existing) return json(404, { error: 'Post not found' });
        try {
          await assertTripAccess(ctx, existing.trip_id);
        } catch (e) {
          return json(e.status || 403, { error: e.message });
        }

        const fields = {
          title: existing.title,
          author: existing.author,
          notes: existing.notes,
          lat: existing.lat,
          lng: existing.lng,
          place_name: existing.place_name,
        };

        if ('title' in body) fields.title = body.title == null ? null : String(body.title).slice(0, 300);
        if ('author' in body) fields.author = body.author == null ? null : String(body.author).slice(0, 120);
        if ('notes' in body) fields.notes = body.notes == null ? null : String(body.notes).slice(0, 2000);
        if ('placeName' in body) {
          fields.place_name = body.placeName == null ? null : String(body.placeName).slice(0, 300);
        }

        if ('lat' in body || 'lng' in body) {
          const lat = body.lat == null || body.lat === '' ? null : Number(body.lat);
          const lng = body.lng == null || body.lng === '' ? null : Number(body.lng);
          if ((lat == null) !== (lng == null)) {
            return json(400, { error: 'lat and lng must be set together' });
          }
          if (lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
            return json(400, { error: 'lat out of range' });
          }
          if (lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
            return json(400, { error: 'lng out of range' });
          }
          fields.lat = lat;
          fields.lng = lng;
          if (lat == null) fields.place_name = ('placeName' in body) ? fields.place_name : null;
        }

        const now = new Date().toISOString();
        await ctx.db.exec(
          `UPDATE posts SET title = ?, author = ?, notes = ?, lat = ?, lng = ?, place_name = ?, updated_at = ?
           WHERE id = ?`,
          fields.title,
          fields.author,
          fields.notes,
          fields.lat,
          fields.lng,
          fields.place_name,
          now,
          id,
        );
        const updated = await getPost(ctx, id);
        await notifyTrip(ctx, existing.trip_id);
        return json(200, { post: rowToPost(updated) });
      },
    },

    {
      method: 'POST',
      path: '/posts/delete',
      auth: true,
      async handler(req, ctx) {
        const body = parseBody(req);
        const id = Number(body.id ?? req.query.id);
        if (!Number.isFinite(id)) return json(400, { error: 'id required' });
        const existing = await getPost(ctx, id);
        if (!existing) return json(404, { error: 'Post not found' });
        try {
          await assertTripAccess(ctx, existing.trip_id);
        } catch (e) {
          return json(e.status || 403, { error: e.message });
        }
        await ctx.db.exec('DELETE FROM posts WHERE id = ?', id);
        await notifyTrip(ctx, existing.trip_id);
        return json(200, { deleted: true, id });
      },
    },

    {
      method: 'POST',
      path: '/posts/promote',
      auth: true,
      async handler(req, ctx) {
        const body = parseBody(req);
        const id = Number(body.id);
        if (!Number.isFinite(id)) return json(400, { error: 'id required' });
        const existing = await getPost(ctx, id);
        if (!existing) return json(404, { error: 'Post not found' });
        try {
          await assertTripAccess(ctx, existing.trip_id);
        } catch (e) {
          return json(e.status || 403, { error: e.message });
        }
        if (existing.lat == null || existing.lng == null) {
          return json(400, { error: 'Add a location before promoting to the Plan' });
        }
        if (existing.place_id) {
          return json(200, { post: rowToPost(existing), alreadyPromoted: true });
        }

        const platform = PLATFORMS[existing.platform] || PLATFORMS.youtube;
        const name =
          (existing.title && String(existing.title).slice(0, 80)) ||
          `${platform.label} post`;
        const notesParts = [
          existing.url,
          existing.author ? `@${existing.author}` : null,
          existing.notes || null,
        ].filter(Boolean);

        let place;
        try {
          place = await ctx.places.create(existing.trip_id, {
            name,
            lat: Number(existing.lat),
            lng: Number(existing.lng),
            notes: notesParts.join('\n'),
          });
        } catch (e) {
          return json(403, { error: e.message || 'Could not create place (need place edit permission)' });
        }

        const placeId = place && place.id;
        if (placeId != null) {
          try {
            await ctx.meta.set('place', Number(placeId), 'socialUrl', existing.url);
            await ctx.meta.set('place', Number(placeId), 'socialPlatform', existing.platform);
            await ctx.meta.set('place', Number(placeId), 'socialPostId', existing.id);
          } catch (e) {
            ctx.log.warn('meta set failed', { message: e && e.message });
          }

          const dayId = body.dayId != null ? Number(body.dayId) : null;
          if (dayId && Number.isFinite(dayId)) {
            try {
              await ctx.itinerary.assign(existing.trip_id, dayId, Number(placeId), existing.url);
            } catch (e) {
              ctx.log.warn('itinerary assign failed', { message: e && e.message });
            }
          }
        }

        const now = new Date().toISOString();
        await ctx.db.exec(
          'UPDATE posts SET place_id = ?, updated_at = ? WHERE id = ?',
          placeId,
          now,
          id,
        );
        const updated = await getPost(ctx, id);
        await notifyTrip(ctx, existing.trip_id);
        return json(200, { post: rowToPost(updated), place });
      },
    },
  ],

  hooks: {
    mapMarkerProvider: {
      async getMarkers(tripId, ctx) {
        const rows = await ctx.db.query(
          `SELECT id, platform, url, title, author, place_name, lat, lng
           FROM posts
           WHERE trip_id = ? AND lat IS NOT NULL AND lng IS NOT NULL
           LIMIT 200`,
          tripId,
        );
        return rows.map((row) => {
          const platform = PLATFORMS[row.platform] || PLATFORMS.youtube;
          const label =
            (row.title && String(row.title).slice(0, 64)) ||
            `${platform.label} post`;
          const bits = [
            platform.label,
            row.author ? `@${row.author}` : null,
            row.place_name || null,
          ].filter(Boolean);
          return {
            id: `social-${row.id}`,
            lat: Number(row.lat),
            lng: Number(row.lng),
            label,
            popupText: bits.join(' · ').slice(0, 240),
            url: row.url,
            icon: platform.icon,
            tone: platform.tone,
          };
        });
      },
    },

    placeDetailProvider: {
      async getDetails(placeId, ctx) {
        const rows = await ctx.db.query(
          'SELECT url, platform, title FROM posts WHERE place_id = ? LIMIT 1',
          placeId,
        );
        if (!rows.length) return [];
        const row = rows[0];
        const platform = PLATFORMS[row.platform];
        return [
          {
            label: platform ? platform.label : 'Social',
            value: row.title || 'Open post',
            url: row.url,
          },
        ];
      },
    },
  },
});
