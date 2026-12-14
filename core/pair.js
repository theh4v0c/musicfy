'use strict';
/* Pairing a phone with this server: a short-lived secret, a cookie for the device, a list of
 * devices that can be revoked. The secret lives in memory for five minutes and works once;
 * the device token is persisted as a hash, never as the token itself. */
const crypto = require('node:crypto');

const TTL = 5 * 60 * 1000;

function issue(now = Date.now()) {
  const secret = crypto.randomBytes(18).toString('base64url');
  // the QR carries `secret`; the short code is for typing it by hand
  return { secret, code: secret.slice(0, 8).toUpperCase(), expiresAt: now + TTL, used: false };
}

function valid(entry, now = Date.now()) {
  return Boolean(entry) && !entry.used && Number(entry.expiresAt) > now;
}

function hash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

/* What to call the device in the list: nobody wants to read a user agent string. */
function deviceName(ua) {
  const s = String(ua || '');
  if (/iPhone/i.test(s)) return 'iPhone';
  if (/iPad/i.test(s)) return 'iPad';
  if (/Android/i.test(s)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(s)) return 'Mac';
  if (/Windows/i.test(s)) return 'Windows';
  if (/Linux/i.test(s)) return 'Linux';
  return 'Browser';
}

function cookie(token, secure) {
  return `mf_device=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`;
}

module.exports = { issue, valid, hash, deviceName, cookie, TTL };
