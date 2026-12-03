// One-time move of the per-user data folder from the old product name to the new one.
// Electron names the userData folder after the app (<appData>/<productName>), so the rename
// from "ApplyPilot" to "Offerglide" would otherwise leave the existing profile, resumes and
// settings orphaned. Pure function with an injectable fs so it can be unit-tested.
const path = require('path');

const OLD_NAME = 'ApplyPilot';
const NEW_NAME = 'Offerglide';

/**
 * @param {{appData:string, fs:object, log?:Function}} o
 * @returns {{action:'renamed'|'noop'|'fallback', userData:string, reason?:string}}
 *   userData is the folder the app should use for this run.
 */
function migrateUserData({ appData, fs, log = () => {} }) {
  const next = path.join(appData, NEW_NAME);
  const old = path.join(appData, OLD_NAME);
  if (fs.existsSync(next) || !fs.existsSync(old)) return { action: 'noop', userData: next };
  try {
    fs.renameSync(old, next);
    log(`Moved data folder ${old} -> ${next}`);
    return { action: 'renamed', userData: next };
  } catch (e) {
    const reason = (e && e.message) || String(e);
    log(`Could not move data folder ${old} -> ${next} (${reason}); using the old folder for this run`);
    return { action: 'fallback', userData: old, reason };
  }
}

module.exports = { migrateUserData, OLD_NAME, NEW_NAME };
