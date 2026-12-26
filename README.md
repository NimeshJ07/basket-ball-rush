# Basketball rush

Run `npm start`, then open the displayed address on each device. The host chooses the player count, round length, and mode. Classic Mode remains the default.

All modes are played on a rooftop court at sunset. The layout adapts to phones (upright and sideways) and laptops. The two court pictures and the fonts are in `assets/`; balls, hoop and effects are drawn in code. Fonts: Lilita One and Nunito, both under the SIL Open Font License (see `assets/`).

Sounds are made in code with Web Audio. The speaker button turns them off, and the choice is remembered. The result screen shows baskets, accuracy and best streak, counted by the server.

## Ghost Mode

Select **Ghost Mode** when creating a room. Basketballs pass through other players' basketballs without bouncing or blocking each other. Rim, backboard, ceiling, and floor interactions stay unchanged. There are no power-ups, and each basket scores 1 point. The mode applies to everyone in the room and persists on reconnect and replay. Classic and Power Ball collision rules are unchanged.

## Power Ball Mode

Select **Power Ball Mode** before creating a room. Everyone in the room uses the same mode, including on replay and reconnect.

Two power-ups drop from above the screen when play starts. Another drops every 3 seconds, up to 3 on court. They fall smoothly toward the floor and disappear after 10 seconds. Collect one only by hitting it with your basketball during a shot; clicking or tapping a pickup cannot collect it. The server checks the shot state and collision at the pickup's current falling position, awarding a contested pickup to the first successful collector. Pickups are round icons (flame, lightning, star, and shield) with a white ring that shrinks until they expire. Auras and Fire trails appear only after collecting a power and disappear when it expires. Active powers and their countdowns are shown under the scores.

| Ball | Spawn chance | Ability |
| --- | --- | --- |
| Fire (+2) | 40% | Each made basket adds 2 points for 10 seconds; flame aura and moving fire trail. |
| Boost (B) | 30% | 20% more horizontal launch speed and 25% more upward launch speed for 7 seconds, capped to keep the ball on screen. |
| Golden (+5) | 5% | Each made basket adds 5 points for 10 seconds. Collecting it or missing a shot awards no points. |
| Shield (S) | 25% | Prevents opponent-ball collisions for 8 seconds. Does not bypass the rim/backboard. |

This game has no walking, jumping, or tackling avatars: Boost affects basketball movement, and Shield affects ball-to-ball blocks. Different abilities can coexist. Collecting the same ability refreshes its duration rather than multiplying its strength. Golden takes priority over Fire: a basket awards 5, not 7 points, while both are active. Fire or Golden must still be active when the basket is scored; otherwise a basket awards the normal 1 point. Timers use the server clock and continue during disconnection; every replay clears all abilities, scores, and pickups.

## Rooms

- **Starting early:** once 2 players have joined, anyone in the lobby can press **Start now**. A full room still starts by itself.
- **Leaving and returning:** **Leave** is available during a game. The seat and score are kept, and the menu shows **Rejoin game** until the round ends. The same applies if the connection drops. After the round ends the seat is released.

## How it stays smooth

- The hoop is a formula of the server clock (`court.js`), so every device computes the same position itself.
- Ball positions are sent together about 30 times a second and shown 120 ms in the past, gliding between known points.
- The court is painted once on a separate canvas, balls and glows are reused images, and slow devices drop resolution before frame rate.

## When a basket counts

Each throw can score once, and the server refuses a score without a throw. The ball must enter the rim from above and go well inside the net, measured against the moving hoop. The net holds the ball sideways while it falls through, so a counted basket always looks like one. Other players' balls are drawn relative to the rim as their owner saw them.

## Validation

- `npm run build`: checks server and shared-rule JavaScript syntax.
- `npm test`: tests hoop motion, basket detection with a moving hoop, starting early, leaving and rejoining, shot statistics, and file serving. Uses Node's built-in runner.
