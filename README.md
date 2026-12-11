# Basketball rush

Run `npm start`, then open the displayed address on each device. The host chooses the player count, round length, and mode. Classic Mode remains the default.

## Power Ball Mode

Select **Power Ball Mode** before creating a room. Everyone in the room uses the same mode, including on replay and reconnect.

Two power balls appear when play starts. Another appears every 3 seconds, up to 3 on court. Each pickup disappears after 10 seconds. Tap one while your basketball is idle, or hit it with a shot. The server awards a contested pickup to the first successful collector. Court pickups use compact 30px icons (flame, lightning, snowflake, gem, shield, and magnet) with a shrinking expiry ring instead of large badges and text labels. Tap targets remain generous. Active ability names and countdowns remain in the status bar; powered basketballs retain their letter labels and effects.

| Ball | Spawn chance | Ability |
| --- | --- | --- |
| Fire (F) | 25% | Baskets score 3 points instead of 1 for 10 seconds; flame aura and moving fire trail. |
| Boost (B) | 22% | 20% more horizontal launch speed and 25% more upward launch speed for 7 seconds, capped to keep the ball on screen. |
| Freeze (I) | 20% | The next basket within 10 seconds slows unshielded opponents' ball movement by 40% for 5 seconds. Consumed on scoring. |
| Golden (+10) | 5% | Instantly adds 10 points to the collector, once. |
| Shield (S) | 15% | Prevents opponent-ball collisions and new Freeze attacks for 8 seconds. Does not remove an existing slowdown or bypass the rim/backboard. |
| Magnet (M) | 13% | For 8 seconds, attracts nearby pickups toward the closest holder and gently pulls nearby descending loose rebounds toward their launch location. |

This game has no walking, jumping, or tackling avatars: Boost and Freeze therefore affect basketball movement, and Shield affects ball-to-ball blocks. Different abilities can coexist. Collecting the same ability refreshes its duration rather than multiplying its strength. Fire must still be active when the basket is scored. Timers use the server clock and continue during disconnection; every replay clears all abilities, scores, and pickups.

## Validation

- `npm run build`: checks server and shared-rule JavaScript syntax.
- `npm test`: tests spawn weights, expiry boundaries, all abilities, browser controls/physics/rendering paths, and live HTTP/WebSocket games including contested collection, score deduplication, reconnects, replays, and Classic behavior. Tests use an isolated OS-assigned port and Node's built-in test runner; no extra packages are required.
