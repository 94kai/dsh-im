import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { EMPTY_PREFIX_ROUTE, normalizePrefixRoute } from './prefix-route.mjs';

const stores = new Map();

/**
 * Per-bot prefix routes in one small private document, next to the other
 * dsh-im integration settings. A bot without an entry answers with the empty
 * (disabled) route.
 */
export class PrefixRouteStore {
  #path;
  #routes = Object.create(null);
  #ready;
  #writes = Promise.resolve();

  constructor(path) { this.#path = path; }

  async #load() {
    let raw;
    try { raw = await readFile(this.#path, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    const document = JSON.parse(raw);
    if (document?.version !== 1 || document.routes === null
      || typeof document.routes !== 'object' || Array.isArray(document.routes)) {
      throw new Error('Invalid prefix route document');
    }
    const routes = Object.create(null);
    for (const [botId, value] of Object.entries(document.routes)) {
      const route = normalizePrefixRoute(value);
      if (!route) throw new Error(`Invalid prefix route for ${botId}`);
      routes[botId] = route;
    }
    this.#routes = routes;
  }

  async get(botId) {
    this.#ready ??= this.#load().catch((error) => { this.#ready = null; throw error; });
    await this.#ready;
    return { ...(this.#routes[botId] ?? EMPTY_PREFIX_ROUTE) };
  }

  async set(botId, value) {
    const route = normalizePrefixRoute(value);
    if (!route) throw new TypeError('Invalid prefix route');
    const operation = this.#writes.catch(() => {}).then(async () => {
      await this.get(botId);
      const routes = { ...this.#routes };
      if (route.enabled) routes[botId] = route;
      else delete routes[botId];
      await mkdir(dirname(this.#path), { recursive: true, mode: 0o700 });
      const temporary = `${this.#path}.${randomUUID()}.tmp`;
      try {
        await writeFile(
          temporary,
          `${JSON.stringify({ version: 1, routes }, null, 2)}\n`,
          { mode: 0o600, flag: 'wx' },
        );
        await rename(temporary, this.#path);
        this.#routes = routes;
      } finally {
        await rm(temporary, { force: true });
      }
      return route;
    });
    this.#writes = operation;
    return operation;
  }
}

/** One settings owner per DSH home, shared by the UI, the RPC and the bridges. */
export function getPrefixRouteStore(config = {}) {
  const root = resolve(config.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh'));
  const path = join(root, 'integrations', 'dsh-im', 'prefix-route.json');
  if (!stores.has(path)) stores.set(path, new PrefixRouteStore(path));
  return stores.get(path);
}
