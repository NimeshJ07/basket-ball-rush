const test = require('node:test'), assert = require('node:assert');
const Court = require('../court');

test('hoop motion continues without a jump when the score changes', () => {
  let h = Court.create(0);
  for (let top = 1; top <= 10; top++) {
    const now = top * 1700, next = Court.retarget(h, top, now);
    assert.ok(Math.abs(Court.heightAt(h, now) - Court.heightAt(next, now)) < 1e-9);
    h = next;
  }
  for (let t = 17000; t < 40000; t += 16) {
    const y = Court.heightAt(h, t);
    assert.ok(y > 0.22 && y < 0.58);
  }
});

const r = 20, STEP = 1 / 240;
// drop a ball from above the hoop while the hoop moves at a constant speed
function drop({ dx = 0, vx = 0, vy = 300, hoopVy = 0, from = -60 }) {
  const hoop = { x: 500, y: 400, R: r * 1.55, vy: hoopVy }, ball = { x: 500 + dx, y: 400 + from, vx, vy }, net = Court.newNet();
  let count = 0, at = null, side = 0;
  for (let i = 0; i < 400; i++) {
    hoop.y += hoopVy * STEP; ball.vy += 2700 * STEP; ball.x += ball.vx * STEP; ball.y += ball.vy * STEP;
    if (Court.passNet(net, ball, hoop, r)) { count++; at = ball.y - hoop.y; }
    if (net.inside) side = Math.max(side, Math.abs(ball.x - hoop.x));
  }
  return { count, at, side, R: hoop.R };
}

test('a ball through the rim counts exactly once, whichever way the hoop is moving', () => {
  for (const hoopVy of [-480, -200, 0, 200, 480])
    for (const dx of [-8, 0, 8]) assert.strictEqual(drop({ hoopVy, dx }).count, 1, `hoopVy ${hoopVy} dx ${dx}`);
});

test('the basket counts only when the ball is visibly inside the net', () => {
  const s = drop({ vx: 500, dx: -65 });
  assert.strictEqual(s.count, 1);
  assert.ok(s.at >= s.R * 0.8);
  assert.ok(s.side <= s.R - r + 1e-6, 'the net must hold the ball');
});

test('balls that miss the rim opening never count', () => {
  assert.strictEqual(drop({ dx: 30 }).count, 0);
  assert.strictEqual(drop({ dx: -45, hoopVy: -480 }).count, 0);
});

test('a ball already below the rim does not count when the hoop moves', () => {
  assert.strictEqual(drop({ from: 25, vy: 0, hoopVy: -480 }).count, 0);
  assert.strictEqual(drop({ from: 60, vy: 0, hoopVy: 480 }).count, 0);
});
