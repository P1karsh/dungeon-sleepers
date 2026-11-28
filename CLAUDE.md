# Dungeon Sleepers: project brief

Read `dungeon-sleepers.html` first. It's a single-file prototype (HTML, CSS and vanilla JS, no build step). This brief explains the idea behind it and where I want it to go.

## What it is
A cooperative pixel-art game for a hackathon (HackTheBurgh) that links focus and sleep. It combines two earlier ideas: "Procrastination Dungeon" (tasks as monsters you defeat in focus sessions) and "Sleep Heist" (friends' bedtimes affect a shared outcome). The sleep side should get a bit more emphasis than the dungeon side.

## The problem it tackles
Procrastination and poor sleep feed each other, especially for students. The game makes that link visible and a little fun, using friendly peer accountability instead of guilt.

## Core loop
1. **Day (Dungeon):** each task is a monster with HP equal to its estimated minutes. A focus session (25 min) damages the targeted monster.
2. **Night (Camp):** set a bedtime and press "Lights out". On time means within 30 minutes of the bedtime. The party camps around a shared fire.
3. **Morning:** "Wake up" shows a recap and sets tomorrow's state:
   - on time: hero is rested (100% energy)
   - late: hero is tired (60% damage)
   - all 4 campers on time: camp bonus of +20% damage
   - the fire size reflects how many people slept on time

## Design principles (please keep these)
- **Only last night counts.** There are no streaks that punish one bad night.
- **Never reward sleeping less.** Rewards are about consistency, not extremes.
- **Friendly, not guilt-based.** Late friends cost the group a bonus, but the tone stays light and funny.
- **Demoable in a weekend:** the bedtime check-in is a button with a timestamp, with no sleep sensors. A demo mode (5-second sessions and a forced on-time/late option) exists so judges can see the whole loop quickly.

## Visual style
Pixel art drawn on canvas from string-grid sprites, with a dreamy night palette (purple, pink, mint, ember orange) and fonts Press Start 2P and VT323. The same style as my personal memory-bank website. There is a light "dawn" theme for light mode.

## Current state
- **World:** a pseudo-3D (3/4 view) tile engine on canvas, inspired by the Mystery Dungeon games: walls with raised tops and front faces, contact shadows, row-by-row depth sorting, stepped pixel lighting, and fog of war (a room lights up fully when you enter it, corridors only nearby). The canvas is drawn small and scaled up by a whole number so pixels stay crisp.
- **Camp hub:** a walkable map with the task board, cave mouth (pick a dungeon), four tents, the campfire, a signpost (camp and friends) and a pond (hero editor). Sky and darkness follow the real clock, and the fire lights more of the camp the more people slept on time.
- **Dungeons:** each task is a dungeon. Its theme (Mossy Burrow, Hushed Halls, Echo Cave, Spore Grove, Bone Stairs) comes from its monster type. Floors are generated from a seed (rooms on a 3x2 grid joined by corridors), with a minimap, a floor banner, dream shards to pick up and harmless "distraction" minions (Ping Bat, Doomscroll Slime, Snack Ghost) to shoo away. Campmates follow you as a party, and you swap places when you walk into one. Tap-to-walk pathfinding and a "Find boss" auto-walk.
- **Focus = boss fight:** bump the boss to start a 25-minute session (focus card, optional calm screen, retreat). Each hit uses the rested/tired multiplier, the camp bonus and a party bonus of +10% per campmate focusing at the same time (max +30%). A boss that survives flees and leaves stairs to the next floor (task.floor). The fight stores its end time, so it survives reloads and background tabs.
- **Levels and the story:** every floor cleared (a focus session that lands, whether the boss flees or is defeated) is a level. Each level turns up the next of 10 artifacts (`ARTIFACTS` in the game file), the lost belongings of Wren, the camp's old Keeper of the Night Lantern, who went down chasing "just one more floor". The text is in one list so it's easy to rewrite. After the 10th, the Campfire reveals it is Wren (`STORY_ENDING`). A Journal panel rereads found artifacts. Levels keep counting after the story ends. Your level shows in the HUD and to campmates, and finds go in the camp log.
- **Hero editor:** a 16x16 pixel editor (pen, eraser, fill, mirror, undo, presets). Sprites are 256 hex digits indexing a fixed 16-colour palette, and they sync to campmates.
- **Night and morning:** Lights out sends you to your tent. On-time campers sleep in their tents with z's, late ones stay up with a glowing phone. Wake up plays a dawn cutscene with recap lines from the campfire in a dialogue box. On time = from 3 hours before bedtime up to 30 minutes after. Optional bedtime reminder 30 minutes before.
- "Last 7 nights" chart in the Night panel (display only), sound effects and lullabies (camp and dungeon) from Web Audio, off by default. All motion is reduced under `prefers-reduced-motion`. Progress saved in localStorage.

## Shared camps (`server.js`)
- All camp rules live in `lib/camps.js`, shared by `server.js` (local play) and `api/index.js` (a Vercel function; `vercel.json` rewrites `/api/*` to it with the rest of the path in `?path=`).
- Storage (`lib/store.js`): Upstash Redis over its REST API on Vercel (`UPSTASH_REDIS_REST_URL`/`_TOKEN` or `KV_REST_API_URL`/`_TOKEN`), or an in-memory stand-in for the same Redis commands that saves to `data/store.json` locally. On Vercel without a database, shared camps are switched off (health returns 503) and the game falls back to the practice friends.
- Each camp is a few small Redis keys (players, nights, feed, seen, activity, version), so simultaneous actions don't overwrite each other. Camps expire after 30 days without changes.
- Browsers poll every 4 seconds (30 when the tab is hidden). Every change bumps the camp's version, and a poll only re-reads the whole camp when the version moved; otherwise it returns "last seen" times, and the browser works out who's online (seen in the last 75 seconds) and whose activity still shows. Cheers and "time for bed" nudges (1 per minute per pair) wait in an inbox until the next poll.
- Start a camp to get a 5-letter code and an invite link (`?camp=CODE`). Up to 4 campers. Each player has a public id and a secret kept in their browser.
- Check-ins are judged by the server's clock in the player's time zone. Demo mode can still force the result, and such check-ins are marked `demo`.
- The camp bonus needs everyone in the camp on time, with at least 2 campers. Friends who never check in count as not on time. Simple per-IP rate limiting on POSTs.
- When the game is opened as a plain file, or before you join a camp, the three practice friends (Mira, Sam, Jo; 65% on time, and they sometimes join your focus sessions) fill the camp.

## Ideas for next steps
- Deploy to Vercel with an Upstash Redis database (steps in the README)
- Spend dream shards on cosmetics (hats, tent colours)
- Push notifications for bedtime nudges when the tab is closed (needs a service worker)

## Working preferences
- Keep the code readable and human-looking: clear names, simple structure, and comments only where something isn't obvious.
- Keep the game a single self-contained file. The only other code is `server.js`, which has no dependencies.
