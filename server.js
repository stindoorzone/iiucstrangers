const express = require('express');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { Server } = require('socket.io');
const { checkMessage } = require('./filter');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (_req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 4096 });

const MAX_LEN = 500;
const REPORTS_TO_BAN = 3;
const BAN_MS = 30 * 60 * 1000;
const REMATCH_BLOCK_MS = 20 * 1000;

// All in memory. No messages, no database.
const queue = [];
const partners = new Map(); // socket.id -> partner socket.id
const reports = new Map(); // ipHash -> { reporters:Set, until, at }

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

function pair(a, b) {
  partners.set(a.id, b.id);
  partners.set(b.id, a.id);
  a.data.last = b.id;
  b.data.last = a.id;
  a.data.lastAt = b.data.lastAt = Date.now();
  a.emit('matched');
  b.emit('matched');
}

function find(socket) {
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
  io.emit('online', io.engine.clientsCount);

  socket.on('find', (opts) => {
    if (!opts || opts.adult !== true) return;
    const mins = banMinutes(socket);
    if (mins) return socket.emit('banned', mins);
    find(socket);
  });

  socket.on('stop', () => {
    leave(socket, true);
    removeFromQueue(socket.id);
  });

  socket.on('message', (text, cb) => {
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
    if (problem) return done({ error: problem });

    io.to(pid).emit('message', text);
    done({ ok: true });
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
    leave(socket, true);
    removeFromQueue(socket.id);
    io.emit('online', io.engine.clientsCount);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [k, r] of reports) if (r.until < now && now - r.at > 60 * 60 * 1000) reports.delete(k);
}, 10 * 60 * 1000).unref();

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`iiucstrangers running on :${PORT}`));
