# Allow2 Xbox Plugin - Research & Design

**Status**: Design Phase
**Date**: January 5, 2026
**Version**: 1.0.0-design

---

## Overview

This directory contains comprehensive research and architectural design for integrating Xbox Live parental control monitoring into Allow2 Automate.

### Purpose

Enable Allow2 Automate to:
- Monitor Xbox gaming activity via Xbox Live Cloud API
- Link Xbox Live accounts to Allow2 child profiles
- Track game playing time with 15-second accuracy
- Enforce quotas based on Xbox gaming activity
- Provide real-time notifications and activity logging

---

## Documentation

### Research Documents

1. **[RESEARCH_AUTHENTICATION.md](./RESEARCH_AUTHENTICATION.md)**
   - Xbox Live OAuth2 authentication flow
   - 3-stage token chain (Microsoft OAuth → User Token → XSTS Token)
   - API integration patterns
   - Credential requirements
   - Token refresh strategies

2. **[RESEARCH_PRESENCE_DETECTION.md](./RESEARCH_PRESENCE_DETECTION.md)**
   - Console discovery methods (cloud + SmartGlass)
   - User session detection via Presence API
   - Game activity tracking and title metadata
   - 15-second polling strategy
   - Rate limit considerations

3. **[RESEARCH_ACCOUNT_LINKING.md](./RESEARCH_ACCOUNT_LINKING.md)**
   - Multi-child account management patterns
   - Xbox XUID vs Gamertag identification
   - Child subentry architecture
   - Privacy-compliant linking
   - Microsoft XR-013 policy compliance

### Design Document

4. **[ARCHITECTURE.md](./ARCHITECTURE.md)** ⭐ **Main Design Doc**
   - Complete plugin architecture
   - Component breakdown and data flow
   - Implementation plan (6-week timeline)
   - Code examples and patterns
   - Privacy & compliance checklist

---

## Key Findings

### Authentication

- **OAuth Flow**: 3-stage authentication chain required
  1. Microsoft OAuth2 → Access Token
  2. Xbox User Token (XAU) → JWT token
  3. XSTS Token → Final API authorization
- **Requirement**: Parent Microsoft account (18+) needed
- **Child Accounts**: Cannot be used for API access
- **Token Refresh**: Automatic refresh before 1-hour expiration

### Presence Detection

- **Polling Interval**: 15 seconds (optimized for rate limits)
- **Rate Limits**:
  - Burst: 10 requests per 15 seconds
  - Sustained: 30 requests per 5 minutes
- **Batch Queries**: Up to 1,100 XUIDs per request
- **Game Detection**: Rich metadata including title, developer, genre, box art

### Account Linking

- **XUID**: 16-digit Xbox User ID (PII-sensitive, private)
- **Gamertag**: Display name (can change, public-facing)
- **Best Practice**: Use XUID internally, display Gamertag to users
- **Architecture**: Child subentries (one per Allow2 child) with optional Xbox linking

---

## Architecture Summary

```
┌──────────────────────────────────┐
│   Allow2 Automate Main Process   │
│                                   │
│  ┌─────────────────────────────┐ │
│  │   Xbox Plugin                │ │
│  │                              │ │
│  │  • OAuth2 Auth Manager       │ │
│  │  • Presence Monitor (15s)    │ │
│  │  • Child Link Manager        │ │
│  │  • UI Components             │ │
│  └─────────────────────────────┘ │
│                │                  │
└────────────────┼──────────────────┘
                 │ IPC
┌────────────────┼──────────────────┐
│                ↓                  │
│        Allow2 Agents              │
│  • Xbox Process Monitor (local)  │
│  • Policy Enforcement             │
└──────────────────────────────────┘
                 │
                 ↓
┌──────────────────────────────────┐
│      Xbox Live Cloud API          │
│  • Presence API                   │
│  • Profile API                    │
│  • Title API                      │
└──────────────────────────────────┘
```

---

## Implementation Timeline

### Phase 1: Core Authentication (Week 1)
- OAuth2 flow implementation
- Token chain (OAuth → User Token → XSTS)
- Secure token storage
- Automatic token refresh

### Phase 2: Child Linking UI (Week 2)
- Child linking wizard
- Gamertag validation
- State management
- Link/unlink operations

### Phase 3: Presence Detection (Week 3)
- Presence API polling (15s interval)
- Batch presence queries
- Game activity detection
- Title metadata caching

### Phase 4: Allow2 Integration (Week 4)
- Activity logging to Allow2 API
- Quota enforcement
- Violation notifications
- Dashboard widgets

### Phase 5: Agent Integration (Week 5)
- Agent-side process monitoring
- Policy creation for Xbox games
- Hybrid detection (cloud + local)
- Policy synchronization

### Phase 6: Polish & Testing (Week 6)
- Comprehensive testing
- Error handling improvements
- Documentation
- Privacy compliance audit

---

## Privacy & Compliance

### Microsoft XR-013 Policy

**Requirements:**
- ✅ Do not use XUID as permanent identifier
- ✅ Use Pairwise ID when available
- ✅ Obtain explicit user consent
- ✅ Provide clear privacy policy
- ✅ Allow account unlinking

**Implementation:**
- XUID stored securely, never exposed in UI
- Gamertag displayed to users (refreshed periodically)
- Consent dialog shown before linking
- Unlink functionality provided
- Privacy policy includes Xbox data usage

### XUID Handling

**DO:**
- ✅ Store XUID only for API calls
- ✅ Display Gamertag to users
- ✅ Refresh Gamertag periodically
- ✅ Obtain explicit consent

**DON'T:**
- ❌ Expose XUID in UI or logs
- ❌ Use XUID as permanent ID
- ❌ Share XUID with third parties

---

## Technical Specifications

### Dependencies

```json
{
  "name": "@allow2/allow2automate-xbox",
  "dependencies": {
    "@babel/runtime": "^7.13.9",
    "node-fetch": "^3.3.0"
  },
  "peerDependencies": {
    "@material-ui/core": "^4.0.0",
    "@material-ui/icons": "^4.0.0",
    "react": "^16.0.0 || ^17.0.0",
    "react-dom": "^16.0.0 || ^17.0.0"
  }
}
```

### API Endpoints

**Authentication:**
- `https://login.live.com/oauth20_authorize.srf` - OAuth authorization
- `https://login.live.com/oauth20_token.srf` - Token exchange
- `https://user.auth.xboxlive.com/user/authenticate` - Xbox User Token
- `https://xsts.auth.xboxlive.com/xsts/authorize` - XSTS Token

**Xbox Live APIs:**
- `https://userpresence.xboxlive.com` - Presence detection
- `https://profile.xboxlive.com` - User profiles
- `https://titlehub.xboxlive.com` - Game metadata

### Rate Limits

- **Presence API**: 30 requests per 5 minutes (sustained)
- **Burst Allowance**: 10 requests per 15 seconds
- **Recommended Polling**: 15 seconds (20 requests per 5 min)

---

## Data Flow

### 1. Authentication
```
User → OAuth2 Consent → Microsoft Token →
Xbox User Token → XSTS Token → API Access
```

### 2. Child Linking
```
Select Allow2 Child → Enter Gamertag →
Validate via Profile API → Store XUID (private) →
Create Monitoring
```

### 3. Presence Monitoring
```
[Every 15s]
Batch Presence Query → Parse Active Games →
Log to Allow2 API → Update UI →
Report to Agent (if local)
```

### 4. Quota Enforcement
```
Gaming Detected → Check Allow2 Quota →
If Exceeded: Notify Parent + Agent →
Agent: Kill Process (if local)
```

---

## Entity Examples

### Allow2 Entities (Always Created)

```javascript
{
  "entity_id": "sensor.alice_time_quota",
  "state": "120", // minutes remaining
  "attributes": {
    "child_id": "allow2_child_123",
    "quota_type": "time"
  }
}
```

### Xbox Entities (If Linked)

```javascript
{
  "entity_id": "sensor.alice_xbox_activity",
  "state": "Halo Infinite",
  "attributes": {
    "gamertag": "AliceGamer",
    "online": true,
    "device_type": "XboxSeriesX",
    "rich_presence": "In Multiplayer Lobby",
    "time_remaining": 120
  }
}
```

---

## Testing Requirements

### Test Accounts Needed

1. **Parent Microsoft Account** (18+)
   - Used for OAuth authentication
   - Has Xbox Live subscription
   - Registered Azure AD application

2. **Child Xbox Accounts** (optional)
   - For testing child account restrictions
   - Verify child accounts cannot be used for API

3. **Test Consoles/Devices**
   - Xbox Series X/S or Xbox One
   - Windows PC with Xbox App
   - For presence detection testing

### Test Scenarios

1. **Authentication Flow**
   - [ ] OAuth consent works
   - [ ] Token chain completes successfully
   - [ ] Tokens refresh automatically
   - [ ] Auth errors handled gracefully

2. **Child Linking**
   - [ ] Valid gamertag accepted
   - [ ] Invalid gamertag rejected
   - [ ] XUID retrieved correctly
   - [ ] Link/unlink operations work

3. **Presence Detection**
   - [ ] Online/offline status accurate
   - [ ] Game detection within 15 seconds
   - [ ] Rich presence displayed
   - [ ] Multiple children tracked simultaneously

4. **Quota Enforcement**
   - [ ] Gaming activity logged to Allow2
   - [ ] Quota exceeded triggers notification
   - [ ] Agent enforces policy (if local)

5. **Privacy Compliance**
   - [ ] XUID never exposed in UI
   - [ ] Gamertag displayed correctly
   - [ ] Consent dialog shown before linking
   - [ ] Unlink removes all data

---

## References

### Official Documentation

- **Xbox Live API**: https://learn.microsoft.com/en-us/gaming/xbox-live/
- **Microsoft Identity Platform**: https://learn.microsoft.com/en-us/azure/active-directory/develop/
- **Microsoft XR-013 Policy**: https://learn.microsoft.com/en-us/gaming/gdk/_content/gc/policies/xr/xr013

### Research Sources

- **Home Assistant Xbox Component**: https://github.com/home-assistant/core/tree/dev/homeassistant/components/xbox
- **python-xbox Library**: https://pypi.org/project/xbox-webapi/
- **Microsoft Family Safety Integration**: https://github.com/pantherale0/ha-familysafety

### Allow2 Internal

- **Steam Plugin**: `/mnt/ai/automate/plugins/allow2automate-steam`
- **Wemo Plugin**: `/mnt/ai/automate/plugins/allow2automate-wemo`
- **Plugin Template**: `/mnt/ai/automate/plugins/allow2automate-plugin`

---

## Next Steps

1. **Review** this research and architecture with team
2. **Approve** design and implementation plan
3. **Create** Azure AD application for OAuth
4. **Setup** test environment with Xbox accounts
5. **Begin** Phase 1 implementation (Core Authentication)
6. **Track** progress against 6-week timeline

---

## Contributing

This is a design document. Implementation contributions should:
- Follow the architecture outlined in `ARCHITECTURE.md`
- Respect privacy guidelines (XUID handling)
- Include comprehensive tests
- Update documentation as needed

---

## License

MIT License - Copyright © 2026 Allow2

---

**Last Updated**: January 5, 2026
**Status**: Ready for Implementation Review
