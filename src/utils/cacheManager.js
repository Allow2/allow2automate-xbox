/**
 * Cache Manager using NodeCache
 * Provides TTL-based caching for presence and metadata
 */

import NodeCache from 'node-cache';

export class CacheManager {
  /**
   * @param {number} ttl - Default time-to-live in seconds
   */
  constructor(ttl = 60) {
    this.cache = new NodeCache({
      stdTTL: ttl,
      checkperiod: ttl * 0.2,
      useClones: false
    });
  }

  /**
   * Set cache value
   * @param {string} key - Cache key
   * @param {any} value - Value to cache
   * @param {number} [ttl] - Optional custom TTL
   */
  set(key, value, ttl) {
    if (ttl !== undefined) {
      this.cache.set(key, value, ttl);
    } else {
      this.cache.set(key, value);
    }
  }

  /**
   * Get cache value
   * @param {string} key - Cache key
   * @returns {any} Cached value or undefined
   */
  get(key) {
    return this.cache.get(key);
  }

  /**
   * Delete cache entry
   * @param {string} key - Cache key
   */
  del(key) {
    this.cache.del(key);
  }

  /**
   * Clear all cache
   */
  clear() {
    this.cache.flushAll();
  }

  /**
   * Check if key exists
   * @param {string} key - Cache key
   * @returns {boolean} True if exists
   */
  has(key) {
    return this.cache.has(key);
  }

  /**
   * Get cache statistics
   * @returns {Object} Cache stats
   */
  getStats() {
    return this.cache.getStats();
  }
}
