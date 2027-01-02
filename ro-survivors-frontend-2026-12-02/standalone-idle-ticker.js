// The title and roster cover the game canvas. Check for a live scene every
// 100 ms instead of rendering the world behind the menus.
export function createIdlePause(ticker, busy, wait = 100, menuSystem = () => null) {
  const stop = ticker.stop;
  let timer = 0, parked = null;
  // Pixi runs a separate clock for pointer events and resource cleanup.
  // Only take over a running clock while the HTML menu is on screen.
  function release() {
    const clock = parked;
    parked = null;
    if (clock && !clock.started) clock.start();
  }
  function serviceMenu() {
    const clock = menuSystem();
    if (parked !== clock) release();
    if (clock && clock !== ticker && clock.started) {
      clock.stop();
      parked = clock;
    }
    parked?.update(performance.now());
  }
  // A stop from anywhere else must stay stopped and cancel our wake.
  ticker.stop = function () {
    clearTimeout(timer);
    release();
    return stop.call(this);
  };
  function wake() {
    if (busy() || ticker.started) {
      release();
      if (!ticker.started) ticker.start();
    } else {
      timer = setTimeout(wake, wait);
      serviceMenu();
    }
  }
  return () => {
    if (busy()) {
      if (parked) { clearTimeout(timer); release(); }
      return false;
    }
    ticker.stop();
    timer = setTimeout(wake, wait);
    return true;
  };
}
