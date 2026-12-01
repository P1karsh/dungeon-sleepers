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
2. **Day:** pin tasks on the board. Each one sends a monster into the cave, with HP equal to its minutes. Explore the dungeon (rooms, corridors, distractions to shoo away, dream shards), then bump the boss. Pick a 10, 25 or 45-minute session, tick a few quick prep habits for bonus damage, and focus. Every minute is one point of damage. If the boss survives, it flees down the stairs to the next floor. Finished early? Press **Task done!**. Finished it away from the game? Press **Done** on the board.
3. **Levels, badges and the story:** every floor you clear is a level. Every 10 levels earns a better badge, shown over your hero's head for the whole camp to see, and about every 10 levels one of Wren's lost things turns up. Collect all 10 to learn what happened to the camp's old Keeper of the Night Lantern. The **Journal** has your badges and the story so far, and the **Camp** panel ranks everyone by level.
4. **Focus together:** each campmate focusing at the same time adds +10% damage (up to +30%).
5. **Night:** pick a sleep goal (7 to 9½ hours) and a goal bedtime for each night of the week, then press **Lights out** when you go to bed. Near bedtime, the game opens straight to that button. You can also leave your phone alone and add the night the next morning. Past your bedtime the camp gets sleepy and gently asks if you'd rather go to bed than start another session.
6. **Morning:** open the game and tap **I'm up!**. After a short dream, one card shows how long everyone slept. Hours count most: meeting your sleep goal means full damage, and each hour short takes a little off, down to 60%. Making your bedtime adds +10%. When the whole camp meets their sleep goals, everyone gets +20% and the fire roars. Meeting your goal also earns a **dream chest** you can open right on that card, fuller when more of the camp slept well, and now and then holding something you can't buy.
7. **Spend your shards** at the market stall by the campfire: tea, lantern oil and bookmarks, plus hats, pets that follow you around, and tent colours your campmates can see.
8. **The weekly camp goal:** clear floors and get good nights' sleep together. Hit the week's target (your camp can change it) and everyone unlocks a new campfire colour.

Only last night counts, so there are no streaks to lose.

## Controls

New players get a short first-day list with dream shards for each step.

Arrow keys or WASD to walk, Space or Enter to talk and use things. On a phone, tap where you want to go, or tap a thing to use it. **Find boss** walks you there automatically.

## Demo tips

Under **Options**, turn on **Demo mode** for 5-second focus sessions, plus "pretend on time / late" and "pretend I slept N hours" choices in the Night panel. Set a small weekly goal (1 floor and 1 good night each) in the Camp panel to show the goal finishing.

## Deploying to Vercel

The game is a static page, and shared camps run as a Vercel function (`api/index.js`) that keeps camps in Redis. There's nothing to build and no packages to install.

1. Push the repo to GitHub and import it at [vercel.com/new](https://vercel.com/new). Leave the framework as **Other** and the build settings empty.
2. In the project, open **Storage** (or the Marketplace), add **Upstash for Redis** on the free plan, and connect it to the project. This sets the database URL and token as environment variables (`KV_REST_API_URL` and `KV_REST_API_TOKEN`, or the `UPSTASH_REDIS_REST_*` names; either works).
3. Redeploy so the function picks up the variables. Opening `/api/health` should show `"ok":true` with `"storage":"redis"`.

Without the database the site still works, but everyone plays with the practice friends.

**How much it uses:** each browser in a camp polls every 4 seconds while the tab is open (every 30 seconds in the background). An idle poll is about 5 Redis commands, so one player costs roughly 4,500 commands an hour. That's comfortable for a hackathon demo on Upstash's free plan, but check the plan's current monthly limit before leaving lots of tabs open for days.

### Running it elsewhere

`server.js` has no dependencies and reads `PORT` and `DATA_DIR`, so it also runs on any Node host (start command `node server.js`). It keeps camps in memory and saves them to `DATA_DIR/store.json`. If `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, it uses Redis instead.
