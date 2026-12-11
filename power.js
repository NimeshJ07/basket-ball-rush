(function (root) {
  'use strict';
  const types = {
    fire: { name: 'Fire', color: '#ff7138', mark: 'F', duration: 10000, weight: 25 },
    boost: { name: 'Boost', color: '#ffe467', mark: 'B', duration: 7000, weight: 22 },
    freeze: { name: 'Freeze', color: '#85deff', mark: 'I', duration: 10000, weight: 20 },
    golden: { name: 'Golden', color: '#ffd34f', mark: '+10', duration: 0, weight: 5 },
    shield: { name: 'Shield', color: '#a5baff', mark: 'S', duration: 8000, weight: 15 },
    magnet: { name: 'Magnet', color: '#df9bff', mark: 'M', duration: 8000, weight: 13 }
  };
  const active = (player, type, now) => !!player && (player.effects?.[type] || 0) > now;
  function spawn(power, now, random = Math.random) {
    let roll = random() * 100;
    const type = Object.keys(types).find(key => (roll -= types[key].weight) < 0) || 'magnet';
    power.pickups.push({ id: power.nextId++, type, x: 0.12 + random() * 0.5,
      y: 0.52 + random() * 0.24, expires: now + 10000 });
  }
  function create(now, random = Math.random) {
    const power = { pickups: [], nextId: 1, nextSpawn: now + 3000, updated: now };
    spawn(power, now, random); spawn(power, now, random);
    return power;
  }
  function update(power, now, random = Math.random, players = []) {
    const dt = Math.min(1, Math.max(0, (now - power.updated) / 1000));
    power.updated = now;
    power.pickups = power.pickups.filter(p => p.expires > now);
    for (const pickup of power.pickups) {
      const nearby = players.filter(p => !p.gone && p.ws && p.position && active(p, 'magnet', now))
        .map(p => ({ p, distance: Math.hypot(p.position.x - pickup.x, p.position.y - pickup.y) }))
        .filter(p => p.distance < 0.28).sort((a, b) => a.distance - b.distance)[0];
      if (nearby) {
        pickup.x += (nearby.p.position.x - pickup.x) * 0.3 * dt;
        pickup.y += (nearby.p.position.y - pickup.y) * 0.3 * dt;
      }
    }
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
    if (pickup.type === 'golden') player.score += 10;
    else player.effects[pickup.type] = now + types[pickup.type].duration;
    return pickup.type;
  }
  function score(player, players, now) {
    const points = active(player, 'fire', now) ? 3 : 1;
    player.score += points;
    if (active(player, 'freeze', now)) {
      for (const other of players) {
        if (other !== player && !other.gone && !active(other, 'shield', now)) {
          other.effects ||= {};
          other.effects.slow = now + 5000;
        }
      }
      delete player.effects.freeze;
    }
    return points;
  }
  const api = { types, active, create, update, collect, score };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PowerBall = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
