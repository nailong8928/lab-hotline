'use strict';

const crypto = require('node:crypto');

/**
 * Computes Twilio's official X-Twilio-Signature (HMAC-SHA1, base64).
 * For HTTP POST webhooks: concat full URL + sorted form parameter key/value pairs.
 * For WebSocket upgrade requests: HMAC-SHA1 over the full wss:// URL.
 */
function computeTwilioSignature(authToken, url, params = {}) {
  let payload = url;
  const keys = Object.keys(params).sort();
  for (const key of keys) {
    payload += key + (params[key] ?? '');
  }
  return crypto.createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}

function verifyTwilioSignature(authToken, signatureHeader, url, params = {}) {
  if (!authToken || !signatureHeader) return false;
  const expected = computeTwilioSignature(authToken, url, params);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(String(signatureHeader).trim(), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

module.exports = { computeTwilioSignature, verifyTwilioSignature };
