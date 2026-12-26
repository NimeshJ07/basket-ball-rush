const test = require('node:test'), assert = require('node:assert');
const { spawn } = require('node:child_process'), path = require('node:path');
const { WebSocket } = require('ws');
const PORT = 4137;
let server;

test.before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT } });
  await new Promise(done => server.stdout.once('data', done));
});
test.after(() => server.kill());

async function client() {
  const ws = new WebSocket('ws://127.0.0.1:' + PORT), log = [], waits = [];
  ws.on('message', raw => { const m = JSON.parse(raw); log.push(m); for (const w of [...waits]) w(m); });
  await new Promise(done => ws.once('open', done));
  return {
    log, close: () => ws.close(), send: m => ws.send(JSON.stringify(m)),
    wait: (match, ms = 9000) => new Promise((ok, no) => {
      const timer = setTimeout(() => no(new Error('timed out: ' + match)), ms);
      waits.push(function w(m) { if (match(m)) { clearTimeout(timer); waits.splice(waits.indexOf(w), 1); ok(m); } });
    })
  };
}
const state = s => m => m.t === 'room' && m.room.state === s;

async function game({ max = 3, dur = 6 } = {}) {
  const a = await client(), b = await client();
  const lobby = a.wait(state('lobby')), seatA = a.wait(m => m.t === 'joined'); a.send({ t: 'create', name: 'A', max, dur, mode: 'classic' });
  const code = (await lobby).room.code, seat = b.wait(m => m.t === 'joined');
  b.send({ t: 'join', code, name: 'B' });
  return { a, b, code, seatA: await seatA, seat: await seat };
}

test('one player cannot start a room for three; two can, and either may press start', async () => {
  const a = await client(), lobby = a.wait(state('lobby'));
  a.send({ t: 'create', name: 'A', max: 3, dur: 6 });
  const { room } = await lobby, refused = a.wait(m => m.t === 'err');
  a.send({ t: 'start' }); await refused;
  const b = await client(), joined = b.wait(m => m.t === 'joined'), playing = a.wait(state('play'));
  b.send({ t: 'join', code: room.code, name: 'B' }); await joined;
  b.send({ t: 'start' });
  const started = await playing;
  assert.strictEqual(started.room.players.length, 2);
  assert.strictEqual(started.room.max, 3);
  a.close(); b.close();
});

test('a player can leave and rejoin while the game runs, keeping the score', async () => {
  const { a, b, code, seat } = await game(), playing = a.wait(state('play'));
  a.send({ t: 'start' }); await playing;
  const scored = a.wait(m => m.t === 'score'); b.send({ t: 'shot', shot: 1 }); b.send({ t: 'score', shot: 1 }); await scored;
  const gone = a.wait(m => m.t === 'room' && m.room.players[1].gone); b.send({ t: 'leave' }); await gone;
  const back = a.wait(m => m.t === 'room' && !m.room.players[1].gone), mine = b.wait(state('play'));
  b.send({ t: 'rejoin', code, token: seat.token });
  await back;
  assert.strictEqual((await mine).room.players[1].score, 1);
  const moved = a.wait(m => m.t === 'balls');
  b.send({ t: 'ball', x: 0.3, y: 0.5, a: 0 });
  assert.strictEqual((await moved).b[0][0], seat.id);
  a.close(); b.close();
});

test('rejoining is refused once the game has ended', async () => {
  const { a, b, code, seat } = await game({ dur: 5 }), playing = a.wait(state('play'));
  a.send({ t: 'start' }); await playing;
  b.send({ t: 'leave' }); await a.wait(state('over'));
  const refused = b.wait(m => m.t === 'err'); b.send({ t: 'rejoin', code, token: seat.token });
  assert.ok((await refused).expired);
  a.close(); b.close();
});

test('the game keeps running when everyone leaves, and the first to return becomes host', async () => {
  const { a, b, code, seat } = await game({ dur: 6 }), playing = a.wait(state('play'));
  a.send({ t: 'start' }); await playing;
  const gone = b.wait(m => m.t === 'room' && m.room.players[0].gone);
  a.send({ t: 'leave' }); await gone; b.send({ t: 'leave' });
  const back = b.wait(state('play')); b.send({ t: 'rejoin', code, token: seat.token });
  assert.strictEqual((await back).room.host, seat.id);
  a.close(); b.close();
});

test('a basket counts once per throw, and accuracy and streak are kept', async () => {
  const { a, b } = await game({ dur: 6 }), playing = a.wait(state('play'));
  a.send({ t: 'start' }); await playing;
  const over = a.wait(state('over'));
  b.send({ t: 'score', shot: 1 }); // no throw: refused
  for (const [id, hit] of [[1, 1], [2, 1], [3, 0], [4, 1]]) {
    b.send({ t: 'shot', shot: id });
    if (hit) { b.send({ t: 'score', shot: id }); b.send({ t: 'score', shot: id }); }
    b.send({ t: 'ready' });
  }
  const p = (await over).room.players[1];
  assert.deepStrictEqual([p.score, p.shots, p.baskets, p.best], [3, 4, 3, 2]);
  a.close(); b.close();
});

test('art and fonts are served, and nothing outside that folder is', async () => {
  const get = async p => { const r = await fetch('http://127.0.0.1:' + PORT + p); return [r.status, r.headers.get('content-type')]; };
  assert.deepStrictEqual(await get('/assets/court-tall.svg'), [200, 'image/svg+xml']);
  assert.deepStrictEqual(await get('/assets/nunito.woff2'), [200, 'font/woff2']);
  for (const p of ['/server.js', '/package.json', '/assets/..%2fserver.js']) assert.match((await get(p))[1], /html/);
});
