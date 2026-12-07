const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, clipboard } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')

const ANDROID = { id: '3f69e56c7649492c8cc29f1af08a8a12', secret: 'b51ee9cb12234f50a69efa67ef53812e' }
const LAUNCHER = { id: '34a02cf8f4414e29b15921876da36f9a', secret: 'daafbccc737745039dffe53d94fc76cf' }
const OAUTH = 'https://account-public-service-prod.ol.epicgames.com/account/api/oauth/token'
const EXCHANGE = 'https://account-public-service-prod.ol.epicgames.com/account/api/oauth/exchange'
const PUBLIC = 'https://account-public-service-prod.ol.epicgames.com/account/api/public/account'
const AUTH_URL = `https://www.epicgames.com/id/api/redirect?clientId=${ANDROID.id}&responseType=code`
const DEFAULT_GAME = process.platform === 'linux' ? '' : 'C:\\Program Files\\Epic Games\\Fortnite\\FortniteGame\\Binaries\\Win64'

const dataFile = () => path.join(app.getPath('userData'), 'data.json')
function load() {
  try { return JSON.parse(fs.readFileSync(dataFile(), 'utf8')) } catch { return { gamePath: DEFAULT_GAME, accounts: [] } }
}
function save(d) {
  fs.mkdirSync(path.dirname(dataFile()), { recursive: true })
  fs.writeFileSync(dataFile(), JSON.stringify(d, null, 2), { mode: 0o600 })
}
// Device secrets are encrypted with the OS keystore (DPAPI on Windows)
const enc = (s) => safeStorage.encryptString(s).toString('base64')
const dec = (s) => safeStorage.decryptString(Buffer.from(s, 'base64'))

async function token(client, body) {
  const r = await fetch(OAUTH, {
    method: 'POST',
    headers: {
      Authorization: 'basic ' + Buffer.from(`${client.id}:${client.secret}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(j.errorMessage || `Request failed (${r.status})`)
  return j
}
async function exchangeCode(accessToken) {
  const r = await fetch(EXCHANGE, { headers: { Authorization: `bearer ${accessToken}` } })
  const j = await r.json()
  if (!r.ok || !j.code) throw new Error(j.errorMessage || 'Could not get exchange code')
  return j.code
}

ipcMain.handle('state', () => {
  const d = load()
  return { gamePath: d.gamePath, accounts: d.accounts.map(({ accountId, displayName }) => ({ accountId, displayName })), authUrl: AUTH_URL }
})
ipcMain.handle('open-auth', () => shell.openExternal(AUTH_URL))

ipcMain.handle('add-account', async (_, raw, kind) => {
  try {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this system')
    // Accept the bare code or the whole JSON the Epic page shows
    let code = String(raw).trim()
    try { const o = JSON.parse(code); code = o.authorizationCode || o.exchangeCode || o.code || code } catch {}
    code = code.replace(/["\s]/g, '')
    if (!/^[a-f0-9]{32}$/i.test(code)) throw new Error('That does not look like a login key. It should be 32 letters and numbers.')
    const t = await token(ANDROID, kind === 'exchange'
      ? { grant_type: 'exchange_code', exchange_code: code }
      : { grant_type: 'authorization_code', code })
    const r = await fetch(`${PUBLIC}/${t.account_id}/deviceAuth`, { method: 'POST', headers: { Authorization: `bearer ${t.access_token}` } })
    const dev = await r.json()
    if (!r.ok) throw new Error(dev.errorMessage || 'Could not save the account')
    const d = load()
    d.accounts = d.accounts.filter((a) => a.accountId !== t.account_id)
    d.accounts.push({ accountId: t.account_id, displayName: t.displayName, deviceId: dev.deviceId, secret: enc(dev.secret) })
    save(d)
    return { ok: true }
  } catch (e) { return { ok: false, error: e.message } }
})

ipcMain.handle('remove-account', (_, id) => {
  const d = load(); d.accounts = d.accounts.filter((a) => a.accountId !== id); save(d)
})

ipcMain.handle('pick-game', async () => {
  const r = await dialog.showOpenDialog({ title: 'Select the Fortnite Binaries\\Win64 folder', properties: ['openDirectory'] })
  if (r.canceled) return null
  const d = load(); d.gamePath = r.filePaths[0]; save(d); return d.gamePath
})

ipcMain.handle('launch', async (_, id) => {
  try {
    const d = load()
    const a = d.accounts.find((x) => x.accountId === id)
    if (!a) throw new Error('Account not found')
    if (process.platform === 'linux') {
      // Epic's Linux launcher installs Fortnite and runs Proton + Easy Anti-Cheat.
      // Hand off to it; the game starts with the account signed in there.
      await shell.openExternal('com.epicgames.launcher://apps/Fortnite?action=launch&silent=true')
      return { ok: true }
    }
    const exe = path.join(d.gamePath, 'FortniteLauncher.exe')
    if (!fs.existsSync(exe)) throw new Error('FortniteLauncher.exe not found. Check the game folder in Settings.')
    const t1 = await token(ANDROID, { grant_type: 'device_auth', account_id: a.accountId, device_id: a.deviceId, secret: dec(a.secret) })
    const t2 = await token(LAUNCHER, { grant_type: 'exchange_code', exchange_code: await exchangeCode(t1.access_token) })
    const code = await exchangeCode(t2.access_token)
    const api = path.join(process.env.LOCALAPPDATA || '', 'com.epicgames.eglv2', 'api.json')
    const args = [
      ...(fs.existsSync(api) ? ['-eglv2', `-eglv2apipath=${api}`] : []),
      '-AUTH_LOGIN=unused', `-AUTH_PASSWORD=${code}`, '-AUTH_TYPE=exchangecode',
      '-epicapp=Fortnite', '-epicenv=Prod', '-EpicPortal',
      `-epicusername=${a.displayName}`, `-epicuserid=${a.accountId}`,
    ]
    const child = spawn(exe, args, { cwd: d.gamePath, detached: true, stdio: 'ignore' })
    await new Promise((res, rej) => { child.once('error', rej); child.once('spawn', res) })
    child.unref()
    return { ok: true }
  } catch (e) { return { ok: false, error: e.message } }
})


// ---- Exchange codes ----
async function deviceToken(a) {
  return token(ANDROID, { grant_type: 'device_auth', account_id: a.accountId, device_id: a.deviceId, secret: dec(a.secret) })
}
ipcMain.handle('exchange-code', async (_, id) => {
  try {
    const a = load().accounts.find((x) => x.accountId === id)
    if (!a) throw new Error('Account not found')
    const t = await deviceToken(a)
    const code = await exchangeCode(t.access_token)
    return { ok: true, code, url: `https://www.epicgames.com/id/exchange?exchangeCode=${code}` }
  } catch (e) { return { ok: false, error: e.message } }
})
ipcMain.handle('copy', (_, text) => { clipboard.writeText(String(text)); return true })
ipcMain.handle('open-url', (_, url) => {
  if (/^https:\/\/www\.epicgames\.com\/id\//.test(url)) shell.openExternal(url)
})

// ---- Save the World profile helpers ----
const stw = require('./stw')
const PROFILE = 'https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/game/v2/profile'
const GAME_UA = 'Fortnite/++Fortnite+Release-43.10-CL-60118918-Windows'
const tokCache = {}
async function bearer(a) {
  const c = tokCache[a.accountId]
  if (c && c.exp > Date.now()) return c.tok
  const t = await deviceToken(a)
  tokCache[a.accountId] = { tok: t.access_token, exp: Date.now() + 20 * 60 * 1000 }
  return t.access_token
}
const account = (id) => { const a = load().accounts.find((x) => x.accountId === id); if (!a) throw new Error('Account not found'); return a }
const ok = (o) => ({ ok: true, ...o })
const bad = (e) => ({ ok: false, error: e.message })
async function profileCall(a, op, body, profileId = 'campaign') {
  const r = await fetch(`${PROFILE}/${a.accountId}/client/${op}?profileId=${profileId}&rvn=-1`, {
    method: 'POST',
    headers: { Authorization: `bearer ${await bearer(a)}`, 'Content-Type': 'application/json', 'User-Agent': GAME_UA },
    body: JSON.stringify(body || {}),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) { if (r.status === 401) delete tokCache[a.accountId]; throw new Error(j.errorMessage || `Request failed (${r.status})`) }
  return j
}
async function getJson(a, url) {
  const r = await fetch(url, { headers: { Authorization: `bearer ${await bearer(a)}`, 'User-Agent': GAME_UA } })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.errorMessage || `Request failed (${r.status})`)
  return j
}
const queryProfile = async (a, profileId = 'campaign') => (await profileCall(a, 'QueryProfile', {}, profileId)).profileChanges?.[0]?.profile

const lastLoadouts = {}
ipcMain.handle('loadouts', async (_, id) => {
  try {
    const prof = await queryProfile(account(id))
    const list = stw.parseLoadouts(prof)
    lastLoadouts[id] = new Set(list.map((l) => l.id))
    if (!list.length) throw new Error('No hero loadouts were found on this account.')
    return ok({ loadouts: list })
  } catch (e) { return bad(e) }
})
ipcMain.handle('set-loadout', async (_, id, loadoutId) => {
  try {
    const a = load().accounts.find((x) => x.accountId === id)
    if (!a) throw new Error('Account not found')
    // Only accept ids we just listed from Epic, never arbitrary text from the page
    if (!lastLoadouts[id]?.has(loadoutId)) throw new Error('Please reopen the loadout list and try again.')
    await profileCall(a, 'SetActiveHeroLoadout', { selectedLoadout: loadoutId })
    return { ok: true }
  } catch (e) { return { ok: false, error: e.message } }
})

// ---- Mission alerts ----
const { buildAlerts } = require('./names')
const WORLD = 'https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/game/v2/world/info'
let worldCache = null
ipcMain.handle('alerts', async () => {
  try {
    const d = load()
    if (!d.accounts.length) throw new Error('Add an account first. Epic only shares mission data with signed-in accounts.')
    let world = null, lastErr = null
    for (const a of d.accounts.slice(0, 3)) {
      try {
        const t = await deviceToken(a)
        const r = await fetch(WORLD, { headers: { Authorization: `bearer ${t.access_token}` } })
        const j = await r.json()
        if (!r.ok) throw new Error(j.errorMessage || `Request failed (${r.status})`)
        world = j; break
      } catch (e) { lastErr = e }
    }
    if (!world) throw lastErr || new Error('Could not load mission data')
    const alerts = buildAlerts(world)
    // Forget checkmarks for alerts that no longer exist (they have expired)
    if (alerts.length) {
      const live = new Set(alerts.map((a) => a.id))
      const done = (d.done || []).filter((id) => live.has(id))
      if (done.length !== (d.done || []).length) { d.done = done; save(d) }
    }
    worldCache = { ok: true, alerts, done: d.done || [], fetchedAt: Date.now() }
    return worldCache
  } catch (e) { return { ok: false, error: e.message, cached: worldCache } }
})
ipcMain.handle('set-done', (_, id, value) => {
  const d = load(); const set = new Set(d.done || [])
  value ? set.add(String(id)) : set.delete(String(id))
  d.done = [...set]; save(d); return d.done
})
ipcMain.handle('clear-done', () => { const d = load(); d.done = []; save(d); return [] })

// ---- Activity ----
const PARTY = 'https://party-service-prod.ol.epicgames.com/party/api/v1/Fortnite/user'
const lastQuests = {}
async function partyInfo(a) {
  try {
    const j = await getJson(a, `${PARTY}/${a.accountId}`)
    const p = j.current?.[0]
    if (!p) return null
    const meta = p.meta || {}
    const key = Object.keys(meta).find((k) => /CampaignInfo/i.test(k))
    let info = null
    try { info = key ? JSON.parse(meta[key]) : null } catch {}
    const ci = info?.CampaignInfo || info || {}
    const zoneKey = Object.keys(meta).find((k) => /ZoneInstanceId/i.test(k))
    const level = ci.matchmakingLevel ?? ci.MatchmakingLevel ?? null
    return { members: (p.members || []).length, power: level, zone: zoneKey ? String(meta[zoneKey]) : '' }
  } catch { return null }
}
ipcMain.handle('activity', async (_, id) => {
  try {
    const a = account(id)
    const prof = await queryProfile(a)
    const loadout = stw.parseLoadouts(prof).find((l) => l.active) || null
    const q = stw.parseQuests(prof)
    lastQuests[id] = new Set(q.daily.map((x) => x.id))
    return ok({ loadout, quests: q, party: await partyInfo(a) })
  } catch (e) { return bad(e) }
})
ipcMain.handle('quest-refresh', async (_, id) => {
  try { await profileCall(account(id), 'ClientQuestLogin', {}); return ok({}) } catch (e) { return bad(e) }
})
ipcMain.handle('quest-reroll', async (_, id, questId) => {
  try {
    if (!lastQuests[id]?.has(questId)) throw new Error('Please refresh the daily quests and try again.')
    await profileCall(account(id), 'FortRerollDailyQuest', { questId })
    return ok({})
  } catch (e) { return bad(e) }
})

// ---- Llamas ----
const STORE = 'https://fngw-mcp-gc-livefn.ol.epicgames.com/fortnite/api/storefront/v2/catalog'
let lastCatalog = {}
ipcMain.handle('llamas', async () => {
  try {
    const d = load()
    if (!d.accounts.length) throw new Error('Add an account first.')
    const cat = await getJson(d.accounts[0], STORE)
    const sf = (cat.storefronts || []).find((s) => s.name === 'CardPackStorePreroll')
    lastCatalog = {}
    const offers = (sf?.catalogEntries || []).map((e) => {
      const price = e.prices?.[0] || {}
      lastCatalog[e.offerId] = { price, dailyLimit: e.dailyLimit }
      const title = e.title || e.devName || e.offerId
      return { offerId: e.offerId, name: stw.tidy(String(title).replace(/^\[.*?\]\s*/, '').replace(/^CardPack:?/i, '')),
        currency: price.currencySubType ? (/xray/i.test(price.currencySubType) ? 'X-ray tickets' : stw.tidy(String(price.currencySubType).replace(/^.*:currency_?/i, ''))) : (price.currencyType || ''),
        price: price.finalPrice ?? price.regularPrice ?? 0, dailyLimit: e.dailyLimit ?? null }
    })
    const tickets = []
    for (const a of d.accounts) {
      try {
        const prof = await queryProfile(a)
        const it = Object.values(prof?.items || {}).find((v) => /^accountresource:currency_xrayllama$/i.test(v.templateId))
        tickets.push({ accountId: a.accountId, name: a.displayName, xray: it?.quantity ?? 0 })
      } catch (e) { tickets.push({ accountId: a.accountId, name: a.displayName, error: e.message }) }
    }
    return ok({ offers, tickets })
  } catch (e) { return bad(e) }
})
ipcMain.handle('llama-buy', async (_, id, offerId) => {
  try {
    const a = account(id)
    const c = lastCatalog[offerId]
    if (!c) throw new Error('Please refresh the llama list and try again.')
    await profileCall(a, 'PopulatePrerolledOffers', {})
    const price = c.price
    const j = await profileCall(a, 'PurchaseCatalogEntry', {
      offerId, purchaseQuantity: 1, currency: price.currencyType || 'GameItem',
      currencySubType: price.currencySubType || '', expectedTotalPrice: price.finalPrice ?? 0, gameContext: '',
    }, 'common_core')
    return ok({ items: (j.notifications || []).length })
  } catch (e) { return bad(e) }
})

// ---- Ventures ----
ipcMain.handle('ventures', async (_, id) => {
  try {
    const prof = await queryProfile(account(id))
    return ok({ ventures: stw.parseVentures(prof), quests: stw.parseQuests(prof).ventures })
  } catch (e) { return bad(e) }
})

// ---- Social ----
const FRIENDS = 'https://friends-public-service-prod.ol.epicgames.com/friends/api/v1'
ipcMain.handle('social', async (_, id) => {
  try {
    const a = account(id)
    const sum = await getJson(a, `${FRIENDS}/${a.accountId}/summary`)
    const ids = [...new Set([...(sum.friends || []), ...(sum.incoming || []), ...(sum.outgoing || [])].map((f) => f.accountId))]
    const names = {}
    for (let i = 0; i < ids.length; i += 100) {
      const q = ids.slice(i, i + 100).map((x) => 'accountId=' + encodeURIComponent(x)).join('&')
      const r = await fetch(`${PUBLIC}?${q}`, { headers: { Authorization: `bearer ${await bearer(a)}` } })
      if (r.ok) for (const u of await r.json()) names[u.id] = u.displayName
    }
    const nm = (f) => names[f.accountId] || f.accountId
    const friends = (sum.friends || []).map((f) => ({ name: nm(f), nickname: f.alias || '', favorite: !!f.favorite, online: null }))
    // Online first (when known), then friends with a nickname, then A to Z
    friends.sort((x, y) => (y.online === true) - (x.online === true) || (!!y.nickname) - (!!x.nickname) || x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }))
    const reqs = (list) => (list || []).map((f) => ({ name: nm(f) })).sort((x, y) => x.name.localeCompare(y.name))
    return ok({ friends, incoming: reqs(sum.incoming), outgoing: reqs(sum.outgoing) })
  } catch (e) { return bad(e) }
})

app.whenReady().then(() => {
  const w = new BrowserWindow({
    width: 760, height: 720, title: 'Outpost Launcher', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.loadFile(path.join(__dirname, 'index.html'))
})
app.on('window-all-closed', () => app.quit())
