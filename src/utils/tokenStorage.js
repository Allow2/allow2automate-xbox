/**
 * Secure Token Storage using Electron safeStorage
 * Encrypts OAuth tokens at OS level for security
 */

import { safeStorage } from 'electron';

export class TokenStorage {
  /**
   * Encrypt a token string
   * @param {string} token - Token to encrypt
   * @returns {string} Base64 encrypted token
   */
  static encrypt(token) {
    if (!token || typeof token !== 'string') {
      throw new Error('Token must be a non-empty string');
    }

    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Encryption not available on this platform');
    }

    const buffer = safeStorage.encryptString(token);
    return buffer.toString('base64');
  }

  /**
   * Decrypt an encrypted token
   * @param {string} encryptedToken - Base64 encrypted token
   * @returns {string} Decrypted token
   */
  static decrypt(encryptedToken) {
    if (!encryptedToken || typeof encryptedToken !== 'string') {
      throw new Error('Encrypted token must be a non-empty string');
    }

    const buffer = Buffer.from(encryptedToken, 'base64');
    return safeStorage.decryptString(buffer);
  }

  /**
   * Store an object as encrypted JSON
   * @param {string} key - Storage key
   * @param {any} value - Value to store
   * @returns {string} Encrypted value
   */
  static store(key, value) {
    const json = JSON.stringify(value);
    return this.encrypt(json);
  }

  /**
   * Retrieve and decrypt stored object
   * @param {string} encryptedValue - Encrypted JSON
   * @returns {any} Decrypted object
   */
  static retrieve(encryptedValue) {
    const json = this.decrypt(encryptedValue);
    return JSON.parse(json);
  }
}
