// Copyright [2025] [Allow2 Pty Ltd]
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//    http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
//

'use strict';

// Import UI components
import TabContent from './components/TabContent';
import XboxStatus from './components/XboxStatus';

// Import Xbox services
import XboxAuthManager from './services/XboxAuthManager';
import XboxMonitorCoordinator from './services/XboxMonitorCoordinator';
import ChildLinkManager from './services/ChildLinkManager';
import XboxAPI from './services/XboxAPI';

/**
 * Xbox Plugin Factory
 * Integrates Xbox Live parental control monitoring via Allow2 system
 * @param {Object} context - Allow2Automate plugin context
 */
function plugin(context) {
    let state = null;
    let xboxAuth = null;
    let xboxMonitor = null;
    let childLinkManager = null;
    let xboxAPI = null;
    let agentService = null;

    const xbox = {};

    /**
     * onLoad - Initialize plugin when Allow2Automate starts
     * @param {Object} loadState - Persisted state from previous session
     */
    xbox.onLoad = async function(loadState) {
        console.log('[Xbox Plugin] Loading...', loadState);

        // Restore persisted state with Xbox-specific structure
        state = loadState || {
            // Authentication
            authentication: {
                authenticated: false,
                oauthToken: null,           // Encrypted Microsoft OAuth token
                refreshToken: null,          // Encrypted refresh token
                xstsToken: null,            // Xbox XSTS token { token, uhs, xuid }
                expiresAt: null
            },

            // Child Mappings (childId -> Xbox profile)
            children: {},                    // { childId: { childName, gamertag, xuid, linkedAt, lastActivity } }

            // Presence Cache (15s TTL)
            presenceCache: {},              // { xuid: { state, titleId, titleName, richPresence, deviceType, timestamp } }

            // Title Metadata Cache (24h TTL)
            titleCache: {},                 // { titleId: { name, developer, publisher, genres, boxArt, cachedAt } }

            // Violations Log
            violations: [],                 // Recent quota violations

            // Settings
            settings: {
                checkInterval: 15000,       // 15 seconds (Xbox Live API polling)
                autoLogActivity: true,      // Automatically log gaming activity to Allow2
                notifyOnViolation: true,    // Notify parent when quota exceeded
                enableHybridDetection: true, // Use both cloud + agent detection
                killOnViolation: false      // Don't kill Xbox processes (console gaming can't be blocked)
            },

            // Agent Policies (for PC gaming detection)
            agentPolicies: {},              // { agentId: { processNames, enabled, childId } }

            lastSync: null
        };

        // Get agent service from context (optional, for PC gaming detection)
        agentService = context.services?.agent;
        if (!agentService) {
            console.warn('[Xbox Plugin] Agent service not available - PC gaming detection disabled');
        }

        // Initialize Xbox services
        try {
            xboxAPI = new XboxAPI(context);
            xboxAuth = new XboxAuthManager(context, state, xboxAPI);
            childLinkManager = new ChildLinkManager(context, state, xboxAPI);
            xboxMonitor = new XboxMonitorCoordinator(context, state, xboxAPI, agentService);

            // Restore authentication if tokens exist
            if (state.authentication.authenticated && state.authentication.xstsToken) {
                console.log('[Xbox Plugin] Restoring authentication from saved state');
                xboxAPI.setTokens(state.authentication.xstsToken);

                // Verify tokens are still valid
                try {
                    await xboxAuth.ensureValidToken();
                } catch (error) {
                    console.error('[Xbox Plugin] Saved tokens invalid, re-authentication required:', error);
                    state.authentication.authenticated = false;
                }
            }

            // Setup event listeners
            setupEventListeners();

            // Setup IPC handlers
            setupIPCHandlers(context);

            // Start monitoring if plugin is enabled and authenticated
            if (state.authentication.authenticated && Object.keys(state.children).length > 0) {
                await xboxMonitor.start();
                console.log('[Xbox Plugin] Monitoring started for linked children');
            }

            console.log('[Xbox Plugin] Loaded successfully');
            context.statusUpdate({
                status: 'ready',
                message: state.authentication.authenticated
                    ? 'Xbox monitoring active'
                    : 'Xbox authentication required',
                timestamp: Date.now()
            });

        } catch (error) {
            console.error('[Xbox Plugin] Error during initialization:', error);
            context.statusUpdate({
                status: 'error',
                message: `Initialization failed: ${error.message}`,
                timestamp: Date.now()
            });
        }
    };

    /**
     * Setup event listeners for Xbox and Allow2 events
     */
    function setupEventListeners() {
        // Listen for Allow2 state changes (quota updates)
        if (context.allow2) {
            context.allow2.on('stateChange', async (childId, newState) => {
                console.log(`[Xbox Plugin] Allow2 state change for child ${childId}`, newState);

                // Check if this child has Xbox linked
                if (state.children[childId] && state.children[childId].xboxLinked) {
                    const xboxAllowed = !newState.paused && newState.quota > 0;

                    // Update monitoring based on quota
                    if (!xboxAllowed && xboxMonitor.isChildActive(childId)) {
                        // Quota exceeded while playing
                        handleQuotaViolation(childId, state.children[childId]);
                    }

                    // Notify renderer of quota change
                    if (context.sendToRenderer) {
                        context.sendToRenderer('xboxQuotaUpdate', {
                            childId,
                            allowed: xboxAllowed,
                            quota: newState.quota,
                            paused: newState.paused
                        });
                    }
                }
            });
        }

        // Listen for game activity events from monitor
        if (xboxMonitor) {
            xboxMonitor.on('gameStarted', async (data) => {
                console.log(`[Xbox Plugin] Game started: ${data.childId} playing ${data.titleName}`);

                // Update state
                if (state.children[data.childId]) {
                    state.children[data.childId].lastActivity = {
                        timestamp: Date.now(),
                        titleId: data.titleId,
                        titleName: data.titleName,
                        deviceType: data.deviceType,
                        richPresence: data.richPresence
                    };
                    context.configurationUpdate(state);
                }

                // Log to Allow2 if auto-logging enabled
                if (state.settings.autoLogActivity && context.logActivity) {
                    context.logActivity({
                        type: 'xbox_game_started',
                        childId: data.childId,
                        message: `Started playing ${data.titleName} on Xbox`,
                        metadata: {
                            titleId: data.titleId,
                            deviceType: data.deviceType
                        },
                        timestamp: Date.now(),
                        severity: 'info'
                    });
                }

                // Notify renderer
                if (context.sendToRenderer) {
                    context.sendToRenderer('xboxGameStarted', data);
                }
            });

            xboxMonitor.on('gameEnded', async (data) => {
                console.log(`[Xbox Plugin] Game ended: ${data.childId} stopped playing ${data.titleName}`);

                // Log to Allow2
                if (state.settings.autoLogActivity && context.logActivity) {
                    context.logActivity({
                        type: 'xbox_game_ended',
                        childId: data.childId,
                        message: `Stopped playing ${data.titleName} (${data.duration}s)`,
                        metadata: {
                            titleId: data.titleId,
                            duration: data.duration
                        },
                        timestamp: Date.now(),
                        severity: 'info'
                    });
                }

                // Notify renderer
                if (context.sendToRenderer) {
                    context.sendToRenderer('xboxGameEnded', data);
                }
            });

            xboxMonitor.on('presenceUpdate', (data) => {
                // Update presence cache
                state.presenceCache[data.xuid] = {
                    state: data.state,
                    titleId: data.titleId,
                    titleName: data.titleName,
                    richPresence: data.richPresence,
                    deviceType: data.deviceType,
                    timestamp: Date.now()
                };

                // Notify renderer of presence change
                if (context.sendToRenderer) {
                    context.sendToRenderer('xboxPresenceUpdate', data);
                }
            });
        }

        // Listen for new agents (for PC gaming detection)
        if (agentService && state.settings.enableHybridDetection) {
            agentService.on('agentDiscovered', async (agent) => {
                console.log(`[Xbox Plugin] New agent discovered: ${agent.hostname}`);

                // Configure Xbox process monitoring on Windows/PC agents
                if (agent.platform === 'win32') {
                    await configureAgentPolicy(agent);
                }
            });

            agentService.on('processDetected', (data) => {
                const processName = data.processName?.toLowerCase() || '';
                if (processName.includes('xbox') || processName.includes('xboxgame')) {
                    console.log(`[Xbox Plugin] Xbox process detected on ${data.hostname}: ${data.processName}`);

                    // Notify renderer
                    if (context.sendToRenderer) {
                        context.sendToRenderer('xboxProcessDetected', {
                            agentId: data.agentId,
                            processName: data.processName,
                            timestamp: data.timestamp || Date.now()
                        });
                    }
                }
            });
        }
    }

    /**
     * Configure Xbox process monitoring policy on an agent (PC gaming)
     */
    async function configureAgentPolicy(agent) {
        if (!agentService) return;

        // Xbox app process names on Windows
        const xboxProcesses = [
            'XboxApp.exe',
            'XboxGameBar.exe',
            'XboxPcApp.exe',
            'gamingservices.exe',
            'xboxconsolecompanion.exe'
        ];

        try {
            await agentService.createPolicy(agent.id, {
                processName: 'XboxApp.exe',
                processAlternatives: xboxProcesses,
                allowed: false,  // Default block, updated by quota check
                checkInterval: 5000,  // 5 seconds (faster than cloud)
                actions: {
                    onDetected: 'check-quota',
                    onViolation: 'notify-only'  // Can't kill console gaming
                },
                metadata: {
                    plugin: '@allow2/allow2automate-xbox',
                    category: 'gaming',
                    platform: 'pc'
                }
            });

            // Update state
            state.agentPolicies[agent.id] = {
                processNames: xboxProcesses,
                enabled: true,
                createdAt: Date.now()
            };

            console.log(`[Xbox Plugin] PC gaming policy configured for agent ${agent.hostname}`);
            context.configurationUpdate(state);
        } catch (error) {
            console.error(`[Xbox Plugin] Error configuring agent policy for ${agent.hostname}:`, error);
        }
    }

    /**
     * Handle quota violation
     */
    function handleQuotaViolation(childId, childData) {
        const violation = {
            childId,
            gamertag: childData.xboxGamertag,
            timestamp: Date.now(),
            titleId: childData.lastActivity?.titleId,
            titleName: childData.lastActivity?.titleName
        };

        state.violations.unshift(violation);

        // Keep only last 100 violations
        if (state.violations.length > 100) {
            state.violations = state.violations.slice(0, 100);
        }

        // Notify parent
        if (state.settings.notifyOnViolation && context.sendToRenderer) {
            context.sendToRenderer('xboxQuotaViolation', violation);
        }

        // Log activity
        if (context.logActivity) {
            context.logActivity({
                type: 'xbox_quota_exceeded',
                childId,
                message: `Gaming quota exceeded while playing ${violation.titleName}`,
                timestamp: violation.timestamp,
                severity: 'warning'
            });
        }

        context.configurationUpdate(state);
    }

    /**
     * Setup IPC handlers for renderer communication
     */
    function setupIPCHandlers(context) {
        // Authentication
        context.ipcMain.handle('xbox:authenticate', async (event) => {
            try {
                const result = await xboxAuth.authenticate();
                state.authentication = result;
                context.configurationUpdate(state);

                return [null, {
                    success: true,
                    authenticated: result.authenticated,
                    gamertag: result.gamertag
                }];
            } catch (error) {
                console.error('[Xbox Plugin] Authentication failed:', error);
                return [error];
            }
        });

        // Link Child to Xbox Gamertag
        context.ipcMain.handle('xbox:linkChild', async (event, { childId, childName, gamertag }) => {
            try {
                const result = await childLinkManager.linkChild(childId, childName, gamertag);

                // Update state
                state.children[childId] = result;
                context.configurationUpdate(state);

                // Add child to monitoring
                if (xboxMonitor && state.authentication.authenticated) {
                    await xboxMonitor.addChild(childId, result.xboxXuid);
                }

                return [null, {
                    success: true,
                    child: {
                        childId: result.childId,
                        childName: result.childName,
                        gamertag: result.xboxGamertag
                        // Note: XUID not exposed for privacy
                    }
                }];
            } catch (error) {
                console.error('[Xbox Plugin] Failed to link child:', error);
                return [error];
            }
        });

        // Unlink Child
        context.ipcMain.handle('xbox:unlinkChild', async (event, { childId }) => {
            try {
                if (state.children[childId]) {
                    // Remove from monitoring
                    if (xboxMonitor) {
                        await xboxMonitor.removeChild(childId);
                    }

                    // Remove from state
                    delete state.children[childId];
                    context.configurationUpdate(state);
                }

                return [null, { success: true }];
            } catch (error) {
                console.error('[Xbox Plugin] Failed to unlink child:', error);
                return [error];
            }
        });

        // Refresh Presence (force immediate poll)
        context.ipcMain.handle('xbox:refreshPresence', async (event) => {
            try {
                if (!state.authentication.authenticated) {
                    return [new Error('Not authenticated')];
                }

                await xboxMonitor.checkPresence();

                return [null, {
                    success: true,
                    presenceCache: state.presenceCache
                }];
            } catch (error) {
                console.error('[Xbox Plugin] Failed to refresh presence:', error);
                return [error];
            }
        });

        // Get Status
        context.ipcMain.handle('xbox:getStatus', async (event) => {
            try {
                const linkedChildren = Object.keys(state.children).length;
                const activeChildren = Object.values(state.children).filter(c => {
                    const presence = state.presenceCache[c.xboxXuid];
                    return presence && presence.state === 'Online' && presence.titleId;
                }).length;

                return [null, {
                    authenticated: state.authentication.authenticated,
                    linkedChildren,
                    activeChildren,
                    monitoring: xboxMonitor?.isRunning() || false,
                    recentViolations: state.violations.slice(0, 10),
                    settings: state.settings,
                    lastSync: state.lastSync
                }];
            } catch (error) {
                return [error];
            }
        });

        // Get Violations
        context.ipcMain.handle('xbox:getViolations', async (event, { limit = 50 }) => {
            try {
                return [null, { violations: state.violations.slice(0, limit) }];
            } catch (error) {
                return [error];
            }
        });

        // Clear Violations
        context.ipcMain.handle('xbox:clearViolations', async (event) => {
            try {
                state.violations = [];
                context.configurationUpdate(state);
                return [null, { success: true }];
            } catch (error) {
                return [error];
            }
        });

        // Get Settings
        context.ipcMain.handle('xbox:getSettings', async (event) => {
            try {
                return [null, { settings: state.settings }];
            } catch (error) {
                return [error];
            }
        });

        // Update Settings
        context.ipcMain.handle('xbox:updateSettings', async (event, { settings }) => {
            try {
                state.settings = { ...state.settings, ...settings };
                context.configurationUpdate(state);

                // Restart monitoring with new interval if changed
                if (settings.checkInterval && xboxMonitor?.isRunning()) {
                    await xboxMonitor.stop();
                    await xboxMonitor.start();
                }

                return [null, { success: true }];
            } catch (error) {
                console.error('[Xbox Plugin] Failed to update settings:', error);
                return [error];
            }
        });

        // Get Children
        context.ipcMain.handle('xbox:getChildren', async (event) => {
            try {
                // Return children without exposing XUID
                const children = Object.entries(state.children).map(([childId, child]) => ({
                    childId: child.childId,
                    childName: child.childName,
                    gamertag: child.xboxGamertag,
                    linkedAt: child.linkedAt,
                    lastActivity: child.lastActivity,
                    presence: state.presenceCache[child.xboxXuid]
                }));

                return [null, { children }];
            } catch (error) {
                return [error];
            }
        });

        // Get Agents (for PC gaming detection)
        context.ipcMain.handle('xbox:getAgents', async (event) => {
            try {
                if (!agentService) {
                    return [null, { agents: [] }];
                }

                const agents = await agentService.listAgents();
                return [null, { agents: agents.map(a => ({
                    id: a.id,
                    hostname: a.hostname,
                    platform: a.platform,
                    online: a.online,
                    hasPolicy: !!state.agentPolicies[a.id]
                }))}];
            } catch (error) {
                return [error];
            }
        });
    }

    /**
     * newState - Handle configuration updates from UI
     * @param {Object} newState - Updated state from UI
     */
    xbox.newState = function(newState) {
        console.log('[Xbox Plugin] State updated:', newState);
        state = newState;
    };

    /**
     * onSetEnabled - Start/stop monitoring when plugin enabled/disabled
     * @param {boolean} enabled - Plugin enabled state
     */
    xbox.onSetEnabled = async function(enabled) {
        console.log(`[Xbox Plugin] ${enabled ? 'enabled' : 'disabled'}`);

        if (enabled) {
            // Plugin enabled - start monitoring if authenticated
            if (state.authentication.authenticated && Object.keys(state.children).length > 0) {
                await xboxMonitor.start();

                context.statusUpdate({
                    status: 'active',
                    message: 'Xbox monitoring active',
                    timestamp: Date.now()
                });
            } else {
                context.statusUpdate({
                    status: 'inactive',
                    message: 'Authentication or child linking required',
                    timestamp: Date.now()
                });
            }
        } else {
            // Plugin disabled - stop monitoring
            if (xboxMonitor) {
                await xboxMonitor.stop();
            }

            context.statusUpdate({
                status: 'inactive',
                message: 'Xbox monitoring paused',
                timestamp: Date.now()
            });
        }

        context.configurationUpdate(state);
    };

    /**
     * onUnload - Cleanup when plugin is removed
     * @param {Function} callback - Completion callback
     */
    xbox.onUnload = function(callback) {
        console.log('[Xbox Plugin] Unloading...');

        // Stop monitoring
        if (xboxMonitor) {
            xboxMonitor.stop()
                .then(() => {
                    console.log('[Xbox Plugin] Monitoring stopped');
                })
                .catch(err => {
                    console.error('[Xbox Plugin] Error stopping monitor:', err);
                });
        }

        // Remove agent policies
        if (agentService) {
            agentService.listAgents()
                .then(agents => {
                    const promises = agents.map(agent => {
                        if (state.agentPolicies[agent.id]) {
                            return agentService.deletePolicy(agent.id, 'XboxApp.exe')
                                .catch(err => {
                                    console.error('[Xbox Plugin] Error deleting policy:', err);
                                });
                        }
                    });
                    return Promise.all(promises);
                })
                .then(() => {
                    console.log('[Xbox Plugin] Unloaded successfully');
                    callback(null);
                })
                .catch(err => {
                    console.error('[Xbox Plugin] Error during unload:', err);
                    callback(err);
                });
        } else {
            callback(null);
        }
    };

    return xbox;
}

module.exports = {
    plugin,
    TabContent,
    XboxStatus,
    requiresMainProcess: true  // Xbox needs main process for IPC handlers and OAuth
};
