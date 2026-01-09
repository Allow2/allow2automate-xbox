/**
 * ChildLinkManager.js
 *
 * Manages the linking of Allow2 children to Xbox gamertags.
 * Handles gamertag validation, XUID retrieval, and privacy compliance.
 * Ensures XUIDs are never exposed in UI or logs (Microsoft XR-013 compliance).
 *
 * @module services/ChildLinkManager
 */

/**
 * ChildLinkManager
 *
 * Manages child-to-Xbox account mappings with privacy safeguards.
 * Stores mappings in Redux state and provides validation utilities.
 *
 * Privacy Compliance (XR-013):
 * - XUIDs are NEVER exposed in UI
 * - XUIDs are NEVER logged to console
 * - Gamertags are used for all user-facing display
 * - XUID only used internally for API calls
 */
class ChildLinkManager {
  /**
   * @param {XboxAPI} api - Xbox Live API wrapper instance
   * @param {Function} stateUpdateCallback - Callback to update Redux state
   * @param {Object} initialState - Initial state from Redux
   */
  constructor(api, stateUpdateCallback, initialState = {}) {
    this.api = api;
    this.stateUpdateCallback = stateUpdateCallback;

    // Initialize state
    this.state = initialState.children || {};
  }

  /**
   * Validate Xbox gamertag format
   *
   * Xbox gamertag rules:
   * - 1-15 characters
   * - Letters, numbers, spaces
   * - Cannot start or end with space
   * - No special characters except spaces
   *
   * @param {string} gamertag - Xbox gamertag to validate
   * @returns {Object} { valid: boolean, error: string|null }
   */
  validateGamertag(gamertag) {
    if (!gamertag || typeof gamertag !== 'string') {
      return {
        valid: false,
        error: 'Gamertag is required'
      };
    }

    // Trim whitespace
    const trimmed = gamertag.trim();

    // Check length (1-15 characters)
    if (trimmed.length < 1 || trimmed.length > 15) {
      return {
        valid: false,
        error: 'Gamertag must be 1-15 characters'
      };
    }

    // Xbox gamertag regex:
    // - Must start/end with alphanumeric
    // - Can contain spaces in the middle
    // - Only letters, numbers, and spaces allowed
    const regex = /^[a-zA-Z0-9](?:[\sa-zA-Z0-9]{0,13}[a-zA-Z0-9])?$/;

    if (!regex.test(trimmed)) {
      return {
        valid: false,
        error: 'Gamertag can only contain letters, numbers, and spaces (no special characters)'
      };
    }

    return {
      valid: true,
      error: null
    };
  }

  /**
   * Get XUID from Xbox gamertag via Profile API
   *
   * PRIVACY NOTICE: XUID is for internal API use only.
   * Never expose XUID in UI or logs.
   *
   * @param {string} gamertag - Xbox gamertag
   * @returns {Promise<Object>} { success: boolean, xuid: string|null, error: string|null }
   */
  async getXUIDFromGamertag(gamertag) {
    try {
      // Validate gamertag format first
      const validation = this.validateGamertag(gamertag);
      if (!validation.valid) {
        return {
          success: false,
          xuid: null,
          error: validation.error
        };
      }

      console.log(`[ChildLink] Looking up XUID for gamertag: ${gamertag}`);

      // Query Xbox Profile API
      const profile = await this.api.getProfile(gamertag);

      if (!profile || !profile.id) {
        return {
          success: false,
          xuid: null,
          error: 'Gamertag not found. Please check spelling and try again.'
        };
      }

      // PRIVACY: XUID retrieved but never logged
      console.log(`[ChildLink] Successfully retrieved profile for gamertag: ${gamertag}`);

      return {
        success: true,
        xuid: profile.id, // XUID for internal API use only
        gamertag: profile.gamertag || gamertag, // Current gamertag (may differ from input)
        error: null
      };
    } catch (error) {
      console.error(`[ChildLink] Failed to lookup gamertag ${gamertag}:`, error.message);

      // Determine user-friendly error message
      let errorMessage = 'Failed to lookup gamertag. Please try again.';

      if (error.message.includes('404')) {
        errorMessage = 'Gamertag not found. Please check spelling and try again.';
      } else if (error.message.includes('401')) {
        errorMessage = 'Authentication failed. Please reconnect your Xbox account.';
      } else if (error.message.includes('rate limit')) {
        errorMessage = 'Too many requests. Please wait a moment and try again.';
      }

      return {
        success: false,
        xuid: null,
        error: errorMessage
      };
    }
  }

  /**
   * Link an Allow2 child to an Xbox gamertag
   *
   * @param {string} childId - Allow2 child ID
   * @param {string} childName - Allow2 child display name
   * @param {string} gamertag - Xbox gamertag
   * @returns {Promise<Object>} { success: boolean, data: Object|null, error: string|null }
   */
  async linkChild(childId, childName, gamertag) {
    try {
      console.log(`[ChildLink] Linking child ${childId} (${childName}) to gamertag: ${gamertag}`);

      // Get XUID from gamertag
      const lookupResult = await this.getXUIDFromGamertag(gamertag);

      if (!lookupResult.success) {
        return {
          success: false,
          data: null,
          error: lookupResult.error
        };
      }

      // Create child mapping (XUID stored but never exposed)
      const childMapping = {
        childId,
        childName,
        xboxLinked: true,
        xboxGamertag: lookupResult.gamertag, // Use confirmed gamertag from profile
        xboxXuid: lookupResult.xuid, // PRIVATE - for internal API use only
        linkedAt: Date.now(),
        lastActivity: null
      };

      // Update internal state
      this.state[childId] = childMapping;

      // Persist to Redux state (triggers save to disk)
      this.persistState();

      console.log(`[ChildLink] Successfully linked child ${childId} to gamertag: ${lookupResult.gamertag}`);

      // Return sanitized data (NO XUID)
      return {
        success: true,
        data: {
          childId,
          childName,
          gamertag: lookupResult.gamertag,
          linkedAt: childMapping.linkedAt
        },
        error: null
      };
    } catch (error) {
      console.error(`[ChildLink] Failed to link child ${childId}:`, error);

      return {
        success: false,
        data: null,
        error: error.message || 'Failed to link child to Xbox account'
      };
    }
  }

  /**
   * Unlink an Allow2 child from Xbox gamertag
   *
   * @param {string} childId - Allow2 child ID
   * @returns {Promise<Object>} { success: boolean, error: string|null }
   */
  async unlinkChild(childId) {
    try {
      const childMapping = this.state[childId];

      if (!childMapping) {
        return {
          success: false,
          error: 'Child not found or not linked to Xbox'
        };
      }

      console.log(`[ChildLink] Unlinking child ${childId} from gamertag: ${childMapping.xboxGamertag}`);

      // Remove from state
      delete this.state[childId];

      // Persist to Redux state
      this.persistState();

      return {
        success: true,
        error: null
      };
    } catch (error) {
      console.error(`[ChildLink] Failed to unlink child ${childId}:`, error);

      return {
        success: false,
        error: error.message || 'Failed to unlink child from Xbox account'
      };
    }
  }

  /**
   * Get all linked children
   * Returns sanitized data without XUIDs
   *
   * @returns {Array<Object>} Array of child mappings (NO XUIDs)
   */
  getLinkedChildren() {
    return Object.values(this.state).map(child => ({
      childId: child.childId,
      childName: child.childName,
      gamertag: child.xboxGamertag,
      linkedAt: child.linkedAt,
      lastActivity: child.lastActivity
      // XUID intentionally omitted for privacy
    }));
  }

  /**
   * Get child mapping by child ID
   * Returns sanitized data without XUID for UI display
   *
   * @param {string} childId - Allow2 child ID
   * @returns {Object|null} Child mapping (NO XUID) or null
   */
  getChild(childId) {
    const child = this.state[childId];

    if (!child) {
      return null;
    }

    // Return sanitized data (NO XUID)
    return {
      childId: child.childId,
      childName: child.childName,
      gamertag: child.xboxGamertag,
      linkedAt: child.linkedAt,
      lastActivity: child.lastActivity
    };
  }

  /**
   * Get internal child mapping (includes XUID for API use)
   *
   * ⚠️ WARNING: This method returns XUID for internal API calls only.
   * NEVER use this data for UI display or logging.
   *
   * @param {string} childId - Allow2 child ID
   * @returns {Object|null} Full child mapping (includes XUID) or null
   */
  getChildInternal(childId) {
    return this.state[childId] || null;
  }

  /**
   * Get all child mappings for monitoring (includes XUIDs)
   *
   * ⚠️ WARNING: This method returns XUIDs for XboxMonitorCoordinator only.
   * NEVER use this data for UI display or logging.
   *
   * @returns {Object} Map of childId to { xuid, gamertag }
   */
  getChildMappingsInternal() {
    const mappings = {};

    for (const childId in this.state) {
      const child = this.state[childId];
      mappings[childId] = {
        xuid: child.xboxXuid, // PRIVATE - for API use only
        gamertag: child.xboxGamertag
      };
    }

    return mappings;
  }

  /**
   * Check if a child is linked to Xbox
   *
   * @param {string} childId - Allow2 child ID
   * @returns {boolean} True if child is linked
   */
  isChildLinked(childId) {
    return !!this.state[childId];
  }

  /**
   * Update last activity for a child
   * Called when XboxMonitorCoordinator detects gaming activity
   *
   * @param {string} childId - Allow2 child ID
   * @param {Object} activity - Activity data
   */
  updateLastActivity(childId, activity) {
    const child = this.state[childId];

    if (!child) {
      console.warn(`[ChildLink] Cannot update activity for unlinked child: ${childId}`);
      return;
    }

    child.lastActivity = {
      timestamp: activity.timestamp || Date.now(),
      titleId: activity.titleId,
      titleName: activity.titleName,
      deviceType: activity.deviceType || 'Unknown',
      richPresence: activity.richPresence || ''
    };

    // Persist to Redux state
    this.persistState();
  }

  /**
   * Refresh gamertag for a child
   * Useful for detecting gamertag changes (users can change gamertags)
   *
   * @param {string} childId - Allow2 child ID
   * @returns {Promise<Object>} { success: boolean, gamertag: string|null, changed: boolean, error: string|null }
   */
  async refreshGamertag(childId) {
    try {
      const child = this.state[childId];

      if (!child) {
        return {
          success: false,
          gamertag: null,
          changed: false,
          error: 'Child not linked to Xbox'
        };
      }

      console.log(`[ChildLink] Refreshing gamertag for child ${childId}`);

      // Query profile by XUID
      const profile = await this.api.getProfileByXUID(child.xboxXuid);

      if (!profile || !profile.gamertag) {
        return {
          success: false,
          gamertag: null,
          changed: false,
          error: 'Failed to fetch current gamertag'
        };
      }

      const newGamertag = profile.gamertag;
      const changed = newGamertag !== child.xboxGamertag;

      if (changed) {
        console.log(`[ChildLink] Gamertag changed: ${child.xboxGamertag} → ${newGamertag}`);
        child.xboxGamertag = newGamertag;
        this.persistState();
      }

      return {
        success: true,
        gamertag: newGamertag,
        changed,
        error: null
      };
    } catch (error) {
      console.error(`[ChildLink] Failed to refresh gamertag for child ${childId}:`, error);

      return {
        success: false,
        gamertag: null,
        changed: false,
        error: error.message || 'Failed to refresh gamertag'
      };
    }
  }

  /**
   * Persist state to Redux store
   * Triggers save to disk via main app
   */
  persistState() {
    if (this.stateUpdateCallback) {
      this.stateUpdateCallback({ children: this.state });
    }
  }

  /**
   * Get count of linked children
   *
   * @returns {number} Number of linked children
   */
  getLinkedCount() {
    return Object.keys(this.state).length;
  }

  /**
   * Bulk unlink all children
   * Useful for account disconnection
   *
   * @returns {Promise<Object>} { success: boolean, unlinkedCount: number, error: string|null }
   */
  async unlinkAll() {
    try {
      const count = Object.keys(this.state).length;

      console.log(`[ChildLink] Unlinking all ${count} children`);

      // Clear state
      this.state = {};

      // Persist to Redux state
      this.persistState();

      return {
        success: true,
        unlinkedCount: count,
        error: null
      };
    } catch (error) {
      console.error('[ChildLink] Failed to unlink all children:', error);

      return {
        success: false,
        unlinkedCount: 0,
        error: error.message || 'Failed to unlink all children'
      };
    }
  }
}

export default ChildLinkManager;
