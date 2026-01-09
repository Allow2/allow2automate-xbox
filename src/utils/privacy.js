/**
 * Privacy Utilities for Microsoft XR-013 Compliance
 * Ensures XUIDs are never exposed in UI or logs
 */

/**
 * Validate gamertag format
 * @param {string} gamertag - Gamertag to validate
 * @returns {boolean} True if valid
 */
export function validateGamertag(gamertag) {
  if (!gamertag || typeof gamertag !== 'string') {
    return false;
  }

  // Xbox gamertag rules: 1-15 characters, alphanumeric + spaces, no leading/trailing spaces
  const regex = /^[a-zA-Z0-9][\sa-zA-Z0-9]{0,13}[a-zA-Z0-9]$/;
  return regex.test(gamertag);
}

/**
 * Sanitize data to remove XUIDs before displaying to user
 * @param {Object} data - Data to sanitize
 * @returns {Object} Sanitized data with XUIDs removed
 */
export function sanitizeForDisplay(data) {
  if (!data) return data;

  const sanitized = { ...data };

  // Remove XUID fields
  delete sanitized.xuid;
  delete sanitized.xboxXuid;
  delete sanitized.xboxId;

  return sanitized;
}

/**
 * Hide XUID in logs (mask middle digits)
 * @param {string} xuid - XUID to mask
 * @returns {string} Masked XUID
 */
export function maskXUID(xuid) {
  if (!xuid || xuid.length < 8) return '****';
  return `${xuid.substring(0, 4)}****${xuid.substring(xuid.length - 4)}`;
}

/**
 * Get display name (always gamertag, never XUID)
 * @param {Object} child - Child object
 * @returns {string} Display name
 */
export function getDisplayName(child) {
  return child.xboxGamertag || child.gamertag || child.childName || 'Unknown';
}

/**
 * Create privacy-safe child status object
 * @param {Object} child - Child data
 * @param {Object} presence - Presence data
 * @returns {Object} Safe object for UI
 */
export function createSafeChildStatus(child, presence) {
  return {
    childId: child.childId,
    childName: child.childName,
    gamertag: child.xboxGamertag,
    online: presence?.state === 'Online',
    game: presence?.titleName,
    richPresence: presence?.richPresence,
    deviceType: presence?.deviceType,
    timestamp: presence?.timestamp
    // XUID intentionally excluded
  };
}
