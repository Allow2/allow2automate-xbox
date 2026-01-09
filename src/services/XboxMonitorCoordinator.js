/**
 * XboxMonitorCoordinator.js
 *
 * Coordinates Xbox Live presence polling with 15-second intervals.
 * Detects game activity changes (start/stop) and emits events for real-time tracking.
 * Implements batch presence queries and title metadata caching.
 *
 * @module services/XboxMonitorCoordinator
 */

import { EventEmitter } from 'events';
import NodeCache from 'node-cache';

/**
 * XboxMonitorCoordinator
 *
 * Polls Xbox Live presence API every 15 seconds for all linked children.
 * Detects game activity changes and emits events for downstream processing.
 *
 * Events:
 * - 'gameStarted': { childId, titleId, titleName, deviceType, timestamp }
 * - 'gameEnded': { childId, titleId, titleName, duration, timestamp }
 * - 'presenceUpdated': { childId, presence }
 * - 'error': { error, childId }
 */
class XboxMonitorCoordinator extends EventEmitter {
  /**
   * @param {XboxAPI} api - Xbox Live API wrapper instance
   * @param {Object} childMappings - Map of childId to { gamertag, xuid }
   * @param {Object} options - Configuration options
   * @param {number} options.pollInterval - Polling interval in milliseconds (default: 15000)
   * @param {number} options.titleCacheTTL - Title metadata cache TTL in seconds (default: 86400)
   */
  constructor(api, childMappings = {}, options = {}) {
    super();

    this.api = api;
    this.childMappings = childMappings;
    this.pollInterval = options.pollInterval || 15000; // 15 seconds
    this.titleCacheTTL = options.titleCacheTTL || 86400; // 24 hours

    // Polling state
    this.intervalId = null;
    this.isPolling = false;

    // Activity tracking
    this.lastGame = {}; // { childId: { titleId, startTime } }
    this.lastPresence = {}; // { childId: presenceData }

    // Title metadata cache (24h TTL)
    this.titleCache = new NodeCache({
      stdTTL: this.titleCacheTTL,
      checkperiod: 3600, // Check for expired entries every hour
      useClones: false
    });

    // Presence cache (15s TTL for UI updates)
    this.presenceCache = new NodeCache({
      stdTTL: 15,
      checkperiod: 15,
      useClones: false
    });
  }

  /**
   * Start presence polling
   * Begins 15-second interval polling for all linked children
   */
  start() {
    if (this.isPolling) {
      console.log('[XboxMonitor] Already polling, ignoring start request');
      return;
    }

    console.log(`[XboxMonitor] Starting presence polling (${this.pollInterval}ms interval)`);
    this.isPolling = true;

    // Immediate first check
    this.checkPresence();

    // Setup recurring interval
    this.intervalId = setInterval(() => {
      this.checkPresence();
    }, this.pollInterval);
  }

  /**
   * Stop presence polling
   * Clears interval and emits gameEnded events for any active sessions
   */
  stop() {
    if (!this.isPolling) {
      console.log('[XboxMonitor] Not polling, ignoring stop request');
      return;
    }

    console.log('[XboxMonitor] Stopping presence polling');
    this.isPolling = false;

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    // End any active gaming sessions
    this.endAllActiveSessions();
  }

  /**
   * Add a child to monitor
   * @param {string} childId - Allow2 child ID
   * @param {string} xuid - Xbox XUID (private, for API use only)
   * @param {string} gamertag - Xbox gamertag (public display name)
   */
  addChild(childId, xuid, gamertag) {
    this.childMappings[childId] = { xuid, gamertag };
    console.log(`[XboxMonitor] Added child ${childId} (${gamertag}) to monitoring`);
  }

  /**
   * Remove a child from monitoring
   * @param {string} childId - Allow2 child ID
   */
  removeChild(childId) {
    // End active session if any
    if (this.lastGame[childId]) {
      this.handleGameEnd(childId);
    }

    delete this.childMappings[childId];
    delete this.lastGame[childId];
    delete this.lastPresence[childId];

    console.log(`[XboxMonitor] Removed child ${childId} from monitoring`);
  }

  /**
   * Perform batch presence check for all linked children
   * Main polling function called every 15 seconds
   */
  async checkPresence() {
    const xuids = Object.values(this.childMappings).map(c => c.xuid);

    if (xuids.length === 0) {
      console.log('[XboxMonitor] No children to monitor, skipping poll');
      return;
    }

    try {
      console.log(`[XboxMonitor] Polling presence for ${xuids.length} children`);
      const presenceData = await this.api.batchPresence(xuids);

      // Process each child's presence
      for (const childId in this.childMappings) {
        const xuid = this.childMappings[childId].xuid;
        const presence = presenceData.find(p => p.xuid === xuid);

        if (presence) {
          await this.processPresence(childId, presence);
        } else {
          console.warn(`[XboxMonitor] No presence data for child ${childId} (XUID: ${xuid})`);
        }
      }
    } catch (error) {
      console.error('[XboxMonitor] Presence check failed:', error);
      this.emit('error', { error, source: 'checkPresence' });
    }
  }

  /**
   * Process presence data for a single child
   * Detects game activity changes and emits appropriate events
   *
   * @param {string} childId - Allow2 child ID
   * @param {Object} presence - Xbox Live presence data
   */
  async processPresence(childId, presence) {
    const previousPresence = this.lastPresence[childId];
    this.lastPresence[childId] = presence;

    // Cache presence data (15s TTL)
    this.presenceCache.set(childId, presence);

    // Emit presence updated event
    this.emit('presenceUpdated', { childId, presence });

    // Check for gaming activity
    if (presence.state === 'Online' && presence.lastSeen?.titleId) {
      await this.handleGameActivity(childId, presence);
    } else {
      // Not playing any game, end session if one was active
      if (this.lastGame[childId]) {
        this.handleGameEnd(childId);
      }
    }
  }

  /**
   * Handle game activity detection
   * Detects new game sessions and updates ongoing sessions
   *
   * @param {string} childId - Allow2 child ID
   * @param {Object} presence - Xbox Live presence data
   */
  async handleGameActivity(childId, presence) {
    const titleId = presence.lastSeen.titleId;
    const currentGame = this.lastGame[childId];

    // Check if this is a new game (session started)
    if (!currentGame || currentGame.titleId !== titleId) {
      // End previous game session if exists
      if (currentGame) {
        this.handleGameEnd(childId);
      }

      // Start new game session
      await this.handleGameStart(childId, presence);
    }

    // Update last game timestamp (for duration calculation)
    if (this.lastGame[childId]) {
      this.lastGame[childId].lastSeenTime = Date.now();
    }
  }

  /**
   * Handle game session start
   * Emits gameStarted event with title metadata
   *
   * @param {string} childId - Allow2 child ID
   * @param {Object} presence - Xbox Live presence data
   */
  async handleGameStart(childId, presence) {
    const titleId = presence.lastSeen.titleId;
    const startTime = Date.now();

    // Fetch title metadata (with caching)
    const titleName = await this.getTitleName(titleId);
    const deviceType = presence.lastSeen.deviceType || 'Unknown';
    const richPresence = presence.lastSeen.richPresence || '';

    // Store active game session
    this.lastGame[childId] = {
      titleId,
      titleName,
      startTime,
      lastSeenTime: startTime,
      deviceType,
      richPresence
    };

    console.log(`[XboxMonitor] Game started: ${titleName} (${titleId}) - Child: ${childId}`);

    // Emit gameStarted event
    this.emit('gameStarted', {
      childId,
      titleId,
      titleName,
      deviceType,
      richPresence,
      timestamp: startTime
    });
  }

  /**
   * Handle game session end
   * Emits gameEnded event with session duration
   *
   * @param {string} childId - Allow2 child ID
   */
  handleGameEnd(childId) {
    const gameSession = this.lastGame[childId];

    if (!gameSession) {
      return; // No active session
    }

    const endTime = Date.now();
    const duration = Math.floor((endTime - gameSession.startTime) / 1000); // Duration in seconds

    console.log(`[XboxMonitor] Game ended: ${gameSession.titleName} - Duration: ${duration}s`);

    // Emit gameEnded event
    this.emit('gameEnded', {
      childId,
      titleId: gameSession.titleId,
      titleName: gameSession.titleName,
      duration,
      startTime: gameSession.startTime,
      endTime,
      timestamp: endTime
    });

    // Clear active session
    delete this.lastGame[childId];
  }

  /**
   * End all active gaming sessions
   * Called when monitoring stops
   */
  endAllActiveSessions() {
    for (const childId in this.lastGame) {
      this.handleGameEnd(childId);
    }
  }

  /**
   * Get title name from Title Hub API with caching
   *
   * @param {string} titleId - Xbox Live title ID
   * @returns {Promise<string>} Title name
   */
  async getTitleName(titleId) {
    // Check cache first (24h TTL)
    const cached = this.titleCache.get(titleId);
    if (cached) {
      return cached.name;
    }

    try {
      // Fetch from API
      const titleData = await this.api.getTitleMetadata(titleId);

      const metadata = {
        name: titleData.name || `Unknown Game (${titleId})`,
        developer: titleData.developer || 'Unknown',
        publisher: titleData.publisher || 'Unknown',
        genres: titleData.genres || [],
        boxArt: titleData.boxArt || null
      };

      // Cache metadata (24h TTL)
      this.titleCache.set(titleId, metadata);

      return metadata.name;
    } catch (error) {
      console.warn(`[XboxMonitor] Failed to fetch title metadata for ${titleId}:`, error);

      // Cache failure to prevent repeated API calls
      const fallbackMetadata = {
        name: `Unknown Game (${titleId})`,
        developer: 'Unknown',
        publisher: 'Unknown',
        genres: [],
        boxArt: null
      };

      // Cache for 1 hour (shorter TTL for failed lookups)
      this.titleCache.set(titleId, fallbackMetadata, 3600);

      return fallbackMetadata.name;
    }
  }

  /**
   * Get cached presence data for a child
   *
   * @param {string} childId - Allow2 child ID
   * @returns {Object|null} Cached presence data or null
   */
  getCachedPresence(childId) {
    return this.presenceCache.get(childId) || null;
  }

  /**
   * Get cached title metadata
   *
   * @param {string} titleId - Xbox Live title ID
   * @returns {Object|null} Cached title metadata or null
   */
  getCachedTitle(titleId) {
    return this.titleCache.get(titleId) || null;
  }

  /**
   * Force refresh presence for all children
   * Useful for manual refresh button in UI
   *
   * @returns {Promise<void>}
   */
  async forceRefresh() {
    console.log('[XboxMonitor] Force refresh requested');
    await this.checkPresence();
  }

  /**
   * Get current active game sessions
   *
   * @returns {Object} Map of childId to active game session
   */
  getActiveSessions() {
    return { ...this.lastGame };
  }

  /**
   * Clear all caches (presence + title metadata)
   */
  clearCaches() {
    console.log('[XboxMonitor] Clearing all caches');
    this.presenceCache.flushAll();
    this.titleCache.flushAll();
  }
}

export default XboxMonitorCoordinator;
