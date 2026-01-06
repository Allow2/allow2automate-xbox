# Xbox Account Linking Patterns - Research Report

**Date**: January 5, 2026
**Purpose**: Design Xbox-to-Allow2 child profile linking mechanism
**Based on**: Home Assistant integrations (Xbox, Microsoft Family Safety, Steam)

---

## Executive Summary

This document provides concrete recommendations for linking Xbox Live accounts to Allow2 parental control child profiles. Research shows that **child subentries** are the ideal pattern for multi-child account management with optional gaming platform links.

---

## Key Findings

### Xbox Live Family Limitations

**Critical Discovery:**
1. **No Direct Family API**: Xbox Live API does not expose family members or family relationships
2. **No Child Account Access**: Child accounts (< 18 years) cannot be used for API authentication
3. **Separate Systems**: Xbox Live and Microsoft Family Safety are separate services
4. **Parent Account Required**: Must use parent's Microsoft account (18+) for monitoring

### Microsoft Family Safety Pattern

The Microsoft Family Safety Home Assistant integration demonstrates the **correct pattern** for family account handling:

**Multi-Child Architecture:**
- OAuth discovers all family members automatically
- Users select which children to track via multi-select dropdown
- Creates entities per child with child-specific identifiers
- Supports dynamic account selection in configuration

**Entity Structure Per Child:**
```
- sensor.alice_used_screen_time
- sensor.alice_app_screen_time
- sensor.alice_pending_requests
- switch.alice_xbox_access
- switch.alice_pc_access
```

---

## User Identification Strategy

### Xbox XUID System

**XUID (Xbox User ID):**
- 16-digit unique identifier (e.g., "2533274794093122")
- **Permanent** - never changes
- **PII (Personally Identifiable Information)** - privacy sensitive
- Primary identifier for Xbox Live APIs

**Gamertag:**
- User-chosen display name
- **Can change** - not suitable for permanent linking
- Used for display only

**Microsoft's Official Guidance (XR-013 Policy):**

✅ **RECOMMENDED:**
- Use Pairwise ID for persistent user identification
- Use Partner XUID (PXUID) instead of Gamertag for account linking
- Temporarily store XUID only for service-to-service calls

❌ **PROHIBITED:**
- Using XUID as permanent identifier (it's PII)
- Using Gamertag for account linking (it changes)
- Storing user data without explicit consent

### Best Practice Pattern

```javascript
// Linking flow:
1. Authenticate user via OAuth → receive XUID
2. Use XUID to retrieve Pairwise ID from Xbox API
3. Store Pairwise ID for permanent linking
4. Display Gamertag to user (refresh periodically)
```

---

## Recommended Architecture for Allow2

### Two-Tier Approach

```
Main Config Entry (Allow2 Account)
├── OAuth authentication with Allow2
├── Stores userId and pairId
└── Manages API coordinator

Child Subentries (One per Allow2 child)
├── Child 1 Profile
│   ├── Allow2 child_id (primary key)
│   ├── Display name
│   ├── Optional: Xbox XUID/Gamertag
│   ├── Optional: PlayStation PSN ID
│   └── Optional: Steam ID
├── Child 2 Profile
│   └── ...
```

### Why Child Subentries?

**Advantages:**
- Clean separation between Allow2 account and child profiles
- Optional platform linking (not required for basic functionality)
- Easy add/remove of children
- Per-child configuration
- Platform accounts can be linked/unlinked independently

**Alternative Considered:**
- Single config entry with multi-select children ❌
- Problem: Doesn't scale well with optional platform linking
- Better for simple cases, not flexible enough for Allow2's needs

---

## Implementation Plan

### Phase 1: Main Allow2 Entry

```javascript
// config_flow.js
class Allow2ConfigFlow {
  async setupUser(userInput) {
    if (userInput) {
      // Pair device with Allow2 API
      const result = await allow2Client.pairDevice(
        userInput.pairCode
      );

      return this.createEntry({
        title: `Allow2 Account (${result.userId})`,
        data: {
          userId: result.userId,
          pairId: result.pairId,
          pairToken: result.pairToken
        }
      });
    }

    return this.showForm({
      step: 'user',
      schema: {
        pairCode: { type: 'string', required: true }
      }
    });
  }
}
```

### Phase 2: Child Profile Subentries

```javascript
// child_subentry_flow.js
class Allow2ChildSubentryFlow {
  async setupChild(userInput) {
    if (userInput) {
      // Validate Xbox account if provided
      let xboxXuid = null;
      if (userInput.xboxGamertag) {
        xboxXuid = await this.validateXboxAccount(
          userInput.xboxGamertag
        );
      }

      return this.createEntry({
        title: userInput.displayName,
        data: {
          // Core Allow2 data
          childId: userInput.childId,
          displayName: userInput.displayName,

          // Xbox linking (optional)
          xboxGamertag: userInput.xboxGamertag || null,
          xboxXuid: xboxXuid,

          // Future platform support
          playstationId: userInput.playstationId || null,
          steamId: userInput.steamId || null
        }
      });
    }

    // Get children from Allow2 API
    const allow2Api = this.parentEntry.runtimeData;
    const children = await allow2Api.getChildren();

    // Create dropdown of Allow2 children
    const childOptions = children.map(child => ({
      value: child.id,
      label: child.name
    }));

    return this.showForm({
      step: 'child',
      schema: {
        childId: {
          type: 'select',
          required: true,
          options: childOptions
        },
        displayName: {
          type: 'string',
          required: true
        },
        xboxGamertag: {
          type: 'string',
          required: false,
          description: 'Optional: Link Xbox Live account'
        },
        playstationId: {
          type: 'string',
          required: false
        },
        steamId: {
          type: 'string',
          required: false
        }
      }
    });
  }

  async validateXboxAccount(gamertag) {
    try {
      // Use Xbox Live API to get XUID
      const profile = await xboxApi.getProfileByGamertag(gamertag);
      return profile.xuid;
    } catch (error) {
      throw new Error(`Invalid Xbox gamertag: ${gamertag}`);
    }
  }
}
```

### Phase 3: Entity Generation Per Child

```javascript
// Setup entities for child profile
async function setupChildEntities(entry, childData) {
  const entities = [];

  // Core Allow2 entities (always created)
  entities.push(
    new Allow2QuotaSensor(childData.childId, 'time'),
    new Allow2QuotaSensor(childData.childId, 'internet'),
    new Allow2ActivitySensor(childData.childId),
    new Allow2StatusBinarySensor(childData.childId)
  );

  // Xbox entities (only if linked)
  if (childData.xboxXuid) {
    entities.push(
      new XboxPresenceSensor(childData.childId, childData.xboxXuid),
      new XboxActivitySensor(childData.childId, childData.xboxXuid),
      new XboxOnlineBinarySensor(childData.childId, childData.xboxXuid)
    );
  }

  // PlayStation entities (future)
  if (childData.playstationId) {
    entities.push(
      new PlayStationPresenceSensor(childData.childId, childData.playstationId)
    );
  }

  return entities;
}
```

### Phase 4: Unique ID Pattern

```javascript
class Allow2Entity {
  constructor(childId, entityType, platform = null) {
    // Format: allow2_{childId}_{entityType}_{platform}
    const uniqueId = platform
      ? `allow2_${childId}_${entityType}_${platform}`
      : `allow2_${childId}_${entityType}`;

    this.uniqueId = uniqueId;

    // Group all child entities under one device
    this.deviceInfo = {
      identifiers: [['allow2', childId]],
      name: this.getChildName(childId),
      manufacturer: 'Allow2',
      model: 'Child Profile',
      entryType: 'service'
    };
  }
}

// Example unique IDs:
// - "allow2_child123_quota_time"
// - "allow2_child123_activity_xbox"
// - "allow2_child123_presence_steam"
```

---

## Cross-Platform Activity Correlation

### Coordinator Pattern

```javascript
class Allow2Coordinator {
  async updateData() {
    const data = {};

    // Iterate through all child subentries
    for (const subentry of this.getChildSubentries()) {
      const childId = subentry.data.childId;

      // Get Allow2 quota data
      const allow2Data = await this.allow2Api.check(childId);

      // Get Xbox presence if linked
      let xboxActivity = null;
      if (subentry.data.xboxXuid) {
        xboxActivity = await this.getXboxPresence(
          subentry.data.xboxXuid
        );

        // Auto-log Xbox gaming to Allow2
        if (xboxActivity?.state === 'Online') {
          await this.logActivity(childId, 'xbox', xboxActivity.game);
        }
      }

      data[childId] = {
        allow2: allow2Data,
        xbox: xboxActivity,
        linkedPlatforms: {
          xbox: Boolean(subentry.data.xboxXuid),
          playstation: Boolean(subentry.data.playstationId),
          steam: Boolean(subentry.data.steamId)
        }
      };
    }

    return data;
  }

  async logActivity(childId, activityType, details) {
    // Log gaming activity to Allow2 API
    await this.allow2Api.activity({
      childId,
      activity: activityType,
      log: true,
      meta: { game: details }
    });
  }
}
```

---

## Privacy and Compliance

### Xbox Account Privacy

**DO:**
- ✅ Store Gamertag for display purposes
- ✅ Store XUID temporarily for API calls
- ✅ Use Pairwise ID for permanent linking (if available)
- ✅ Refresh Gamertag periodically (it can change)
- ✅ Obtain explicit consent before linking accounts

**DON'T:**
- ❌ Expose XUID in user interface or logs
- ❌ Use XUID as permanent identifier
- ❌ Use Gamertag for permanent linking
- ❌ Store user data without consent

### Child Account Handling

```javascript
async function linkXboxAccount(gamertag) {
  // Validate Xbox account
  const profile = await xboxApi.getProfileByGamertag(gamertag);

  // Check if account is a child account
  if (profile.isChild) {
    throw new Error(
      'Child accounts cannot be used for API access. ' +
      'Please use the parent Xbox Live account to monitor this child.'
    );
  }

  // Store XUID for API calls (not exposed to UI)
  return {
    xuid: profile.xuid,
    gamertag: profile.gamertag
  };
}
```

---

## User Experience Flow

### Setup Wizard

```
┌─────────────────────────────────┐
│ 1. Add Allow2 Integration       │
│    Enter Pairing Code           │
│    ✓ Allow2 Account Linked      │
└─────────────────────────────────┘
              ↓
┌─────────────────────────────────┐
│ 2. Add Child Profile            │
│    Select Allow2 Child: Alice   │
│    Display Name: Alice          │
└─────────────────────────────────┘
              ↓
┌─────────────────────────────────┐
│ 3. Link Gaming Accounts         │
│    (Optional)                   │
│    Xbox Gamertag: AliceGamer    │
│    Validates → Stores XUID      │
│    PlayStation: (skip)          │
│    Steam: (skip)                │
│    ✓ Profile Created            │
└─────────────────────────────────┘
              ↓
┌─────────────────────────────────┐
│ 4. View Dashboard               │
│                                 │
│ Alice's Entities:               │
│  • Time Quota (Allow2)          │
│  • Activity Status (Allow2)     │
│  • Xbox Presence (if linked)    │
│  • Now Playing (if linked)      │
│                                 │
│ Bob's Entities:                 │
│  • Time Quota (Allow2)          │
│  • ...                          │
└─────────────────────────────────┘
```

---

## Comparison: Steam vs Xbox Linking

### Steam Pattern

**Simple:**
- Store Steam ID (public, stable, no privacy concerns)
- Direct ID-to-child mapping
- No authentication required for presence (public API)

**Example:**
```javascript
{
  childId: 'child123',
  steamId: '76561198012345678'
}
```

### Xbox Pattern

**Complex:**
- Must authenticate with OAuth
- XUID is PII (privacy-sensitive)
- Gamertag can change
- Parent account required for children

**Example:**
```javascript
{
  childId: 'child123',
  xboxGamertag: 'AliceGamer',      // Display only
  xboxXuid: '2533274794093122',    // API calls only (private)
  xboxPairwiseId: 'abc123...'      // Permanent linking (if available)
}
```

---

## Entity Examples

### Allow2 Quota Sensor

```javascript
{
  "entity_id": "sensor.alice_time_quota",
  "state": "120", // minutes remaining
  "attributes": {
    "child_id": "allow2_child_123",
    "display_name": "Alice",
    "quota_type": "time",
    "allowed": true,
    "unit_of_measurement": "minutes"
  }
}
```

### Xbox Activity Sensor (if linked)

```javascript
{
  "entity_id": "sensor.alice_xbox_activity",
  "state": "Halo Infinite",
  "attributes": {
    "child_id": "allow2_child_123",
    "gamertag": "AliceGamer",
    "online": true,
    "device_type": "XboxSeriesX",
    "rich_presence": "In Multiplayer Lobby",
    "started_at": "2026-01-05T10:15:00Z",
    "allow2_allowed": true,
    "time_remaining": 120
  }
}
```

---

## Recommendations Summary

### Architecture

1. **Use Child Subentries** - One subentry per Allow2 child
2. **Optional Platform Linking** - Xbox, PlayStation, Steam links are optional
3. **Privacy-First Design** - Never expose XUID, use Gamertag for display
4. **Parent Account OAuth** - Use parent Microsoft account for Xbox monitoring

### Linking Strategy

1. **Primary Key**: Allow2 `childId`
2. **Xbox Link**: Gamertag (display) + XUID (internal API calls)
3. **Unique IDs**: `allow2_{childId}_{entityType}_{platform}`
4. **Device Grouping**: All child entities under single device

### User Experience

1. Simple pairing flow for Allow2 account
2. Easy per-child profile creation
3. Optional platform connections (not required)
4. Clear indication of linked platforms in UI
5. Graceful handling of auth failures

### Privacy Compliance

1. Obtain explicit consent before linking
2. Never expose PII (XUID) in UI/logs
3. Use Pairwise ID for permanent storage (if available)
4. Follow Microsoft XR-013 policy guidelines

---

## References

- **Microsoft XR-013 Policy**: https://learn.microsoft.com/en-us/gaming/gdk/_content/gc/policies/xr/xr013
- **Microsoft Family Safety Integration**: https://github.com/pantherale0/ha-familysafety
- **Home Assistant Config Subentries**: https://developers.home-assistant.io/blog/2025/02/16/config-subentries/
- **Xbox Integration**: https://github.com/home-assistant/core/tree/dev/homeassistant/components/xbox
