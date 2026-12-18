const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { checkMessage } = require('./filter');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.get('/healthz', (_req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 4096,
  cors: { origin: ['https://stindoorzone.github.io', 'https://iiucstrangers.github.io'] },
});

const MAX_LEN = 500;
const REPORTS_TO_BAN = 3;
const BAN_MS = 30 * 60 * 1000;
const REMATCH_BLOCK_MS = 20 * 1000;
const STRIKES_TO_BAN = 3; //            blocked messages (in the window below) before a ban
const STRIKE_WINDOW_MS = 10 * 60 * 1000;
const STRIKE_BAN_MINUTES = [10, 60, 24 * 60]; // 1st ban, 2nd ban, 3rd ban and after

// All in memory. No messages, no database.
let lastId = 0;
const slots = new Map(); // "token:side" -> Set of socket ids (saved strangers)
const queue = [];
const partners = new Map(); // socket.id -> partner socket.id
const reports = new Map(); // ipHash -> { reporters:Set, until, at }
const offences = new Map(); // ipHash -> { strikes:[timestamps], bans, at }

const ipHash = (s) =>
  crypto
    .createHash('sha256')
    .update(String(s.handshake.headers['x-forwarded-for'] || s.handshake.address).split(',')[0].trim())
    .digest('hex')
    .slice(0, 16);

const banMinutes = (s) => {
  const r = reports.get(s.data.ip);
  return r && r.until > Date.now() ? Math.ceil((r.until - Date.now()) / 60000) : 0;
};

// Same ban list that reports use, so matching and calling already respect it.
function banIp(ip, minutes) {
  const r = reports.get(ip) || { reporters: new Set(), until: 0, at: Date.now() };
  r.until = Date.now() + minutes * 60000;
  r.at = Date.now();
  r.why = 'abuse';
  reports.set(ip, r);
}

// Called when a message is blocked for abusive words. Returns the warning to show.
function strike(socket) {
  const now = Date.now();
  const o = offences.get(socket.data.ip) || { strikes: [], bans: 0, at: now };
  o.strikes = o.strikes.filter((t) => now - t < STRIKE_WINDOW_MS);
  o.strikes.push(now);
  o.at = now;
  offences.set(socket.data.ip, o);
  const left = STRIKES_TO_BAN - o.strikes.length;
  if (left > 0)
    return `Message not sent. Abusive or sexual words aren't allowed. Warning: ${left} more and you will be blocked.`;
  const minutes = STRIKE_BAN_MINUTES[Math.min(o.bans, STRIKE_BAN_MINUTES.length - 1)];
  o.bans++;
  o.strikes = [];
  banIp(socket.data.ip, minutes);
  return { banned: minutes };
}

const removeFromQueue = (id) => {
  const i = queue.indexOf(id);
  if (i !== -1) queue.splice(i, 1);
};

function leave(socket, notify) {
  const pid = partners.get(socket.id);
  if (!pid) return;
  partners.delete(socket.id);
  partners.delete(pid);
  const other = io.sockets.sockets.get(pid);
  if (other && notify) other.emit('partner-left');
}

const recentlyMet = (a, b) =>
  (a.data.last === b.id && Date.now() - a.data.lastAt < REMATCH_BLOCK_MS) ||
  (b.data.last === a.id && Date.now() - b.data.lastAt < REMATCH_BLOCK_MS);

const other = (side) => (side === 'a' ? 'b' : 'a');
const socketsFor = (token, side) =>
  [...(slots.get(`${token}:${side}`) || [])].map((id) => io.sockets.sockets.get(id)).filter(Boolean);

// Tell the other person in a saved pair whether this side is online.
function announce(token, side) {
  const online = socketsFor(token, side).length > 0;
  for (const s of socketsFor(token, other(side))) s.emit('friend-status', { token, online });
}

function setFriends(socket, list) {
  const old = socket.data.friends;
  socket.data.friends = new Map(list);
  for (const [token, side] of old) {
    const key = `${token}:${side}`;
    const set = slots.get(key);
    if (set) { set.delete(socket.id); if (!set.size) slots.delete(key); }
  }
  for (const [token, side] of socket.data.friends) {
    const key = `${token}:${side}`;
    if (!slots.has(key)) slots.set(key, new Set());
    slots.get(key).add(socket.id);
  }
  for (const [token, side] of new Map([...old, ...socket.data.friends])) announce(token, side);
}

function cancelCall(socket) {
  const c = socket.data.calling;
  if (!c) return;
  socket.data.calling = null;
  const target = io.sockets.sockets.get(c.to);
  if (target) target.emit('call-cancelled');
}

function pair(a, b, friend) {
  cancelCall(a);
  cancelCall(b);
  a.data.fav = b.data.fav = null;
  partners.set(a.id, b.id);
  partners.set(b.id, a.id);
  a.data.last = b.id;
  b.data.last = a.id;
  a.data.lastAt = b.data.lastAt = Date.now();
  a.emit('matched', { friend });
  b.emit('matched', { friend });
}

function find(socket) {
  cancelCall(socket);
  leave(socket, true);
  removeFromQueue(socket.id);
  for (let i = 0; i < queue.length; i++) {
    const other = io.sockets.sockets.get(queue[i]);
    if (!other) {
      queue.splice(i--, 1);
      continue;
    }
    if (recentlyMet(socket, other)) continue;
    queue.splice(i, 1);
    return pair(socket, other);
  }
  queue.push(socket.id);
  socket.emit('waiting');
}

io.on('connection', (socket) => {
  socket.data.ip = ipHash(socket);
  socket.data.times = [];
  socket.data.reportedFor = null;
  socket.data.friends = new Map();

  socket.on('friends', (list, cb) => {
    if (!Array.isArray(list) || typeof cb !== 'function') return;
    const clean = list
      .slice(0, 20)
      .filter((f) => f && /^[0-9a-f]{32}$/.test(f.token) && (f.side === 'a' || f.side === 'b'))
      .map((f) => [f.token, f.side]);
    setFriends(socket, clean);
    cb(clean.filter(([t, s]) => socketsFor(t, other(s)).length).map(([t]) => t));
  });

  // A pair is saved only when both people ask for it.
  socket.on('fav', () => {
    const pid = partners.get(socket.id);
    const mate = pid && io.sockets.sockets.get(pid);
    if (!mate || socket.data.fav === pid) return;
    socket.data.fav = pid;
    if (mate.data.fav !== socket.id) return mate.emit('fav-request');
    const token = crypto.randomBytes(16).toString('hex');
    socket.emit('friend-added', { token, side: 'a' });
    mate.emit('friend-added', { token, side: 'b' });
  });

  socket.on('call', (token, cb) => {
    if (typeof cb !== 'function') return;
    cancelCall(socket);
    leave(socket, true);
    removeFromQueue(socket.id);
    const side = socket.data.friends.get(token);
    if (!side) return cb({ error: 'Not saved.' });
    if (banMinutes(socket)) return cb({ error: 'You are blocked for a while.' });
    const all = socketsFor(token, other(side));
    if (!all.length) return cb({ error: 'They are offline.' });
    const target = all.reverse().find((s) => !partners.has(s.id) && !banMinutes(s));
    if (!target) return cb({ error: 'They are busy right now.' });
    socket.data.calling = { token, to: target.id };
    target.emit('incoming', token);
    cb({ ok: true });
  });

  socket.on('answer', (token, yes) => {
    const side = socket.data.friends.get(token);
    if (!side) return;
    const caller = socketsFor(token, other(side)).find(
      (s) => s.data.calling && s.data.calling.to === socket.id && s.data.calling.token === token
    );
    if (!caller) return yes === true && socket.emit('call-failed');
    caller.data.calling = null;
    if (yes !== true) return caller.emit('declined');
    if (banMinutes(socket) || banMinutes(caller)) return caller.emit('declined');
    leave(socket, true);
    removeFromQueue(socket.id);
    pair(caller, socket, token);
  });
  io.emit('online', io.engine.clientsCount);

  socket.on('find', (opts) => {
    if (!opts || opts.adult !== true) return;
    const mins = banMinutes(socket);
    if (mins) return socket.emit('banned', mins, (reports.get(socket.data.ip) || {}).why);
    find(socket);
  });

  socket.on('stop', () => {
    cancelCall(socket);
    leave(socket, true);
    removeFromQueue(socket.id);
  });

  socket.on('message', (text, reply, cb) => {
    if (typeof reply === 'function') cb = reply; // pages cached from before replies
    const done = typeof cb === 'function' ? cb : () => {};
    const pid = partners.get(socket.id);
    if (!pid || typeof text !== 'string') return done({ error: 'Not connected.' });

    const now = Date.now();
    socket.data.times = socket.data.times.filter((t) => now - t < 5000);
    if (socket.data.times.length >= 6) return done({ error: 'Slow down a little.' });
    socket.data.times.push(now);

    text = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return done({ error: 'Empty message.' });
    if (text.length > MAX_LEN) return done({ error: `Max ${MAX_LEN} characters.` });

    const problem = checkMessage(text);
    if (problem) {
      if (problem.kind !== 'abuse') return done({ error: problem.message });
      const result = strike(socket);
      if (typeof result === 'string') return done({ error: result });
      done({ error: 'Blocked for repeated abusive messages.' });
      leave(socket, true);
      removeFromQueue(socket.id);
      return socket.emit('banned', result.banned, 'abuse');
    }

    // Only the id of the quoted message is passed on, never quoted text,
    // so nobody can fake what the other person said or skip the filter.
    const id = ++lastId;
    io.to(pid).emit('message', text, { id, reply: Number.isInteger(reply) ? reply : null });
    done({ ok: true, id });
  });

  // A reaction is only a message id and one of four fixed names, so nothing free-typed passes through.
  const REACTIONS = new Set(['love', 'haha', 'sad', 'angry']);
  socket.data.reactTimes = [];
  socket.on('react', (id, key) => {
    const pid = partners.get(socket.id);
    if (!pid || !Number.isInteger(id) || (key !== null && !REACTIONS.has(key))) return;
    const now = Date.now();
    socket.data.reactTimes = socket.data.reactTimes.filter((t) => now - t < 5000);
    if (socket.data.reactTimes.length >= 10) return;
    socket.data.reactTimes.push(now);
    io.to(pid).emit('react', id, key);
  });

  socket.on('typing', () => {
    const pid = partners.get(socket.id);
    if (pid) io.to(pid).emit('typing');
  });

  socket.on('report', () => {
    const pid = partners.get(socket.id);
    if (!pid || socket.data.reportedFor === pid) return;
    socket.data.reportedFor = pid;
    const offender = io.sockets.sockets.get(pid);
    if (!offender) return;
    const key = offender.data.ip;
    let r = reports.get(key);
    if (!r || Date.now() - r.at > 60 * 60 * 1000) r = { reporters: new Set(), until: 0, at: Date.now() };
    r.reporters.add(socket.data.ip);
    if (r.reporters.size >= REPORTS_TO_BAN) {
      r.until = Date.now() + BAN_MS;
      r.reporters.clear();
      leave(offender, true);
      offender.emit('banned', Math.ceil(BAN_MS / 60000));
    }
    reports.set(key, r);
  });

  socket.on('disconnect', () => {
    cancelCall(socket);
    setFriends(socket, []);
    leave(socket, true);
    removeFromQueue(socket.id);
    io.emit('online', io.engine.clientsCount);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [k, r] of reports) if (r.until < now && now - r.at > 60 * 60 * 1000) reports.delete(k);
  for (const [k, o] of offences) if (now - o.at > 24 * 60 * 60 * 1000) offences.delete(k);
}, 10 * 60 * 1000).unref();

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`iiucstrangers running on :${PORT}`));
