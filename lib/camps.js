// Shared camps: every rule about camps, players, check-ins and cheers.
// Used by server.js for local play and by api/index.js on Vercel.
//
// Browsers poll every few seconds instead of keeping a connection open
// (Vercel functions can't hold one). To keep each poll cheap, every change
// to a camp bumps a version number, and a poll only re-reads the whole camp
// when the version moved.

const crypto = require('node:crypto');

const MAX_CAMPERS = 4;
const NIGHTS_KEPT = 14;
const FEED_KEPT = 30;
const ON_TIME_WINDOW = 30;     // minutes after bedtime that still count
const EARLY_WINDOW = 180;      // how early you can turn in and still count
const ONLINE_MS = 75 * 1000;   // seen this recently = at camp (hidden tabs poll every 30s)
const CHEER_COOLDOWN_MS = 60 * 1000;
const POSTS_PER_MINUTE = 120;
const MAX_FOCUS_MS = 3 * 60 * 60 * 1000;
const CAMP_TTL_SECONDS = 30 * 24 * 60 * 60;    // camps nobody touches for a month fade away
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I/L mix-ups
const SPRITE_PATTERN = /^[0-9a-f]{256}$/;                 // 16x16 pixels, one palette index each
const BEDTIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const CODE_PATTERN = /^[A-Z0-9]{5}$/;
const ACTIVITY_TYPES = ['camp', 'explore', 'focus', 'sleep'];

// Each camp is a few small Redis keys, so two campers acting at once
// never overwrite each other's changes.
const PARTS = ['meta', 'players', 'nights', 'feed', 'seen', 'act', 'v'];
const key = (code, part) => `camp:${code}:${part}`;
const inboxKey = (code, playerId) => `camp:${code}:inbox:${playerId}`;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------
function toObject(flat) {
  const object = {};
  for (let i = 0; i < (flat || []).length; i += 2) object[flat[i]] = flat[i + 1];
  return object;
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

function cleanName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= 20 ? name : null;
}

function cleanLabel(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function cleanLevel(value) {
  const level = Number(value);
  return Number.isInteger(level) && level >= 1 && level <= 9999 ? level : null;
}

function newCode() {
  return Array.from({ length: 5 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
}

// Each player has a public id that the camp sees, and a secret only their
// browser knows, so nobody can act on someone else's behalf.
function newPlayer(body) {
  const name = cleanName(body.name);
  if (!name) throw new RequestError(400, 'Pick a name between 1 and 20 characters.');
  return {
    id: crypto.randomUUID(),
    secret: crypto.randomUUID(),
    name,
    sprite: SPRITE_PATTERN.test(body.sprite) ? body.sprite : null,
    bedtime: BEDTIME_PATTERN.test(body.bedtime) ? body.bedtime : null,
    level: cleanLevel(body.level) || 1,
    joinedAt: new Date().toISOString()
  };
}

function feedCommands(code, text) {
  return [
    ['LPUSH', key(code, 'feed'), JSON.stringify({ at: new Date().toISOString(), text })],
    ['LTRIM', key(code, 'feed'), 0, FEED_KEPT - 1]
  ];
}

// Every change bumps the version (so pollers re-read the camp) and keeps
// the camp alive for another month.
function changeCommands(code) {
  return [['INCR', key(code, 'v')], ...PARTS.map((part) => ['EXPIRE', key(code, part), CAMP_TTL_SECONDS])];
}

// A focus session keeps showing after you close the tab, because the timer
// keeps running. Everything else only shows while you're at camp.
function visibleActivity(activity, online, now) {
  if (!activity) return null;
  if (activity.type === 'focus') return activity.endsAt > now ? activity : null;
  return online ? activity : null;
}

// ---------------------------------------------------------------
// Reading a camp
// ---------------------------------------------------------------
async function loadCamp(store, code) {
  const [players, nights, feed, seen, activities, version] = await store.run([
    ['HGETALL', key(code, 'players')],
    ['HGETALL', key(code, 'nights')],
    ['LRANGE', key(code, 'feed'), 0, 19],
    ['HGETALL', key(code, 'seen')],
    ['HGETALL', key(code, 'act')],
    ['GET', key(code, 'v')]
  ]);

  const playerList = Object.values(toObject(players)).map(parse).filter(Boolean)
    .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
  if (playerList.length === 0) return null;

  // nights are stored as "2026-11-28|playerId" fields
  const nightMap = {};
  for (const [field, value] of Object.entries(toObject(nights))) {
    const [night, playerId] = field.split('|');
    const checkin = parse(value);
    if (!checkin) continue;
    nightMap[night] = nightMap[night] || {};
    nightMap[night][playerId] = checkin;
  }

  const activityMap = {};
  for (const [playerId, value] of Object.entries(toObject(activities))) activityMap[playerId] = parse(value);

  return {
    code,
    version: Number(version) || 0,
    players: playerList,
    nights: nightMap,
    feed: (feed || []).map(parse).filter(Boolean).reverse(),
    seen: Object.fromEntries(Object.entries(toObject(seen)).map(([id, at]) => [id, Number(at)])),
    activities: activityMap
  };
}

// What everyone in the camp is allowed to see (no secrets). seenAt and
// rawActivity let the browser keep online/activity fresh between full reads.
function publicCamp(camp, now = Date.now()) {
  return {
    code: camp.code,
    version: camp.version,
    now,
    players: camp.players.map((p) => {
      const seenAt = camp.seen[p.id] || 0;
      const online = now - seenAt < ONLINE_MS;
      const rawActivity = camp.activities[p.id] || null;
      return {
        id: p.id,
        name: p.name,
        sprite: p.sprite || null,
        bedtime: p.bedtime || null,
        level: p.level || 1,
        seenAt,
        online,
        rawActivity,
        activity: visibleActivity(rawActivity, online, now)
      };
    }),
    nights: camp.nights,
    feed: camp.feed
  };
}

async function readCamp(store, code) {
  const camp = await loadCamp(store, code);
  if (!camp) throw new RequestError(404, 'Camp not found');
  return publicCamp(camp);
}

async function findPlayer(store, code, playerId, secret) {
  if (typeof playerId !== 'string' || typeof secret !== 'string') return null;
  const [raw] = await store.run([['HGET', key(code, 'players'), playerId]]);
  const player = parse(raw);
  return player && player.secret === secret ? player : null;
}

// ---------------------------------------------------------------
// Bedtime check-ins
// ---------------------------------------------------------------
function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

// The check-in time comes from the server's clock, shifted into the player's
// time zone, so changing the clock on your phone doesn't make you "on time".
// Read the returned date with the getUTC* methods.
function playerLocalTime(tzOffset) {
  return new Date(Date.now() - tzOffset * 60 * 1000);
}

// Anything before noon still belongs to the previous evening.
function nightKey(local) {
  const day = new Date(local);
  if (day.getUTCHours() < 12) day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

function judgeCheckin(bedtime, tzOffset, forced) {
  const local = playerLocalTime(tzOffset);
  const night = nightKey(local);
  if (forced === 'on-time') return { night, onTime: true, early: false, demo: true };
  if (forced === 'late') return { night, onTime: false, early: false, demo: true };

  let offset = local.getUTCHours() * 60 + local.getUTCMinutes() - toMinutes(bedtime);
  if (offset >= 720) offset -= 1440;
  if (offset < -720) offset += 1440;

  const onTime = offset >= -EARLY_WINDOW && offset <= ON_TIME_WINDOW;
  return { night, onTime, early: onTime && offset < -ON_TIME_WINDOW, demo: false };
}

// ---------------------------------------------------------------
// Routes
//   GET  /api/health
//   POST /api/camps                    { name, sprite, bedtime, level }   start a camp
//   GET  /api/camps/:code                                                players, check-ins and log
//   POST /api/camps/:code/poll         { playerId, secret, since }       presence, cheers, and the camp if it changed
//   POST /api/camps/:code/join         { name, sprite, bedtime, level }
//   POST /api/camps/:code/profile      { playerId, secret, name?, sprite?, bedtime?, level? }
//   POST /api/camps/:code/checkins     { playerId, secret, bedtime, tzOffset, forced? }
//   POST /api/camps/:code/activity     { playerId, secret, type, label?, endsAt? }
//   POST /api/camps/:code/cheer        { playerId, secret, to, kind }
//   POST /api/camps/:code/slain        { playerId, secret, monster }
//   POST /api/camps/:code/level        { playerId, secret, level, artifact? }
//   POST /api/camps/:code/leave        { playerId, secret }
//
// handleApi returns { status, data } and leaves HTTP details to the caller.
// ---------------------------------------------------------------
async function handleApi(store, { method, parts, body = {}, ip = 'unknown' }) {
  const [resource, rawCode, action] = parts;

  if (resource === 'health' && method === 'GET') {
    if (!store) throw new RequestError(503, 'Shared camps need a database. See the README.');
    return { status: 200, data: { ok: true, version: 3, storage: store.kind } };
  }
  if (resource !== 'camps') throw new RequestError(404, 'Not found');
  if (!store) throw new RequestError(503, 'Shared camps need a database. See the README.');

  // polls are frequent but cheap and already need a player's secret
  if (method === 'POST' && action !== 'poll') await rateLimit(store, ip);

  if (!rawCode) {
    if (method !== 'POST') throw new RequestError(405, 'Method not allowed');
    return createCamp(store, body);
  }

  const code = String(rawCode).toUpperCase();
  if (!CODE_PATTERN.test(code)) throw new RequestError(404, 'Camp not found');

  if (method === 'GET') {
    if (!action) return { status: 200, data: { camp: await readCamp(store, code) } };
    throw new RequestError(404, 'Not found');
  }
  if (method !== 'POST') throw new RequestError(405, 'Method not allowed');

  if (action === 'join') return joinCamp(store, code, body);

  const player = await findPlayer(store, code, body.playerId, body.secret);
  if (!player) {
    const [count] = await store.run([['HLEN', key(code, 'players')]]);
    if (!count) throw new RequestError(404, 'Camp not found');
    throw new RequestError(403, 'You are not part of this camp.');
  }

  const actions = { poll, profile, checkins, activity, cheer, slain, level, leave };
  if (!Object.hasOwn(actions, action)) throw new RequestError(404, 'Not found');
  return actions[action](store, code, player, body);
}

async function rateLimit(store, ip) {
  const bucket = `rate:${ip}:${Math.floor(Date.now() / 60000)}`;
  const [count] = await store.run([['INCR', bucket], ['EXPIRE', bucket, 60]]);
  if (count > POSTS_PER_MINUTE) throw new RequestError(429, 'Slow down a little and try again in a minute.');
}

async function createCamp(store, body) {
  const player = newPlayer(body);
  let code = null;
  for (let tries = 0; tries < 10 && !code; tries++) {
    const candidate = newCode();
    const [claimed] = await store.run([['SET', key(candidate, 'meta'), new Date().toISOString(), 'NX']]);
    if (claimed === 'OK') code = candidate;
  }
  if (!code) throw new RequestError(503, 'Could not find a free camp code. Try again.');

  await store.run([
    ['HSET', key(code, 'players'), player.id, JSON.stringify(player)],
    ['HSET', key(code, 'seen'), player.id, Date.now()],
    ...feedCommands(code, `${player.name} started the camp.`),
    ...changeCommands(code)
  ]);
  return { status: 201, data: { camp: await readCamp(store, code), playerId: player.id, secret: player.secret } };
}

async function joinCamp(store, code, body) {
  const [count] = await store.run([['HLEN', key(code, 'players')]]);
  if (!count) throw new RequestError(404, 'Camp not found');
  if (count >= MAX_CAMPERS) throw new RequestError(409, 'This camp is full (4 campers max).');

  const player = newPlayer(body);
  await store.run([
    ['HSET', key(code, 'players'), player.id, JSON.stringify(player)],
    ['HSET', key(code, 'seen'), player.id, Date.now()],
    ...feedCommands(code, `${player.name} joined the camp.`),
    ...changeCommands(code)
  ]);
  return { status: 201, data: { camp: await readCamp(store, code), playerId: player.id, secret: player.secret } };
}

async function poll(store, code, player, body) {
  const now = Date.now();
  const inbox = inboxKey(code, player.id);
  const [version, seen, messages] = await store.run([
    ['GET', key(code, 'v')],
    ['HGETALL', key(code, 'seen')],
    ['LRANGE', inbox, 0, -1]
  ]);
  await store.run([
    ['HSET', key(code, 'seen'), player.id, now],
    ...(messages.length ? [['DEL', inbox]] : [])
  ]);

  const seenMap = Object.fromEntries(Object.entries(toObject(seen)).map(([id, at]) => [id, Number(at)]));
  seenMap[player.id] = now;
  const data = {
    version: Number(version) || 0,
    now,
    seen: seenMap,
    cheers: messages.map(parse).filter(Boolean).reverse()
  };
  if (Number(body.since) !== data.version) data.camp = await readCamp(store, code);
  return { status: 200, data };
}

async function profile(store, code, player, body) {
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) throw new RequestError(400, 'Pick a name between 1 and 20 characters.');
    player.name = name;
  }
  if (body.sprite !== undefined) {
    if (!SPRITE_PATTERN.test(body.sprite)) throw new RequestError(400, 'That sprite does not look right.');
    player.sprite = body.sprite;
  }
  if (body.bedtime !== undefined) {
    if (!BEDTIME_PATTERN.test(body.bedtime)) throw new RequestError(400, 'Bedtime should look like 23:00.');
    player.bedtime = body.bedtime;
  }
  if (body.level !== undefined) {
    const level = cleanLevel(body.level);
    if (!level) throw new RequestError(400, 'Invalid level');
    player.level = level;
  }
  await store.run([['HSET', key(code, 'players'), player.id, JSON.stringify(player)], ...changeCommands(code)]);
  return { status: 200, data: { camp: await readCamp(store, code) } };
}

async function checkins(store, code, player, body) {
  const bedtime = BEDTIME_PATTERN.test(body.bedtime) ? body.bedtime : player.bedtime || '23:00';
  const tzOffset = Number.isInteger(body.tzOffset) && Math.abs(body.tzOffset) <= 840 ? body.tzOffset : 0;
  const forced = ['on-time', 'late'].includes(body.forced) ? body.forced : null;
  const checkin = judgeCheckin(bedtime, tzOffset, forced);
  const field = `${checkin.night}|${player.id}`;

  const [existing, nights] = await store.run([
    ['HGET', key(code, 'nights'), field],
    ['HGETALL', key(code, 'nights')]
  ]);

  // keep only the most recent couple of weeks of nights
  const keptNights = [...new Set([...Object.keys(toObject(nights)).map((f) => f.split('|')[0]), checkin.night])].sort().slice(-NIGHTS_KEPT);
  const staleFields = Object.keys(toObject(nights)).filter((f) => !keptNights.includes(f.split('|')[0]));

  player.bedtime = bedtime;
  const record = { onTime: checkin.onTime, early: checkin.early, demo: checkin.demo, at: new Date().toISOString() };
  const feedText = !checkin.onTime ? `${player.name} stayed up past bedtime.` : `${player.name} turned in ${checkin.early ? 'early' : 'on time'}.`;

  await store.run([
    ['HSET', key(code, 'players'), player.id, JSON.stringify(player)],
    ['HSET', key(code, 'nights'), field, JSON.stringify(record)],
    ...(staleFields.length ? [['HDEL', key(code, 'nights'), ...staleFields]] : []),
    ['HSET', key(code, 'act'), player.id, JSON.stringify({ type: 'sleep', label: '', endsAt: null, since: Date.now() })],
    ...(existing ? [] : feedCommands(code, feedText)),
    ...changeCommands(code)
  ]);
  return { status: 200, data: { camp: await readCamp(store, code), checkin } };
}

async function activity(store, code, player, body) {
  if (!ACTIVITY_TYPES.includes(body.type)) throw new RequestError(400, 'Unknown activity');
  const record = { type: body.type, label: cleanLabel(body.label), endsAt: null, since: Date.now() };
  if (body.type === 'focus') {
    const endsAt = Number(body.endsAt);
    if (!Number.isFinite(endsAt) || endsAt < Date.now() || endsAt > Date.now() + MAX_FOCUS_MS) {
      throw new RequestError(400, 'Invalid focus end time');
    }
    record.endsAt = endsAt;
  }
  await store.run([['HSET', key(code, 'act'), player.id, JSON.stringify(record)], ...changeCommands(code)]);
  return { status: 200, data: { ok: true } };
}

async function cheer(store, code, player, body) {
  const [rawTarget, targetSeen] = await store.run([
    ['HGET', key(code, 'players'), String(body.to)],
    ['HGET', key(code, 'seen'), String(body.to)]
  ]);
  const target = parse(rawTarget);
  if (!target || target.id === player.id) throw new RequestError(400, 'Pick a campmate to cheer.');

  const kind = body.kind === 'bed' ? 'bed' : 'cheer';
  const [fresh] = await store.run([['SET', `cool:${player.id}>${target.id}`, '1', 'NX', 'PX', CHEER_COOLDOWN_MS]]);
  if (fresh !== 'OK') throw new RequestError(429, `You just did that. Give ${target.name} a minute.`);

  const inbox = inboxKey(code, target.id);
  await store.run([
    ['LPUSH', inbox, JSON.stringify({ from: player.name, kind, at: Date.now() })],
    ['LTRIM', inbox, 0, 19],
    ['EXPIRE', inbox, 24 * 60 * 60],
    ...feedCommands(code, kind === 'bed' ? `${player.name} nudged ${target.name} toward bed.` : `${player.name} cheered on ${target.name}.`),
    ...changeCommands(code)
  ]);
  const delivered = Date.now() - Number(targetSeen || 0) < ONLINE_MS;
  return { status: 200, data: { ok: true, delivered } };
}

async function slain(store, code, player, body) {
  const monster = cleanLabel(body.monster) || 'monster';
  await store.run([...feedCommands(code, `${player.name} defeated the ${monster}.`), ...changeCommands(code)]);
  return { status: 200, data: { ok: true } };
}

async function level(store, code, player, body) {
  const cleared = cleanLevel(body.level);
  if (!cleared) throw new RequestError(400, 'Invalid level');
  const artifact = cleanLabel(body.artifact);
  const text = artifact
    ? `${player.name} cleared level ${cleared} and found the ${artifact}.`
    : `${player.name} cleared level ${cleared}.`;
  await store.run([...feedCommands(code, text), ...changeCommands(code)]);
  return { status: 200, data: { ok: true } };
}

async function leave(store, code, player) {
  await store.run([
    ['HDEL', key(code, 'players'), player.id],
    ['HDEL', key(code, 'seen'), player.id],
    ['HDEL', key(code, 'act'), player.id],
    ['DEL', inboxKey(code, player.id)]
  ]);
  const [remaining] = await store.run([['HLEN', key(code, 'players')]]);
  if (!remaining) {
    await store.run([['DEL', ...PARTS.map((part) => key(code, part))]]);
  } else {
    await store.run([...feedCommands(code, `${player.name} left the camp.`), ...changeCommands(code)]);
  }
  return { status: 200, data: { ok: true } };
}

module.exports = { handleApi, RequestError };
