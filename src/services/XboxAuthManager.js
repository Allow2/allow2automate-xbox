/**
 * XboxAuthManager.js
 *
 * Implements OAuth2 3-stage authentication flow for Xbox Live:
 * 1. Microsoft OAuth → Authorization Code
 * 2. Exchange Code → User Token (XAU)
 * 3. User Token → XSTS Token (Xbox Secure Token Service)
 *
 * Features:
 * - Automatic token refresh before expiry
 * - Secure token storage via Electron safeStorage
 * - Event emitter for auth state changes
 * - Full error handling with retry logic
 */

import { EventEmitter } from 'events';
import fetch from 'node-fetch';
import { TokenStorage } from '../utils/tokenStorage.js';
import OAuthCallbackServer from '../utils/oauthCallbackServer.js';

class XboxAuthManager extends EventEmitter {
  constructor(config = {}) {
    super();

    this.clientId = process.env.MICROSOFT_CLIENT_ID || config.clientId;
    this.clientSecret = process.env.MICROSOFT_CLIENT_SECRET || config.clientSecret;

    // OAuth callback server with dynamic port allocation
    this.callbackServer = new OAuthCallbackServer({
      basePort: config.oauthPort || 8080,
      maxPortAttempts: 100
    });

    this.redirectUri = null; // Will be set after server starts

    // State storage
    this.state = {
      authentication: {
        authenticated: false,
        oauthToken: null,
        refreshToken: null,
        xstsToken: null,
        expiresAt: null
      }
    };

    // Auto-refresh timer
    this.refreshTimer = null;
  }

  /**
   * Initialize OAuth callback server
   * @returns {Promise<void>}
   */
  async initialize() {
    if (!this.redirectUri) {
      const port = await this.callbackServer.start();
      this.redirectUri = this.callbackServer.getRedirectUri();
      console.log(`[Xbox Auth] OAuth callback server started on port ${port}`);
      console.log(`[Xbox Auth] Redirect URI: ${this.redirectUri}`);
    }
  }

  /**
   * Build OAuth2 authorization URL
   * @param {string} state - CSRF protection state parameter
   * @returns {string} Authorization URL
   */
  buildAuthUrl(state = 'default') {
    if (!this.redirectUri) {
      throw new Error('Auth manager not initialized - call initialize() first');
    }

    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: this.redirectUri,
      scope: 'Xboxlive.signin Xboxlive.offline_access',
      state: state
    });
    return `https://login.live.com/oauth20_authorize.srf?${params}`;
  }

  /**
   * Main authentication flow
   * @param {string} code - OAuth authorization code (optional - will wait for callback if not provided)
   * @param {string} state - OAuth state for CSRF protection
   * @returns {Promise<Object>} Authentication result
   */
  async authenticate(code = null, state = 'default') {
    try {
      console.log('[Xbox Auth] Starting authentication flow...');

      // Ensure server is initialized
      await this.initialize();

      // If no code provided, wait for OAuth callback
      if (!code) {
        console.log('[Xbox Auth] Waiting for OAuth callback...');
        code = await this.callbackServer.waitForCallback(state);
      }

      // Stage 1: Exchange OAuth code for tokens
      const oauthTokens = await this.exchangeCode(code);

      // Stage 2: Get User Token (XAU)
      const userToken = await this.getUserToken(oauthTokens.access_token);

      // Stage 3: Get XSTS Token
      const xstsToken = await this.getXSTSToken(userToken);

      // Store tokens securely
      await this.storeTokens(oauthTokens, xstsToken);

      // Setup auto-refresh
      this.scheduleTokenRefresh();

      // Emit success event
      this.emit('authenticated', {
        xuid: xstsToken.xuid,
        uhs: xstsToken.uhs
      });

      console.log('[Xbox Auth] Authentication successful');

      return {
        success: true,
        authenticated: true,
        xuid: xstsToken.xuid
      };
    } catch (error) {
      console.error('[Xbox Auth] Authentication failed:', error);
      this.emit('authError', error);
      throw error;
    }
  }

  /**
   * Stage 1: Exchange OAuth code for tokens
   * @param {string} code - Authorization code
   * @returns {Promise<Object>} OAuth tokens
   */
  async exchangeCode(code) {
    console.log('[Xbox Auth] Exchanging OAuth code...');

    const response = await fetch('https://login.live.com/oauth20_token.srf', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code: code,
        grant_type: 'authorization_code',
        redirect_uri: this.redirectUri
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`OAuth token exchange failed: ${error.error_description || error.error}`);
    }

    const data = await response.json();

    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_in: data.expires_in
    };
  }

  /**
   * Stage 2: Get Xbox User Token (XAU)
   * @param {string} oauthToken - Microsoft OAuth access token
   * @returns {Promise<Object>} User token with UHS
   */
  async getUserToken(oauthToken) {
    console.log('[Xbox Auth] Getting User Token (XAU)...');

    const response = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-xbl-contract-version': '1'
      },
      body: JSON.stringify({
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT',
        Properties: {
          AuthMethod: 'RPS',
          SiteName: 'user.auth.xboxlive.com',
          RpsTicket: `d=${oauthToken}`
        }
      })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(`User token request failed: ${error.Message || 'Unknown error'}`);
    }

    const data = await response.json();

    return {
      token: data.Token,
      uhs: data.DisplayClaims.xui[0].uhs
    };
  }

  /**
   * Stage 3: Get XSTS Token
   * @param {Object} userToken - User token from stage 2
   * @returns {Promise<Object>} XSTS token with XUID
   */
  async getXSTSToken(userToken) {
    console.log('[Xbox Auth] Getting XSTS Token...');

    const response = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-xbl-contract-version': '1'
      },
      body: JSON.stringify({
        RelyingParty: 'http://xboxlive.com',
        TokenType: 'JWT',
        Properties: {
          UserTokens: [userToken.token],
          SandboxId: 'RETAIL'
        }
      })
    });

    if (!response.ok) {
      const error = await response.json();

      // Handle specific error codes
      if (error.XErr === 2148916233) {
        throw new Error('No Xbox Live account found. Please create an Xbox profile first.');
      } else if (error.XErr === 2148916235) {
        throw new Error('Xbox Live account is a child account that requires parental consent.');
      } else if (error.XErr === 2148916236) {
        throw new Error('Xbox Live account requires adult verification.');
      } else if (error.XErr === 2148916237) {
        throw new Error('Xbox Live account is from a region where Xbox Live is not available.');
      }

      throw new Error(`XSTS token request failed: ${error.Message || `Error code ${error.XErr}`}`);
    }

    const data = await response.json();

    return {
      token: data.Token,
      uhs: data.DisplayClaims.xui[0].uhs,
      xuid: data.DisplayClaims.xui[0].xid
    };
  }

  /**
   * Store tokens securely using Electron safeStorage
   * @param {Object} oauthTokens - OAuth tokens
   * @param {Object} xstsToken - XSTS token
   */
  async storeTokens(oauthTokens, xstsToken) {
    const expiresAt = Date.now() + (oauthTokens.expires_in * 1000);

    this.state.authentication = {
      authenticated: true,
      oauthToken: TokenStorage.store('oauth_token', oauthTokens.access_token),
      refreshToken: TokenStorage.store('refresh_token', oauthTokens.refresh_token),
      xstsToken: {
        token: TokenStorage.store('xsts_token', xstsToken.token),
        uhs: xstsToken.uhs,
        xuid: xstsToken.xuid
      },
      expiresAt
    };
  }

  /**
   * Refresh OAuth token before expiry
   * @returns {Promise<void>}
   */
  async refreshToken() {
    try {
      console.log('[Xbox Auth] Refreshing token...');

      const refreshToken = TokenStorage.retrieve(this.state.authentication.refreshToken);

      const response = await fetch('https://login.live.com/oauth20_token.srf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token'
        })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(`Token refresh failed: ${error.error_description || error.error}`);
      }

      const tokens = await response.json();

      // Complete token chain with new OAuth token
      const userToken = await this.getUserToken(tokens.access_token);
      const xstsToken = await this.getXSTSToken(userToken);

      await this.storeTokens(tokens, xstsToken);

      this.emit('tokenRefreshed', {
        expiresAt: this.state.authentication.expiresAt
      });

      console.log('[Xbox Auth] Token refresh successful');

      // Schedule next refresh
      this.scheduleTokenRefresh();
    } catch (error) {
      console.error('[Xbox Auth] Token refresh failed:', error);
      this.emit('authError', error);

      // Clear authentication state
      this.state.authentication.authenticated = false;
      this.emit('authExpired');
    }
  }

  /**
   * Ensure token is valid, refresh if expiring soon
   * @returns {Promise<void>}
   */
  async ensureValidToken() {
    if (!this.state.authentication.authenticated) {
      throw new Error('Not authenticated');
    }

    const expiresAt = this.state.authentication.expiresAt;
    const now = Date.now();
    const timeUntilExpiry = expiresAt - now;

    // Refresh if less than 5 minutes remaining
    if (timeUntilExpiry < 300000) {
      console.log('[Xbox Auth] Token expiring soon, refreshing...');
      await this.refreshToken();
    }
  }

  /**
   * Schedule automatic token refresh
   */
  scheduleTokenRefresh() {
    // Clear existing timer
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
    }

    const expiresAt = this.state.authentication.expiresAt;
    const now = Date.now();
    const timeUntilExpiry = expiresAt - now;

    // Schedule refresh 5 minutes before expiry
    const refreshIn = Math.max(timeUntilExpiry - 300000, 60000); // At least 1 minute

    console.log(`[Xbox Auth] Next token refresh in ${Math.round(refreshIn / 1000)} seconds`);

    this.refreshTimer = setTimeout(() => {
      this.refreshToken();
    }, refreshIn);
  }

  /**
   * Get current XSTS token for API calls
   * @returns {Object} XSTS token with UHS
   */
  getXSTSToken() {
    if (!this.state.authentication.authenticated) {
      throw new Error('Not authenticated');
    }

    return {
      token: TokenStorage.retrieve(this.state.authentication.xstsToken.token),
      uhs: this.state.authentication.xstsToken.uhs,
      xuid: this.state.authentication.xstsToken.xuid
    };
  }

  /**
   * Check if currently authenticated
   * @returns {boolean}
   */
  isAuthenticated() {
    return this.state.authentication.authenticated;
  }

  /**
   * Logout and clear all tokens
   */
  logout() {
    console.log('[Xbox Auth] Logging out...');

    // Clear refresh timer
    if (this.refreshTimer) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }

    // Clear state
    this.state.authentication = {
      authenticated: false,
      oauthToken: null,
      refreshToken: null,
      xstsToken: null,
      expiresAt: null
    };

    this.emit('logout');
  }

  /**
   * Restore authentication state from persisted data
   * @param {Object} savedState - Saved authentication state
   */
  restoreState(savedState) {
    if (savedState && savedState.authentication) {
      this.state.authentication = savedState.authentication;

      // Check if token is still valid
      const now = Date.now();
      if (this.state.authentication.expiresAt > now) {
        console.log('[Xbox Auth] Restored valid authentication state');
        this.scheduleTokenRefresh();
      } else {
        console.log('[Xbox Auth] Saved token expired, requiring re-authentication');
        this.state.authentication.authenticated = false;
      }
    }
  }

  /**
   * Get current authentication state for persistence
   * @returns {Object}
   */
  getState() {
    return this.state;
  }

  /**
   * Cleanup - stop OAuth server and timers
   * @returns {Promise<void>}
   */
  async cleanup() {
    console.log('[Xbox Auth] Cleaning up...');

    // Stop refresh timer
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }

    // Stop OAuth callback server
    if (this.callbackServer) {
      await this.callbackServer.stop();
    }
  }
}

export default XboxAuthManager;
