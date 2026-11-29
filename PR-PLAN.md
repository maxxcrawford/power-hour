# Power Hour TV PR plan

Create a fresh branch for each PR from the latest `main` after its dependencies merge. Use descriptive commit messages without assistant attribution.

## 1. Add npm and a static build

Add npm scripts and Vite with `/` and `/player.html` as separate build entries. Configure Netlify to publish `dist/`. Document local development, production preview, and environment file handling. YouTube embeds currently require no API key. [#22](https://github.com/maxxcrawford/power-hour/issues/22)

Before merging, build with `npm run build` and verify both pages and their media and playlist assets in the production preview.

## 2. Make playback reliable

Coordinate playlist and YouTube readiness, fix the playlist cache version mismatch, and verify round completion. Show the logo while loading, recover from unavailable embeds with a bounded fallback, and hold a screen wake lock during active play. Verify the existing 4.26-second drink clip, including the toggle and final-round transition. The player already fetches an external playlist JSON, so verify that behavior before closing its issue. [#5](https://github.com/maxxcrawford/power-hour/issues/5) · [#8](https://github.com/maxxcrawford/power-hour/issues/8) · [#13](https://github.com/maxxcrawford/power-hour/issues/13) · [#14](https://github.com/maxxcrawford/power-hour/issues/14)

Before merging, exercise start, skip, pause, resume, and finish. Check recovery from an unplayable embed and wake lock release on pause and finish.

## 3. Migrate the UI to React, TypeScript, and Tailwind

Move the start screen and player controls to React and TypeScript, and migrate their styling to Tailwind. Check TV, tablet, and portrait and landscape phone layouts while updating the markup. [#22](https://github.com/maxxcrawford/power-hour/issues/22) · [#4](https://github.com/maxxcrawford/power-hour/issues/4)

Before merging, verify both entry URLs, keyboard controls, and the layouts at the sizes listed in the issue.

## 4. Define the playlist format and add CSV conversion

Keep `title`, `videoId`, and `start` compatible with the existing playlists. Add optional end time and tags, a sample CSV, and an npm command to validate and convert CSV to JSON. [#6](https://github.com/maxxcrawford/power-hour/issues/6) · [#7](https://github.com/maxxcrawford/power-hour/issues/7)

Before merging, load the existing playlists, convert the sample to playable JSON, and verify that errors identify invalid rows.

## 5. Ship the clip editor

Let users paste a YouTube URL, preview it, scrub to the start and end, save entries locally, and export the same JSON format produced by the converter. Display preview failures in the editor. [#19](https://github.com/maxxcrawford/power-hour/issues/19)

Before merging, create a clip in the editor, export it, and play it through the app. Decide separately whether to add regional playlist health checks or a submission workflow.

## 6. Finish the start page

Add playlist selection, preferences, and credits. Decide whether Century Club should add clips, combine eligible playlists, or allow repeats before enabling it. The primary list currently has 64 clips, and the player uses a hard-coded 60-round limit. [#10](https://github.com/maxxcrawford/power-hour/issues/10) · [#3](https://github.com/maxxcrawford/power-hour/issues/3) · [#1](https://github.com/maxxcrawford/power-hour/issues/1)

Before merging, verify that the selected mode and playlist carry through to playback and that the start page explains when a playlist is too short.

## Follow-up. Prototype live watch rooms

Start with one host and one viewer on separate devices. Each device plays its own YouTube embed. Prototype a relay for the playlist, current clip, playback position, and play/pause state. Use the results to decide what hosting the relay needs. Chromecast can follow as its own feature. [#20](https://github.com/maxxcrawford/power-hour/issues/20) · [#21](https://github.com/maxxcrawford/power-hour/issues/21) · [#17](https://github.com/maxxcrawford/power-hour/issues/17)

Evaluate late joins, reconnection, playback drift, and unavailable clips across the two devices.
