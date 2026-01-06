# Xbox Authentication Research

**Date**: January 5, 2026
**Source**: Home Assistant Xbox Component Analysis
**Based on**: https://github.com/home-assistant/core/tree/dev/homeassistant/components/xbox

---

## Authentication Flow

The Home Assistant Xbox component uses a **multi-stage OAuth2 authentication flow** that chains three types of tokens to authenticate with Xbox Live services:

### Stage 1: Microsoft OAuth2 Token

1. **Authorization URL**: `https://login.live.com/oauth20_authorize.srf`
2. **Token URL**: `https://login.live.com/oauth20_token.srf`
3. **OAuth Scopes Required**:
   - `Xboxlive.signin` - Basic Xbox Live sign-in
   - `Xboxlive.offline_access` - Refresh token capability
4. **OAuth Flow**:
   - User registers an Azure AD application (Personal Microsoft accounts only)
   - Redirect URI: `http://localhost/auth/callback`
   - Obtains Client ID and Client Secret
   - User authorizes via OAuth2 and receives authorization code
   - Authorization code is exchanged for OAuth access token + refresh token

### Stage 2: Xbox User Token (XAU)

1. **Endpoint**: `https://user.auth.xboxlive.com/user/authenticate`
2. **Purpose**: Convert Microsoft OAuth token to Xbox-specific user token
3. **Authentication**: Uses OAuth access token from Stage 1
4. **Returns**: JWT token for Xbox authentication with user hash (uhs)

### Stage 3: XSTS Token (Xbox Security Token Service)

1. **Endpoint**: `https://xsts.auth.xboxlive.com/xsts/authorize`
2. **Purpose**: Final authentication token for Xbox Live API access
3. **Authentication**: Uses User Token from Stage 2
4. **Parameters**: Includes `"SandboxId": "RETAIL"` for production environment
5. **Returns**: XSTS token used for all subsequent Xbox Live API calls

---

## Credentials Required

### For Azure AD Application

1. **Client ID** - Unique identifier for the registered application
2. **Client Secret** - Secret key for the application (optional but recommended)
3. **Redirect URI** - Must be `http://localhost/auth/callback`
4. **Account Type** - Must support "Personal Microsoft accounts only"

### For Users

1. **Microsoft Account** - Must be 18+ years old (non-child account)
2. **Xbox Live Account** - Associated with Microsoft Account
3. **Authorization** - User must authorize Home Assistant to access Xbox Live data

### Token Storage

Tokens are stored in Home Assistant's configuration entry data and managed automatically. Platform-specific token locations (when using CLI):
- **Windows**: `C:\Users\<username>\AppData\Local\OpenXbox\xbox`
- **macOS**: `/Users/<username>/Library/Application Support/xbox/tokens.json`
- **Linux**: `/home/<username>/.local/share/xbox`

---

## Xbox Live API Integration

### Library: python-xbox (v0.1.2)

Modern fork of `xbox-webapi` with:
- Full typing support
- Updated endpoints and headers
- Fixed API data exposure issues
- Python 3.11+ compatibility

### API Providers Available

1. **Profile Provider**
   - Base URL: `https://profile.xboxlive.com`
   - Get user profiles by XUID or gamertag
   - Retrieve gamerscore, avatar, reputation

2. **Presence Provider**
   - Base URL: `https://userpresence.xboxlive.com`
   - Real-time online/offline status
   - Current game/app information
   - Device type (console, PC, mobile)

3. **People Provider**
   - Base URLs:
     - `https://social.xboxlive.com` (social relationships)
     - `https://peoplehub.xboxlive.com` (people hub)
   - Friends list management
   - Followers/following counts

4. **Smartglass Provider**
   - Xbox Live Smartglass API
   - Console discovery and status
   - Power management (wake, turn off, reboot)
   - Media controls (play, pause, volume)

5. **Additional Providers**: CQS, Lists, Achievements, User Search, Game Clips, Messaging, User Stats, Screenshots, Title Hub, Account, Catalog

### Key API Endpoints

**Console Management:**
```
GET /smartglass/consoles - List all consoles
GET /smartglass/consoles/{console_id}/status - Console status
POST /smartglass/consoles/{console_id}/commands - Send commands
```

**User Profile:**
```
GET /users/xuid({xuid})/profile/settings - Get profile settings
GET /users/gt({gamertag})/profile/settings - Get profile by gamertag
```

**Presence:**
```
GET /users/xuid({xuid})/presence - Get user presence
POST /users/batch - Batch presence lookup for multiple XUIDs
```

---

## User/Gamertag Identification

### Primary Identifier: XUID (Xbox User ID)

- **Format**: 16-digit numeric string (e.g., "2535405290845431")
- **Purpose**: Unique, immutable identifier for Xbox Live accounts
- **Usage**: Primary key for all API operations
- **Privacy**: Considered PII (Personally Identifiable Information)

### Secondary Identifier: Gamertag

- **Format**: String (user-chosen display name)
- **Purpose**: Human-readable username
- **Mutability**: Can be changed by user
- **Usage**: Display purposes and initial lookups

### Identification Flow

1. User authenticates via OAuth2
2. Client retrieves XUID from authentication response
3. Profile API fetches Gamertag using XUID
4. Config entry created with XUID as unique ID, Gamertag as title

---

## Allow2 Integration Considerations

### Authentication Strategy for Allow2

**Recommended Approach:**
- Use parent's Microsoft account for OAuth2 authentication
- Microsoft child accounts (< 18) cannot be used for API access
- Parent account can monitor child activity through Xbox Family Settings
- Store XUID internally for API calls, display Gamertag to users

**Privacy Compliance:**
- XUID is PII - use only for service-to-service calls
- Never expose XUID in user interface or logs
- Prefer Pairwise ID for permanent user identification (if available)
- Gamertag changes - not suitable for permanent linking

### Token Refresh Strategy

```javascript
// Automatic token refresh pattern
class AuthenticationManager {
  async refreshTokens() {
    // Refresh OAuth token
    const oauthToken = await refreshOAuth();

    // Get new User Token
    const userToken = await getXboxUserToken(oauthToken);

    // Get new XSTS Token
    const xstsToken = await getXSTSToken(userToken);

    return xstsToken;
  }
}
```

---

## Implementation Recommendations

### For Allow2 Xbox Plugin

1. **Use Electron OAuth Flow** - Similar to Steam plugin OAuth integration
2. **Store Tokens Securely** - Use Electron's safeStorage for credentials
3. **Automatic Refresh** - Implement token refresh before expiration
4. **Error Handling**:
   - Raise auth errors for 400-series HTTP responses
   - Retry logic for 500-series server errors
   - User-friendly error messages for re-authentication

4. **Parent Account Monitoring**:
   - Authenticate with parent account
   - Use Xbox Family Settings API (if available) to discover children
   - Monitor child activity through parent's authenticated session

---

## API Call Examples

### Authenticate and Get XUID

```javascript
// Stage 1: Get OAuth token
const oauthResponse = await fetch('https://login.live.com/oauth20_token.srf', {
  method: 'POST',
  body: new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    code: AUTHORIZATION_CODE,
    grant_type: 'authorization_code',
    redirect_uri: 'http://localhost/auth/callback'
  })
});

const { access_token } = await oauthResponse.json();

// Stage 2: Get Xbox User Token
const userTokenResponse = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: `d=${access_token}`
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT'
  })
});

const { Token: userToken, DisplayClaims: { xui: [{ uhs }] } } = await userTokenResponse.json();

// Stage 3: Get XSTS Token
const xstsResponse = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    Properties: {
      SandboxId: 'RETAIL',
      UserTokens: [userToken]
    },
    RelyingParty: 'http://xboxlive.com',
    TokenType: 'JWT'
  })
});

const { Token: xstsToken, DisplayClaims: { xui: [{ xid: xuid }] } } = await xstsResponse.json();

// Use for all API calls
const authHeader = `XBL3.0 x=${uhs};${xstsToken}`;
```

### Get User Presence

```javascript
const presence = await fetch(`https://userpresence.xboxlive.com/users/xuid(${xuid})/presence`, {
  headers: {
    'Authorization': authHeader,
    'x-xbl-contract-version': '3'
  }
});

const data = await presence.json();
// Returns: state, devices, lastSeenDateTime, currentTitle, etc.
```

---

## References

- **Home Assistant Xbox Component**: https://github.com/home-assistant/core/tree/dev/homeassistant/components/xbox
- **python-xbox Library**: https://pypi.org/project/xbox-webapi/
- **Microsoft XR-013 Policy**: https://learn.microsoft.com/en-us/gaming/gdk/_content/gc/policies/xr/xr013
- **Xbox Live API Documentation**: https://learn.microsoft.com/en-us/gaming/xbox-live/
