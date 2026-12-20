/**
 * Update checks for the installed PWA.
 *
 * The service worker keeps SHA-256 fingerprints of the app files next to its
 * offline cache. A check asks it to re-fetch those small files fresh and
 * compare them, so any deployed change is detected without bumping a version
 * number by hand. The HUD's update button takes the install button's slot
 * once the app runs as an installed PWA: it checks when tapped, highlights
 * itself when an automatic check finds something new, and applies the update
 * by refreshing the offline cache and reloading.
 */

export const UPDATE_TIMINGS = Object.freeze({
  /** Delay after the app registers before the first silent update check. */
  firstCheckMs: 2500,
  /** How often a visible app re-checks on its own. */
  intervalMs: 10 * 60 * 1000,
  /** Minimum gap between checks triggered by returning to the app or reconnecting. */
  minRecheckMs: 60 * 1000,
  /** How often the timer wakes up to see whether `intervalMs` has elapsed. */
  tickMs: 60 * 1000,
  /** How long the service worker has to answer a check or cache refresh. */
  requestTimeoutMs: 30000,
});

/**
 * What the update button should look like in each state. In a normal browser
 * tab it stays hidden unless an update is waiting; an installed PWA always
 * shows it so there is a way to check by hand.
 */
export function updateButtonPresentation(state, installed) {
  switch (state) {
    case 'idle':
      return { visible: Boolean(installed), label: 'Check for updates', highlight: false, busy: false };
    case 'checking':
      return { visible: Boolean(installed), label: 'Checking for updates…', highlight: false, busy: true };
    case 'available':
      return { visible: true, label: 'Update available — tap to update', highlight: true, busy: false };
    case 'updating':
      return { visible: true, label: 'Updating Magic Mirror…', highlight: true, busy: true };
    case 'unsupported':
    default:
      return { visible: false, label: 'Check for updates', highlight: false, busy: false };
  }
}

/**
 * @param {object} options
 * @param {HTMLButtonElement} options.button HUD button that checks and applies updates.
 * @param {(message: string, duration?: number) => void} options.notify Toast helper.
 * @param {() => boolean} options.isInstalled True when running as an installed/standalone app.
 * @param {() => number} [options.now] Clock, injectable for tests.
 */
export function createUpdateManager({ button, notify, isInstalled, now = () => Date.now() }) {
  let state = 'unsupported'; // 'unsupported' | 'idle' | 'checking' | 'available' | 'updating'
  let registration = null;
  let lastCheckedAt = 0;
  let hadController = false;
  let wired = false;

  function render() {
    const view = updateButtonPresentation(state, isInstalled());
    button.hidden = !view.visible;
    button.classList.toggle('has-update', view.highlight);
    button.classList.toggle('is-busy', view.busy);
    button.disabled = view.busy;
    button.setAttribute('aria-label', view.label);
    button.title = view.label;
  }

  function setState(next) {
    state = next;
    render();
  }

  function activeWorker() {
    if (!registration) return null;
    return navigator.serviceWorker.controller || registration.active || null;
  }

  function ask(worker, message) {
    return new Promise((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => {
        channel.port1.close();
        reject(new Error('The service worker did not answer in time.'));
      }, UPDATE_TIMINGS.requestTimeoutMs);
      channel.port1.onmessage = (event) => {
        window.clearTimeout(timer);
        channel.port1.close();
        resolve(event.data);
      };
      worker.postMessage(message, [channel.port2]);
    });
  }

  /**
   * Ask the service worker whether the deployed files differ from the cached
   * baseline. `manual` adds toast feedback when nothing is found or the check
   * could not run (for example while offline).
   */
  async function check({ manual = false } = {}) {
    if (!registration) {
      if (manual) notify("Updates aren't available in this preview.", 2600);
      return { ok: false, reason: 'unsupported' };
    }
    if (state === 'checking' || state === 'updating') return { ok: false, reason: 'busy' };
    if (state === 'available') return { ok: true, available: true, changed: [] };

    lastCheckedAt = now();
    setState('checking');

    let result;
    try {
      // Also ask the browser to look for a changed sw.js.
      try {
        await registration.update();
      } catch {
        // Offline or blocked: the worker check below reports the failure.
      }
      let worker = activeWorker();
      if (!worker) {
        // First visit: the worker may still be installing its cache.
        try {
          await navigator.serviceWorker.ready;
        } catch {
          // Fall through to the no-worker result.
        }
        worker = activeWorker();
      }
      result = worker ? await ask(worker, { type: 'CHECK_UPDATE' }) : { ok: false, reason: 'no-worker' };
    } catch (error) {
      console.warn('[Magic Mirror] Update check failed:', error);
      result = { ok: false, reason: 'error' };
    }
    if (!result || typeof result !== 'object') result = { ok: false, reason: 'error' };

    if (result.ok && result.available) {
      setState('available');
      return result;
    }

    setState('idle');
    if (manual) {
      if (result.ok) notify('Magic Mirror is up to date.', 2600);
      else notify("Couldn't check for updates right now. You might be offline.", 3400);
    }
    return result;
  }

  /**
   * Download fresh copies of every app file into the offline cache, then
   * reload into the new version. The service worker only swaps its cache
   * after all downloads succeed, so a failed update leaves the app intact.
   */
  async function apply() {
    if (!registration || state === 'updating') return false;
    setState('updating');
    try {
      const worker = activeWorker();
      if (!worker) throw new Error('No active service worker.');
      const result = await ask(worker, { type: 'APPLY_UPDATE' });
      if (!result || !result.ok) throw new Error(result?.reason || 'The cache refresh failed.');
      // Pick up a changed sw.js too; the reload below loads the new files.
      try {
        await registration.update();
      } catch {
        // The cache refresh already succeeded, so the reload is still safe.
      }
      window.location.reload();
      return true;
    } catch (error) {
      console.warn('[Magic Mirror] Could not apply the update:', error);
      setState('available');
      notify("Couldn't update right now. Check the connection and try again.", 3800);
      return false;
    }
  }

  async function handleClick() {
    if (state === 'checking' || state === 'updating') return;
    if (state === 'available') {
      await apply();
      return;
    }
    // Installed app, idle: check now and update straight away when found.
    const result = await check({ manual: true });
    if (result?.ok && result.available) {
      notify('Updating Magic Mirror…', 2600);
      await apply();
    }
  }

  async function autoCheck(minGap) {
    if (!registration || document.visibilityState !== 'visible') return;
    if (state !== 'idle') return;
    if (now() - lastCheckedAt < minGap) return;
    await check();
  }

  /**
   * Called once the service worker registration exists. Wires the button,
   * schedules silent checks, and watches for a newer service worker taking
   * over (for example when sw.js itself changed).
   */
  function attach(reg) {
    if (!reg || !('serviceWorker' in navigator)) return;
    registration = reg;
    hadController = Boolean(navigator.serviceWorker.controller);
    setState('idle');
    if (wired) return;
    wired = true;

    button.addEventListener('click', handleClick);

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const hasController = Boolean(navigator.serviceWorker.controller);
      if (hadController && hasController && state !== 'updating') {
        // A newer worker activated and cached its files: an update is ready.
        setState('available');
      }
      hadController = hasController;
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') autoCheck(UPDATE_TIMINGS.minRecheckMs);
    });
    window.addEventListener('online', () => autoCheck(UPDATE_TIMINGS.minRecheckMs));

    window.setTimeout(() => autoCheck(0), UPDATE_TIMINGS.firstCheckMs);
    window.setInterval(() => autoCheck(UPDATE_TIMINGS.intervalMs), UPDATE_TIMINGS.tickMs);
  }

  render();

  return {
    attach,
    check,
    apply,
    getState: () => state,
    refreshButton: render,
  };
}
