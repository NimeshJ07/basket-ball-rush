// Rules shared by the server and every client: where the hoop is, and when a shot counts.
(function (root) {
  'use strict';
  const REST = 0.4, EASE = 2.107; // resting height (fraction of screen height), and how fast the swing grows per second

  // The hoop is a formula of the server clock, so it moves smoothly on every device without streaming positions.
  const swing = (h, s) => h.to + (h.amp - h.to) * Math.exp(-EASE * s);
  const secs = (h, now) => Math.max(0, (now - h.t) / 1000);
  function create(now) { return { t: now, phase: 0, rate: 1.6, amp: 0.03, to: 0.03 }; }
  function heightAt(h, now) {
    const s = secs(h, now);
    return REST + Math.sin(h.phase + h.rate * s) * swing(h, s);
  }
  // Faster and wider as the leading score rises, continuing from wherever the hoop is right now.
  function retarget(h, top, now) {
    const s = secs(h, now), level = Math.min(8, Math.max(0, top));
    return { t: now, phase: (h.phase + h.rate * s) % (Math.PI * 2), rate: 1.6 + level * 0.25,
      amp: swing(h, s), to: Math.min(0.17, 0.03 + level * 0.02) };
  }

  const newNet = () => ({ rel: null, inside: false, counted: false });
  // Follows a ball through the hoop. All tests use the ball's position relative to the moving hoop.
  // The net holds the ball sideways, and the shot counts only when the ball is well inside it.
  // Returns true once, at the moment the basket counts.
  function passNet(net, ball, hoop, r) {
    const was = net.rel, rel = net.rel = ball.y - hoop.y, dx = ball.x - hoop.x;
    if (!net.inside) {
      if (net.counted || was == null || was >= 0 || rel < 0 || Math.abs(dx) >= hoop.R - r * 0.8) return false;
      net.inside = true;
    }
    if (rel < 0 || rel > hoop.R * 1.6) { net.inside = false; return false; }
    const room = hoop.R - r;
    if (Math.abs(dx) > room) { ball.x = hoop.x + Math.sign(dx) * room; ball.vx *= -0.2; }
    ball.vx *= 0.96;
    ball.vy = hoop.vy + (ball.vy - hoop.vy) * 0.98;
    if (net.counted || rel < hoop.R * 0.8) return false;
    return net.counted = true;
  }

  const api = { create, heightAt, retarget, newNet, passNet };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Court = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
