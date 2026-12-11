const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { WebSocketServer } = require('ws');
const PowerBall = require('./power');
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
  const script = req.url.split('?')[0] === '/power.js';
  fs.readFile(path.join(__dirname, script ? 'power.js' : 'index.html'), (e, d) => {
    if (e) { res.writeHead(500); return res.end(script ? 'power.js missing' : 'index.html missing'); }
    res.writeHead(200, { 'Content-Type': script ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8' });
    res.end(d);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const bcast = (r, m, except) => r.players.forEach(p => p.ws !== except && send(p.ws, m));
const pub = r => ({
  code: r.code, max: r.max, dur: r.dur, state: r.state, turn: r.turn, host: r.host,
  mode: r.mode, power: r.power, now: Date.now(),
  players: r.players.map(p => ({ id: p.id, name: p.name, score: p.score, gone: p.gone, effects: p.effects, lastShot: p.lastShot }))
});
const sendRoom = r => bcast(r, { t: 'room', room: pub(r), left: r.left });
const sendPower = r => bcast(r, { t: 'power', power: r.power, now: Date.now(),
  players: r.players.map(p => ({ id: p.id, score: p.score, effects: p.effects })) });

function newCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s;
  do { s = Array.from({ length: 4 }, () => c[Math.random() * c.length | 0]).join(''); } while (rooms.has(s));
  return s;
}

function endGame(r) { r.state = 'over'; clearInterval(r.iv); clearInterval(r.hv); sendRoom(r); }

// one shared basket: the server moves it and every client just follows (height as a fraction of screen height)
function runHoop(r) {
  let phase = 0, amp = 0.03;
  r.hv = setInterval(() => {
    const top = Math.min(8, Math.max(0, ...r.players.map(p => p.score)));
    phase += 0.05 * (1.6 + top * 0.25);
    amp += (Math.min(0.17, 0.03 + top * 0.02) - amp) * 0.1;
    bcast(r, { t: 'hoop', h: +(0.4 + Math.sin(phase) * amp).toFixed(4) });
  }, 50);
}

function beginPlay(r) {
  r.state = 'play'; r.left = r.dur;
  r.power = r.mode === 'power' ? PowerBall.create(Date.now()) : null;
  r.iv = setInterval(() => {
    if (--r.left <= 0) endGame(r);
    else {
      bcast(r, { t: 'tick', left: r.left });
      if (r.power) { PowerBall.update(r.power, Date.now()); sendPower(r); }
    }
  }, 1000);
  runHoop(r);
  sendRoom(r);
}

function startGame(r) {
  clearInterval(r.iv); clearInterval(r.hv);
  r.state = 'count'; r.turn = 0; r.left = r.dur; r.power = null;
  r.players.forEach(p => { p.score = 0; p.effects = {}; p.shot = null; p.lastShot = 0; p.position = null; p.flying = false; });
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
  if (!live.length) { clearInterval(r.iv); clearInterval(r.hv); rooms.delete(r.code); return; }
  if (r.host === p.id) r.host = live[0].id;
  sendRoom(r);
}

// keep-alive: stops proxies (Render, ngrok) from closing idle sockets
setInterval(() => wss.clients.forEach(ws => { if (ws.dead) return ws.terminate(); ws.dead = true; ws.ping(); }), 25000);

wss.on('connection', ws => {
  ws.on('pong', () => ws.dead = false);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const r = ws.room;
    if (m.t === 'ping') return send(ws, { t: 'pong' });
    if (m.t === 'create') {
      if (m.mode != null && !['classic', 'power', 'ghost'].includes(m.mode)) return send(ws, { t: 'err', msg: 'Unknown game mode' });
      leave(ws);
      const room = { code: newCode(), mode: m.mode || 'classic', power: null, max: Math.min(8, Math.max(1, m.max | 0 || 2)), state: 'lobby', turn: 0, left: 0, dur: Math.min(3600, Math.max(5, m.dur | 0 || 30)), host: null, nid: 0, players: [] };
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
      if (r.players.length < Math.min(2, r.max)) return send(ws, { t: 'err', msg: 'Need at least 2 players' });
      startGame(r);
    } else if (m.t === 'ball' && r.state === 'play') {
      if (![m.x, m.y, m.a].every(Number.isFinite)) return send(ws, { t: 'err', msg: 'Invalid ball position' });
      ws.player.position = { x: m.x, y: m.y };
      bcast(r, { t: 'ball', id: ws.player.id, x: m.x, y: m.y, a: m.a }, ws);
    } else if (m.t === 'ready' && r.state === 'play' && r.power) {
      ws.player.flying = false; ws.player.shot = null;
    } else if (m.t === 'shot' && r.state === 'play' && r.power) {
      const p = ws.player;
      if (p.flying || !Number.isSafeInteger(m.shot) || m.shot <= p.lastShot) return send(ws, { t: 'err', msg: 'Invalid shot' });
      p.lastShot = m.shot; p.shot = { id: m.shot, scored: false }; p.flying = true;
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
      if (r.power) {
        if (!p.shot || p.shot.id !== m.shot || p.shot.scored) return send(ws, { t: 'notice', msg: 'This shot has already ended' });
        p.shot.scored = true;
      }
      const points = r.power ? PowerBall.score(p, Date.now()) : (p.score++, 1);
      bcast(r, { t: 'score', id: p.id, score: p.score, points });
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
