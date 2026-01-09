/**
 * Xbox Live Error Codes and Messages
 * Comprehensive error code mappings for Xbox Live API
 */

export const XBOX_ERROR_CODES = {
  // Authentication errors
  2148916233: 'Account does not have Xbox Live access',
  2148916235: 'Xbox Live account banned or suspended',
  2148916236: 'Account requires adult verification',
  2148916237: 'Account from a country where Xbox Live is unavailable',
  2148916238: 'Child account without parental consent',

  // Authorization errors
  401: 'Unauthorized - Invalid or expired token',
  403: 'Forbidden - Insufficient permissions',

  // Rate limiting
  429: 'Too many requests - Rate limit exceeded',

  // Network errors
  503: 'Service unavailable - Xbox Live may be down',
  504: 'Gateway timeout - Request took too long'
};

export const HTTP_ERROR_CODES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable'
};

export const ERROR_CATEGORIES = {
  AUTHENTICATION: 'authentication',
  AUTHORIZATION: 'authorization',
  RATE_LIMIT: 'rate_limit',
  NETWORK: 'network',
  PRIVACY: 'privacy',
  ACCOUNT_STATUS: 'account_status'
};

/**
 * Get user-friendly error message from error code
 * @param {number} code - Xbox error code
 * @returns {string} Error message
 */
export function getErrorMessage(code) {
  return XBOX_ERROR_CODES[code] || `Unknown Xbox error: ${code}`;
}

/**
 * Get HTTP error message
 * @param {number} statusCode - HTTP status code
 * @returns {string} Error message
 */
export function getHttpErrorMessage(statusCode) {
  return HTTP_ERROR_CODES[statusCode] || `HTTP ${statusCode}`;
}

/**
 * Categorize error by type
 * @param {number} code - Error code
 * @returns {string} Error category
 */
export function categorizeError(code) {
  if (code === 401) return ERROR_CATEGORIES.AUTHENTICATION;
  if (code === 403) return ERROR_CATEGORIES.AUTHORIZATION;
  if (code === 429) return ERROR_CATEGORIES.RATE_LIMIT;
  if (code >= 500) return ERROR_CATEGORIES.NETWORK;
  if ([2148916233, 2148916235, 2148916236, 2148916238].includes(code)) {
    return ERROR_CATEGORIES.ACCOUNT_STATUS;
  }
  return 'unknown';
}

/**
 * Check if error should trigger retry
 * @param {number} code - Error code
 * @returns {boolean} True if retryable
 */
export function isRetryableError(code) {
  return code === 401 || code === 429 || code >= 500;
}

/**
 * Get suggested action for error
 * @param {number} code - Error code
 * @returns {string} Suggested action
 */
export function getSuggestedAction(code) {
  switch (code) {
    case 401:
      return 'Re-authenticate with Xbox Live';
    case 429:
      return 'Wait before retrying (rate limit exceeded)';
    case 2148916233:
      return 'Verify account has Xbox Live access';
    case 2148916235:
      return 'Account is banned - contact Xbox support';
    case 2148916238:
      return 'Parent must grant consent for child account';
    default:
      return 'Check Xbox Live status or try again later';
  }
}
