// Per-bot prefix routing: a message that starts with the configured prefix is
// sent to a fixed Session (in whatever Workspace that Session lives), while
// every other message keeps using the conversation binding. Shared by the
// settings RPC, the settings page and the channel bridges.

export const PREFIX_ROUTE_ENDPOINTS = Object.freeze({
  get: 'settings.prefix-route.get',
  set: 'settings.prefix-route.set',
  sessions: 'settings.prefix-route.sessions',
});

export const MAX_PREFIX_LENGTH = 32;
export const MAX_PREFIX_ROUTE_SESSION_ID_LENGTH = 256;
export const EMPTY_PREFIX_ROUTE = Object.freeze({ enabled: false, prefix: '', sessionId: '' });

const UNSAFE_PREFIX_TEXT = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const SESSION_ID = /^[^\s\p{Cc}\p{Cf}]{1,256}$/u;

/**
 * Normalize a stored route. An empty route disables routing; a route that is
 * enabled needs both halves. A prefix may not start with "/" so it can never be
 * mistaken for a command, and a Session ID may not contain whitespace.
 */
export function normalizePrefixRoute(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const prefix = typeof value.prefix === 'string' ? value.prefix.trim() : '';
  const sessionId = typeof value.sessionId === 'string' ? value.sessionId.trim() : '';
  const enabled = value.enabled === true;
  if (!prefix && !sessionId) return { ...EMPTY_PREFIX_ROUTE };
  if (enabled && (!prefix || !sessionId)) return null;
  if (prefix.length > MAX_PREFIX_LENGTH || UNSAFE_PREFIX_TEXT.test(prefix) || prefix.startsWith('/')) {
    return null;
  }
  if (!SESSION_ID.test(sessionId) || sessionId.length > MAX_PREFIX_ROUTE_SESSION_ID_LENGTH) {
    return null;
  }
  return { enabled, prefix, sessionId };
}

/**
 * Whether this message belongs to the routed Session. Returns the text with the
 * prefix removed, or null when the message is ordinary conversation.
 */
export function stripPrefixRoute(route, text) {
  if (route?.enabled !== true || !route.prefix || !route.sessionId) return null;
  if (typeof text !== 'string' || !text.startsWith(route.prefix)) return null;
  return text.slice(route.prefix.length).replace(/^\s+/u, '');
}
