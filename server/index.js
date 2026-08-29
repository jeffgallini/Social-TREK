// Social TREK — trip-page plugin server (map + feed)
const { definePlugin } = require('trek-plugin-sdk');
const { randomUUID } = require('node:crypto');

const PLATFORMS = ['instagram', 'youtube', 'tiktok', 'generic'];

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS saved_links (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  saved_by INTEGER NOT NULL,
  url TEXT NOT NULL,
  platform TEXT NOT NULL,
  media_type TEXT NOT NULL,
  title TEXT,
  caption TEXT,
  notes TEXT,
  category_id TEXT,
  category_name TEXT,
  thumbnail_data TEXT,
  preview_anim_data TEXT,
  embed_html TEXT,
  embed_id TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  location_lat REAL,
  location_lng REAL,
  location_label TEXT,
  location_source TEXT NOT NULL DEFAULT 'none',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_links_trip ON saved_links(trip_id);
CREATE INDEX IF NOT EXISTS idx_saved_links_created ON saved_links(created_at);
`;

function json(body, status = 200) {
  return {
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function err(message, status = 400) {
  return json({ error: message }, status);
}

function nowIso() {
  return new Date().toISOString();
}

function detectPlatform(url) {
  const u = String(url).toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube';
  if (u.includes('tiktok.com')) return 'tiktok';
  if (u.includes('instagram.com')) return 'instagram';
  return 'generic';
}

function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    // Strip tracking params that break oEmbed / embeds
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'igsh', 'igsi', 'fbclid'].forEach((k) => {
      u.searchParams.delete(k);
    });
    u.hash = '';
    return u.toString().replace(/\/$/, '') || u.toString();
  } catch {
    return String(raw || '').trim();
  }
}

function instagramEmbedUrl(url) {
  const m = String(url).match(/instagram\.com\/(p|reel|tv)\/([A-Za-z0-9_-]+)/i);
  if (!m) return null;
  return `https://www.instagram.com/${m[1]}/${m[2]}/embed`;
}

function extractYouTubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (u.hostname.includes('youtube.com')) {
      if (u.pathname.startsWith('/shorts/')) return u.pathname.split('/')[2] || null;
      return u.searchParams.get('v') || null;
    }
  } catch { /* ignore */ }
  return null;
}

function parseOg(html) {
  const pick = (prop) => {
    const re = new RegExp(
      `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`,
      'i',
    );
    const m = html.match(re);
    if (m) return m[1];
    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`,
      'i',
    );
    const m2 = html.match(re2);
    return m2 ? m2[1] : null;
  };
  return {
    title: pick('og:title') || pick('twitter:title'),
    image: pick('og:image') || pick('twitter:image'),
    description: pick('og:description') || pick('description'),
  };
}

async function fetchText(url, opts = {}) {
  const timeoutMs = opts.timeoutMs || 8000;
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; Social-Saver-TREK-Plugin/1.0)',
      accept: 'text/html,application/json',
      ...(opts.headers || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchImageDataUrl(url) {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; Social-Saver-TREK-Plugin/1.0)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || 'image/jpeg';
    if (!ct.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 512000) return null;
    return `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

async function resolveMetadata(url, platform) {
  const base = {
    title: null,
    caption: null,
    thumbnail_url: null,
    thumbnail_data: null,
    embed_html: null,
    embed_id: null,
    media_type: 'post',
    platform,
    url,
  };

  try {
    if (platform === 'youtube') {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
      const data = JSON.parse(await fetchText(oembedUrl, { timeoutMs: 6000 }));
      base.title = data.title || null;
      base.media_type = 'video';
      const vid = extractYouTubeId(url);
      base.embed_id = vid;
      if (vid) {
        base.thumbnail_url = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        // Animated hover preview (CSP-safe once proxied as data:). Real iframes are blocked by TREK's frame CSP.
        base.preview_anim_url = `https://i.ytimg.com/an_webp/${vid}/mqdefault_6s.webp`;
        base.embed_html = null;
        base.embed_id = vid;
      }
    } else if (platform === 'tiktok') {
      const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
      const data = JSON.parse(await fetchText(oembedUrl, { timeoutMs: 6000 }));
      base.title = data.title || null;
      base.media_type = 'video';
      base.thumbnail_url = data.thumbnail_url || null;
      base.embed_html = data.html || null;
    } else if (platform === 'instagram') {
      const embedUrl = instagramEmbedUrl(url);
      if (embedUrl) {
        base.embed_id = embedUrl;
        // Real Instagram iframes are blocked by TREK plugin CSP (no frame-src).
        base.embed_html = null;
        base.media_type = /\/reel\//i.test(url) ? 'video' : 'post';
        base.title = base.media_type === 'video' ? 'Instagram Reel' : 'Instagram post';
      }
      // Best-effort enrichment — never block the resolve flow
      try {
        const oembedUrl = `https://www.instagram.com/api/v1/oembed?url=${encodeURIComponent(url)}`;
        const data = JSON.parse(await fetchText(oembedUrl, { timeoutMs: 4000 }));
        base.title = data.title || data.author_name || base.title;
        base.thumbnail_url = data.thumbnail_url || base.thumbnail_url;
        if (data.html && !base.embed_html) base.embed_html = null;
      } catch { /* Instagram often blocks server-side oEmbed — fine */ }
    } else {
      const html = await fetchText(url, { timeoutMs: 6000 });
      const og = parseOg(html);
      base.title = og.title;
      base.caption = og.description;
      base.thumbnail_url = og.image;
      base.media_type = og.image ? 'image' : 'post';
    }
  } catch {
    /* metadata is best-effort — still return a usable shell */
    if (!base.title) {
      base.title = platform === 'instagram' ? 'Instagram post'
        : platform === 'youtube' ? 'YouTube video'
        : platform === 'tiktok' ? 'TikTok'
        : 'Saved link';
    }
  }

  if (base.thumbnail_url) {
    base.thumbnail_data = await fetchImageDataUrl(base.thumbnail_url);
  }
  if (base.preview_anim_url) {
    base.preview_anim_data = await fetchImageDataUrl(base.preview_anim_url);
  }

  return base;
}

async function geocode(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`;
  const data = JSON.parse(await fetchText(url, {
    headers: { 'accept-language': 'en' },
    timeoutMs: 8000,
  }));
  return (Array.isArray(data) ? data : []).map((row) => ({
    lat: Number(row.lat),
    lng: Number(row.lon),
    label: row.display_name,
  }));
}

function rowToLink(row, usersById = {}) {
  let tags = [];
  try { tags = JSON.parse(row.tags || '[]'); } catch { tags = []; }
  const location =
    row.location_lat != null && row.location_lng != null
      ? { lat: row.location_lat, lng: row.location_lng, label: row.location_label || '' }
      : null;
  const saver = usersById[row.saved_by] || null;
  return {
    id: row.id,
    trip_id: row.trip_id,
    saved_by: row.saved_by,
    saved_by_name: saver ? (saver.display_name || saver.username) : null,
    url: row.url,
    platform: row.platform,
    media_type: row.media_type,
    title: row.title,
    caption: row.caption,
    notes: row.notes || null,
    category_id: row.category_id || null,
    category_name: row.category_name || null,
    thumbnail_data: row.thumbnail_data,
    preview_anim_data: row.preview_anim_data || null,
    embed_html: row.embed_html,
    embed_id: row.embed_id,
    tags,
    location,
    location_source: row.location_source,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function assertTripMember(ctx, tripId) {
  const id = Number(tripId);
  if (!Number.isFinite(id)) throw Object.assign(new Error('Invalid trip'), { status: 400 });
  await ctx.trips.getById(id);
  return id;
}

async function getLinkOr404(ctx, id) {
  const rows = await ctx.db.query('SELECT * FROM saved_links WHERE id = ?', id);
  if (!rows.length) throw Object.assign(new Error('Not found'), { status: 404 });
  return rows[0];
}

async function enrichUsers(ctx, rows) {
  const ids = [...new Set(rows.map((r) => r.saved_by))];
  const usersById = {};
  for (const uid of ids) {
    try {
      const u = await ctx.users.getById(uid);
      if (u) usersById[uid] = u;
    } catch { /* skip */ }
  }
  return usersById;
}

async function broadcastChange(ctx, tripId, event) {
  try {
    await ctx.ws.broadcastToTrip(Number(tripId), `posts-changed`);
  } catch { /* optional */ }
}

function parseTags(input) {
  if (Array.isArray(input)) return input.map(String).map((t) => t.trim()).filter(Boolean);
  if (typeof input === 'string') {
    return input.split(/[,#]+/).map((t) => t.trim()).filter(Boolean);
  }
  return [];
}

module.exports = definePlugin({
  async onLoad(ctx) {
    await ctx.db.migrate('001_init', INIT_SQL);
    // Additive columns for existing installs (each ALTER is its own migration key)
    try { await ctx.db.migrate('002_notes', 'ALTER TABLE saved_links ADD COLUMN notes TEXT'); } catch { /* exists */ }
    try { await ctx.db.migrate('003_category_id', 'ALTER TABLE saved_links ADD COLUMN category_id TEXT'); } catch { /* exists */ }
    try { await ctx.db.migrate('004_category_name', 'ALTER TABLE saved_links ADD COLUMN category_name TEXT'); } catch { /* exists */ }
    try { await ctx.db.migrate('005_preview_anim', 'ALTER TABLE saved_links ADD COLUMN preview_anim_data TEXT'); } catch { /* exists */ }
    ctx.log.info('Social TREK loaded');
  },

  hooks: {
    mapMarkerProvider: {
      async getMarkers(tripId, ctx) {
        const rows = await ctx.db.query(
          `SELECT id, platform, url, title, location_lat, location_lng, location_label
           FROM saved_links
           WHERE trip_id = ? AND location_lat IS NOT NULL AND location_lng IS NOT NULL
           LIMIT 200`,
          String(tripId),
        );
        const iconFor = { youtube: 'Youtube', tiktok: 'Music2', instagram: 'Camera', generic: 'Link' };
        const toneFor = { youtube: 'danger', tiktok: 'default', instagram: 'warn', generic: 'default' };
        return rows.map((row) => ({
          id: `social-${row.id}`,
          lat: Number(row.location_lat),
          lng: Number(row.location_lng),
          label: (row.title && String(row.title).slice(0, 64)) || 'Social post',
          popupText: [row.platform, row.location_label].filter(Boolean).join(' · ').slice(0, 240),
          url: row.url,
          icon: iconFor[row.platform] || 'Link',
          tone: toneFor[row.platform] || 'default',
        }));
      },
    },
    placeDetailProvider: {
      async getDetails(placeId, ctx) {
        // Best-effort: look up by matching notes/url in places is not available here —
        // social links live in plugin DB. Return empty unless we stored place linkage later.
        void placeId;
        void ctx;
        return [];
      },
    },
  },

  routes: [
    {
      method: 'GET',
      path: '/categories',
      auth: true,
      async handler(req, ctx) {
        try {
          const list = await ctx.categories.list();
          const categories = (Array.isArray(list) ? list : []).map((c) => ({
            id: String(c.id ?? c.key ?? c.slug ?? c.name),
            name: String(c.name ?? c.label ?? c.id ?? 'Category'),
            icon: c.icon || null,
            color: c.color || null,
          }));
          return json({ categories });
        } catch (e) {
          ctx.log.warn('categories.list failed: ' + (e && e.message));
          return json({ categories: [] });
        }
      },
    },

    {
      method: 'POST',
      path: '/resolve',
      auth: true,
      async handler(req, ctx) {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const tripId = body.trip_id;
        const raw = String(body.url || '').trim();
        if (!tripId) return err('trip_id required');
        if (!raw || !/^https?:\/\//i.test(raw)) return err('A valid http(s) URL is required');

        await assertTripMember(ctx, tripId);
        const url = normalizeUrl(raw);
        const platform = detectPlatform(url);
        const meta = await resolveMetadata(url, platform);
        return json({
          preview: {
            url,
            platform: meta.platform,
            media_type: meta.media_type,
            title: meta.title,
            caption: meta.caption,
            thumbnail_data: meta.thumbnail_data,
            thumbnail_url: meta.thumbnail_url,
            preview_anim_data: meta.preview_anim_data || null,
            embed_html: null,
            embed_id: meta.embed_id,
          },
        });
      },
    },

    {
      method: 'GET',
      path: '/links',
      auth: true,
      async handler(req, ctx) {
        const tripId = req.query.trip_id;
        if (!tripId) return err('trip_id required');
        await assertTripMember(ctx, tripId);

        const platform = req.query.platform;
        const tag = req.query.tag;
        const category = req.query.category;
        const hasLocation = req.query.has_location;
        const q = String(req.query.q || '').trim().toLowerCase();
        const sort = String(req.query.sort || 'date_desc');

        let sql = 'SELECT * FROM saved_links WHERE trip_id = ?';
        const args = [String(tripId)];

        if (platform && PLATFORMS.includes(String(platform))) {
          sql += ' AND platform = ?';
          args.push(String(platform));
        }
        if (tag) {
          sql += ' AND tags LIKE ?';
          args.push(`%"${String(tag).replace(/"/g, '')}"%`);
        }
        if (category) {
          sql += ' AND (category_id = ? OR category_name = ?)';
          args.push(String(category), String(category));
        }
        if (hasLocation === '1') sql += ' AND location_lat IS NOT NULL';
        if (hasLocation === '0') sql += ' AND location_lat IS NULL';

        if (sort === 'date_asc') sql += ' ORDER BY created_at ASC';
        else if (sort === 'platform') sql += ' ORDER BY platform ASC, created_at DESC';
        else if (sort === 'title') sql += ' ORDER BY COALESCE(title, url) ASC';
        else sql += ' ORDER BY created_at DESC';

        let rows = await ctx.db.query(sql, ...args);
        if (q) {
          rows = rows.filter((r) => {
            const hay = `${r.title || ''} ${r.notes || ''} ${r.caption || ''} ${r.url || ''} ${r.category_name || ''}`.toLowerCase();
            return hay.includes(q);
          });
        }
        const usersById = await enrichUsers(ctx, rows);
        return json({ links: rows.map((r) => rowToLink(r, usersById)) });
      },
    },

    {
      method: 'POST',
      path: '/links',
      auth: true,
      async handler(req, ctx) {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const tripId = body.trip_id;
        const raw = String(body.url || '').trim();
        if (!tripId) return err('trip_id required');
        if (!raw || !/^https?:\/\//i.test(raw)) return err('A valid http(s) URL is required');

        await assertTripMember(ctx, tripId);
        const url = normalizeUrl(raw);
        const platform = detectPlatform(url);

        // Prefer client-provided preview from /resolve; re-fetch only if missing
        let meta = {
          title: body.title || null,
          caption: body.caption || null,
          thumbnail_data: body.thumbnail_data || null,
          preview_anim_data: body.preview_anim_data || null,
          embed_html: null,
          embed_id: body.embed_id || null,
          media_type: body.media_type || 'post',
        };
        if (!meta.embed_id && !meta.thumbnail_data) {
          const resolved = await resolveMetadata(url, platform);
          meta = {
            title: body.title || resolved.title,
            caption: body.caption || resolved.caption,
            thumbnail_data: body.thumbnail_data || resolved.thumbnail_data,
            preview_anim_data: body.preview_anim_data || resolved.preview_anim_data || null,
            embed_html: null,
            embed_id: body.embed_id || resolved.embed_id,
            media_type: body.media_type || resolved.media_type || 'post',
          };
        }

        let location = body.location || null;
        let location_source = 'none';
        if (location && typeof location === 'object' && location.lat != null && location.lng != null) {
          location_source = 'manual';
          location = {
            lat: Number(location.lat),
            lng: Number(location.lng),
            label: String(location.label || ''),
          };
        } else {
          location = null;
        }

        const id = randomUUID();
        const ts = nowIso();
        const tags = parseTags(body.tags);
        const notes = body.notes != null ? String(body.notes) : null;
        const category_id = body.category_id != null ? String(body.category_id) : null;
        const category_name = body.category_name != null ? String(body.category_name) : null;

        await ctx.db.exec(
          `INSERT INTO saved_links (
            id, trip_id, saved_by, url, platform, media_type, title, caption, notes,
            category_id, category_name, thumbnail_data, preview_anim_data, embed_html, embed_id, tags,
            location_lat, location_lng, location_label, location_source,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          String(tripId),
          req.user.id,
          url,
          platform,
          meta.media_type || 'post',
          meta.title,
          meta.caption,
          notes,
          category_id,
          category_name,
          meta.thumbnail_data,
          meta.preview_anim_data || null,
          null,
          meta.embed_id,
          JSON.stringify(tags),
          location ? location.lat : null,
          location ? location.lng : null,
          location ? location.label : null,
          location_source,
          ts,
          ts,
        );

        const row = await getLinkOr404(ctx, id);
        const usersById = await enrichUsers(ctx, [row]);
        await broadcastChange(ctx, tripId, 'saved');
        return json({ link: rowToLink(row, usersById) }, 201);
      },
    },

    {
      method: 'PATCH',
      path: '/links',
      auth: true,
      async handler(req, ctx) {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const id = body.id;
        if (!id) return err('id required');

        const row = await getLinkOr404(ctx, id);
        await assertTripMember(ctx, row.trip_id);

        const fields = [];
        const args = [];

        if (body.title !== undefined) { fields.push('title = ?'); args.push(body.title); }
        if (body.caption !== undefined) { fields.push('caption = ?'); args.push(body.caption); }
        if (body.notes !== undefined) { fields.push('notes = ?'); args.push(body.notes); }
        if (body.category_id !== undefined) { fields.push('category_id = ?'); args.push(body.category_id); }
        if (body.category_name !== undefined) { fields.push('category_name = ?'); args.push(body.category_name); }
        if (body.tags !== undefined) {
          fields.push('tags = ?');
          args.push(JSON.stringify(parseTags(body.tags)));
        }
        if (body.location !== undefined) {
          const loc = body.location;
          if (loc === null) {
            fields.push('location_lat = ?', 'location_lng = ?', 'location_label = ?', 'location_source = ?');
            args.push(null, null, null, 'none');
          } else if (loc && loc.lat != null && loc.lng != null) {
            fields.push('location_lat = ?', 'location_lng = ?', 'location_label = ?', 'location_source = ?');
            args.push(Number(loc.lat), Number(loc.lng), loc.label || '', 'manual');
          }
        }

        if (!fields.length) return err('No fields to update');
        fields.push('updated_at = ?');
        args.push(nowIso());
        args.push(id);

        await ctx.db.exec(`UPDATE saved_links SET ${fields.join(', ')} WHERE id = ?`, ...args);
        const updated = await getLinkOr404(ctx, id);
        const usersById = await enrichUsers(ctx, [updated]);
        await broadcastChange(ctx, updated.trip_id, 'updated');
        return json({ link: rowToLink(updated, usersById) });
      },
    },

    {
      method: 'DELETE',
      path: '/links',
      auth: true,
      async handler(req, ctx) {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const id = body.id || req.query.id;
        if (!id) return err('id required');

        const row = await getLinkOr404(ctx, id);
        await assertTripMember(ctx, row.trip_id);
        await ctx.db.exec('DELETE FROM saved_links WHERE id = ?', id);
        await broadcastChange(ctx, row.trip_id, 'deleted');
        return json({ ok: true });
      },
    },

    {
      method: 'GET',
      path: '/geocode',
      auth: true,
      async handler(req) {
        const q = req.query.q;
        if (!q) return err('q required');
        const results = await geocode(q);
        return json({ results });
      },
    },
  ],
});
