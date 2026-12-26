const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { WebSocketServer } = require('ws');
const PowerBall = require('./power'), Court = require('./court');
const PORT = process.env.PORT || 3000, DUR = 30; // DUR = round length in seconds

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function lan() {
  const out = [];
  for (const l of Object.values(os.networkInterfaces()))
    for (const i of l || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/info')) {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ ips: lan(), port: PORT }));
  }
  const url = req.url.split('?')[0], shared = url === '/power.js' || url === '/court.js' || /^\/assets\/[\w-]+\.(svg|woff2)$/.test(url);
  const file = shared ? url.slice(1) : 'index.html';
  fs.readFile(path.join(__dirname, file), (e, d) => {
    if (e) { res.writeHead(shared ? 404 : 500); return res.end(file + ' missing'); }
    const type = TYPES[path.extname(file)];
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': url.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache' });
    res.end(d);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const bcast = (r, m, except) => r.players.forEach(p => p.ws !== except && send(p.ws, m));
const pub = r => ({
  code: r.code, max: r.max, dur: r.dur, state: r.state, turn: r.turn, host: r.host,
  mode: r.mode, power: r.power, hoop: r.hoop, now: Date.now(),
  players: r.players.map(p => ({ id: p.id, name: p.name, score: p.score, gone: p.gone, effects: p.effects, lastShot: p.lastShot,
    shots: p.shots, baskets: p.baskets, best: p.best }))
});
const sendRoom = r => bcast(r, { t: 'room', room: pub(r), left: r.left });
const sendPower = r => bcast(r, { t: 'power', power: r.power, now: Date.now(),
  players: r.players.map(p => ({ id: p.id, score: p.score, effects: p.effects })) });

function newCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s;
  do { s = Array.from({ length: 4 }, () => c[Math.random() * c.length | 0]).join(''); } while (rooms.has(s));
  return s;
}

const running = r => r.state === 'count' || r.state === 'play';
const stop = r => { clearInterval(r.iv); clearInterval(r.bv); };

function endGame(r) {
  r.state = 'over'; stop(r);
  if (r.players.every(p => p.gone)) return rooms.delete(r.code);
  sendRoom(r);
}

// one shared basket: the server owns its motion, sent only when the motion changes (see court.js)
function moveHoop(r) {
  r.hoop = Court.retarget(r.hoop, Math.max(0, ...r.players.map(p => p.score)), Date.now());
  bcast(r, { t: 'hoop', hoop: r.hoop });
}

// ball positions are collected and sent together, so traffic stays low with many players
function sendBalls(r) {
  if (!r.balls.length) return;
  bcast(r, { t: 'balls', b: r.balls }); r.balls = [];
}

function beginPlay(r) {
  r.state = 'play'; r.left = r.dur; r.balls = []; r.hoop = Court.create(Date.now());
  r.power = r.mode === 'power' ? PowerBall.create(Date.now()) : null;
  r.iv = setInterval(() => {
    if (--r.left <= 0) endGame(r);
    else {
      bcast(r, { t: 'tick', left: r.left });
      if (r.power) { PowerBall.update(r.power, Date.now()); sendPower(r); }
    }
  }, 1000);
  r.bv = setInterval(() => sendBalls(r), 33);
  sendRoom(r);
}

function startGame(r) {
  stop(r);
  r.state = 'count'; r.turn = 0; r.left = r.dur; r.power = null; r.hoop = null;
  r.players.forEach(p => { p.score = 0; p.effects = {}; p.shot = null; p.lastShot = 0; p.position = null; p.flying = false;
    p.shots = p.baskets = p.streak = p.best = 0; });
  let n = 3;
  sendRoom(r); bcast(r, { t: 'cd', n });
  r.iv = setInterval(() => {
    n--; bcast(r, { t: 'cd', n });
    if (n <= 0) { clearInterval(r.iv); beginPlay(r); }
  }, 1000);
}

function join(ws, r, name) {
  const p = { id: r.nid++, name: String(name || '').trim().slice(0, 12) || 'Player', score: 0, ws, gone: false, token: Math.random().toString(36).slice(2) + Date.now().toString(36) };
  r.players.push(p); ws.room = r; ws.player = p;
  send(ws, { t: 'joined', id: p.id, token: p.token });
  if (r.host == null) r.host = p.id;
  sendRoom(r);
  if (r.players.length >= r.max) startGame(r);
}

function leave(ws) {
  const r = ws.room, p = ws.player;
  if (!r) return;
  ws.room = ws.player = null;
  removeP(r, p);
}
// connection lost: keep the player in the game for 45s so they can reconnect
function drop(ws) {
  const r = ws.room, p = ws.player;
  if (!r || !p || p.ws !== ws) return;
  p.ws = null;
  p.timer = setTimeout(() => removeP(r, p), 45000);
}
// Leaving a running game keeps the seat and score, so the player can come back until the round ends.
function removeP(r, p) {
  if (!r.players.includes(p) || p.gone) return;
  clearTimeout(p.timer); p.ws = null;
  if (r.state === 'lobby') r.players = r.players.filter(q => q !== p); else p.gone = true;
  const live = r.players.filter(q => !q.gone);
  if (!live.length) { if (!running(r)) { stop(r); rooms.delete(r.code); } return; }
  if (r.host === p.id) r.host = live[0].id;
  sendRoom(r);
  if (running(r)) bcast(r, { t: 'notice', msg: p.name + ' left' });
}

// keep-alive: stops proxies (Render, ngrok) from closing idle sockets
setInterval(() => wss.clients.forEach(ws => { if (ws.dead) return ws.terminate(); ws.dead = true; ws.ping(); }), 25000);

wss.on('connection', ws => {
  ws.on('pong', () => ws.dead = false);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const r = ws.room;
    if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, now: Date.now() });
    if (m.t === 'create') {
      if (m.mode != null && !['classic', 'power', 'ghost'].includes(m.mode)) return send(ws, { t: 'err', msg: 'Unknown game mode' });
      leave(ws);
      const room = { code: newCode(), mode: m.mode || 'classic', power: null, max: Math.min(8, Math.max(1, m.max | 0 || 2)), state: 'lobby', turn: 0, left: 0, dur: Math.min(3600, Math.max(5, m.dur | 0 || 30)), host: null, nid: 0, players: [], hoop: null, balls: [] };
      rooms.set(room.code, room);
      join(ws, room, m.name);
    } else if (m.t === 'join') {
      leave(ws);
      const room = rooms.get(String(m.code || '').trim().toUpperCase());
      if (!room) return send(ws, { t: 'err', msg: 'Room not found' });
      if (room.state !== 'lobby') return send(ws, { t: 'err', msg: running(room) ? 'Game already started' : 'That game has ended' });
      join(ws, room, m.name);
    } else if (m.t === 'rejoin') {
      const room = rooms.get(String(m.code || '').toUpperCase());
      const p = room && room.players.find(q => q.token === m.token && (!q.gone || running(room)));
      if (!p) return send(ws, { t: 'err', msg: 'That game has ended. Join or create another room.', expired: true });
      if (ws.player !== p) leave(ws);
      clearTimeout(p.timer);
      if (p.ws && p.ws !== ws) { p.ws.room = p.ws.player = null; try { p.ws.close(); } catch {} }
      const back = p.gone;
      p.ws = ws; p.gone = false; ws.room = room; ws.player = p;
      if (back) { p.flying = false; p.shot = null; }
      if (room.players.find(q => q.id === room.host)?.gone) room.host = p.id;
      send(ws, { t: 'joined', id: p.id, token: p.token });
      if (!back) return send(ws, { t: 'room', room: pub(room), left: room.left });
      sendRoom(room);
      bcast(room, { t: 'notice', msg: p.name + ' is back' }, ws);
    } else if (!r) return;
    else if (m.t === 'start' && r.state === 'lobby') { // anyone in the room can start; it does not have to be full
      if (r.players.length < 2) return send(ws, { t: 'err', msg: 'Need at least 2 players' });
      startGame(r);
    }
    else if (m.t === 'restart' && r.state === 'over' && ws.player.id === r.host) {
      r.players = r.players.filter(p => !p.gone);
      if (r.players.length < Math.min(2, r.max)) return send(ws, { t: 'err', msg: 'Need at least 2 players' });
      startGame(r);
    } else if (m.t === 'ball' && r.state === 'play') {
      if (![m.x, m.y, m.a].every(Number.isFinite)) return send(ws, { t: 'err', msg: 'Invalid ball position' });
      ws.player.position = { x: m.x, y: m.y };
      // u, v: place relative to the hoop in rim radii; k: which throw; n: server time at which the ball was there
      const now = Date.now(), num = (n, or) => Number.isFinite(n) ? n : or;
      if (r.balls.length < 200) r.balls.push([ws.player.id, m.x, m.y, m.a, num(m.u, 99), num(m.v, 99), num(m.k, 0),
        Math.round(Math.min(now + 200, Math.max(now - 1000, num(m.n, now))))]);
    } else if (m.t === 'ready' && r.state === 'play') {
      const p = ws.player;
      if (p.shot && !p.shot.scored) p.streak = 0;
      p.flying = false; p.shot = null;
    } else if (m.t === 'shot' && r.state === 'play') {
      const p = ws.player;
      if (p.flying || !Number.isSafeInteger(m.shot) || m.shot <= p.lastShot) return send(ws, { t: 'err', msg: 'Invalid shot' });
      p.lastShot = m.shot; p.shot = { id: m.shot, scored: false }; p.flying = true; p.shots++;
    } else if (m.t === 'collect' && r.state === 'play' && r.power) {
      const p = ws.player, pickup = r.power.pickups.find(q => q.id === m.id), now = Date.now();
      if (!pickup || pickup.expires <= now) return send(ws, { t: 'notice', msg: 'That power ball is no longer available' });
      if (![m.w, m.h].every(n => Number.isFinite(n) && n > 0 && n <= 16384)) return send(ws, { t: 'notice', msg: 'Invalid court dimensions' });
      const near = p.position && PowerBall.touches(pickup, p.position, m.w, m.h, now);
      if (m.source !== 'hit' || !p.flying || !near) return send(ws, { t: 'notice', msg: 'Hit a falling power-up with your basketball to collect it' });
      const type = PowerBall.collect(r.power, p, m.id, now);
      if (type) { sendPower(r); bcast(r, { t: 'pickup', id: p.id, type }); }
    } else if (m.t === 'score' && r.state === 'play') {
      const p = ws.player;
      if (!p.shot || p.shot.id !== m.shot || p.shot.scored) return send(ws, { t: 'notice', msg: 'This shot has already ended' });
      p.shot.scored = true; p.baskets++; p.best = Math.max(p.best, ++p.streak);
      const points = r.power ? PowerBall.score(p, Date.now()) : (p.score++, 1);
      bcast(r, { t: 'score', id: p.id, score: p.score, points, streak: p.streak });
      moveHoop(r);
      if (r.power) sendPower(r);
    } else if (m.t === 'leave') leave(ws);
  });
  ws.on('close', () => drop(ws));
});

server.listen(PORT, '0.0.0.0', () => {
  const port = server.address().port;
  console.log('Basketball rush server running. Open one of these on every device:');
  console.log('  http://localhost:' + port);
  lan().forEach(ip => console.log('  http://' + ip + ':' + port));
});
