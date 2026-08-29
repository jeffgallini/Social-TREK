'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPlatform } = require('../server/parse');

test('detects YouTube watch, shorts, and youtu.be', () => {
  assert.equal(detectPlatform('https://www.youtube.com/watch?v=dQw4w9WgXcQ').id, 'youtube');
  assert.equal(
    detectPlatform('https://youtu.be/dQw4w9WgXcQ').canonicalUrl,
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  assert.equal(
    detectPlatform('https://www.youtube.com/shorts/abc123XYZ00').canonicalUrl,
    'https://www.youtube.com/shorts/abc123XYZ00',
  );
});

test('detects Instagram reels and posts', () => {
  const reel = detectPlatform('https://www.instagram.com/reel/AbCdEf12345/');
  assert.equal(reel.id, 'instagram');
  assert.match(reel.canonicalUrl, /instagram\.com\/reel\/AbCdEf12345/);

  const post = detectPlatform('https://www.instagram.com/p/AbCdEf12345/?igsh=xyz');
  assert.equal(post.id, 'instagram');
});

test('detects TikTok', () => {
  const t = detectPlatform('https://www.tiktok.com/@creator/video/1234567890');
  assert.equal(t.id, 'tiktok');
  assert.match(t.canonicalUrl, /tiktok\.com\/@creator\/video\/1234567890/);
});

test('rejects non-social URLs', () => {
  assert.equal(detectPlatform('https://example.com/video'), null);
  assert.equal(detectPlatform('not a url'), null);
  assert.equal(detectPlatform('ftp://youtube.com/watch?v=x'), null);
});
