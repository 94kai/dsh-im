import {
  PREFIX_ROUTE_ENDPOINTS,
  normalizePrefixRoute,
} from '../../src/channels/shared/prefix-route.mjs';

const ENDPOINTS = new Set(Object.values(PREFIX_ROUTE_ENDPOINTS));
const PREFIX_ROUTE_INVALID = '前缀路由无效：前缀不能为空、不能超过 32 个字符、不能以 / 开头；目标会话必须是有效的 Session ID。';
const PREFIX_ROUTE_UNAVAILABLE = '无法读取或保存前缀路由设置，请稍后重试。';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validBotId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function validPrefixRoutePayload(endpoint, payload) {
  if (!ENDPOINTS.has(endpoint) || !isRecord(payload)) return false;
  const keys = Object.keys(payload);
  if (endpoint === PREFIX_ROUTE_ENDPOINTS.set) {
    if (keys.length !== 4 || !keys.includes('botId')) return false;
    if (!validBotId(payload.botId)) return false;
    return normalizePrefixRoute({
      enabled: payload.enabled,
      prefix: payload.prefix,
      sessionId: payload.sessionId,
    }) !== null;
  }
  return keys.length === 1 && keys[0] === 'botId' && validBotId(payload.botId);
}

/**
 * Read the recency list the settings page shows, newest first. Titles are
 * folded from the session logs; a title that cannot be read leaves the row
 * addressable by its ID instead of failing the whole list.
 */
export async function listRecentSessions(sessionQuery, { limit = 20, signal } = {}) {
  if (typeof sessionQuery?.listSessions !== 'function') return [];
  const records = await sessionQuery.listSessions(signal);
  const rows = (Array.isArray(records) ? records : [])
    .slice(0, limit)
    .map((record) => ({
      sessionId: record?.header?.id,
      workspace: record?.header?.cwd ?? null,
      time: record?.header?.updatedAt ?? record?.header?.createdAt ?? null,
    }))
    .filter((row) => typeof row.sessionId === 'string' && row.sessionId);
  if (rows.length === 0) return [];
  let titles = [];
  try {
    titles = await sessionQuery.readTitleSnapshots(rows.map((row) => row.sessionId), signal) ?? [];
  } catch {
    titles = [];
  }
  return rows.map((row, index) => {
    const settled = titles[index];
    const value = settled?.status === 'fulfilled' ? settled.value : null;
    return {
      ...row,
      title: typeof value?.title === 'string' ? value.title : null,
      workspace: value?.session?.cwd ?? row.workspace,
    };
  });
}

export function createPrefixRouteRpcHandler({ store, listSessions = null, logger = null } = {}) {
  if (typeof store?.get !== 'function' || typeof store?.set !== 'function') {
    throw new TypeError('createPrefixRouteRpcHandler requires a prefix route store');
  }
  return async (endpoint, payload, signal) => {
    if (!validPrefixRoutePayload(endpoint, payload)) {
      return { ok: false, error: { code: 'bad-request', message: PREFIX_ROUTE_INVALID } };
    }
    if (signal?.aborted) {
      return { ok: false, error: { code: 'cancelled', message: 'Request cancelled.' } };
    }
    try {
      if (endpoint === PREFIX_ROUTE_ENDPOINTS.get) {
        return { ok: true, value: { route: await store.get(payload.botId) } };
      }
      if (endpoint === PREFIX_ROUTE_ENDPOINTS.sessions) {
        const sessions = typeof listSessions === 'function'
          ? await listSessions({ signal })
          : [];
        return { ok: true, value: { sessions } };
      }
      const route = await store.set(payload.botId, {
        enabled: payload.enabled,
        prefix: payload.prefix,
        sessionId: payload.sessionId,
      });
      return { ok: true, value: { route } };
    } catch (error) {
      logger?.warn?.(`[dsh-im] prefix route settings failed: ${error?.message ?? error}`);
      const invalid = error instanceof TypeError;
      return {
        ok: false,
        error: {
          code: invalid ? 'prefix-route-invalid' : 'prefix-route-unavailable',
          message: invalid ? PREFIX_ROUTE_INVALID : PREFIX_ROUTE_UNAVAILABLE,
        },
      };
    }
  };
}
