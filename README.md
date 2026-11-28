# Dungeon Sleepers

A cooperative pixel-art game for HackTheBurgh that links focus and sleep. Beat tasks by day, make camp by night, and sleep well so your hero hits harder.

## Play

- **On your own:** open `dungeon-sleepers.html` in a browser. Three practice friends keep you company at camp.
- **With friends:** open the game from its website (see [Deploying to Vercel](#deploying-to-vercel)), or run the camp server locally (Node 18+) and open http://localhost:3000.

  ```
  node server.js
  ```

  Walk to the signpost (or press **Camp**), start a camp, and share the code or invite link with up to 3 friends. Campmates' updates show up within a few seconds.

## How it works

1. **Make your hero.** Draw a 16×16 sprite or start from a preset. Friends see it at camp and in their dungeons.
2. **Day:** pin tasks on the board. Each one sends a monster into the cave, with HP equal to its minutes. Explore the dungeon (rooms, corridors, distractions to shoo away, dream shards), then bump the boss to start a 25-minute focus session. If it survives, it flees down the stairs to the next floor.
3. **Levels and the story:** every floor you clear is a level, and each level turns up one of Wren's lost things. Collect all 10 to learn what happened to the camp's old Keeper of the Night Lantern. Reread them any time in the **Journal**.
4. **Focus together:** each campmate focusing at the same time adds +10% damage (up to +30%).
5. **Night:** set a bedtime and head to your tent (**Lights out**). Up to 30 minutes after bedtime counts as on time, and so does turning in early. With a shared camp, the server timestamps the check-in.
6. **Morning:** press **Wake up** for the dawn recap. On time means rested (full damage), late means tired (60%). When the whole camp is on time, everyone gets +20% and the fire roars.

Only last night counts, so there are no streaks to lose.

## Controls

Arrow keys or WASD to walk, Space or Enter to talk and use things. On a phone, tap where you want to go, or tap a thing to use it. **Find boss** walks you there automatically.

## Demo tips

Under **Options**, turn on **Demo mode** for 5-second focus sessions and a "pretend on time / late" choice at bedtime.

## Deploying to Vercel

The game is a static page, and shared camps run as a Vercel function (`api/index.js`) that keeps camps in Redis. There's nothing to build and no packages to install.

1. Push the repo to GitHub and import it at [vercel.com/new](https://vercel.com/new). Leave the framework as **Other** and the build settings empty.
2. In the project, open **Storage** (or the Marketplace), add **Upstash for Redis** on the free plan, and connect it to the project. This sets the database URL and token as environment variables (`KV_REST_API_URL` and `KV_REST_API_TOKEN`, or the `UPSTASH_REDIS_REST_*` names; either works).
3. Redeploy so the function picks up the variables. Opening `/api/health` should show `"ok":true` with `"storage":"redis"`.

Without the database the site still works, but everyone plays with the practice friends.

**How much it uses:** each browser in a camp polls every 4 seconds while the tab is open (every 30 seconds in the background). An idle poll is about 5 Redis commands, so one player costs roughly 4,500 commands an hour. That's comfortable for a hackathon demo on Upstash's free plan, but check the plan's current monthly limit before leaving lots of tabs open for days.

### Running it elsewhere

`server.js` has no dependencies and reads `PORT` and `DATA_DIR`, so it also runs on any Node host (start command `node server.js`). It keeps camps in memory and saves them to `DATA_DIR/store.json`. If `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, it uses Redis instead.
