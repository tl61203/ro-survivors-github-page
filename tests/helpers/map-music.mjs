import assert from "node:assert/strict";

// Verify the active player rather than a prefetch or an aborted request.
export async function checkMapMusic(page, hook, id, seconds) {
  await page.waitForFunction(([hook, id]) => {
    const a = window[hook].audio();
    return a?.dataset.id === id && !a.error && !a.paused && a.currentTime > .15 && Number.isFinite(a.duration);
  }, [hook, id], { timeout: 12000 });
  const track = await page.evaluate(hook => {
    const a = window[hook].audio();
    return {
      file: new URL(a.currentSrc).pathname.split("/").pop(),
      opus: !!a.canPlayType('audio/webm; codecs="opus"'),
      duration: a.duration, loop: a.loop,
    };
  }, hook);
  assert.equal(track.file, id + (track.opus ? ".webm" : ".mp3"));
  assert.ok(Math.abs(track.duration - seconds) < .1, track.file + " duration " + track.duration);
  assert.ok(track.loop);
  await page.evaluate(hook => {
    const a = window[hook].audio();
    a.currentTime = a.duration - .3;
  }, hook);
  await page.waitForFunction(([hook, id]) => {
    const a = window[hook].audio();
    return a.dataset.id === id && !a.error && !a.seeking && !a.paused && a.currentTime > .05 && a.currentTime < 2;
  }, [hook, id], { timeout: 12000 });
  console.log("Map music started and looped", track.file);
}
