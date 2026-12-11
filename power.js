(function (root) {
  'use strict';
  const types = {
    fire: { name: 'Fire', color: '#ff7138', mark: '+2', duration: 10000, weight: 40 },
    boost: { name: 'Boost', color: '#ffe467', mark: 'B', duration: 7000, weight: 30 },
    golden: { name: 'Golden', color: '#ffd34f', mark: '+5', duration: 10000, weight: 5 },
    shield: { name: 'Shield', color: '#a5baff', mark: 'S', duration: 8000, weight: 25 }
  };
  const active = (player, type, now) => !!player && (player.effects?.[type] || 0) > now;
  function spawn(power, now, random = Math.random) {
    let roll = random() * 100;
    const type = Object.keys(types).find(key => (roll -= types[key].weight) < 0) || 'shield';
    power.pickups.push({ id: power.nextId++, type, x: 0.12 + random() * 0.5,
      y: 0.52 + random() * 0.24, expires: now + 10000 });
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
  const api = { types, active, create, update, collect, score };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PowerBall = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
