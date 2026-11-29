// Where camps are kept. On Vercel that's Upstash Redis (spoken to over its
// REST API, so no packages are needed). For local play it's a small in-memory
// stand-in that understands the same handful of Redis commands and saves to
// data/store.json, so both run the exact same camp code.

const fs = require('node:fs');
const path = require('node:path');

function createStore() {
  // Vercel's Upstash integration may use either set of names
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) return redisStore(url, token);

  // a Vercel function's memory and disk don't last, so without a database
  // shared camps are switched off rather than silently losing data
  if (process.env.VERCEL) return null;

  const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  return memoryStore(path.join(dataDir, 'store.json'));
}

// ---------------------------------------------------------------
// Upstash Redis
// ---------------------------------------------------------------
function redisStore(url, token) {
  return {
    kind: 'redis',

    // runs the commands in one round trip and returns their results in order
    async run(commands) {
      const response = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands.map((command) => command.map(String)))
      });
      if (!response.ok) throw new Error(`Database error (${response.status})`);
      const results = await response.json();
      return results.map((item) => {
        if (item.error) throw new Error(`Database error: ${item.error}`);
        return item.result;
      });
    }
  };
}

// ---------------------------------------------------------------
// In-memory stand-in for local play
// ---------------------------------------------------------------
function memoryStore(file) {
  const entries = new Map();   // key -> { value, expiresAt }; value is a string, an object (hash) or an array (list)

  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [key, entry] of Object.entries(saved)) entries.set(key, entry);
  } catch (err) {
    // no saved data yet
  }

  let saveTimer = null;
  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(writeNow, 250);
  }
  function writeNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tempFile = file + '.tmp';
    fs.writeFileSync(tempFile, JSON.stringify(Object.fromEntries(entries)));
    fs.renameSync(tempFile, file);
  }

  function live(key) {
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt && entry.expiresAt <= Date.now()) {
      entries.delete(key);
      return null;
    }
    return entry;
  }

  function hash(key) {
    let entry = live(key);
    if (!entry) {
      entry = { value: {}, expiresAt: 0 };
      entries.set(key, entry);
    }
    return entry.value;
  }

  function list(key) {
    let entry = live(key);
    if (!entry) {
      entry = { value: [], expiresAt: 0 };
      entries.set(key, entry);
    }
    return entry.value;
  }

  // Redis list ranges include the stop index, and negative indexes count from the end
  function range(length, start, stop) {
    const from = start < 0 ? Math.max(0, length + start) : start;
    const to = stop < 0 ? length + stop : Math.min(stop, length - 1);
    return [from, to];
  }

  const COMMANDS = {
    GET: (key) => {
      const entry = live(key);
      return entry ? entry.value : null;
    },
    SET: (key, value, ...options) => {
      const flags = options.map((option) => String(option).toUpperCase());
      if (flags.includes('NX') && live(key)) return null;
      let expiresAt = 0;
      const px = flags.indexOf('PX');
      const ex = flags.indexOf('EX');
      if (px >= 0) expiresAt = Date.now() + Number(options[px + 1]);
      if (ex >= 0) expiresAt = Date.now() + Number(options[ex + 1]) * 1000;
      entries.set(key, { value: String(value), expiresAt });
      return 'OK';
    },
    DEL: (...keys) => keys.filter((key) => live(key) && entries.delete(key)).length,
    INCR: (key) => {
      const entry = live(key);
      const next = (entry ? Number(entry.value) : 0) + 1;
      entries.set(key, { value: String(next), expiresAt: entry ? entry.expiresAt : 0 });
      return next;
    },
    EXPIRE: (key, seconds) => {
      const entry = live(key);
      if (!entry) return 0;
      entry.expiresAt = Date.now() + Number(seconds) * 1000;
      return 1;
    },
    HSET: (key, ...pairs) => {
      const fields = hash(key);
      let added = 0;
      for (let i = 0; i < pairs.length; i += 2) {
        if (!(pairs[i] in fields)) added++;
        fields[pairs[i]] = String(pairs[i + 1]);
      }
      return added;
    },
    HGET: (key, field) => {
      const entry = live(key);
      return entry && Object.hasOwn(entry.value, field) ? entry.value[field] : null;
    },
    HINCRBY: (key, field, amount) => {
      const fields = hash(key);
      const next = (Number(fields[field]) || 0) + Number(amount);
      fields[field] = String(next);
      return next;
    },
    HGETALL: (key) => {
      const entry = live(key);
      return entry ? Object.entries(entry.value).flat() : [];
    },
    HDEL: (key, ...fields) => {
      const entry = live(key);
      if (!entry) return 0;
      const removed = fields.filter((field) => Object.hasOwn(entry.value, field) && delete entry.value[field]).length;
      if (Object.keys(entry.value).length === 0) entries.delete(key);
      return removed;
    },
    HLEN: (key) => {
      const entry = live(key);
      return entry ? Object.keys(entry.value).length : 0;
    },
    LPUSH: (key, ...values) => {
      const items = list(key);
      for (const value of values) items.unshift(String(value));
      return items.length;
    },
    LRANGE: (key, start, stop) => {
      const entry = live(key);
      if (!entry) return [];
      const [from, to] = range(entry.value.length, Number(start), Number(stop));
      return entry.value.slice(from, to + 1);
    },
    LTRIM: (key, start, stop) => {
      const entry = live(key);
      if (!entry) return 'OK';
      const [from, to] = range(entry.value.length, Number(start), Number(stop));
      entry.value = entry.value.slice(from, to + 1);
      return 'OK';
    }
  };

  const READ_ONLY = new Set(['GET', 'HGET', 'HGETALL', 'HLEN', 'LRANGE']);

  return {
    kind: 'memory',
    async run(commands) {
      const results = commands.map(([name, ...args]) => {
        const command = COMMANDS[name.toUpperCase()];
        if (!command) throw new Error(`Unsupported command ${name}`);
        return command(...args.map(String));
      });
      if (commands.some(([name]) => !READ_ONLY.has(name.toUpperCase()))) scheduleSave();
      return results;
    },
    flush() {
      if (saveTimer) writeNow();
    }
  };
}

module.exports = { createStore };
