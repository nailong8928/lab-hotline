'use strict';

/**
 * Sends an SMS via Twilio REST API using native fetch (zero SDK dependency).
 * Never throws on misconfiguration; returns structured { sent, sid, reason }.
 */
async function sendSnippetSms({ twilioConfig, to, body }) {
  const { accountSid, authToken, phoneNumber, enableSmsDelivery } = twilioConfig || {};

  if (!enableSmsDelivery) {
    return { sent: false, reason: 'SMS delivery disabled by ENABLE_SMS_DELIVERY=false' };
  }
  if (!accountSid || !authToken || !phoneNumber) {
    return { sent: false, reason: 'Twilio SMS credentials not configured' };
  }
  if (!to || !/^\+[1-9]\d{6,14}$/.test(to)) {
    return { sent: false, reason: 'Caller number is not a valid E.164 destination' };
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const form = new URLSearchParams({
    From: phoneNumber,
    To: to,
    Body: body.slice(0, 1500),
  });

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        sent: false,
        reason: data.message || `Twilio API error HTTP ${res.status}`,
      };
    }
    return { sent: true, sid: data.sid || 'ok' };
  } catch (err) {
    return { sent: false, reason: err.message || 'Network error sending SMS' };
  }
}

module.exports = { sendSnippetSms };
