// Keep background saves tied to the active composer and a single in-flight request.
export function autosaveDelay(started: number, now: number) {
  return Math.max(0, Math.min(3000, 15000 - (now - started)));
}
export function versionKey(storage: string, id: string) {
  return storage + ':cloud:' + id;
}
export function readVersion(storage: string, id: string) {
  try {
    const value = Number(sessionStorage.getItem(versionKey(storage, id)));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}
export function writeVersion(storage: string, id: string, version: number) {
  try {
    sessionStorage.setItem(versionKey(storage, id), String(version));
  } catch {
    /* Local recovery can fail independently of the server. */
  }
}
