// Turns Epic's internal item/mission names into plain English.
// Name tables and zone logic are adapted from Aerial Launcher (GPL-3.0).
const resources = require('./data/resources.json')
const ingredients = require('./data/ingredients.json')
const traps = require('./data/traps.json')
const world = require('./data/world.json')
const fs = require('node:fs')
const path = require('node:path')
const ICONS = new Set(fs.readdirSync(path.join(__dirname, 'images', 'world')))
function iconFor(key, group) {
  for (const f of [`${key}${group ? '-group' : ''}.png`, `${key}.png`]) if (ICONS.has(f)) return f
  return 'question.png'
}

const RARITY = { c: 'Common', uc: 'Uncommon', r: 'Rare', vr: 'Epic', sr: 'Legendary', ur: 'Mythic' }
const MISSION_TYPES = {
  quest: 'Story Mission', atlas: 'Fight the Storm', 'atlas-c2': 'Fight the Storm (2 Gates)',
  'atlas-c3': 'Fight the Storm (3 Gates)', 'atlas-c4': 'Fight the Storm (4 Gates)',
  dtb: 'Deliver the Bomb', dte: 'Destroy the Encampments', eac: 'Eliminate and Collect',
  ets: 'Evacuate the Shelter', rescue: 'Rescue the Survivors', 'mini-boss': 'Mini-Boss',
  htm: 'Haunt the Titan', htr: 'Hit the Road', ptp: 'Protect the Presents', radar: 'Build the Radar Grid',
  refuel: 'Refuel the Homebase', resupply: 'Resupply', rocket: 'Launch the Rocket', rtd: 'Retrieve the Data',
  rtl: 'Ride the Lightning', rts: 'Repair the Shelter', stn: 'Survive the Night',
  'storm-shield': 'Storm Shield Defense', tts: 'Trap the Storm',
}
const WORLD_NAMES = {
  '33A2311D4AE64B361CCE27BC9F313C8B': 'Stonewood', D477605B4FA48648107B649CE97FCF27: 'Plankerton',
  E6ECBD064B153234656CB4BDE6743870: 'Canny Valley', D9A801C5444D1C74D1B7DAB5C7C12C5B: 'Twine Peaks',
}
const BASE_WORLDS = Object.keys(WORLD_NAMES)

const words = (t) => String(t).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
const title = (t) => words(t).replace(/\b[a-z]/g, (c) => c.toUpperCase())
const firstKey = (key, table) => Object.entries(table).find(([id]) => key.includes(id))

function rarityOf(id) {
  const m = id.match(/_(ur|sr|vr|uc|r|c)(?:_|$)/)
  return m ? m[1] : 'c'
}

// itemType like "AccountResource:currency_mtxswap" -> { name, rarity }
function reward(itemType) {
  const key = String(itemType).replace(/_((very)?low|medium|(very)?high|extreme)$/gi, '')
    .replace('AccountResource:', '').replace('CardPack:zcp_', '')
  const rarity = rarityOf(key.includes(':') ? key.split(':')[1] : key)
  const res = firstKey(key, resources)
  if (res) return { name: res[1].name, rarity: null }
  const ing = firstKey(key, ingredients)
  if (ing) return { name: ing[1].name, rarity: null }
  const kind = key.split(':')[0]
  const r = RARITY[rarity]
  if (key.startsWith('Worker:')) return { name: `${r} ${key.includes('manager') ? 'Lead ' : ''}Survivor`, rarity }
  if (kind === 'Hero') return { name: `${r} Hero`, rarity }
  if (kind === 'Defender') return { name: `${r} Defender`, rarity }
  const trap = firstKey(key, traps)
  if (trap) return { name: `${r} ${trap[1].name}`, rarity }
  if (kind === 'Schematic') return { name: `${r} Schematic`, rarity }
  const raw = key.includes(':') ? key.split(':')[1] : key
  return { name: title(raw), rarity: null }
}

function modifierName(itemType) {
  const key = String(itemType).replace('GameplayModifier:', '').toLowerCase()
  return world.modifiers[key] || title(key.replace(/^gm_/, ''))
}

function missionType(generator, theaterId) {
  const g = String(generator || '').trim()
  const hit = Object.entries(world.categories).find(([, pats]) => pats.some((p) => g.includes(p)))
  if (hit) {
    let [key] = hit
    if (theaterId === Object.keys(WORLD_NAMES)[0] && key === 'ets') key = 'rescue'
    const group = key === 'rescue' ? false : g.toLowerCase().includes('group')
    return { label: MISSION_TYPES[key], key, group }
  }
  // Unknown generator: make the raw name readable rather than hide it
  const raw = g.split('/').pop().split('.')[0].replace(/^MissionGen_?/i, '').replace(/^T\d+_?/i, '')
  return { label: title(raw.replace(/_?Group$/i, '')) || 'Mission', key: 'unknown', group: /group/i.test(g) }
}

// Works out each tile's zone (and so its power level) from the theater regions
function buildAlerts(data) {
  const theaters = new Map()
  for (const t of data.theaters || []) {
    if (!(t.missionRewardNamedWeightsRowName === 'Theater.Phoenix' || BASE_WORLDS.includes(t.uniqueId))) continue
    const tiles = {}
    for (const region of t.regions || []) {
      if (['mission', 'outpost'].includes(String(region.uniqueId).toLowerCase())) continue
      const raw = region.missionData?.difficultyWeights?.[0]?.difficultyInfo?.rowName?.trim()
      if (!raw) continue
      let zone = raw.replace('Theater_', '').replace('_Group', '')
      if (zone === world.stormKing.CannyValley) zone = 'Hard_Zone5'
      else if (zone === world.stormKing.TwinePeaks) zone = 'Endgame_Zone5'
      for (const i of region.tileIndices || []) tiles[i] = zone
    }
    theaters.set(t.uniqueId, { name: t.displayName?.en || WORLD_NAMES[t.uniqueId] || 'Ventures', tiles, base: BASE_WORLDS.includes(t.uniqueId) })
  }
  const alerts = []
  for (const block of data.missionAlerts || []) {
    const th = theaters.get(block.theaterId)
    if (!th) continue
    const missions = (data.missions || []).find((m) => m.theaterId === block.theaterId)?.availableMissions || []
    for (const al of block.availableMissionAlerts || []) {
      const m = missions.find((x) => x.tileIndex === al.tileIndex)
      const zone = th.tiles[al.tileIndex]
      const power = world.power[block.theaterId]?.[zone] ?? world.power.ventures[zone] ?? null
      const type = missionType(m?.missionGenerator || al.categoryName, block.theaterId)
      const merged = new Map()
      for (const i of al.missionAlertRewards?.items || []) merged.set(i.itemType, (merged.get(i.itemType) || 0) + (i.quantity || 1))
      alerts.push({
        id: al.missionAlertGuid,
        theater: th.base ? th.name : 'Ventures',
        power,
        type: type.label,
        players: type.group ? '4 Player' : 'Normal',
        icon: iconFor(type.key, type.group),
        until: al.availableUntil,
        rewards: [...merged].map(([k, q]) => ({ ...reward(k), qty: q })),
        modifiers: (al.missionAlertModifiers?.items || []).map((i) => modifierName(i.itemType)),
      })
    }
  }
  return alerts
}

module.exports = { buildAlerts, reward, modifierName, missionType }
