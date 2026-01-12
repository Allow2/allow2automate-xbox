import React, { useState, useEffect } from 'react';
import {
  Paper,
  Typography,
  Button,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  CircularProgress,
  Divider,
  Box,
  Chip
} from '@material-ui/core';
import DeleteIcon from '@material-ui/icons/Delete';
import AddIcon from '@material-ui/icons/Add';
import RefreshIcon from '@material-ui/icons/Refresh';

/**
 * Xbox Plugin Main Settings Tab
 */
export default function TabContent() {
  const { ipcRenderer } = window.require('electron');

  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [children, setChildren] = useState({});
  const [status, setStatus] = useState(null);

  useEffect(() => {
    loadStatus();

    // Listen for Xbox events
    ipcRenderer.on('xboxAuthenticated', () => {
      setAuthenticated(true);
      loadStatus();
    });

    ipcRenderer.on('xboxPresenceUpdate', () => {
      loadStatus();
    });

    return () => {
      ipcRenderer.removeAllListeners('xboxAuthenticated');
      ipcRenderer.removeAllListeners('xboxPresenceUpdate');
    };
  }, []);

  const loadStatus = async () => {
    try {
      const [err, result] = await ipcRenderer.invoke('xbox:getStatus');
      if (!err && result) {
        setStatus(result);
        setAuthenticated(result.authenticated || false);
      }
    } catch (error) {
      console.error('Error loading Xbox status:', error);
    }
  };

  const handleAuthenticate = async () => {
    setLoading(true);
    try {
      const [err, result] = await ipcRenderer.invoke('xbox:authenticate');
      if (err) {
        alert(`Authentication failed: ${err.message}`);
      } else {
        setAuthenticated(true);
        await loadStatus();
      }
    } catch (error) {
      console.error('Authentication error:', error);
      alert('Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setLoading(true);
    try {
      await ipcRenderer.invoke('xbox:refreshPresence');
      await loadStatus();
    } catch (error) {
      console.error('Refresh error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleUnlinkChild = async (childId) => {
    if (!confirm('Unlink this child from Xbox?')) return;

    try {
      const [err] = await ipcRenderer.invoke('xbox:unlinkChild', { childId });
      if (err) {
        alert(`Failed to unlink: ${err.message}`);
      } else {
        await loadStatus();
      }
    } catch (error) {
      console.error('Unlink error:', error);
    }
  };

  return (
    <Paper style={{ padding: 20 }}>
      <Typography variant="h5" gutterBottom>
        Xbox Live Controls
      </Typography>

      <Divider style={{ margin: '20px 0' }} />

      {/* Authentication Section */}
      <Box mb={3}>
        <Typography variant="h6" gutterBottom>
          Account Status
        </Typography>
        {authenticated ? (
          <Box display="flex" alignItems="center" gap={2}>
            <Chip label="Connected" color="primary" />
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={handleRefresh}
              disabled={loading}
            >
              Refresh Presence
            </Button>
          </Box>
        ) : (
          <Button
            variant="contained"
            color="primary"
            onClick={handleAuthenticate}
            disabled={loading}
          >
            {loading ? <CircularProgress size={24} /> : 'Connect Xbox Account'}
          </Button>
        )}
      </Box>

      <Divider style={{ margin: '20px 0' }} />

      {/* Linked Children Section */}
      {authenticated && (
        <Box>
          <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
            <Typography variant="h6">
              Linked Children
            </Typography>
            <Button
              variant="outlined"
              startIcon={<AddIcon />}
              onClick={() => alert('Child linking wizard not yet implemented')}
            >
              Add Child
            </Button>
          </Box>

          {status?.children && Object.keys(status.children).length > 0 ? (
            <List>
              {Object.entries(status.children).map(([childId, child]) => (
                <ListItem key={childId}>
                  <ListItemText
                    primary={child.childName}
                    secondary={`Xbox Gamertag: ${child.xboxGamertag || 'Not linked'}`}
                  />
                  <ListItemSecondaryAction>
                    <IconButton
                      edge="end"
                      onClick={() => handleUnlinkChild(childId)}
                    >
                      <DeleteIcon />
                    </IconButton>
                  </ListItemSecondaryAction>
                </ListItem>
              ))}
            </List>
          ) : (
            <Typography color="textSecondary">
              No children linked yet. Click "Add Child" to get started.
            </Typography>
          )}
        </Box>
      )}

      {/* Status Info */}
      {status && (
        <Box mt={3}>
          <Typography variant="caption" color="textSecondary">
            Last updated: {status.lastSync ? new Date(status.lastSync).toLocaleString() : 'Never'}
          </Typography>
        </Box>
      )}
    </Paper>
  );
}
