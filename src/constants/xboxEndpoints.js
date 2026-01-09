/**
 * Xbox Live API Endpoints and Configuration
 * All URLs, scopes, and API configuration for Xbox Live integration
 */

export const XBOX_ENDPOINTS = {
  // OAuth endpoints
  OAUTH_AUTHORIZE: 'https://login.live.com/oauth20_authorize.srf',
  OAUTH_TOKEN: 'https://login.live.com/oauth20_token.srf',

  // Xbox authentication
  USER_AUTH: 'https://user.auth.xboxlive.com/user/authenticate',
  XSTS_AUTHORIZE: 'https://xsts.auth.xboxlive.com/xsts/authorize',

  // Xbox Live APIs
  PRESENCE_BATCH: 'https://userpresence.xboxlive.com/users/batch',
  PROFILE_BY_GAMERTAG: 'https://profile.xboxlive.com/users/gt({gamertag})/profile/settings',
  PROFILE_BY_XUID: 'https://profile.xboxlive.com/users/xuid({xuid})/profile/settings',
  TITLE_HUB: 'https://titlehub.xboxlive.com/titles/{titleId}',
};

export const OAUTH_SCOPES = [
  'Xboxlive.signin',
  'Xboxlive.offline_access'
];

export const RATE_LIMITS = {
  BURST: { requests: 10, window: 15000 },      // 10 requests per 15 seconds
  SUSTAINED: { requests: 30, window: 300000 }  // 30 requests per 5 minutes
};

export const CONTRACT_VERSIONS = {
  AUTH: '1',
  PRESENCE: '3',
  PROFILE: '2'
};

export const POLLING_INTERVALS = {
  PRESENCE_CHECK: 15000,    // 15 seconds
  TOKEN_REFRESH: 300000,    // 5 minutes
  AGENT_PROCESS: 5000       // 5 seconds for agent monitoring
};

export const CACHE_TTL = {
  PRESENCE: 15000,     // 15 seconds
  TITLE_METADATA: 86400000,  // 24 hours
  PROFILE: 3600000     // 1 hour
};

export const DEVICE_TYPES = {
  XBOX_ONE: 'XboxOne',
  XBOX_SERIES_X: 'XboxSeriesX',
  XBOX_SERIES_S: 'XboxSeriesS',
  WINDOWS_PC: 'WindowsPC',
  WEB: 'Web'
};

export const PRESENCE_STATES = {
  ONLINE: 'Online',
  OFFLINE: 'Offline',
  AWAY: 'Away'
};

export const AUTH_CONFIG = {
  RELYING_PARTY_USER: 'http://auth.xboxlive.com',
  RELYING_PARTY_XSTS: 'http://xboxlive.com',
  TOKEN_TYPE: 'JWT',
  AUTH_METHOD: 'RPS',
  SITE_NAME: 'user.auth.xboxlive.com',
  SANDBOX_ID: 'RETAIL'
};
