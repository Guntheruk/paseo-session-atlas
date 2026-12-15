/**
 * Measures how long the JavaScript thread was blocked: a timer that should fire every `interval`
 * milliseconds is late by exactly the time something else kept the thread busy.
 */
export function startLagProbe(interval = 50, now: () => number = Date.now): { stop: () => number } {
  let last = now();
  let worst = 0;
  const timer = setInterval(() => {
    const t = now();
    worst = Math.max(worst, t - last - interval);
    last = t;
  }, interval);
  return {
    stop() {
      clearInterval(timer);
      worst = Math.max(worst, now() - last - interval);
      return Math.max(0, worst);
    },
  };
}
