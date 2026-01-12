import React, { useState, useEffect } from 'react';
import {
  Paper,
  Typography,
  Box,
  Chip,
  Avatar
} from '@material-ui/core';
import SportsEsportsIcon from '@material-ui/icons/SportsEsports';

/**
 * Xbox Real-time Status Display Component
 */
export default function XboxStatus() {
  const { ipcRenderer } = window.require('electron');

  const [status, setStatus] = useState(null);

  useEffect(() => {
    loadStatus();

    // Listen for presence updates
    const handlePresenceUpdate = () => {
      loadStatus();
    };

    ipcRenderer.on('xboxPresenceUpdate', handlePresenceUpdate);
    ipcRenderer.on('steamDetected', handlePresenceUpdate);

    // Refresh every 30 seconds
    const interval = setInterval(loadStatus, 30000);

    return () => {
      ipcRenderer.removeListener('xboxPresenceUpdate', handlePresenceUpdate);
      ipcRenderer.removeListener('steamDetected', handlePresenceUpdate);
      clearInterval(interval);
    };
  }, []);

  const loadStatus = async () => {
    try {
      const [err, result] = await ipcRenderer.invoke('xbox:getStatus');
      if (!err && result) {
        setStatus(result);
      }
    } catch (error) {
      console.error('Error loading Xbox status:', error);
    }
  };

  if (!status || !status.children) {
    return null;
  }

  const activeChildren = Object.values(status.children).filter(
    child => child.lastActivity && child.lastActivity.timestamp > Date.now() - 300000
  );

  if (activeChildren.length === 0) {
    return null;
  }

  return (
    <Paper style={{ padding: 16, marginTop: 16 }}>
      <Typography variant="h6" gutterBottom>
        <SportsEsportsIcon style={{ verticalAlign: 'middle', marginRight: 8 }} />
        Xbox Activity
      </Typography>

      {activeChildren.map(child => (
        <Box key={child.childId} display="flex" alignItems="center" gap={2} mb={2}>
          <Avatar>{child.childName?.[0] || '?'}</Avatar>
          <Box flex={1}>
            <Typography variant="body1">{child.childName}</Typography>
            <Typography variant="body2" color="textSecondary">
              {child.lastActivity?.titleName || 'Unknown game'}
            </Typography>
            {child.lastActivity?.richPresence && (
              <Typography variant="caption" color="textSecondary">
                {child.lastActivity.richPresence}
              </Typography>
            )}
          </Box>
          <Chip
            label={child.lastActivity?.deviceType || 'Xbox'}
            size="small"
            color="primary"
            variant="outlined"
          />
        </Box>
      ))}
    </Paper>
  );
}
