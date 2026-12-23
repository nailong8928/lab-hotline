'use strict';

/**
 * Masks a phone number so no full caller number is ever persisted or shown in logs.
 * Examples:
 *   "+14155551234"   -> "+1***-***-1234"
 *   "+8613800138000" -> "+86****8000"
 *   "web-sim"        -> "Web Simulator"
 */
function maskPhoneNumber(raw) {
  if (!raw || typeof raw !== 'string') return 'Unknown';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase().startsWith('web')) return 'Web Simulator';

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 4) return '****';

  const last4 = digits.slice(-4);
  if (trimmed.startsWith('+1') && digits.length === 11) {
    return `+1***-***-${last4}`;
  }
  if (trimmed.startsWith('+')) {
    const ccLen = Math.min(2, Math.max(1, digits.length - 8));
    const cc = digits.slice(0, ccLen);
    return `+${cc}****${last4}`;
  }
  return `***-${last4}`;
}

module.exports = { maskPhoneNumber };
