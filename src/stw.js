// Reads Save the World profile data into things a person can understand.
const HERO_NAMES = require('./data/heroes.json')
const CURVE = require('./data/rating-curve.json')

const RARITY = { c: 'Common', uc: 'Uncommon', r: 'Rare', vr: 'Epic', sr: 'Legendary', ur: 'Mythic' }
const CLASSES = { commando: 'Soldier', ninja: 'Ninja', outlander: 'Outlander', constructor: 'Constructor' }
const tidy = (t) => String(t).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\s+/g, ' ').trim()
const looksLikeCode = (t) => !/^[A-Za-z0-9 '!&.#-]{1,24}$/.test(t) || /^[0-9a-f-]{12,}$/i.test(t)

function describeHero(item) {
  if (!item?.templateId) return null
  const id = String(item.templateId).split(':').pop()
  const m = id.match(/^hid_([a-z]+)_(.*?)_?(ur|sr|vr|uc|r|c)?_?t(\d+)$/i)
  if (!m) return { name: tidy(id), text: '' }
  const [, cls, , rar, tier] = m
  const base = id.replace(/_(ur|sr|vr|r|uc|c)_t\d+$/i, '')
  const kind = `${RARITY[(rar || 'c').toLowerCase()]} ${CLASSES[cls.toLowerCase()] || tidy(cls)}`
  return { name: HERO_NAMES[base] || kind, known: !!HERO_NAMES[base], text: `${kind} · Tier ${Number(tier)}` }
}

function gadgetName(g) {
  const id = String(g?.gadget || g || '').split(':').pop().replace(/^g_/i, '')
  return id ? tidy(id) : ''
}

// Team perk: "None" only when nothing is set; if we can't turn it into a name, show the raw code.
function teamPerkName(ref, items) {
  if (!ref) return 'None'
  const item = items[ref]
  if (item?.templateId) return tidy(String(item.templateId).split(':').pop().replace(/^(teamperk|tp)_?/i, '')) || String(ref)
  const s = String(ref)
  if (/^TeamPerk:/i.test(s)) return tidy(s.split(':').pop().replace(/^(teamperk|tp)_?/i, '')) || s
  return s
}

function parseLoadouts(prof) {
  const items = prof?.items || {}
  const active = prof?.stats?.attributes?.selected_hero_loadout
  const raw = Object.entries(items).filter(([, v]) => String(v.templateId).startsWith('CampaignHeroLoadout:'))
    .sort((x, y) => (x[1].attributes?.loadout_index ?? 99) - (y[1].attributes?.loadout_index ?? 99))
  return raw.map(([itemId, v], pos) => {
    const crew = v.attributes?.crew_members || {}
    const supportHeroes = Object.entries(crew).filter(([k, h]) => k !== 'commanderslot' && h)
      .map(([, h]) => describeHero(items[h])?.name).filter(Boolean)
    const number = Number.isInteger(v.attributes?.loadout_index) ? v.attributes.loadout_index + 1 : pos + 1
    const given = String(v.attributes?.loadout_name || '').trim()
    const gadgets = (v.attributes?.gadgets || []).map(gadgetName).filter(Boolean)
    return {
      id: itemId, active: itemId === active,
      name: given && !looksLikeCode(given) ? given : `Loadout ${number}`,
      commander: describeHero(items[crew.commanderslot]),
      support: supportHeroes.length, supportNames: supportHeroes, gadgets,
      teamPerk: teamPerkName(v.attributes?.team_perk, items),
    }
  })
}

// ---- Quests ----
const questState = (a) => String(a?.quest_state || '').toLowerCase()
const progressOf = (a) => Object.entries(a || {}).filter(([k, v]) => k.startsWith('completion_') && typeof v === 'number').reduce((n, [, v]) => n + v, 0)
function questName(templateId) {
  return tidy(String(templateId).replace(/^Quest:/i, '').replace(/^(daily|weekly)_?/i, ''))
}
function parseQuests(prof) {
  const out = { daily: [], msk: [], alerts: [], ventures: [] }
  for (const [id, v] of Object.entries(prof?.items || {})) {
    const t = String(v.templateId || '')
    if (!/^quest:/i.test(t) || questState(v.attributes) !== 'active') continue
    const low = t.toLowerCase()
    const q = { id, templateId: t, name: questName(t), progress: progressOf(v.attributes), target: null }
    if (low.startsWith('quest:daily_')) out.daily.push(q)
    else if (/phoenix|venture/.test(low)) out.ventures.push(q)
    else if (low.includes('stormking')) out.msk.push(q)
    else if (low.includes('weekly') && /alert/.test(low)) { q.target = 160; out.alerts.push(q) }
  }
  return out
}

// ---- Ventures ----
function curveEval(x) {
  if (x < CURVE[0][0]) return CURVE[0][1]
  const last = CURVE[CURVE.length - 1]
  if (x >= last[0]) return last[1]
  const i = CURVE.findIndex((k) => k[0] > x)
  const [t0, v0] = CURVE[i - 1], [t1, v1] = CURVE[i]
  const f = (x - t0) / (t1 - t0)
  return v0 * (1 - f) + v1 * f
}
function parseVentures(prof) {
  const items = Object.values(prof?.items || {})
  let fort = 0
  for (const v of items) {
    const t = String(v.templateId || '').toLowerCase()
    if (t.startsWith('stat:') && t.includes('phoenix') && /fortitude|resistance|technology|offense/.test(t)) fort += v.quantity || 0
  }
  const xpItem = items.find((v) => String(v.templateId).toLowerCase() === 'accountresource:phoenixxp')
  // Ventures level is stored with the Ventures progress; look for it wherever Epic keeps it
  let level = null
  const attrs = prof?.stats?.attributes || {}
  for (const [k, v] of Object.entries(attrs)) {
    if (/phoenix|venture/i.test(k) && v && typeof v === 'object' && Number.isFinite(v.level)) level = v.level
    else if (/phoenix.*level|venture.*level/i.test(k) && Number.isFinite(v)) level = v
  }
  const levelItem = items.find((v) => /phoenix.*level|venture.*level/i.test(String(v.templateId)) && Number.isFinite(v.quantity))
  if (level == null && levelItem) level = levelItem.quantity
  return {
    level, xp: xpItem?.quantity ?? null,
    power: fort > 0 ? Math.round(curveEval(fort * 4) * 100) / 100 : null,
    fortStats: fort,
  }
}

module.exports = { describeHero, parseLoadouts, parseQuests, parseVentures, tidy, looksLikeCode }
