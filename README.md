# Basketball rush

Run `npm start`, then open the displayed address on each device. The host chooses the player count, round length, and mode. Classic Mode remains the default.

All modes feature an indoor arena with overhead lights, crowd silhouettes, teal-and-amber trim, and a wooden court. Background artwork is generated locally, cached for smooth rendering, and rebuilt on canvas resize; no image downloads are needed.

## Ghost Mode

Select **Ghost Mode** when creating a room. Basketballs pass through other players' basketballs without bouncing or blocking each other. Rim, backboard, ceiling, and floor interactions stay unchanged. There are no power-ups, and each basket scores 1 point. The mode applies to everyone in the room and persists on reconnect and replay. Classic and Power Ball collision rules are unchanged.

## Power Ball Mode

Select **Power Ball Mode** before creating a room. Everyone in the room uses the same mode, including on replay and reconnect.

Two power-ups drop from above the screen when play starts. Another drops every 3 seconds, up to 3 on court. They fall smoothly toward the floor and disappear after 10 seconds. Collect one only by hitting it with your basketball during a shot; clicking or tapping a pickup cannot collect it. The server checks the shot state and collision at the pickup's current falling position, awarding a contested pickup to the first successful collector. Pickups use compact 30px icons (flame, lightning, gem, and shield) with a shrinking expiry ring. Your basketball keeps its original appearance with no letters or numbers; auras and Fire trails appear only after collecting the corresponding power and disappear when it expires. Active ability names and countdowns remain in the status bar.

| Ball | Spawn chance | Ability |
| --- | --- | --- |
| Fire (+2) | 40% | Each made basket adds 2 points for 10 seconds; flame aura and moving fire trail. |
| Boost (B) | 30% | 20% more horizontal launch speed and 25% more upward launch speed for 7 seconds, capped to keep the ball on screen. |
| Golden (+5) | 5% | Each made basket adds 5 points for 10 seconds. Collecting it or missing a shot awards no points. |
| Shield (S) | 25% | Prevents opponent-ball collisions for 8 seconds. Does not bypass the rim/backboard. |

This game has no walking, jumping, or tackling avatars: Boost affects basketball movement, and Shield affects ball-to-ball blocks. Different abilities can coexist. Collecting the same ability refreshes its duration rather than multiplying its strength. Golden takes priority over Fire: a basket awards 5, not 7 points, while both are active. Fire or Golden must still be active when the basket is scored; otherwise a basket awards the normal 1 point. Timers use the server clock and continue during disconnection; every replay clears all abilities, scores, and pickups.

## Validation

- `npm run build`: checks server and shared-rule JavaScript syntax.
- `npm test`: tests synchronized falling positions, desktop/mobile collision geometry, rejection of taps and idle/distant collection, contested pickups, score deduplication, basket-only Golden/Fire points, compact rendering, effect expiry, and label-free basketballs. Tests use Node's built-in runner with simulated server/browser environments; no extra packages are required.
