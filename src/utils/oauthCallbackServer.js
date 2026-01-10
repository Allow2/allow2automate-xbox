/**
 * OAuth Callback Server with Dynamic Port Allocation
 * Automatically finds an available port and optionally advertises via mDNS
 */

import http from 'http';
import { URL } from 'url';

export class OAuthCallbackServer {
  constructor(options = {}) {
    this.server = null;
    this.port = null;
    this.callbacks = new Map();
    this.basePort = options.basePort || 8080;
    this.maxPortAttempts = options.maxPortAttempts || 100;
  }

  /**
   * Start the OAuth callback server on an available port
   * @returns {Promise<number>} The port number the server is listening on
   */
  async start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this.handleRequest(req, res));

      // Try to find an available port starting from basePort
      this.tryPort(this.basePort, 0, resolve, reject);
    });
  }

  /**
   * Try to bind to a port, with automatic retry
   */
  tryPort(port, attempt, resolve, reject) {
    if (attempt >= this.maxPortAttempts) {
      return reject(new Error(`Could not find available port after ${this.maxPortAttempts} attempts`));
    }

    this.server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`[OAuth Server] Port ${port} in use, trying ${port + 1}...`);
        this.tryPort(port + 1, attempt + 1, resolve, reject);
      } else {
        reject(err);
      }
    });

    this.server.listen(port, '127.0.0.1', () => {
      this.port = port;
      console.log(`[OAuth Server] Listening on http://localhost:${this.port}`);
      resolve(this.port);
    });
  }

  /**
   * Handle incoming HTTP requests
   */
  handleRequest(req, res) {
    const url = new URL(req.url, `http://localhost:${this.port}`);

    if (url.pathname === '/oauth/callback') {
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      const state = url.searchParams.get('state');

      if (error) {
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
          <head><title>Authentication Failed</title></head>
          <body style="font-family: sans-serif; padding: 50px; text-align: center;">
            <h1>❌ Authentication Failed</h1>
            <p>Error: ${error}</p>
            <p>You can close this window.</p>
          </body>
          </html>
        `);

        // Trigger error callback
        const callback = this.callbacks.get(state || 'default');
        if (callback) {
          callback.reject(new Error(`OAuth error: ${error}`));
          this.callbacks.delete(state || 'default');
        }
      } else if (code) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
          <head><title>Authentication Successful</title></head>
          <body style="font-family: sans-serif; padding: 50px; text-align: center;">
            <h1>✅ Authentication Successful</h1>
            <p>You can close this window and return to Allow2.</p>
            <script>setTimeout(() => window.close(), 2000);</script>
          </body>
          </html>
        `);

        // Trigger success callback
        const callback = this.callbacks.get(state || 'default');
        if (callback) {
          callback.resolve(code);
          this.callbacks.delete(state || 'default');
        }
      } else {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Invalid OAuth callback - missing code or error parameter');
      }
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    }
  }

  /**
   * Wait for OAuth callback with timeout
   * @param {string} state - OAuth state parameter for CSRF protection
   * @param {number} timeout - Timeout in milliseconds (default 5 minutes)
   * @returns {Promise<string>} Authorization code
   */
  waitForCallback(state = 'default', timeout = 300000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.callbacks.delete(state);
        reject(new Error('OAuth callback timeout'));
      }, timeout);

      this.callbacks.set(state, {
        resolve: (code) => {
          clearTimeout(timer);
          resolve(code);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        }
      });
    });
  }

  /**
   * Get the redirect URI for OAuth
   * @returns {string} Redirect URI
   */
  getRedirectUri() {
    if (!this.port) {
      throw new Error('Server not started - call start() first');
    }
    return `http://localhost:${this.port}/oauth/callback`;
  }

  /**
   * Stop the server and cleanup
   */
  async stop() {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          console.log('[OAuth Server] Stopped');
          this.server = null;
          this.port = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}

export default OAuthCallbackServer;
