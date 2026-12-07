const $ = (id) => document.getElementById(id)
const say = (t) => { $('msg').textContent = t }
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }

// ---- Tabs ----
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b))
  for (const id of ['activity', 'llamas', 'alerts', 'ventures', 'social', 'accounts']) $(id).classList.toggle('hide', id !== b.dataset.tab)
  const t = b.dataset.tab
  if (t === 'alerts') loadAlerts(false)
  if (t === 'activity') loadActivity()
  if (t === 'llamas') loadLlamas()
  if (t === 'ventures') drawFetchList('venList', 'Ventures', api.ventures, drawVentures)
  if (t === 'social') drawFetchList('socList', 'Social', api.social, drawSocial)
}))

// ---- Accounts ----
async function renderAccounts() {
  const s = await api.state()
  $('path').textContent = s.gamePath || '(not used on Linux)'
  const list = $('list'); list.textContent = ''
  if (!s.accounts.length) list.append(el('p', 'muted', 'No accounts yet.'))
  for (const a of s.accounts) {
    const card = el('div', 'card'), row = el('div', 'row')
    const xp = el('div', 'xp hide')
    const ex = el('button', 'sec', 'Exchange code')
    ex.onclick = async () => {
      ex.disabled = true; say('Generating exchange code...')
      const r = await api.exchangeCode(a.accountId)
      ex.disabled = false
      if (!r.ok) return say(r.error)
      say(''); showCode(xp, r)
    }
    const lp = el('div', 'xp hide')
    const lo = el('button', 'sec', 'Hero loadouts')
    lo.onclick = () => openLoadouts(a.accountId, lp, lo)
    const go = el('button', '', 'Launch')
    go.onclick = async () => { go.disabled = true; say('Starting Fortnite...')
      const r = await api.launch(a.accountId); say(r.ok ? 'Launched.' : r.error); go.disabled = false }
    const rm = el('button', 'sec', 'Remove')
    rm.onclick = async () => { await api.removeAccount(a.accountId); renderAccounts() }
    row.append(el('span', 'grow', a.displayName), lo, ex, go, rm)
    card.append(row, lp, xp); list.append(card)
  }
}

async function openLoadouts(accountId, box, btn) {
  if (!box.classList.contains('hide')) { box.classList.add('hide'); box.textContent = ''; return }
  btn.disabled = true; say('Loading hero loadouts...')
  const r = await api.loadouts(accountId)
  btn.disabled = false
  if (!r.ok) return say(r.error)
  say(''); drawLoadouts(accountId, box, btn, r.loadouts)
}
function drawLoadouts(accountId, box, btn, list) {
  box.textContent = ''; box.classList.remove('hide')
  box.append(el('div', 'muted', 'Pick the hero loadout you want to use. It switches on your Save the World account straight away. You can\'t change loadouts while you\'re in a mission.'))
  for (const l of list) {
    const row = el('div', 'row'); row.style.margin = '8px 0'
    const info = el('div', 'grow')
    info.append(el('b', '', l.name || `Loadout ${l.index + 1}`))
    if (l.active) info.append(el('span', 'tag p4 players', 'Active'))
    const lines = []
    if (l.commander) {
      lines.push(`Commander: ${l.commander.name}`)
      if (l.commander.text) lines.push(`${l.commander.text}`)
    } else lines.push('Commander: none set')
    lines.push(`Support team (${l.support} of 5): ${l.supportNames.length ? l.supportNames.join(', ') : 'empty'}`)
    lines.push(`Gadgets: ${l.gadgets?.length ? l.gadgets.join(', ') : 'none'}`)
    lines.push(`Team perk: ${l.teamPerk}`)
    for (const t of lines) info.append(el('div', 'muted', t))
    row.append(info)
    if (!l.active) {
      const use = el('button', '', 'Use this loadout')
      use.onclick = async () => {
        use.disabled = true; say('Switching loadout...')
        const res = await api.setLoadout(accountId, l.id)
        if (!res.ok) { use.disabled = false; return say(res.error) }
        const again = await api.loadouts(accountId)
        say('Loadout switched.')
        if (again.ok) drawLoadouts(accountId, box, btn, again.loadouts)
      }
      row.append(use)
    }
    box.append(row)
  }
  const close = el('button', 'sec', 'Close'); close.onclick = () => { box.classList.add('hide'); box.textContent = '' }
  box.append(close)
}
function showCode(box, r) {
  box.textContent = ''; box.classList.remove('hide')
  box.append(el('div', 'muted', 'One-time code. It expires in about 5 minutes. Anyone with it can sign in as this account, so keep it private.'))
  box.append(el('div', 'code', r.code))
  const bar = el('div', 'row'); bar.style.marginTop = '8px'
  const copy = el('button', 'sec', 'Copy code')
  copy.onclick = async () => { await api.copy(r.code); copy.textContent = 'Copied' }
  const link = el('button', 'sec', 'Copy sign-in link')
  link.onclick = async () => { await api.copy(r.url); link.textContent = 'Copied' }
  const web = el('button', 'sec', 'Open in browser')
  web.onclick = () => api.openUrl(r.url)
  const hide = el('button', 'sec', 'Hide')
  const clear = () => { box.textContent = ''; box.classList.add('hide'); api.copy('') }
  hide.onclick = clear
  bar.append(copy, link, web, hide); box.append(bar)
  setTimeout(() => { if (!box.classList.contains('hide')) { box.textContent = ''; box.classList.add('hide') } }, 300000)
}
$('open').onclick = () => api.openAuth()
async function addAccount(kind) {
  say('Adding...'); const r = await api.addAccount($('code').value, kind)
  if (r.ok) { $('code').value = ''; say('Account added.'); renderAccounts() } else say(r.error)
}
$('add').onclick = () => addAccount('authorization')
$('addx').onclick = () => addAccount('exchange')
$('pick').onclick = async () => { await api.pickGame(); renderAccounts() }

// ---- Mission alerts ----
let data = null
let done = new Set()
const ZONE_ORDER = ['Twine Peaks', 'Canny Valley', 'Plankerton', 'Stonewood', 'Ventures']
const fmtLeft = (iso) => {
  const ms = new Date(iso) - Date.now()
  if (!(ms > 0)) return 'expired'
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000)
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : `${h}h ${m}m left`
}
function fillSelect(sel, values) {
  const cur = sel.value, first = sel.options[0]
  sel.textContent = ''; sel.append(first)
  for (const v of [...new Set(values)].sort()) { const o = el('option', '', v); o.value = v; sel.append(o) }
  sel.value = [...sel.options].some((o) => o.value === cur) ? cur : ''
}
const sorters = {
  time: (a, b) => new Date(a.until) - new Date(b.until),
  'power-hi': (a, b) => (b.power ?? -1) - (a.power ?? -1),
  'power-lo': (a, b) => (a.power ?? 1e9) - (b.power ?? 1e9),
  zone: (a, b) => ZONE_ORDER.indexOf(a.theater) - ZONE_ORDER.indexOf(b.theater) || (b.power ?? -1) - (a.power ?? -1),
  'todo-first': (a, b) => done.has(a.id) - done.has(b.id) || new Date(a.until) - new Date(b.until),
  'done-first': (a, b) => done.has(b.id) - done.has(a.id) || new Date(a.until) - new Date(b.until),
}
function renderAlerts() {
  const out = $('alist'); out.textContent = ''
  if (!data) return
  const z = $('fz').value, r = $('fr').value, vb = $('fv').checked, q = $('fs').value.trim().toLowerCase(), show = $('fshow').value
  const live = data.alerts.filter((a) => fmtLeft(a.until) !== 'expired')
  const shown = live.filter((a) =>
    (!z || a.theater === z) && (!r || a.rewards.some((x) => x.name === r)) &&
    (!vb || a.rewards.some((x) => x.name === 'V-Bucks')) &&
    (show === 'all' || (show === 'done') === done.has(a.id)) &&
    (!q || (a.type + ' ' + a.players + ' ' + a.theater + ' ' + a.rewards.map((x) => x.name).join(' ')).toLowerCase().includes(q)))
    .sort(sorters[$('fsort').value])
  if (!shown.length) out.append(el('p', 'muted', live.length ? 'No missions match your choices.' : 'No mission alerts right now.'))
  for (const a of shown) {
    const card = el('div', 'card alert' + (done.has(a.id) ? ' done' : ''))
    const ico = el('img', 'ico'); ico.src = 'images/world/' + a.icon; ico.alt = ''
    const box = el('input'); box.type = 'checkbox'; box.checked = done.has(a.id); box.title = 'Mark as done'
    box.onchange = async () => {
      box.checked ? done.add(a.id) : done.delete(a.id)
      await api.setDone(a.id, box.checked); renderAlerts()
    }
    const body = el('div', 'body'), top = el('div', 'row')
    const head = el('div', 'grow head')
    head.append(el('b', '', a.type), el('span', 'tag players' + (a.players === '4 Player' ? ' p4' : ''), a.players), box)
    top.append(head, el('span', 'zone', `${a.theater}${a.power ? ' · Power ' + a.power : ''} · ${fmtLeft(a.until)}`))
    const rw = el('div')
    for (const x of a.rewards) rw.append(el('span', 'tag' + (x.name === 'V-Bucks' ? ' vb' : x.rarity ? ' r-' + x.rarity : ''), `${x.qty} × ${x.name}`))
    body.append(top, rw)
    if (a.modifiers.length) body.append(el('div', 'muted mods', 'Modifiers: ' + a.modifiers.join(', ')))
    card.append(ico, body); out.append(card)
  }
  const nDone = live.filter((a) => done.has(a.id)).length
  $('status').textContent = `Showing ${shown.length} of ${live.length} · ${nDone} done · updated ${new Date(data.fetchedAt).toLocaleTimeString()}`
}
let loading = false
async function loadAlerts(force) {
  if (loading || (!force && data && Date.now() - data.fetchedAt < 120000)) return renderAlerts()
  loading = true; $('refresh').disabled = true; $('status').textContent = 'Loading...'
  const r = await api.alerts()
  loading = false; $('refresh').disabled = false
  if (r.ok) {
    data = r; done = new Set(r.done)
    fillSelect($('fz'), r.alerts.map((a) => a.theater))
    fillSelect($('fr'), r.alerts.flatMap((a) => a.rewards.map((x) => x.name)))
    renderAlerts()
  } else {
    if (r.cached) { data = r.cached; renderAlerts() }
    $('status').textContent = r.error
  }
}
for (const id of ['fz', 'fr', 'fv', 'fs', 'fshow', 'fsort']) $(id).addEventListener('input', renderAlerts)
$('refresh').onclick = () => loadAlerts(true)
$('clearDone').onclick = async () => {
  if (!done.size || !confirm('Remove all ticks from your missions?')) return
  await api.clearDone(); done = new Set(); renderAlerts()
}
setInterval(() => { if (!$('alerts').classList.contains('hide')) loadAlerts(true) }, 300000)
setInterval(() => { if (data && !$('alerts').classList.contains('hide')) renderAlerts() }, 60000)


// ---- Shared helpers for the new tabs ----
const bar = (n, total) => { const w = el('div'); w.style.cssText = 'height:6px;background:#2c2c38;border-radius:3px;margin:4px 0;overflow:hidden'
  const f = el('div'); f.style.cssText = `height:100%;background:#5b5bd6;width:${total ? Math.min(100, n / total * 100) : 0}%`; w.append(f); return w }
const line = (label, value) => { const d = el('div'); d.append(el('span', 'muted', label + ': '), document.createTextNode(value)); return d }
async function accountsOrMsg(box, text) {
  const s = await api.state(); box.textContent = ''
  if (!s.accounts.length) { box.append(el('p', 'muted', text || 'Add an account on the Accounts tab first.')); return null }
  return s.accounts
}

// ---- Activity ----
function questRow(a, q, daily, refreshFn) {
  const r = el('div', 'row'); r.style.margin = '6px 0'
  const info = el('div', 'grow'); info.append(el('div', '', q.name))
  if (q.target) { info.append(bar(q.progress, q.target), el('div', 'muted', `${q.progress} of ${q.target}`)) }
  else if (q.progress) info.append(el('div', 'muted', `Progress: ${q.progress}`))
  r.append(info)
  if (daily) {
    const b = el('button', 'sec', 'Re-roll')
    b.onclick = async () => { if (!confirm(`Re-roll "${q.name}"? You will get a different daily quest.`)) return
      b.disabled = true; const x = await api.questReroll(a.accountId, q.id); if (!x.ok) { b.disabled = false; return say(x.error) }; refreshFn() }
    r.append(b)
  }
  return r
}
function drawActivity(card, a, r) {
  card.textContent = ''
  const head = el('div', 'row'); head.append(el('b', 'grow', a.displayName))
  const rf = el('button', 'sec', 'Refresh'); rf.onclick = () => fillActivity(card, a); head.append(rf); card.append(head)
  if (!r.ok) return card.append(el('div', 'muted', r.error))
  const p = r.party
  card.append(line('Mission', p ? `In a party of ${p.members}${p.zone ? ' (zone ' + p.zone + ')' : ''}` : 'Not in a mission right now'))
  if (p?.power) card.append(line('Power level', String(p.power)))
  if (p) card.append(line('Mode', p.members >= 4 ? '4 Player' : 'Normal'))
  const l = r.loadout
  card.append(el('div', 'muted', 'Active hero loadout'))
  if (!l) card.append(el('div', 'muted', 'None found'))
  else {
    card.append(line('Loadout', l.name), line('Commander', l.commander ? l.commander.name : 'none set'),
      line('Team perk', l.teamPerk), line('Support team', l.supportNames.length ? l.supportNames.join(', ') : 'empty'),
      line('Gadgets', l.gadgets.length ? l.gadgets.join(', ') : 'none'))
  }
  const sec = (title, list, daily) => { card.append(el('div', 'muted', title)); card.style.paddingBottom = '12px'
    if (!list.length) card.append(el('div', 'muted', 'Nothing active found')); for (const q of list) card.append(questRow(a, q, daily, () => fillActivity(card, a))) }
  sec('Weekly Mission Alert quest (160)', r.quests.alerts)
  sec('Weekly Mini-Storm King quests', r.quests.msk)
  const dh = el('div', 'row'); dh.append(el('span', 'muted grow', 'Daily quests'))
  const dr = el('button', 'sec', 'Refresh dailies')
  dr.onclick = async () => { dr.disabled = true; const x = await api.questRefresh(a.accountId); if (!x.ok) say(x.error); fillActivity(card, a) }
  dh.append(dr); card.append(dh)
  if (!r.quests.daily.length) card.append(el('div', 'muted', 'No daily quest right now'))
  for (const q of r.quests.daily) card.append(questRow(a, q, true, () => fillActivity(card, a)))
}
async function fillActivity(card, a) { card.append(el('div', 'muted', 'Loading...')); drawActivity(card, a, await api.activity(a.accountId)) }
async function loadActivity() {
  const box = $('actList'); const accts = await accountsOrMsg(box); if (!accts) return
  for (const a of accts) { const c = el('div', 'card'); box.append(c); fillActivity(c, a) }
}
$('actRefresh').onclick = loadActivity

// ---- Llamas ----
async function loadLlamas() {
  const box = $('llamaList'); box.textContent = ''; box.append(el('p', 'muted', 'Loading...'))
  const r = await api.llamas(); box.textContent = ''
  if (!r.ok) return box.append(el('p', 'muted', r.error))
  const top = el('div', 'card'); top.append(el('b', '', 'X-ray tickets'))
  for (const t of r.tickets) top.append(line(t.name, t.error ? t.error : String(t.xray)))
  box.append(top, el('h2', '', "Today's llamas"))
  if (!r.offers.length) box.append(el('p', 'muted', 'No llamas were listed by the shop.'))
  const s = await api.state()
  for (const o of r.offers) {
    const c = el('div', 'card row'); const i = el('div', 'grow'); i.append(el('b', '', o.name),
      el('div', 'muted', o.price ? `${o.price} ${o.currency}` : 'Free'))
    const pick = el('select'); for (const a of s.accounts) pick.append(new Option(a.displayName, a.accountId))
    const buy = el('button', '', 'Purchase')
    buy.onclick = async () => { const who = pick.selectedOptions[0].textContent
      if (!confirm(`Buy "${o.name}" for ${who}${o.price ? ' for ' + o.price + ' ' + o.currency : ' (free)'}?`)) return
      buy.disabled = true; const x = await api.llamaBuy(pick.value, o.offerId); buy.disabled = false
      say(''); alert(x.ok ? 'Purchased. Open the game to open your llama.' : x.error); if (x.ok) loadLlamas() }
    c.append(i, pick, buy); box.append(c)
  }
}
$('llamaRefresh').onclick = loadLlamas

// ---- Ventures & Social (Fetch Data per account) ----
async function drawFetchList(boxId, title, fn, draw) {
  const box = $(boxId); const accts = await accountsOrMsg(box); if (!accts) return
  for (const a of accts) {
    const card = el('div', 'card'), row = el('div', 'row'), out = el('div'); out.style.marginTop = '8px'
    const b = el('button', 'sec', 'Fetch Data')
    b.onclick = async () => { b.disabled = true; out.textContent = 'Loading...'; const r = await fn(a.accountId); b.disabled = false
      out.textContent = ''; r.ok ? draw(out, r) : out.append(el('div', 'muted', r.error)) }
    row.append(el('b', 'grow', a.displayName), b); card.append(row, out)
    if (title === 'Social') { card.append(); }
    box.append(card)
  }
}
function drawVentures(out, r) {
  const v = r.ventures
  out.append(line('Ventures level', v.level != null ? String(v.level) : 'Not available'),
    line('Ventures power level', v.power != null ? String(v.power) : 'Not available'))
  out.append(el('div', 'muted', 'Active quests'))
  if (!r.quests.length) out.append(el('div', 'muted', 'None found'))
  for (const q of r.quests) out.append(el('div', '', q.name + (q.progress ? ` (${q.progress})` : '')))
}
function drawSocial(out, r) {
  out.append(el('div', 'muted', `Friends (${r.friends.length}) — online status isn't available yet, so friends are sorted by nickname, then A to Z`))
  if (!r.friends.length) out.append(el('div', 'muted', 'No friends found'))
  for (const f of r.friends) out.append(el('div', '', f.name + (f.nickname ? `  “${f.nickname}”` : '')))
  const box = el('div', 'card'); box.style.marginTop = '10px'
  box.append(el('b', '', 'Friend requests'))
  box.append(el('div', 'muted', `Incoming (${r.incoming.length})`)); for (const f of r.incoming) box.append(el('div', '', f.name))
  box.append(el('div', 'muted', `Outgoing (${r.outgoing.length})`)); for (const f of r.outgoing) box.append(el('div', '', f.name))
  out.append(box)
}

renderAccounts(); loadActivity()
