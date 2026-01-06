# Allow2 Xbox Plugin - Architecture Design

**Date**: January 5, 2026
**Version**: 1.0.0-design
**Status**: Design Phase
**Based on**: Home Assistant Xbox Component, Steam Plugin Pattern

---

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Authentication Strategy](#authentication-strategy)
4. [Child-to-Xbox Account Linking](#child-to-xbox-account-linking)
5. [Presence Detection & Monitoring](#presence-detection--monitoring)
6. [Agent Integration](#agent-integration)
7. [Implementation Plan](#implementation-plan)
8. [Privacy & Compliance](#privacy--compliance)

---

## Overview

### Purpose

Enable Allow2 Automate to monitor Xbox gaming activity and enforce parental controls based on Xbox Live presence detection. Support linking Xbox Live accounts to Allow2 child profiles for accurate tracking and quota enforcement.

### Key Features

- ✅ OAuth2 authentication with Xbox Live
- ✅ Link multiple children to Xbox accounts (Gamertags)
- ✅ Real-time presence detection (15-second polling)
- ✅ Game activity tracking with rich metadata
- ✅ Automatic quota logging to Allow2 API
- ✅ Integration with agent-based process monitoring
- ✅ Privacy-compliant XUID handling

### Plugin Type

- **Category**: Gaming Platform Integration
- **Requires Agent**: Yes (for local process monitoring)
- **Main Process**: Yes (for Xbox Live API integration)
- **UI Components**: Yes (configuration, status display)

---

## Architecture

### High-Level Design

```
┌──────────────────────────────────────────────────────┐
│           Allow2 Automate Main Process                │
│                                                        │
│  ┌──────────────────────────────────────────────┐   │
│  │       Xbox Plugin (Main Process)              │   │
│  │                                                │   │
│  │  ┌────────────────────────────────────────┐  │   │
│  │  │  OAuth2 Authentication Manager         │  │   │
│  │  │  - Microsoft Account OAuth             │  │   │
│  │  │  - Token refresh & storage             │  │   │
│  │  └────────────────────────────────────────┘  │   │
│  │                                                │   │
│  │  ┌────────────────────────────────────────┐  │   │
│  │  │  Xbox Monitor Coordinator              │  │   │
│  │  │  - Presence API polling (15s)          │  │   │
│  │  │  - Multi-child tracking                │  │   │
│  │  │  - Game activity detection             │  │   │
│  │  └────────────────────────────────────────┘  │   │
│  │                                                │   │
│  │  ┌────────────────────────────────────────┐  │   │
│  │  │  Child Link Manager                    │  │   │
│  │  │  - Allow2 childId → Xbox XUID mapping │  │   │
│  │  │  - Account validation                  │  │   │
│  │  │  - Privacy-compliant storage           │  │   │
│  │  └────────────────────────────────────────┘  │   │
│  │                                                │   │
│  │  ┌────────────────────────────────────────┐  │   │
│  │  │  UI Components                         │  │   │
│  │  │  - Setup wizard                        │  │   │
│  │  │  - Child linking interface             │  │   │
│  │  │  - Status dashboard                    │  │   │
│  │  └────────────────────────────────────────┘  │   │
│  └──────────────────────────────────────────────┘   │
│                         │                             │
│                         │ IPC                         │
└─────────────────────────┼─────────────────────────────┘
                          │
                          ↓
┌──────────────────────────────────────────────────────┐
│              Allow2 Agents (Remote Devices)           │
│                                                        │
│  ┌──────────────────────────────────────────────┐   │
│  │  Xbox Process Monitor                         │   │
│  │  - Local process detection                    │   │
│  │  - XboxApp.exe, xboxconsolecompanion.exe     │   │
│  │  - Complements cloud presence detection      │   │
│  └──────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────┘
                          │
                          │
                          ↓
┌──────────────────────────────────────────────────────┐
│                  Xbox Live Cloud API                  │
│                                                        │
│  - Presence API (userpresence.xboxlive.com)          │
│  - Profile API (profile.xboxlive.com)                │
│  - Title API (titlehub.xboxlive.com)                 │
└──────────────────────────────────────────────────────┘
```

### Component Breakdown

**Main Process Components:**

1. **OAuth2 Authentication Manager**
   - Handles Microsoft OAuth flow
   - 3-stage token chain (OAuth → User Token → XSTS Token)
   - Automatic token refresh
   - Secure credential storage

2. **Xbox Monitor Coordinator**
   - Polls Xbox Live Presence API every 15 seconds
   - Tracks presence for all linked children
   - Detects gaming activity and current titles
   - Caches title metadata

3. **Child Link Manager**
   - Maps Allow2 childId to Xbox XUID/Gamertag
   - Validates Xbox accounts during linking
   - Manages privacy-compliant storage
   - Supports link/unlink operations

4. **UI Components**
   - React-based configuration interface
   - Child profile linking wizard
   - Real-time status display
   - Activity logs and violations

**Agent Components:**

1. **Xbox Process Monitor**
   - Monitors local Xbox app processes (Windows PC)
   - Detects: XboxApp.exe, xboxconsolecompanion.exe, gamebarftserver.exe
   - Complements cloud presence detection
   - Reports to main process via agent API

---

## Authentication Strategy

### OAuth2 Flow Implementation

**Step 1: Parent Account Setup**

```javascript
// OAuth configuration
const OAUTH_CONFIG = {
  authUrl: 'https://login.live.com/oauth20_authorize.srf',
  tokenUrl: 'https://login.live.com/oauth20_token.srf',
  scopes: ['Xboxlive.signin', 'Xboxlive.offline_access'],
  redirectUri: 'http://localhost/auth/callback'
};

// Initiate OAuth flow
function initiateXboxAuth() {
  const authUrl = `${OAUTH_CONFIG.authUrl}?` +
    `client_id=${CLIENT_ID}&` +
    `response_type=code&` +
    `redirect_uri=${encodeURIComponent(OAUTH_CONFIG.redirectUri)}&` +
    `scope=${encodeURIComponent(OAUTH_CONFIG.scopes.join(' '))}`;

  // Open OAuth window
  window.open(authUrl, 'XboxLogin', 'width=500,height=700');
}

// Handle OAuth callback
async function handleOAuthCallback(authCode) {
  // Exchange authorization code for tokens
  const response = await fetch(OAUTH_CONFIG.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code: authCode,
      grant_type: 'authorization_code',
      redirect_uri: OAUTH_CONFIG.redirectUri
    })
  });

  const { access_token, refresh_token } = await response.json();

  // Proceed to Xbox authentication
  await authenticateXboxLive(access_token, refresh_token);
}
```

**Step 2: Xbox Live Token Chain**

```javascript
class XboxAuthManager {
  async authenticateXboxLive(oauthToken, refreshToken) {
    // Stage 1: Get Xbox User Token
    const userToken = await this.getXboxUserToken(oauthToken);

    // Stage 2: Get XSTS Token
    const xstsToken = await this.getXSTSToken(userToken);

    // Store tokens securely
    await this.storeTokens({
      oauthToken,
      refreshToken,
      userToken,
      xstsToken,
      expiresAt: Date.now() + (3600 * 1000) // 1 hour
    });

    return xstsToken;
  }

  async getXboxUserToken(oauthToken) {
    const response = await fetch('https://user.auth.xboxlive.com/user/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Properties: {
          AuthMethod: 'RPS',
          SiteName: 'user.auth.xboxlive.com',
          RpsTicket: `d=${oauthToken}`
        },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT'
      })
    });

    const data = await response.json();
    return {
      token: data.Token,
      uhs: data.DisplayClaims.xui[0].uhs
    };
  }

  async getXSTSToken(userToken) {
    const response = await fetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Properties: {
          SandboxId: 'RETAIL',
          UserTokens: [userToken.token]
        },
        RelyingParty: 'http://xboxlive.com',
        TokenType: 'JWT'
      })
    });

    const data = await response.json();
    return {
      token: data.Token,
      uhs: userToken.uhs,
      xuid: data.DisplayClaims.xui[0].xid
    };
  }

  async refreshTokensIfNeeded() {
    const tokens = await this.getStoredTokens();

    if (Date.now() >= tokens.expiresAt - (5 * 60 * 1000)) {
      // Refresh 5 minutes before expiry
      const newOauthToken = await this.refreshOAuthToken(tokens.refreshToken);
      return this.authenticateXboxLive(newOauthToken, tokens.refreshToken);
    }

    return tokens.xstsToken;
  }
}
```

---

## Child-to-Xbox Account Linking

### Data Model

```javascript
// Plugin state structure
{
  // OAuth credentials (parent Microsoft account)
  authentication: {
    oauthToken: '...',
    refreshToken: '...',
    xstsToken: { token: '...', uhs: '...', xuid: '...' },
    expiresAt: 1704470400000
  },

  // Child-to-Xbox mappings
  children: {
    'allow2_child_123': {
      childId: 'allow2_child_123',
      childName: 'Alice',
      xboxLinked: true,
      xboxGamertag: 'AliceGamer',
      xboxXuid: '2533274794093122',  // Private, not exposed in UI
      linkedAt: 1704384000000,
      lastActivity: {
        timestamp: 1704470100000,
        game: 'Halo Infinite',
        deviceType: 'XboxSeriesX'
      }
    },
    'allow2_child_456': {
      childId: 'allow2_child_456',
      childName: 'Bob',
      xboxLinked: false
    }
  },

  // Presence cache (updated every 15s)
  presenceCache: {
    '2533274794093122': {
      state: 'Online',
      game: 'Halo Infinite',
      richPresence: 'In Multiplayer Lobby',
      deviceType: 'XboxSeriesX',
      timestamp: 1704470100000
    }
  },

  // Title metadata cache
  titleCache: {
    '219630713': {
      name: 'Halo Infinite',
      developer: '343 Industries',
      publisher: 'Xbox Game Studios',
      genres: ['Shooter', 'Action'],
      boxArt: 'https://...'
    }
  },

  // Settings
  settings: {
    checkInterval: 15000, // 15 seconds
    autoLogActivity: true,
    notifyOnViolation: true
  }
}
```

### Linking Flow

**UI Component:**

```javascript
// ChildLinkingWizard.jsx
import React, { useState } from 'react';

function ChildLinkingWizard({ children, onLink }) {
  const [selectedChild, setSelectedChild] = useState(null);
  const [gamertag, setGamertag] = useState('');
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState(null);

  const handleLink = async () => {
    setValidating(true);
    setError(null);

    try {
      // Validate Xbox account
      const validation = await window.ipcRenderer.invoke('xbox:validate-account', {
        gamertag
      });

      if (!validation.valid) {
        setError('Invalid gamertag or account not found');
        return;
      }

      // Link to child
      await onLink({
        childId: selectedChild,
        xboxGamertag: validation.gamertag,
        xboxXuid: validation.xuid
      });

      // Success
      setSelectedChild(null);
      setGamertag('');
    } catch (err) {
      setError(err.message);
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="child-linking-wizard">
      <h3>Link Xbox Account to Child</h3>

      <select
        value={selectedChild || ''}
        onChange={(e) => setSelectedChild(e.target.value)}
      >
        <option value="">Select Allow2 Child...</option>
        {children.map(child => (
          <option key={child.id} value={child.id}>
            {child.name}
          </option>
        ))}
      </select>

      <input
        type="text"
        placeholder="Xbox Gamertag"
        value={gamertag}
        onChange={(e) => setGamertag(e.target.value)}
      />

      <button
        onClick={handleLink}
        disabled={!selectedChild || !gamertag || validating}
      >
        {validating ? 'Validating...' : 'Link Account'}
      </button>

      {error && <div className="error">{error}</div>}
    </div>
  );
}
```

**IPC Handler:**

```javascript
// Main process: IPC handlers
ipcMain.handle('xbox:validate-account', async (event, { gamertag }) => {
  try {
    // Ensure we have valid authentication
    const xstsToken = await xboxAuth.refreshTokensIfNeeded();

    // Call Xbox Profile API
    const response = await fetch(
      `https://profile.xboxlive.com/users/gt(${encodeURIComponent(gamertag)})/profile/settings`,
      {
        headers: {
          'Authorization': `XBL3.0 x=${xstsToken.uhs};${xstsToken.token}`,
          'x-xbl-contract-version': '2'
        }
      }
    );

    if (!response.ok) {
      return { valid: false };
    }

    const data = await response.json();
    const profile = data.profileUsers[0];

    return {
      valid: true,
      xuid: profile.id,
      gamertag: profile.settings.find(s => s.id === 'Gamertag')?.value || gamertag
    };
  } catch (error) {
    console.error('[Xbox] Account validation error:', error);
    return { valid: false, error: error.message };
  }
});

ipcMain.handle('xbox:link-child', async (event, { childId, xboxGamertag, xboxXuid }) => {
  try {
    // Update plugin state
    state.children[childId] = {
      ...state.children[childId],
      xboxLinked: true,
      xboxGamertag,
      xboxXuid,
      linkedAt: Date.now()
    };

    // Persist state
    context.configurationUpdate(state);

    // Start monitoring this child
    xboxMonitor.addChild(childId, xboxXuid);

    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});
```

---

## Presence Detection & Monitoring

### Monitoring Coordinator

```javascript
class XboxMonitorCoordinator {
  constructor(context, authManager) {
    this.context = context;
    this.authManager = authManager;
    this.monitoredChildren = new Map(); // childId -> xuid
    this.checkInterval = 15000; // 15 seconds
    this.intervalId = null;
  }

  start() {
    console.log('[Xbox Monitor] Starting presence monitoring...');

    // Start polling
    this.intervalId = setInterval(() => {
      this.checkPresence();
    }, this.checkInterval);

    // Initial check
    this.checkPresence();
  }

  addChild(childId, xuid) {
    this.monitoredChildren.set(childId, xuid);
    console.log(`[Xbox Monitor] Now monitoring child ${childId} (XUID: ${xuid})`);
  }

  removeChild(childId) {
    this.monitoredChildren.delete(childId);
  }

  async checkPresence() {
    try {
      if (this.monitoredChildren.size === 0) {
        return; // Nothing to monitor
      }

      // Get fresh auth token
      const xstsToken = await this.authManager.refreshTokensIfNeeded();

      // Get all XUIDs to check
      const xuids = Array.from(this.monitoredChildren.values());

      // Batch presence query
      const presenceData = await this.fetchPresenceBatch(xuids, xstsToken);

      // Process each child's presence
      for (const [childId, xuid] of this.monitoredChildren.entries()) {
        const presence = presenceData.find(p => p.xuid === xuid);

        if (presence) {
          await this.processPresence(childId, presence);
        }
      }
    } catch (error) {
      console.error('[Xbox Monitor] Error checking presence:', error);
    }
  }

  async fetchPresenceBatch(xuids, xstsToken) {
    const response = await fetch(
      'https://userpresence.xboxlive.com/users/batch',
      {
        method: 'POST',
        headers: {
          'Authorization': `XBL3.0 x=${xstsToken.uhs};${xstsToken.token}`,
          'x-xbl-contract-version': '3',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          users: xuids,
          onlineOnly: false,
          level: 'all'
        })
      }
    );

    const data = await response.json();
    return data;
  }

  async processPresence(childId, presence) {
    const state = presence.state; // 'Online' or 'Offline'
    const isGaming = this.detectGamingActivity(presence);

    if (isGaming) {
      const gameInfo = this.extractGameInfo(presence);

      // Cache presence
      this.context.configurationUpdate({
        ...this.context.getState(),
        presenceCache: {
          ...this.context.getState().presenceCache,
          [presence.xuid]: {
            state,
            game: gameInfo.titleName,
            richPresence: gameInfo.richPresence,
            deviceType: gameInfo.deviceType,
            timestamp: Date.now()
          }
        }
      });

      // Log activity to Allow2 API
      if (this.context.getState().settings.autoLogActivity) {
        await this.logActivityToAllow2(childId, gameInfo);
      }

      // Report to agent for policy enforcement
      await this.reportToAgent(childId, gameInfo);

      // Notify renderer
      this.context.sendToRenderer('xboxActivityDetected', {
        childId,
        gameInfo
      });
    }
  }

  detectGamingActivity(presence) {
    if (presence.state !== 'Online') return false;

    for (const device of presence.devices || []) {
      for (const title of device.titles || []) {
        if (title.state === 'Active' && title.placement === 'Full') {
          return true;
        }
      }
    }

    return false;
  }

  extractGameInfo(presence) {
    for (const device of presence.devices || []) {
      for (const title of device.titles || []) {
        if (title.state === 'Active') {
          return {
            titleId: title.id,
            titleName: title.name,
            deviceType: device.type,
            richPresence: title.activity?.richPresence || '',
            timestamp: Date.now()
          };
        }
      }
    }
    return null;
  }

  async logActivityToAllow2(childId, gameInfo) {
    try {
      // Call Allow2 API to log gaming activity
      await this.context.allow2.activity({
        childId,
        activity: 'xbox',
        log: true,
        meta: {
          game: gameInfo.titleName,
          titleId: gameInfo.titleId,
          device: gameInfo.deviceType
        }
      });

      console.log(`[Xbox Monitor] Logged activity for child ${childId}: ${gameInfo.titleName}`);
    } catch (error) {
      console.error('[Xbox Monitor] Error logging to Allow2:', error);
    }
  }

  async reportToAgent(childId, gameInfo) {
    try {
      const agentService = this.context.services?.agent;
      if (!agentService) return;

      // Find agents for this child
      const agents = await agentService.listAgents();
      const childAgents = agents.filter(a =>
        this.context.getState().children[childId]?.agentIds?.includes(a.id)
      );

      for (const agent of childAgents) {
        // Update policy with current game
        await agentService.updatePolicy(agent.id, {
          processName: gameInfo.titleName,
          platform: 'xbox',
          metadata: {
            titleId: gameInfo.titleId,
            deviceType: gameInfo.deviceType
          },
          actions: {
            onDetected: 'check-quota',
            onViolation: 'notify-parent'
          }
        });
      }
    } catch (error) {
      console.error('[Xbox Monitor] Error reporting to agent:', error);
    }
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    console.log('[Xbox Monitor] Stopped');
  }
}
```

---

## Agent Integration

### Agent-Side Xbox Process Monitoring

```javascript
// AgentXboxMonitor.js
class AgentXboxMonitor {
  constructor(agentContext) {
    this.agentContext = agentContext;
    this.xboxProcesses = [
      'XboxApp.exe',               // Xbox App (Windows 10/11)
      'xboxconsolecompanion.exe',  // Xbox Console Companion
      'gamebarftserver.exe',       // Xbox Game Bar
      'GameBar.exe'                // Xbox Game Bar UI
    ];
  }

  async start() {
    // Monitor Xbox app processes
    for (const processName of this.xboxProcesses) {
      await this.agentContext.monitorProcess({
        processName,
        category: 'xbox',
        checkInterval: 5000, // 5 seconds (local is faster)
        onDetected: async (processInfo) => {
          await this.handleXboxProcessDetected(processInfo);
        }
      });
    }
  }

  async handleXboxProcessDetected(processInfo) {
    // Report to main app
    await this.agentContext.reportActivity({
      type: 'xbox_process_detected',
      processName: processInfo.name,
      pid: processInfo.pid,
      timestamp: Date.now()
    });

    // Complement with cloud presence data from main app
    // Main app will correlate local process + cloud presence
  }
}
```

### Hybrid Detection Strategy

**Scenario 1: Xbox Console Gaming**
- **Cloud Detection**: Primary (Presence API every 15s)
- **Local Detection**: Not applicable
- **Accuracy**: High (cloud is source of truth)

**Scenario 2: PC Gaming (Xbox App)**
- **Cloud Detection**: Primary (Presence API)
- **Local Detection**: Secondary (Process Monitor on agent)
- **Accuracy**: Very High (dual confirmation)
- **Benefit**: Faster local detection (5s vs 15s)

**Scenario 3: Xbox Cloud Gaming (Browser)**
- **Cloud Detection**: Primary (Presence API)
- **Local Detection**: Browser process (generic)
- **Accuracy**: Medium (cloud required for game ID)

**Combined Strategy:**
```javascript
async function determineActivitySource(childId) {
  const cloudPresence = await getCloudPresence(childId);
  const localProcesses = await getLocalProcesses(childId);

  // Cloud shows gaming + local shows Xbox app = High confidence
  if (cloudPresence.isGaming && localProcesses.hasXboxApp) {
    return {
      source: 'hybrid',
      confidence: 'high',
      game: cloudPresence.game,
      device: 'PC'
    };
  }

  // Cloud shows gaming + no local Xbox app = Console gaming
  if (cloudPresence.isGaming && !localProcesses.hasXboxApp) {
    return {
      source: 'cloud',
      confidence: 'high',
      game: cloudPresence.game,
      device: cloudPresence.deviceType
    };
  }

  // Local Xbox app but no cloud presence = App open but not gaming
  if (!cloudPresence.isGaming && localProcesses.hasXboxApp) {
    return {
      source: 'local',
      confidence: 'low',
      game: null,
      device: 'PC'
    };
  }

  return { source: 'none', confidence: 'none' };
}
```

---

## Implementation Plan

### Phase 1: Core Authentication (Week 1)

**Tasks:**
1. ✅ Create plugin structure based on Steam plugin template
2. ✅ Implement OAuth2 flow for Microsoft accounts
3. ✅ Implement Xbox Live token chain (User Token → XSTS Token)
4. ✅ Create token storage with Electron safeStorage
5. ✅ Implement automatic token refresh
6. ✅ Add basic error handling and logging

**Deliverables:**
- Authentication working end-to-end
- Tokens stored securely
- Automatic refresh before expiration

### Phase 2: Child Linking UI (Week 2)

**Tasks:**
1. ✅ Create child linking wizard component
2. ✅ Implement gamertag validation via Profile API
3. ✅ Create child-to-Xbox mapping in plugin state
4. ✅ Add link/unlink IPC handlers
5. ✅ Create status display showing linked accounts
6. ✅ Add error handling for invalid gamertags

**Deliverables:**
- UI for linking Xbox accounts to children
- Validation working
- State persistence

### Phase 3: Presence Detection (Week 3)

**Tasks:**
1. ✅ Implement XboxMonitorCoordinator
2. ✅ Add Presence API polling (15-second interval)
3. ✅ Implement batch presence queries
4. ✅ Add gaming activity detection logic
5. ✅ Create title metadata caching
6. ✅ Add rate limit handling

**Deliverables:**
- Real-time presence detection working
- Gaming activity identified correctly
- Efficient API usage

### Phase 4: Allow2 Integration (Week 4)

**Tasks:**
1. ✅ Implement activity logging to Allow2 API
2. ✅ Add quota checking before allowing gaming
3. ✅ Create violation notifications
4. ✅ Implement activity feed integration
5. ✅ Add dashboard widgets for Xbox activity

**Deliverables:**
- Xbox activity logged to Allow2
- Quota enforcement working
- User notifications

### Phase 5: Agent Integration (Week 5)

**Tasks:**
1. ✅ Create agent-side Xbox process monitor
2. ✅ Implement policy creation for Xbox games
3. ✅ Add agent-to-main-app reporting
4. ✅ Implement hybrid detection (cloud + local)
5. ✅ Add policy synchronization

**Deliverables:**
- Agent monitoring Xbox processes
- Hybrid detection working
- Accurate gaming detection

### Phase 6: Polish & Testing (Week 6)

**Tasks:**
1. ✅ Comprehensive testing (unit + integration)
2. ✅ Error handling improvements
3. ✅ UI polish and UX improvements
4. ✅ Documentation (README, API docs)
5. ✅ Privacy audit and compliance check
6. ✅ Performance optimization

**Deliverables:**
- Stable, tested plugin
- Complete documentation
- Privacy-compliant implementation

---

## Privacy & Compliance

### XUID Handling

**DO:**
- ✅ Store XUID only for API calls (service-to-service)
- ✅ Display Gamertag to users (UI-facing)
- ✅ Refresh Gamertag periodically (it can change)
- ✅ Obtain explicit consent before linking

**DON'T:**
- ❌ Expose XUID in user interface
- ❌ Log XUID in console or files
- ❌ Use XUID as permanent identifier
- ❌ Share XUID with third parties

### Implementation

```javascript
class PrivacyCompliantXboxService {
  // ✅ CORRECT: Internal API calls only
  async getPresence(xuid) {
    const response = await this.callXboxAPI(`/users/xuid(${xuid})/presence`);
    return response;
  }

  // ✅ CORRECT: Display-friendly data
  getDisplayData(childId) {
    const child = this.state.children[childId];
    return {
      childName: child.childName,
      xboxGamertag: child.xboxGamertag,  // ✅ Gamertag shown
      isOnline: this.presenceCache[child.xboxXuid]?.state === 'Online',
      currentGame: this.presenceCache[child.xboxXuid]?.game
      // ❌ XUID NOT included in display data
    };
  }

  // ✅ CORRECT: Logging without PII
  logActivity(childId, activity) {
    console.log(`[Xbox] Activity for child ${childId}:`, {
      game: activity.game,
      timestamp: activity.timestamp
      // ❌ No XUID logged
    });
  }
}
```

### Microsoft XR-013 Compliance

**Requirements:**
1. Do not use XUID as permanent user identifier
2. Use Pairwise ID or Partner XUID (PXUID) when available
3. Obtain explicit user consent for data access
4. Provide clear privacy policy
5. Allow users to unlink accounts

**Implementation Checklist:**
- [ ] Privacy policy includes Xbox data usage
- [ ] Consent dialog shown before linking
- [ ] Unlink functionality implemented
- [ ] XUID not exposed in UI or logs
- [ ] Consider Pairwise ID for permanent linking (if available)

---

## File Structure

```
/mnt/ai/automate/plugins/allow2automate-xbox/
├── package.json                    # Plugin manifest
├── README.md                       # Usage documentation
├── ARCHITECTURE.md                 # This file
├── RESEARCH_*.md                   # Research documents
│
├── src/
│   ├── index.js                    # Main plugin entry
│   ├── XboxAuthManager.js          # OAuth & token management
│   ├── XboxMonitorCoordinator.js   # Presence polling
│   ├── ChildLinkManager.js         # Child-to-Xbox linking
│   │
│   ├── components/
│   │   ├── TabContent.jsx          # Main plugin tab
│   │   ├── XboxStatus.jsx          # Status display
│   │   ├── ChildLinkingWizard.jsx  # Linking UI
│   │   └── ActivityLog.jsx         # Activity history
│   │
│   └── utils/
│       ├── xboxApi.js              # Xbox Live API wrappers
│       ├── tokenStorage.js         # Secure token storage
│       └── privacy.js              # Privacy utilities
│
├── dist/                           # Built files
└── img/                            # Plugin assets
```

---

## Summary

This architecture provides a **comprehensive, privacy-compliant Xbox integration** for Allow2 Automate that:

1. **Authenticates** using parent Microsoft account (OAuth2)
2. **Links** multiple children to Xbox Live accounts (Gamertag/XUID)
3. **Monitors** gaming activity via Presence API (15-second polling)
4. **Detects** active games with rich metadata
5. **Enforces** quotas by logging to Allow2 API
6. **Integrates** with agents for hybrid detection (cloud + local)
7. **Respects** privacy by keeping XUID private, displaying Gamertag

**Next Steps:**
1. Review this architecture with team
2. Begin Phase 1 implementation (Core Authentication)
3. Set up testing environment with Xbox test accounts
4. Create development branch in repository

---

## References

- **Home Assistant Xbox Component**: https://github.com/home-assistant/core/tree/dev/homeassistant/components/xbox
- **Microsoft XR-013 Policy**: https://learn.microsoft.com/en-us/gaming/gdk/_content/gc/policies/xr/xr013
- **Xbox Live API Docs**: https://learn.microsoft.com/en-us/gaming/xbox-live/
- **Allow2 Steam Plugin**: `/mnt/ai/automate/plugins/allow2automate-steam`
