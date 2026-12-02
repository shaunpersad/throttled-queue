/**
 * Fails the run if the library leaves a timer that keeps Node.js alive.
 * This timer is unref'd, so it only fires when something else holds the process open.
 */
export function failIfProcessStaysAlive(label) {
  setTimeout(() => {
    console.error(`${label}: the process did not exit, so the queue left a timer running.`);
    process.exit(1);
  }, 5000).unref();
}
