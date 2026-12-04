const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, DUR = 30, ROUNDS = 1; // ROUNDS = turns each player gets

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
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
const bcast = (r, m, except) => r.players.forEach(p => p.ws !== except && send(p.ws, m));
const pub = r => ({
  code: r.code, max: r.max, state: r.state, turn: r.turn, host: r.host,
  players: r.players.map(p => ({ id: p.id, name: p.name, score: p.score, gone: p.gone }))
});
const sendRoom = r => bcast(r, { t: 'room', room: pub(r), left: r.left });
const cur = r => r.players[r.turn % r.players.length];

function newCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s;
  do { s = Array.from({ length: 4 }, () => c[Math.random() * c.length | 0]).join(''); } while (rooms.has(s));
  return s;
}

function advance(r) {
  const n = r.players.length;
  while (r.turn < n * ROUNDS && r.players[r.turn % n].gone) r.turn++;
  if (r.turn >= n * ROUNDS) { r.state = 'over'; clearInterval(r.iv); }
  else r.left = DUR;
  sendRoom(r);
}

function startGame(r) {
  r.state = 'play'; r.turn = 0; r.players.forEach(p => p.score = 0);
  clearInterval(r.iv);
  r.iv = setInterval(() => {
    if (--r.left <= 0) { r.turn++; advance(r); } else bcast(r, { t: 'tick', left: r.left });
  }, 1000);
  advance(r);
}

function join(ws, r, name) {
  const p = { id: r.nid++, name: String(name || '').trim().slice(0, 12) || 'Player', score: 0, ws, gone: false };
  r.players.push(p); ws.room = r; ws.player = p;
  send(ws, { t: 'joined', id: p.id });
  if (r.host == null) r.host = p.id;
  sendRoom(r);
  if (r.players.length >= r.max) startGame(r);
}

function leave(ws) {
  const r = ws.room, p = ws.player;
  if (!r) return;
  ws.room = ws.player = null;
  if (r.state === 'lobby') r.players = r.players.filter(q => q !== p); else p.gone = true;
  const live = r.players.filter(q => !q.gone);
  if (!live.length) { clearInterval(r.iv); rooms.delete(r.code); return; }
  if (r.host === p.id) r.host = live[0].id;
  if (r.state === 'play' && cur(r) === p) { r.turn++; advance(r); } else sendRoom(r);
}

wss.on('connection', ws => {
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const r = ws.room;
    if (m.t === 'create') {
      leave(ws);
      const room = { code: newCode(), max: Math.min(8, Math.max(2, m.max | 0)), state: 'lobby', turn: 0, left: 0, host: null, nid: 0, players: [] };
      rooms.set(room.code, room);
      join(ws, room, m.name);
    } else if (m.t === 'join') {
      leave(ws);
      const room = rooms.get(String(m.code || '').trim().toUpperCase());
      if (!room) return send(ws, { t: 'err', msg: 'Room not found' });
      if (room.state !== 'lobby') return send(ws, { t: 'err', msg: 'Game already started' });
      join(ws, room, m.name);
    } else if (!r) return;
    else if (m.t === 'start' && r.state === 'lobby' && ws.player.id === r.host && r.players.length >= 2) startGame(r);
    else if (m.t === 'restart' && r.state === 'over' && ws.player.id === r.host) {
      r.players = r.players.filter(p => !p.gone);
      if (r.players.length < 2) return send(ws, { t: 'err', msg: 'Need at least 2 players' });
      startGame(r);
    } else if (m.t === 'ball' && r.state === 'play' && cur(r) === ws.player)
      bcast(r, { t: 'ball', x: +m.x, y: +m.y, a: +m.a, h: +m.h }, ws);
    else if (m.t === 'score' && r.state === 'play' && cur(r) === ws.player) {
      ws.player.score++;
      bcast(r, { t: 'score', id: ws.player.id, score: ws.player.score });
    } else if (m.t === 'leave') leave(ws);
  });
  ws.on('close', () => leave(ws));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Basketball rush server running. Open one of these on every device:');
  console.log('  http://localhost:' + PORT);
  lan().forEach(ip => console.log('  http://' + ip + ':' + PORT));
});
