// Checks for what may leave the app: links handed to the OS and files opened from disk.
const path = require('path');

// Job feeds are third-party data: only web and mail links may be opened (file:, smb:, custom schemes are refused).
function isSafeExternalUrl(url) {
  try { return ['http:', 'https:', 'mailto:'].includes(new URL(String(url)).protocol); } catch { return false; }
}

// True when p is a file strictly inside parent (no "..", no other drive or root).
function isInside(parent, p) {
  if (!parent || !p) return false;
  const rel = path.relative(path.resolve(parent), path.resolve(String(p)));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

module.exports = { isSafeExternalUrl, isInside };
