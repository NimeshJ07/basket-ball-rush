const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, DUR = 30; // DUR = round length in seconds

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
  fs.readFile(path.join(__dirname, 'index.html'), (e, d) => {
    if (e) { res.writeHead(500); return res.end('index.html missing'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(d);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const bcast = (r, m, except) => r.players.forEach(p => p.ws !== except && send(p.ws, m));
const pub = r => ({
  code: r.code, max: r.max, dur: r.dur, state: r.state, turn: r.turn, host: r.host,
  players: r.players.map(p => ({ id: p.id, name: p.name, score: p.score, gone: p.gone }))
});
const sendRoom = r => bcast(r, { t: 'room', room: pub(r), left: r.left });

function newCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s;
  do { s = Array.from({ length: 4 }, () => c[Math.random() * c.length | 0]).join(''); } while (rooms.has(s));
  return s;
}

function endGame(r) { r.state = 'over'; clearInterval(r.iv); clearInterval(r.hiv); sendRoom(r); }

// One shared hoop: the server only sends its motion parameters (phase, speed, size, time).
// Every screen computes the exact same smooth position from the synced clock.
function sendHoop(r) {
  const now = Date.now(), o = r.hp, live = r.players.filter(p => !p.gone).length || 1;
  const sc = r.players.reduce((a, p) => a + p.score, 0) / live;
  r.hp = { ph: o ? o.ph + o.f * (now - o.ts) / 1000 : 0, f: 1.6 + Math.min(sc, 8) * 0.25, amp: Math.min(0.17, 0.03 + sc * 0.02), ts: now };
  bcast(r, { t: 'hp', ...r.hp });
}

function beginPlay(r) {
  r.state = 'play'; r.left = r.dur;
  r.iv = setInterval(() => {
    if (--r.left <= 0) endGame(r); else bcast(r, { t: 'tick', left: r.left });
  }, 1000);
  r.hp = null; sendHoop(r);
  sendRoom(r);
}

function startGame(r) {
  clearInterval(r.iv); clearInterval(r.hiv);
  r.state = 'count'; r.turn = 0; r.left = r.dur;
  r.players.forEach(p => p.score = 0);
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
// connection lost: keep the seat for 45s so the player can reconnect
function drop(ws) {
  const r = ws.room, p = ws.player;
  if (!r || !p || p.ws !== ws) return;
  p.ws = null;
  p.timer = setTimeout(() => removeP(r, p), 45000);
}
function removeP(r, p) {
  if (!r.players.includes(p) || p.gone) return;
  clearTimeout(p.timer); p.ws = null;
  if (r.state === 'lobby') r.players = r.players.filter(q => q !== p); else p.gone = true;
  const live = r.players.filter(q => !q.gone);
  if (!live.length) { clearInterval(r.iv); clearInterval(r.hiv); rooms.delete(r.code); return; }
  if (r.host === p.id) r.host = live[0].id;
  sendRoom(r);
}

// keep-alive: stops proxies (Render, ngrok) from closing idle sockets
setInterval(() => wss.clients.forEach(ws => { if (ws.dead) return ws.terminate(); ws.dead = true; ws.ping(); }), 25000);

wss.on('connection', ws => {
  ws.on('pong', () => ws.dead = false);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'ping') return send(ws, { t: 'pong', c: m.c, s: Date.now() });
    const r = ws.room;
    if (m.t === 'create') {
      leave(ws);
      const room = { code: newCode(), max: Math.min(8, Math.max(2, m.max | 0)), state: 'lobby', turn: 0, left: 0, dur: Math.min(3600, Math.max(5, m.dur | 0 || 30)), host: null, nid: 0, players: [] };
      rooms.set(room.code, room);
      join(ws, room, m.name);
    } else if (m.t === 'join') {
      leave(ws);
      const room = rooms.get(String(m.code || '').trim().toUpperCase());
      if (!room) return send(ws, { t: 'err', msg: 'Room not found' });
      if (room.state !== 'lobby') return send(ws, { t: 'err', msg: 'Game already started' });
      join(ws, room, m.name);
    } else if (m.t === 'rejoin') {
      const room = rooms.get(String(m.code || '').toUpperCase());
      const p = room && room.players.find(q => q.token === m.token && !q.gone);
      if (!p) return send(ws, { t: 'err', msg: 'Session expired. Join again.', expired: true });
      clearTimeout(p.timer);
      if (p.ws && p.ws !== ws) { p.ws.room = p.ws.player = null; try { p.ws.close(); } catch {} }
      p.ws = ws; ws.room = room; ws.player = p;
      send(ws, { t: 'joined', id: p.id, token: p.token });
      send(ws, { t: 'room', room: pub(room), left: room.left });
    } else if (!r) return;
    else if (m.t === 'start' && r.state === 'lobby' && ws.player.id === r.host && r.players.length >= 2) startGame(r);
    else if (m.t === 'restart' && r.state === 'over' && ws.player.id === r.host) {
      r.players = r.players.filter(p => !p.gone);
      if (r.players.length < 2) return send(ws, { t: 'err', msg: 'Need at least 2 players' });
      startGame(r);
    } else if (m.t === 'hit' && r.state === 'play') {
      const q = r.players.find(p => p.id === m.to);
      if (q) send(q.ws, { t: 'hit', from: ws.player.id, vx: +m.vx, vy: +m.vy });
    } else if (m.t === 'ball' && r.state === 'play') {
      bcast(r, { t: 'ball', id: ws.player.id, x: +m.x, y: +m.y, a: +m.a, f: +m.f, vx: +m.vx, vy: +m.vy }, ws);
    } else if (m.t === 'score' && r.state === 'play') {
      ws.player.score++;
      bcast(r, { t: 'score', id: ws.player.id, score: ws.player.score });
      sendHoop(r);
    } else if (m.t === 'leave') leave(ws);
  });
  ws.on('close', () => drop(ws));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Basketball rush server running. Open one of these on every device:');
  console.log('  http://localhost:' + PORT);
  lan().forEach(ip => console.log('  http://' + ip + ':' + PORT));
});
