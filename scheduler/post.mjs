// The AI Math · daily Instagram poster (runs on GitHub Actions)
//
// Posts the next carousel (post-NNN/slide-*.jpg + caption.txt) to Instagram once a day,
// at POST_TIME Morocco time (Africa/Casablanca, handles the Ramadan clock change).
// Instagram downloads each image from this PUBLIC repo's raw URL, so the slides must be committed as JPEG.
//
// Env:
//   IG_TOKEN          Instagram access token (GitHub secret): a system-user token from Unified login (never expires) or an Instagram-login token
//   IG_USER_ID        Instagram account ID (GitHub variable, optional; found automatically when possible)
//   IG_TOKEN_EXPIRES  YYYY-MM-DD the token expires (GitHub variable, optional; used for the reminder)
//   POST_TIME         HH:MM Morocco time (GitHub variable, optional; default 13:30)
//   FORCE=1 / DRY_RUN=1 / POST=N   manual runs (same as the LinkedIn scheduler)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = path.join(ROOT, 'posted.json');
const TZ = 'Africa/Casablanca';
const { IG_TOKEN, IG_TOKEN_EXPIRES, IG_USER_ID, FORCE, DRY_RUN, POST, GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
// Instagram-login tokens start with "IG" and use graph.instagram.com; Facebook / Unified-login
// (system-user) tokens start with "EAA" and use graph.facebook.com. Same media endpoints on both.
const HOST = (IG_TOKEN || '').startsWith('IG') ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
const API = HOST + '/' + (process.env.IG_API_VERSION || 'v23.0');
const [PH, PM] = (process.env.POST_TIME || '13:30').split(':').map(Number);
const RAW = process.env.RAW_BASE || `https://raw.githubusercontent.com/${GITHUB_REPOSITORY}/main`;
const log = (...a) => console.log(...a);
const fail = (msg) => { console.error(`::error::${msg}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- time window ----------
const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date()).map((p) => [p.type, p.value]));
const today = `${parts.year}-${parts.month}-${parts.day}`;
const nowMin = Number(parts.hour) * 60 + Number(parts.minute);
const ledger = JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
log(`Morocco time: ${today} ${parts.hour}:${parts.minute} (posts at ${String(PH).padStart(2, '0')}:${String(PM).padStart(2, '0')})`);
if (!FORCE && !POST) {
  if (ledger.history.some((h) => h.date === today)) { log('Already posted today. Nothing to do.'); process.exit(0); }
  if (nowMin < PH * 60 + PM) { log('Too early. Nothing to do.'); process.exit(0); }
  if (nowMin > PH * 60 + PM + 6 * 60) { log('Too late in the day; skipping. Next run tomorrow.'); process.exit(0); }
}
if (!IG_TOKEN) fail('The IG_TOKEN secret is missing. Generate one in the Meta app dashboard (Instagram → API setup with Instagram login) and add it in GitHub → Settings → Secrets.');

// ---------- token reminder ----------
if (IG_TOKEN_EXPIRES) {
  const days = Math.floor((Date.parse(IG_TOKEN_EXPIRES) - Date.now()) / 864e5);
  log(`Instagram token expires in ${days} day(s).`);
  if (days <= 7) await remind(days);
}

// ---------- API helper ----------
async function ig(method, url, params = {}) {
  const body = new URLSearchParams({ ...params, access_token: IG_TOKEN });
  const res = await fetch(method === 'GET' ? `${url}?${body}` : url, method === 'GET' ? {} : { method, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    if (res.status === 401 || e.code === 190) { await remind(-1); fail('Instagram rejected the token (expired or revoked). Generate a new one and update IG_TOKEN.'); }
    fail(`Instagram ${method} ${url.replace(API, '')} → ${res.status}: ${e.message || JSON.stringify(json).slice(0, 400)}`);
  }
  return json;
}
async function waitReady(id) {
  for (let i = 0; i < 30; i++) {
    const { status_code } = await ig('GET', `${API}/${id}`, { fields: 'status_code' });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') fail(`Instagram could not process media ${id} (${status_code}).`);
    await sleep(4000);
  }
  fail(`Instagram took too long to process media ${id}.`);
}

// ---------- what to post ----------
const n = POST ? Number(POST) : ledger.last + 1;
const id = String(n).padStart(3, '0');
const dir = path.join(ROOT, `post-${id}`);
if (!fs.existsSync(dir)) { log(`No post-${id} to publish. The queue is finished. 🎉`); process.exit(0); }
const slides = fs.readdirSync(dir).filter((f) => /^slide-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)));
if (slides.length < 2 || slides.length > 10) fail(`post-${id} has ${slides.length} JPEG slides; a carousel needs 2–10.`);
const caption = fs.readFileSync(path.join(dir, 'caption.txt'), 'utf8').trim();

const { user, username } = await findAccount();
log(`Posting as @${username} (${user}) · post ${n} · ${slides.length} slides`);

// 1) one container per slide
const children = [];
for (const s of slides) {
  const image_url = `${RAW}/post-${id}/${s}`;
  const c = await ig('POST', `${API}/${user}/media`, { image_url, is_carousel_item: 'true' });
  children.push(c.id);
  log(`  ${s} → ${c.id}`);
}
for (const c of children) await waitReady(c);

// 2) the carousel container
const carousel = await ig('POST', `${API}/${user}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption });
await waitReady(carousel.id);
log(`carousel container ${carousel.id} is ready`);

if (DRY_RUN) { log('DRY_RUN: everything worked up to publishing. Not posting (the unused container expires by itself in 24h).'); process.exit(0); }

// 3) publish
const pub = await ig('POST', `${API}/${user}/media_publish`, { creation_id: carousel.id });
const info = await ig('GET', `${API}/${pub.id}`, { fields: 'permalink' }).catch(() => ({}));
log(`✅ Posted ${n}: ${info.permalink || pub.id}`);
if (!POST) ledger.last = n;
ledger.history.push({ post: n, date: today, id: pub.id, url: info.permalink || '' });
fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 2) + '\n');

async function findAccount() {
  if (HOST.includes('instagram.com')) {
    const me = await ig('GET', `${API}/me`, { fields: 'user_id,username' });
    return { user: me.user_id || me.id, username: me.username };
  }
  if (IG_USER_ID) {
    const a = await ig('GET', `${API}/${IG_USER_ID}`, { fields: 'id,username' });
    return { user: a.id, username: a.username };
  }
  // No IG_USER_ID: look for an Instagram account the token can reach
  const pages = await ig('GET', `${API}/me/accounts`, { fields: 'instagram_business_account{id,username}' }).catch(() => ({}));
  const found = (pages.data || []).map((p) => p.instagram_business_account).filter(Boolean);
  if (found.length === 1) return { user: found[0].id, username: found[0].username };
  if (found.length > 1) fail(`The token reaches several Instagram accounts (${found.map((a) => '@' + a.username + ' = ' + a.id).join(', ')}). Set the IG_USER_ID variable to the right ID.`);
  fail('Could not find the Instagram account automatically. Set the IG_USER_ID variable (Business Settings → Accounts → Instagram accounts → your account → ID).');
}

async function remind(days) {
  const msg = days < 0 ? 'has EXPIRED' : `expires in ${days} day(s)`;
  console.log(`::warning::Instagram token ${msg}. Generate a new one in the Meta app dashboard and update the IG_TOKEN secret.`);
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) return;
  const gh = (u, o = {}) => fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}${u}`, { ...o, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' } });
  const open = await (await gh('/issues?state=open&labels=instagram-token')).json();
  if (Array.isArray(open) && open.length) return;
  await gh('/issues', { method: 'POST', body: JSON.stringify({
    title: `Instagram token ${msg}: renew it`,
    labels: ['instagram-token'],
    body: '1. Open developers.facebook.com → My Apps → your app → **Instagram → API setup with Instagram login**.\n2. Next to your Instagram account, click **Generate token** and copy it.\n3. Paste it into **Settings → Secrets and variables → Actions → IG_TOKEN** (Update), and set the **IG_TOKEN_EXPIRES** variable to 60 days from today.\n\nClose this issue afterwards. (Never paste the token in an issue: this repo is public.)',
  }) });
}
