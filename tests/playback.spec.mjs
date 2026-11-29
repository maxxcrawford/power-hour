import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const { playlist } = JSON.parse(await readFile(new URL('../assets/js/playlist.json', import.meta.url), 'utf8'));
const playlistRoute = '**/assets/playlist-*.json';
const youtubeRoute = 'https://www.youtube.com/iframe_api';

const youtubeStub = `
  window.YT = {
    PlayerState: { PLAYING: 1, ENDED: 0 },
    Player: function (_element, { events }) {
      let videoId;
      let muted = false;
      window.videoCommands = [];
      const record = (command, id = videoId, start) => window.videoCommands.push({ command, id, start });
      const emit = (name, data) => events[name]({ target: this, data });

      this.setVolume = () => {};
      this.mute = () => { muted = true; };
      this.unMute = () => { muted = false; };
      this.isMuted = () => muted;
      this.getVideoData = () => ({ video_id: videoId });
      this.cueVideoById = (id, start) => {
        videoId = id;
        record('cue', id, start);
      };
      this.loadVideoById = (id, start) => {
        videoId = id;
        record('load', id, start);
        emit('onStateChange', 1);
      };
      this.playVideo = () => { record('play'); emit('onStateChange', 1); };
      this.pauseVideo = () => record('pause');
      window.rejectVideo = () => emit('onError', 150);
      queueMicrotask(() => emit('onReady'));
    },
  };
  window.onYouTubeIframeAPIReady();
`;

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => {
    if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue();
    return route.abort();
  });
  await page.route(youtubeRoute, route => route.fulfill({
    contentType: 'application/javascript',
    body: youtubeStub,
  }));
  await page.addInitScript(() => {
    window.localMediaPlays = [];
    HTMLMediaElement.prototype.play = function () {
      window.localMediaPlays.push(this.id);
      return this.id === 'shotClip' && window.rejectIntermission
        ? Promise.reject(new DOMException('Playback failed', 'NotSupportedError'))
        : Promise.resolve();
    };

    window.wakeLockEvents = [];
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => window.testVisibility ?? 'visible',
    });
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        async request(type) {
          window.wakeLockEvents.push(`request:${type}`);
          return {
            released: false,
            async release() {
              this.released = true;
              window.wakeLockEvents.push('release');
            },
          };
        },
      },
    });
  });
});

test('waits for the deployed playlist even when YouTube is already ready', async ({ page }) => {
  let releasePlaylist;
  const playlistGate = new Promise(resolve => { releasePlaylist = resolve; });
  await page.route(playlistRoute, async route => {
    await playlistGate;
    await route.continue();
  });
  await page.addInitScript(() => {
    localStorage.setItem('version', '0.1.7');
    localStorage.setItem('playlist', '{stale cache');
  });

  try {
    await page.goto('/player.html', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate(() => window.videoCommands)).toEqual([]);
    await expect(page.getByRole('status')).toHaveText('Loading playback…');
    await expect(page.locator('#startButton')).toBeHidden();
  } finally {
    releasePlaylist();
  }

  await expect(page.getByRole('button', { name: 'Start playback' })).toBeVisible();
  await expect(page.locator('#roundTotal')).toHaveText('60');
  await expect.poll(() => page.evaluate(() => window.videoCommands)).toEqual([{
    command: 'cue',
    id: playlist.videoPlaylist[0].videoId,
    start: playlist.videoPlaylist[0].start,
  }]);
});

test('shows retry when the playlist fails to load', async ({ page }) => {
  await page.route(playlistRoute, route => route.fulfill({ status: 503 }));
  await page.goto('/player.html');
  await expect(page.getByRole('status')).toHaveText('Playback could not load. Check your connection and try again.');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.locator('#startButton')).toBeHidden();

  await page.unroute(playlistRoute);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('button', { name: 'Start playback' })).toBeVisible();
});

test('the start page remains navigable when YouTube is unavailable', async ({ page }) => {
  await page.route(youtubeRoute, route => route.abort());
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/is-loaded/);
  await expect(page.locator('#staticFx')).toBeVisible();
  await page.getByRole('link', { name: 'Start' }).click();
  await expect(page).toHaveURL(/\/player\.html$/);
});

test('times out when the YouTube script never reports player readiness', async ({ page }) => {
  await page.clock.install();
  await page.route(youtubeRoute, route => route.fulfill({
    contentType: 'application/javascript',
    body: '',
  }));
  await page.goto('/player.html');
  await expect(page.getByRole('status')).toHaveText('Loading playback…');
  await page.clock.fastForward(15_100);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.locator('#startButton')).toBeHidden();
});

test('skips and resumes the same replacement clip without restarting the round', async ({ page }) => {
  await page.clock.install();
  await page.goto('/player.html#debug');
  await page.getByRole('button', { name: 'Start playback' }).click();
  await page.clock.runFor(2_100);
  await page.getByRole('button', { name: 'Skip this video' }).click();
  const replacement = await page.evaluate(() => window.videoCommands.at(-1));
  expect(replacement.command).toBe('load');
  expect(replacement.id).not.toBe(playlist.videoPlaylist[0].videoId);

  await page.clock.runFor(1_100);
  await page.getByRole('button', { name: 'Pause' }).click();
  const pausedAt = await page.locator('#countdownSeconds').textContent();
  await page.clock.runFor(3_000);
  await expect(page.locator('#countdownSeconds')).toHaveText(pausedAt);
  await page.getByRole('button', { name: 'Resume' }).click();
  const resumed = await page.evaluate(() => window.videoCommands.at(-1));
  expect(resumed.id).toBe(replacement.id);
  expect(resumed.start).toBeGreaterThan(replacement.start);
  await expect(page.locator('#roundCount')).toHaveText('1');
});

test('bounds retries when replacement embeds also fail', async ({ page }) => {
  await page.route(playlistRoute, route => route.fulfill({
    json: { playlist: { videoPlaylist: playlist.videoPlaylist.slice(0, 1) } },
  }));
  await page.goto('/player.html');
  await page.getByRole('button', { name: 'Start playback' }).click();
  await page.evaluate(() => window.rejectVideo());
  await expect.poll(() => page.evaluate(() => window.videoCommands.at(-1).id)).toBe('dN8Z7y_QcwE');
  await page.evaluate(() => {
    window.rejectVideo();
    window.rejectVideo();
  });
  await expect(page.getByRole('status')).toHaveText('No replacement clip is available for this round.');
  await expect.poll(() => page.evaluate(() => window.videoCommands.filter(entry => entry.command === 'load').length)).toBe(1);
  await expect(page.locator('#roundCount')).toHaveText('1');
});

test('shows one drink clip between rounds and advances when it ends', async ({ page }) => {
  await page.clock.install();
  await page.goto('/player.html#debug');
  await page.getByRole('button', { name: 'Start playback' }).click();
  await page.clock.fastForward(10_200);
  await expect(page.locator('#shotClip')).toBeVisible();
  await expect(page.locator('#roundCount')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeDisabled();
  await page.locator('#shotClip').dispatchEvent('ended');
  await expect(page.locator('#shotClip')).toBeHidden();
  await expect(page.locator('#roundCount')).toHaveText('2');
  const loaded = await page.evaluate(() => window.videoCommands.at(-1));
  expect(loaded.id).toBe(playlist.videoPlaylist[1].videoId);
});

test('continues when the drink clip cannot play', async ({ page }) => {
  await page.clock.install();
  await page.goto('/player.html#debug');
  await page.evaluate(() => { window.rejectIntermission = true; });
  await page.getByRole('button', { name: 'Start playback' }).click();
  await page.clock.fastForward(10_200);
  await expect(page.locator('#roundCount')).toHaveText('2');
  await expect(page.locator('#shotClip')).toBeHidden();
});

test('the drink clip can be disabled', async ({ page }) => {
  await page.clock.install();
  await page.goto('/player.html#debug');
  await page.getByRole('button', { name: 'Start playback' }).click();
  await page.keyboard.press('s');
  await page.getByRole('link', { name: 'Clinton Shot Video' }).click();
  await page.keyboard.press('s');
  await page.clock.fastForward(10_200);
  await expect(page.locator('#roundCount')).toHaveText('2');
  expect(await page.evaluate(() => window.localMediaPlays)).not.toContain('shotClip');
});

test('plays round 60, releases the wake lock on pause and finish, and stops the timer', async ({ page }) => {
  await page.clock.install();
  await page.goto('/player.html#debug-end');
  await expect(page.locator('#roundCount')).toHaveText('60');
  await expect.poll(() => page.evaluate(() => window.videoCommands.at(-1).id)).toBe(playlist.endingVideos.at(-1).videoId);
  await page.getByRole('button', { name: 'Start playback' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.evaluate(() => {
    window.testVisibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    window.testVisibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(5_200);
  await expect(page.getByRole('status')).toHaveText('Session complete.');
  await expect(page.locator('#turnOffFx')).toBeVisible();
  await expect(page.locator('#shotClip')).toBeHidden();
  await page.clock.fastForward(65_000);
  await expect(page.locator('#roundCount')).toHaveText('60');
  await expect.poll(() => page.evaluate(() => window.wakeLockEvents)).toEqual([
    'request:screen', 'release', 'request:screen', 'release', 'request:screen', 'release',
  ]);
});
