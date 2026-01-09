/**
 * XboxAPI.js
 *
 * Xbox Live API wrapper with:
 * - Automatic token refresh on 401 errors
 * - Rate limiting (10 req/15s, 30 req/5min)
 * - Batch presence queries
 * - Profile and title metadata retrieval
 * - Error handling and retry logic
 */

import fetch from 'node-fetch';
import { RateLimiter } from '../utils/rateLimiter.js';

class XboxAPI {
  constructor(authManager) {
    this.authManager = authManager;

    // Rate limiter configuration
    this.rateLimiter = new RateLimiter({
      burst: {
        requests: parseInt(process.env.XBOX_API_RATE_LIMIT_BURST) || 10,
        window: 15000 // 15 seconds
      },
      sustained: {
        requests: parseInt(process.env.XBOX_API_RATE_LIMIT_SUSTAINED) || 30,
        window: 300000 // 5 minutes
      }
    });

    // API endpoints
    this.endpoints = {
      profile: 'https://profile.xboxlive.com',
      presence: 'https://userpresence.xboxlive.com',
      titleHub: 'https://titlehub.xboxlive.com'
    };
  }

  /**
   * Base request method with authentication and error handling
   * @param {string} url - API endpoint URL
   * @param {Object} options - Fetch options
   * @param {boolean} retry - Whether to retry on 401
   * @returns {Promise<Object>} Response data
   */
  async request(url, options = {}, retry = true) {
    try {
      // Ensure token is valid before request
      await this.authManager.ensureValidToken();

      // Wait for rate limiter
      await this.rateLimiter.wait();

      // Get XSTS token for authorization
      const xstsToken = this.authManager.getXSTSToken();

      // Build authorization header
      const authHeader = `XBL3.0 x=${xstsToken.uhs};${xstsToken.token}`;

      // Merge headers
      const headers = {
        'Authorization': authHeader,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...options.headers
      };

      // Make request
      const response = await fetch(url, {
        ...options,
        headers
      });

      // Handle 401 Unauthorized - token expired
      if (response.status === 401 && retry) {
        console.log('[Xbox API] 401 error, refreshing token and retrying...');
        await this.authManager.refreshToken();
        return this.request(url, options, false); // Retry once
      }

      // Handle other errors
      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage;

        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.message || errorData.error || errorText;
        } catch {
          errorMessage = errorText;
        }

        throw new Error(`Xbox API error (${response.status}): ${errorMessage}`);
      }

      // Parse response
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        return await response.json();
      } else {
        return await response.text();
      }
    } catch (error) {
      console.error('[Xbox API] Request failed:', error);
      throw error;
    }
  }

  /**
   * Batch presence query for multiple users
   * @param {Array<string>} xuids - Array of XUIDs to query
   * @returns {Promise<Array>} Presence data for each user
   */
  async batchPresence(xuids) {
    if (!Array.isArray(xuids) || xuids.length === 0) {
      return [];
    }

    // Xbox API limit: 1,100 XUIDs per request
    if (xuids.length > 1100) {
      console.warn(`[Xbox API] Batch presence query limited to 1,100 XUIDs, got ${xuids.length}`);
      xuids = xuids.slice(0, 1100);
    }

    console.log(`[Xbox API] Querying presence for ${xuids.length} users...`);

    try {
      const response = await this.request(
        `${this.endpoints.presence}/users/batch`,
        {
          method: 'POST',
          headers: {
            'x-xbl-contract-version': '3'
          },
          body: JSON.stringify({
            users: xuids,
            level: 'all' // Request full presence details
          })
        }
      );

      // Parse presence data
      return response.map(user => ({
        xuid: user.xuid,
        state: user.state, // Online, Offline, Away
        lastSeen: user.lastSeen ? {
          deviceType: user.lastSeen.deviceType, // XboxOne, XboxSeriesX, WindowsPC, etc.
          titleId: user.lastSeen.titleId,
          titleName: user.lastSeen.titleName,
          richPresence: user.lastSeen.richPresence || null
        } : null
      }));
    } catch (error) {
      console.error('[Xbox API] Batch presence query failed:', error);
      throw error;
    }
  }

  /**
   * Get user profile by XUID
   * @param {string} xuid - User XUID
   * @returns {Promise<Object>} User profile data
   */
  async getProfile(xuid) {
    console.log(`[Xbox API] Fetching profile for XUID ${xuid}...`);

    try {
      const response = await this.request(
        `${this.endpoints.profile}/users/xuid(${xuid})/profile/settings`,
        {
          method: 'GET',
          headers: {
            'x-xbl-contract-version': '2'
          }
        }
      );

      // Parse profile settings
      const settings = response.profileUsers[0].settings;
      const profile = {};

      settings.forEach(setting => {
        switch (setting.id) {
          case 'Gamertag':
            profile.gamertag = setting.value;
            break;
          case 'GameDisplayPicRaw':
            profile.displayPicture = setting.value;
            break;
          case 'Gamerscore':
            profile.gamerscore = parseInt(setting.value);
            break;
          case 'AccountTier':
            profile.accountTier = setting.value; // Gold, Silver, etc.
            break;
          case 'XboxOneRep':
            profile.reputation = setting.value;
            break;
        }
      });

      profile.xuid = xuid;

      return profile;
    } catch (error) {
      console.error('[Xbox API] Get profile failed:', error);
      throw error;
    }
  }

  /**
   * Get user profile by Gamertag
   * @param {string} gamertag - User gamertag
   * @returns {Promise<Object>} User profile with XUID
   */
  async getProfileByGamertag(gamertag) {
    console.log(`[Xbox API] Fetching profile for gamertag "${gamertag}"...`);

    try {
      const response = await this.request(
        `${this.endpoints.profile}/users/gt(${encodeURIComponent(gamertag)})/profile/settings`,
        {
          method: 'GET',
          headers: {
            'x-xbl-contract-version': '2'
          }
        }
      );

      // Extract XUID and settings
      const profileUser = response.profileUsers[0];
      const xuid = profileUser.id;
      const settings = profileUser.settings;

      const profile = { xuid };

      settings.forEach(setting => {
        switch (setting.id) {
          case 'Gamertag':
            profile.gamertag = setting.value;
            break;
          case 'GameDisplayPicRaw':
            profile.displayPicture = setting.value;
            break;
          case 'Gamerscore':
            profile.gamerscore = parseInt(setting.value);
            break;
          case 'AccountTier':
            profile.accountTier = setting.value;
            break;
          case 'XboxOneRep':
            profile.reputation = setting.value;
            break;
        }
      });

      return profile;
    } catch (error) {
      console.error('[Xbox API] Get profile by gamertag failed:', error);

      // Check if gamertag not found
      if (error.message.includes('404')) {
        throw new Error(`Gamertag "${gamertag}" not found`);
      }

      throw error;
    }
  }

  /**
   * Get game title details from Title Hub
   * @param {string} titleId - Game title ID
   * @param {string} locale - Locale (default: en-US)
   * @returns {Promise<Object>} Title metadata
   */
  async getTitleDetails(titleId, locale = 'en-US') {
    console.log(`[Xbox API] Fetching title details for ${titleId}...`);

    try {
      const response = await this.request(
        `${this.endpoints.titleHub}/titles/batch/decoration/detail`,
        {
          method: 'POST',
          headers: {
            'x-xbl-contract-version': '2'
          },
          body: JSON.stringify({
            titles: [{ titleId }],
            desiredLanguages: [locale]
          })
        }
      );

      const title = response.titles[0];

      if (!title) {
        throw new Error(`Title ${titleId} not found`);
      }

      return {
        titleId: title.titleId,
        name: title.name,
        developer: title.detail?.developerName || null,
        publisher: title.detail?.publisherName || null,
        genres: title.detail?.genres || [],
        description: title.detail?.description || null,
        boxArt: title.images?.boxArt || null,
        screenshot: title.images?.screenshot || null
      };
    } catch (error) {
      console.error('[Xbox API] Get title details failed:', error);

      // Return basic info if details unavailable
      return {
        titleId,
        name: `Unknown Title (${titleId})`,
        developer: null,
        publisher: null,
        genres: [],
        description: null,
        boxArt: null,
        screenshot: null
      };
    }
  }

  /**
   * Get recent achievements for a user
   * @param {string} xuid - User XUID
   * @param {number} maxItems - Maximum number of achievements (default: 10)
   * @returns {Promise<Array>} Recent achievements
   */
  async getRecentAchievements(xuid, maxItems = 10) {
    console.log(`[Xbox API] Fetching recent achievements for XUID ${xuid}...`);

    try {
      const response = await this.request(
        `https://achievements.xboxlive.com/users/xuid(${xuid})/achievements`,
        {
          method: 'GET',
          headers: {
            'x-xbl-contract-version': '2'
          }
        }
      );

      return response.achievements
        .slice(0, maxItems)
        .map(achievement => ({
          id: achievement.id,
          name: achievement.name,
          description: achievement.description,
          titleId: achievement.titleAssociations[0]?.id,
          titleName: achievement.titleAssociations[0]?.name,
          unlockedAt: achievement.progression?.timeUnlocked,
          gamerscore: achievement.rewards[0]?.value || 0,
          icon: achievement.mediaAssets[0]?.url
        }));
    } catch (error) {
      console.error('[Xbox API] Get recent achievements failed:', error);
      return [];
    }
  }

  /**
   * Validate Xbox Live connection
   * @returns {Promise<boolean>}
   */
  async validateConnection() {
    try {
      // Try to get profile for authenticated user
      const xstsToken = this.authManager.getXSTSToken();
      const profile = await this.getProfile(xstsToken.xuid);

      console.log(`[Xbox API] Connection validated for ${profile.gamertag}`);

      return true;
    } catch (error) {
      console.error('[Xbox API] Connection validation failed:', error);
      return false;
    }
  }

  /**
   * Get rate limiter statistics
   * @returns {Object}
   */
  getRateLimitStats() {
    return this.rateLimiter.getStats();
  }
}

export default XboxAPI;
