'use strict';

const PLATFORMS = {
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    icon: 'Youtube',
    tone: 'danger',
  },
  instagram: {
    id: 'instagram',
    label: 'Instagram',
    icon: 'Camera',
    tone: 'warn',
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    icon: 'Music2',
    tone: 'default',
  },
};

function detectPlatform(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl).trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '').toLowerCase();

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com'
  ) {
    return { ...PLATFORMS.youtube, canonicalUrl: canonicalizeYoutube(u) };
  }
  if (host === 'instagram.com' || host === 'instagr.am') {
    return { ...PLATFORMS.instagram, canonicalUrl: canonicalizeInstagram(u) };
  }
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host.endsWith('.tiktok.com')) {
    return { ...PLATFORMS.tiktok, canonicalUrl: canonicalizeTiktok(u) };
  }
  return null;
}

function canonicalizeYoutube(u) {
  if (u.hostname.replace(/^www\./, '') === 'youtu.be') {
    const id = u.pathname.replace(/^\//, '').split('/')[0];
    if (id) return `https://www.youtube.com/watch?v=${id}`;
  }
  const v = u.searchParams.get('v');
  if (v) return `https://www.youtube.com/watch?v=${v}`;
  const shorts = u.pathname.match(/^\/shorts\/([^/?#]+)/);
  if (shorts) return `https://www.youtube.com/shorts/${shorts[1]}`;
  return `https://www.youtube.com${u.pathname}${u.search}`;
}

function canonicalizeInstagram(u) {
  const m = u.pathname.match(/^\/(p|reel|reels|tv)\/([^/?#]+)/i);
  if (m) return `https://www.instagram.com/${m[1].toLowerCase() === 'reels' ? 'reel' : m[1].toLowerCase()}/${m[2]}/`;
  return `https://www.instagram.com${u.pathname}`;
}

function canonicalizeTiktok(u) {
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'vm.tiktok.com') return `https://www.tiktok.com${u.pathname}`;
  return `https://www.tiktok.com${u.pathname}${u.search}`;
}

async function enrichMetadata(platform, url) {
  if (platform === 'youtube') return fetchOembed(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
  if (platform === 'tiktok') return fetchOembed(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`);
  // Instagram public oEmbed requires a Meta app token — title stays empty unless the user sets it.
  return { title: null, author: null };
}

async function fetchOembed(endpoint) {
  try {
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': 'Social-TREK/1.0 (TREK plugin; +https://github.com/jeffgallini/Social-TREK)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { title: null, author: null };
    const data = await res.json();
    return {
      title: typeof data.title === 'string' ? data.title.slice(0, 300) : null,
      author: typeof data.author_name === 'string' ? data.author_name.slice(0, 120) : null,
    };
  } catch {
    return { title: null, author: null };
  }
}

async function geocode(query) {
  const q = String(query || '').trim();
  if (!q || q.length < 2) return [];
  const url =
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Social-TREK/1.0 (TREK plugin; contact gallinij@gmail.com)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => ({
      placeName: r.display_name,
      lat: Number(r.lat),
      lng: Number(r.lon),
    })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
  } catch {
    return [];
  }
}

function json(status, body) {
  return {
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function parseBody(req) {
  if (req.body == null) return {};
  if (typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}

function tripIdOf(req, body) {
  const raw = (body && body.tripId) ?? req.query.tripId ?? req.query.trip_id;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

module.exports = {
  PLATFORMS,
  detectPlatform,
  enrichMetadata,
  geocode,
  json,
  parseBody,
  tripIdOf,
};
