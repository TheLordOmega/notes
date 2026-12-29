// Only for the copy of the app on its own web address: installing it, updating it, and setting up sync.
import { h, android, icon, sheet, toast, dialog } from './util.js';
import { follow, config, setConfig, checkKey, readInvite, inviteUrl, KEY_URL } from './cloud.js';

export const hosted = !window.claude;
let prompt = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; }); addEventListener('appinstalled', () => { prompt = null; toast('Notes is installed'); });
if (hosted && !android) document.querySelector('link[rel=manifest]')?.setAttribute('href', 'desktop.webmanifest');
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;

let reg = null, going = false; // the offline copy, and whether an update was asked for
/** Runs before the notes open. #setup in the address opens the sync form, or the code for the next device once there is a key. A link from another device can carry the sync key; it is only taken after a yes, because notes here would go to that repository. */
export async function boot() {
  if (!hosted) return; if (location.hash === '#setup') { history.replaceState(null, '', location.pathname + location.search); setTimeout(config() ? invite : setup, 400); }
  const c = location.hash.startsWith('#sync=') && readInvite(location.hash);
  if (location.hash.startsWith('#sync=')) { history.replaceState(null, '', location.pathname + location.search); if (!c) toast('That sync link is not complete. Scan the code again.', { ms: 6000 }); }
  const had = config(); if (c && !(had?.repo === c.repo && had.token === c.token) && await dialog({ title: 'Sync this device?', text: `Notes will be kept in ${c.repo} on GitHub, together with any notes already on this device.`, ok: 'Sync' })) { setConfig(c); toast('Sync is on'); }
  await Promise.race([follow(), new Promise(r => setTimeout(r, 2000))]);
  navigator.storage?.persist?.().catch(() => {});
  if (!navigator.serviceWorker || !isSecureContext) return; const old = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (going) location.reload(); });
  navigator.serviceWorker.register('sw.js').then(r => {
    reg = r; const offer = w => { if (w && going) w.postMessage('go'); else if (w && old) toast('A new version is ready', { action: 'Update', act: () => { going = true; w.postMessage('go'); }, ms: 12000 }); }; going ||= !!(old && r.waiting); offer(r.waiting); // a version that was fetched last time opens now, before any writing starts
    r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
  }).catch(e => console.warn('offline copy', e.message));
}

const row = (t, note, ic, f) => h('button.row', { type: 'button', onclick: f }, h('span.grow1', {}, t, note && h('small', {}, note)), icon(ic, 19));
/** Looks for a new version now, instead of at the next start, and opens it. */
async function update(e) {
  const b = e.currentTarget, note = b.querySelector('small'), say = (t, done) => { note.setAttribute('role', 'status'); note.textContent = t; b.inert = !done; if (done) going = false; }; const off = () => say('You are offline. Connect to the internet, then try again.', true); if (!navigator.onLine) return off(); if (!reg) return location.reload(); say('Checking');
  try { await reg.update(); } catch { return navigator.onLine ? say('Could not check for a new version. Try again in a minute.', true) : off(); }
  going = true; const w = reg.installing; if (reg.waiting && !w) return reg.waiting.postMessage('go'); if (!w) return say('You have the newest version', true);
  say('Downloading the new version'); w.addEventListener('statechange', () => { if (w.state === 'redundant') say('The download stopped. Try again.', true); });
}
/** The rows this copy of the app adds to Settings. */
export function appRows() {
  if (!hosted) return null;
  return h('div.group', {}, row('Update Notes', 'Checks for a new version and opens it', 'redo', update), !installed() && row('Install Notes', 'Opens full screen from your home screen, also without internet', 'import', async () => { if (prompt) { const p = prompt; prompt = null; p.prompt(); return; } sheet({ title: 'Install Notes', body: h('ol.how', {}, h('li', {}, /iPhone|iPad/.test(navigator.userAgent) ? 'In Safari, tap the share button.' : 'Open the browser menu, the three dots.'), h('li', {}, /iPhone|iPad/.test(navigator.userAgent) ? 'Choose Add to Home Screen.' : 'Choose Install app, or Add to Home screen.')) }); }));
}
export function syncRows() {
  if (!hosted) return null; const c = config(); if (!c) return [row('Set up sync', 'Keeps your phone, tablet and computer the same, through your own GitHub', 'cloudup', setup)];
  return [row('Add another device', 'Show a code to scan with your phone', 'phone', invite), row('Stop syncing here', `Uses ${c.repo}. Notes stay on this device.`, 'cloudoff', async () => { if (await dialog({ title: 'Stop syncing on this device?', text: 'Notes stay here and on your other devices, but changes will no longer move between them.', ok: 'Stop syncing' })) { setConfig(null); location.reload(); } })];
}

const WHY = { public: 'That repository is public, so anyone could read your notes. Make it private on GitHub first.', auth: 'GitHub did not accept that key for notes-sync. Check that you picked that repository when you made it.', unavailable: 'GitHub could not be reached. Check your connection and try again.' };
export function setup() {
  const inp = h('input.minp', { type: 'password', placeholder: 'Paste the key', 'aria-label': 'GitHub key', autocomplete: 'off', autocapitalize: 'off', spellcheck: false }), err = h('p.bad', { role: 'alert' });
  const go = h('button.big', { type: 'button', onclick: async () => { err.textContent = ''; go.disabled = true; go.textContent = 'Checking'; try { setConfig(await checkKey(inp.value)); location.hash = 'setup'; location.reload(); } catch (e) { err.textContent = WHY[e.code] || WHY.unavailable; go.disabled = false; go.textContent = 'Turn on sync'; } } }, 'Turn on sync'); inp.onkeydown = e => { if (e.key === 'Enter') go.click(); };
  sheet({ title: 'Set up sync', body: h('div', {}, h('p.hintp', {}, 'You do this once. Your notes go to a private repository on your GitHub called notes-sync. Other devices then join by scanning a code.'),
    h('ol.how', {}, h('li', {}, h('a', { href: KEY_URL, target: '_blank', rel: 'noopener' }, 'Open the key form on GitHub'), '. The name and permission are filled in.'), h('li', {}, 'Under Repository access choose “Only select repositories”, then notes-sync.'), h('li', {}, 'Press Generate token, copy it, and paste it here.')), inp, err, go) });
}
async function invite() {
  const { default: qrcode } = await import('../vendor/qrcode.mjs'), q = qrcode(0, 'L'), url = inviteUrl(); q.addData(url); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const box = h('div.qr', { role: 'img', 'aria-label': 'Code to scan with your other device' }); box.innerHTML = `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
  sheet({ title: 'Add another device', body: h('div', {}, h('p.hintp', {}, 'Point your phone’s camera at this code and open the link. The phone then has all your notes.'), box, h('p.hintp', {}, 'Anyone who scans it can read your notes, so don’t share a picture of it.'), h('div.rowbtn', {}, h('button.pill', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast('Copying is blocked in this browser.'); } } }, 'Copy as a link'))) });
}
