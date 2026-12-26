(function (root) {
  'use strict';
  const types = {
    fire: { name: 'Fire', color: '#ff7138', duration: 10000, weight: 40 },
    boost: { name: 'Boost', color: '#ffe467', duration: 7000, weight: 30 },
    golden: { name: 'Golden', color: '#ffd34f', duration: 10000, weight: 5 },
    shield: { name: 'Shield', color: '#a5baff', duration: 8000, weight: 25 }
  };
  const active = (player, type, now) => !!player && (player.effects?.[type] || 0) > now;
  function spawn(power, now, random = Math.random) {
    let roll = random() * 100;
    const type = Object.keys(types).find(key => (roll -= types[key].weight) < 0) || 'shield';
    power.pickups.push({ id: power.nextId++, type, x: 0.12 + random() * 0.5, expires: now + 10000 });
  }
  // sizes on screen, shared so the server and the player agree on what touches
  const ballRadius = (width, height) => Math.max(16, Math.min(width, height) * 0.05);
  const pickupRadius = (width, height) => ballRadius(width, height) * 0.8;
  function pickupY(pickup, now) {
    const progress = Math.max(0, Math.min(1, 1 - (pickup.expires - now) / 10000));
    return -0.04 + progress * 0.86;
  }
  function touches(pickup, position, width, height, now) {
    const radius = ballRadius(width, height) + pickupRadius(width, height);
    return pickup.expires > now && Math.hypot((position.x - pickup.x) * width,
      (position.y - pickupY(pickup, now)) * height) <= radius;
  }
  function create(now, random = Math.random) {
    const power = { pickups: [], nextId: 1, nextSpawn: now + 3000 };
    spawn(power, now, random); spawn(power, now, random);
    return power;
  }
  function update(power, now, random = Math.random) {
    power.pickups = power.pickups.filter(p => p.expires > now);
    if (now >= power.nextSpawn) {
      if (power.pickups.length < 3) spawn(power, now, random);
      power.nextSpawn = now + 3000;
    }
  }
  function collect(power, player, id, now) {
    const index = power.pickups.findIndex(p => p.id === id && p.expires > now);
    if (index < 0) return null;
    const pickup = power.pickups.splice(index, 1)[0];
    player.effects ||= {};
    player.effects[pickup.type] = now + types[pickup.type].duration;
    return pickup.type;
  }
  function score(player, now) {
    const points = active(player, 'golden', now) ? 5 : active(player, 'fire', now) ? 2 : 1;
    player.score += points;
    return points;
  }
  const api = { types, active, ballRadius, pickupRadius, pickupY, touches, create, update, collect, score };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PowerBall = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
