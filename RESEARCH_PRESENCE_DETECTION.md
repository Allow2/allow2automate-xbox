# Xbox Presence Detection Research

**Date**: January 5, 2026
**Source**: Home Assistant Xbox Component Analysis
**Update Interval**: 15 seconds (presence), 10 minutes (consoles)

---

## Overview

Home Assistant's Xbox component uses a **dual-layer architecture** combining:
1. **Xbox Live Cloud API** - User presence, game activity tracking
2. **SmartGlass Protocol** - Local network console discovery and control

---

## Console Discovery

### Method 1: Cloud-Based Console List (Primary)

- **Source**: Xbox Live Web API
- **Update Interval**: 10 minutes
- **Process**:
  1. OAuth2-authenticated API call to Xbox Live
  2. Retrieves list of consoles registered to user's account
  3. Returns device IDs, names, and network information
  4. Cached and refreshed every 10 minutes

**API Endpoint:**
```
GET /smartglass/consoles
Authorization: XBL3.0 x={uhs};{xstsToken}
```

**Response:**
```json
{
  "result": [
    {
      "id": "FD00112233445566",
      "name": "Living Room Xbox",
      "consoleType": "XboxSeriesX",
      "powerState": "On",
      "digitalAssistantRemoteControlEnabled": true
    }
  ]
}
```

### Method 2: Local Network SmartGlass Discovery

- **Protocol**: UDP broadcasts on port 5050
- **Use Case**: Remote control functionality, local network consoles
- **Process**:
  1. Client broadcasts discovery packet on local network
  2. Xbox consoles respond with Discovery Response + certificate
  3. Certificate exchange for encrypted communication
  4. Used for media controls, power management

**Discovery Code Pattern:**
```python
discovered = await Console.discover(timeout=1)
console = discovered[0]
await console.connect()
await console.power_on()
```

---

## User Session Detection

### Presence API

- **Base URL**: `https://userpresence.xboxlive.com`
- **API Version**: Contract Version 3
- **Authentication**: OAuth2 with Xbox Live XSTS token

### Polling Strategy

**Update Coordinator:**
- **Name**: `XboxUpdateCoordinator`
- **Interval**: 15 seconds (reduced from 10s to avoid rate limits)
- **Rate Limits**:
  - Burst: 10 requests per 15 seconds
  - Sustained: 30 requests per 5 minutes

### Presence Detection Methods

**1. Batch Presence Query**
```
POST /users/batch
Content-Type: application/json

{
  "users": ["2533274794093122", "2535405290845431", ...],
  "onlineOnly": false,
  "level": "all"
}
```

**Response:**
```json
[
  {
    "xuid": "2533274794093122",
    "state": "Online",
    "lastSeen": {
      "deviceType": "XboxSeriesX",
      "titleId": "219630713",
      "titleName": "Halo Infinite",
      "timestamp": "2026-01-05T10:30:00Z"
    },
    "devices": [
      {
        "type": "XboxSeriesX",
        "titles": [
          {
            "id": "219630713",
            "name": "Halo Infinite",
            "state": "Active",
            "placement": "Full",
            "activity": {
              "richPresence": "In Multiplayer Lobby"
            }
          }
        ]
      }
    ]
  }
]
```

**2. Individual Presence Query**
```
GET /users/xuid({xuid})/presence?level=all
```

---

## Game Activity Tracking

### Title Information Retrieval

**Data Sources:**
1. **Presence API** - Basic title info (ID, name, state)
2. **Title Details API** - Extended metadata (developer, genre, box art)

### Tracked Information

**Basic Title Data** (from Presence):
- `id`: Title ID (unique game identifier)
- `name`: Game title
- `state`: Activity state (Active, Background, Inactive)
- `richPresence`: In-game status text ("Round 3", "In Lobby", etc.)
- `lastModified`: Last activity timestamp

**Extended Game Details** (fetched on-demand):
- Developer/Publisher
- Release date
- Genre(s)
- Box art image URL
- Product family (`Games` vs `Apps`)

### Activity Detection Flow

```
Presence Update (15s)
    ↓
Check devices[] array
    ↓
Parse titles[] for each device
    ↓
If title present → Fetch extended details (if not cached)
    ↓
Expose via sensors:
  - "Now Playing" sensor: Current game title
  - Binary sensor "In Game": True/False
  - Media Player: Game as media content
```

### Game State Management

**Coordinator Logic:**
```javascript
async function updateData() {
  // Query presence for all tracked users
  const presenceBatch = await getPresenceBatch(xuids);

  for (const presence of presenceBatch) {
    for (const device of presence.devices) {
      for (const title of device.titles) {
        // Check cache
        if (!titleCache.has(title.id)) {
          // Fetch extended details
          const details = await getTitleDetails(title.id);
          titleCache.set(title.id, details);
        }
      }
    }
  }

  // Update all entity states
  return {
    presence: presenceBatch,
    titles: Object.fromEntries(titleCache)
  };
}
```

---

## Communication Protocol

### HTTP Polling (No WebSocket)

- **Why Polling?** Xbox Live Presence API is REST-only, no WebSocket endpoint
- **Optimization**: Batch requests to minimize API calls
- **Update Intervals**:
  - Presence: Every 15 seconds
  - Consoles: Every 10 minutes
  - Title Details: On-demand with caching

### Network Architecture

```
┌─────────────────────┐
│  Allow2 Automate    │
│  Xbox Plugin        │
└──────────┬──────────┘
           │
           ├─── [Every 15s] ───→ Presence API
           │                      ├─ Online/Offline
           │                      ├─ Current Game
           │                      └─ Device Info
           │
           ├─── [Every 10m] ───→ Console API
           │                      └─ Registered Consoles
           │
           └─── [On Demand] ───→ SmartGlass (UDP:5050)
                                  └─ Remote Control
```

---

## Detectable Information

### ✅ What Can Be Detected

- **User Online/Offline Status** (15-second polling)
- **Current Game/App Being Played** (title, details, box art)
- **In-Game Status** (playing vs idle)
- **Last Seen Timestamp** (when user was last active)
- **Device Type** (Xbox One, Series X/S, PC, etc.)
- **Rich Presence** (in-game status: "In Lobby", "Round 3")
- **Console Power State** (on, off, standby, updating)
- **Active Console Activity** (which app/game running)
- **Friends List Presence** (track multiple users)
- **Storage Information** (console storage usage)

### ❌ Limitations

- **Not Real-Time** - Minimum 15-second delay
- **Cloud Dependent** - Requires internet connection
- **Rate Limited** - 30 requests per 5 minutes sustained
- **OAuth Required** - Must authenticate with Microsoft account
- **No Local-Only Mode** - SmartGlass insufficient for full presence
- **No Achievement Tracking** - Not implemented in HA component
- **Limited Party Details** - Binary in-party status only

---

## Implementation for Allow2

### Recommended Architecture

```javascript
class XboxMonitor {
  constructor(agentService, xuid, gamertag) {
    this.agentService = agentService;
    this.xuid = xuid;
    this.gamertag = gamertag;
    this.checkInterval = 15000; // 15 seconds
    this.presenceCache = null;
  }

  async start() {
    // Authenticate and get XSTS token
    await this.authenticate();

    // Start polling presence
    this.intervalId = setInterval(() => {
      this.checkPresence();
    }, this.checkInterval);
  }

  async checkPresence() {
    try {
      const response = await fetch(
        `https://userpresence.xboxlive.com/users/xuid(${this.xuid})/presence?level=all`,
        {
          headers: {
            'Authorization': this.authHeader,
            'x-xbl-contract-version': '3'
          }
        }
      );

      const presence = await response.json();

      // Check if user is gaming
      const isGaming = this.detectGamingActivity(presence);

      if (isGaming) {
        // Extract game details
        const gameInfo = this.extractGameInfo(presence);

        // Report to agent for quota enforcement
        await this.reportToAgent(gameInfo);
      }

      this.presenceCache = presence;
    } catch (error) {
      console.error('[Xbox Monitor] Presence check error:', error);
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

  async reportToAgent(gameInfo) {
    // Create policy for current game
    await this.agentService.createPolicy({
      processName: gameInfo.titleName,
      platform: 'xbox',
      metadata: {
        titleId: gameInfo.titleId,
        deviceType: gameInfo.deviceType,
        richPresence: gameInfo.richPresence
      },
      actions: {
        onDetected: 'check-quota',
        onViolation: 'notify-parent'
      }
    });
  }
}
```

### Integration with Allow2 Agent

**Option 1: Cloud-Only Monitoring**
- Plugin runs in Allow2 Automate main process
- Polls Xbox Live API every 15 seconds
- Reports gaming activity to agent via IPC
- Agent enforces quotas based on Xbox activity

**Option 2: Hybrid Monitoring**
- Plugin monitors Xbox Cloud API (main process)
- Agent monitors local processes (Steam.exe, etc.) on device
- Combines cloud presence with local process detection
- Better coverage: cloud detects remote play, local detects PC gaming

**Option 3: Agent-Side Monitoring**
- Agent runs Xbox presence checks directly
- Requires OAuth tokens to be sent to agent securely
- Agent reports activity back to main app
- Lower latency for quota enforcement

---

## Rate Limit Considerations

### Xbox Live API Limits

- **Burst**: 10 requests per 15 seconds
- **Sustained**: 30 requests per 5 minutes
- **Recommended**: 15-second polling interval (20 requests per 5 min)

### Optimization Strategies

1. **Batch Requests**: Query multiple XUIDs in single call (max 1,100)
2. **Intelligent Caching**: Cache title details, refresh only when changed
3. **Adaptive Polling**: Faster when user active, slower when offline
4. **Event-Based**: Combine polling with activity logs from agent

---

## Example Entity States

### Binary Sensor: Xbox Online

```javascript
{
  "entity_id": "binary_sensor.alice_xbox_online",
  "state": "on",
  "attributes": {
    "gamertag": "AliceGamer",
    "device_type": "XboxSeriesX",
    "last_seen": "2026-01-05T10:30:00Z",
    "in_game": true
  }
}
```

### Sensor: Now Playing

```javascript
{
  "entity_id": "sensor.alice_xbox_now_playing",
  "state": "Halo Infinite",
  "attributes": {
    "title_id": "219630713",
    "device_type": "XboxSeriesX",
    "rich_presence": "In Multiplayer Lobby",
    "developer": "343 Industries",
    "publisher": "Xbox Game Studios",
    "genre": ["Shooter", "Action"],
    "started_at": "2026-01-05T10:15:00Z"
  }
}
```

---

## Performance Optimization

### Recommended Patterns

1. **Minimize API Calls**: Batch presence queries, cache title details
2. **Efficient Data Structures**: Use Maps/dictionaries for O(1) lookups
3. **Async/Await**: All I/O operations non-blocking
4. **Error Handling**: Graceful failure without breaking integration
5. **Token Management**: Auto-refresh before expiration

### Caching Strategy

```javascript
class TitleCache {
  constructor() {
    this.cache = new Map();
    this.maxAge = 24 * 60 * 60 * 1000; // 24 hours
  }

  async getTitle(titleId) {
    const cached = this.cache.get(titleId);

    if (cached && Date.now() - cached.timestamp < this.maxAge) {
      return cached.data;
    }

    // Fetch from API
    const title = await fetchTitleDetails(titleId);

    this.cache.set(titleId, {
      data: title,
      timestamp: Date.now()
    });

    return title;
  }
}
```

---

## References

- **Xbox Live Presence API**: https://learn.microsoft.com/en-us/gaming/xbox-live/api-ref/xbox-live-rest/uri/presence/
- **Home Assistant Xbox Coordinator**: https://github.com/home-assistant/core/blob/dev/homeassistant/components/xbox/coordinator.py
- **SmartGlass Protocol**: https://github.com/OpenXbox/xbox-smartglass-core-python
