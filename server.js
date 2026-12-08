import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.PORT) || 5180
const ROOT = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(ROOT, 'public')
const USER_AGENT = 'poe-items/0.1 (personal Path of Exile item lookup)'
const NINJA = 'https://poe.ninja/poe1/api'
const TRADE = 'https://www.pathofexile.com/api/trade'
const CACHE_MS = 30 * 60 * 1000
const CACHE_DIR = path.join(ROOT, 'data', 'cache')
const CHAOS_ICON = 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyRerollRare.png'
const DIVINE_ICON = 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyModValues.png'

const ITEM_TYPES = [
  'UniqueWeapon',
  'UniqueArmour',
  'UniqueAccessory',
  'UniqueFlask',
  'UniqueJewel',
  'UniqueRelic',
  'UniqueMap',
  'Map',
  'Invitation',
  'IncursionTemple',
  'ClusterJewel',
  'SkillGem',
]

const EXCHANGE_TYPES = [
  'Currency',
  'Fragment',
  'Runegraft',
  'AllflameEmber',
  'Tattoo',
  'Omen',
  'DjinnCoin',
  'Ducat',
  'EnshroudingCrystal',
  'DivinationCard',
  'Artifact',
  'Oil',
  'DeliriumOrb',
  'Scarab',
  'Astrolabe',
  'Thread',
  'Fossil',
  'Resonator',
  'Essence',
]

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/bosses': ['bosses.html', 'text/html; charset=utf-8'],
  '/bosses.html': ['bosses.html', 'text/html; charset=utf-8'],
  '/bosses.js': ['bosses.js', 'text/javascript; charset=utf-8'],
  '/bosses.json': ['bosses.json', 'application/json; charset=utf-8'],
}

const cache = new Map()
const pending = new Map()
let tradeQueue = Promise.resolve()

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(payload)
}

function cachePath(key) {
  return path.join(CACHE_DIR, `${createHash('sha256').update(key).digest('hex')}.json`)
}

function freshEntry(entry) {
  if (!entry || Date.now() - entry.at >= CACHE_MS) return null
  return entry
}

function oldestAt(urls) {
  const times = urls.map((url) => cache.get(url)?.at).filter((at) => typeof at === 'number')
  return times.length ? Math.min(...times) : Date.now()
}

async function readEntry(key) {
  try {
    const entry = JSON.parse(await readFile(cachePath(key), 'utf8'))
    if (!entry || typeof entry.at !== 'number' || !('data' in entry)) return null
    return entry
  } catch {
    return null
  }
}

async function writeEntry(key, entry) {
  try {
    await mkdir(CACHE_DIR, { recursive: true })
    await writeFile(cachePath(key), JSON.stringify(entry))
  } catch {
    // A failed save still leaves the response in memory for this run.
  }
}

async function getJson(url) {
  const hit = freshEntry(cache.get(url))
  if (hit) return hit.data
  const existing = pending.get(url)
  if (existing) return existing
  const task = (async () => {
    const stored = freshEntry(await readEntry(url))
    if (stored) {
      cache.set(url, stored)
      return stored.data
    }
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      })
      if (response.status === 404) return null
      if (!response.ok) {
        const text = await response.text()
        throw new Error(`${response.status} from ${url}: ${text.slice(0, 180)}`)
      }
      const data = await response.json()
      const entry = { at: Date.now(), data }
      cache.set(url, entry)
      await writeEntry(url, entry)
      return data
    } catch (error) {
      const stale = cache.get(url) || await readEntry(url)
      if (stale && 'data' in stale) return stale.data
      throw error
    }
  })()
  pending.set(url, task)
  try {
    return await task
  } finally {
    if (pending.get(url) === task) pending.delete(url)
  }
}

function tradeFetch(url, options = {}) {
  const run = tradeQueue.then(async () => {
    await sleep(1200)
    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
    const text = await response.text()
    let data = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = { error: text.slice(0, 180) }
    }
    if (!response.ok) {
      const message = data?.error?.message || data?.error || response.statusText
      const error = new Error(typeof message === 'string' ? message : `Trade request failed (${response.status})`)
      error.status = response.status
      throw error
    }
    return data
  })
  tradeQueue = run.then(
    () => {},
    () => {},
  )
  return run
}

function modifierTexts(line) {
  const mods = []
  for (const mod of line.explicitModifiers || []) if (mod?.text) mods.push(mod.text)
  const mutated = Array.isArray(line.mutatedModifiers) ? line.mutatedModifiers : [line.mutatedModifiers]
  for (const mod of mutated) if (mod?.text) mods.push(mod.text)
  return mods
}

function attachDifferences(items) {
  const groups = new Map()
  for (const item of items) {
    const key = item.name
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  for (const group of groups.values()) {
    const comparable = group.filter((item) => item.modifiers.length > 0)
    const shared = comparable.length < 2
      ? new Set(comparable[0]?.modifiers || [])
      : comparable
          .map((item) => new Set(item.modifiers))
          .reduce((common, mods) => new Set([...common].filter((mod) => mods.has(mod))))
    for (const item of group) {
      item.differences = item.modifiers.filter((mod) => !shared.has(mod))
      delete item.modifiers
    }
  }
  return items
}

function mapLine(line, category) {
  const name = line.name || line.currencyTypeName || ''
  if (!name) return null
  return {
    name,
    baseType: line.baseType || line.itemType || '',
    category,
    icon: line.icon || '',
    chaos: line.chaosValue ?? line.chaosEquivalent ?? null,
    divine: line.divineValue ?? null,
    listingCount: line.listingCount ?? null,
    links: line.links ?? null,
    levelRequired: line.levelRequired ?? null,
    variant: line.variant || '',
    modifiers: modifierTexts(line),
    gemLevel: line.gemLevel ?? null,
    gemQuality: line.gemQuality ?? null,
    corrupted: Boolean(line.corrupted),
    detailsId: line.detailsId || '',
  }
}

async function leagues() {
  const state = await getJson(`${NINJA}/data/index-state`)
  const current = state?.economyLeagues || []
  return current
    .filter((league) => !league.isPrivate)
    .map((league) => ({ id: league.name, name: league.displayName || league.name }))
}

function rateFromExchange(data) {
  const divineItem = data?.items?.find((item) => item.name === 'Divine Orb')
  const price = (data?.lines || []).find((line) => line.id === divineItem?.id)
  if (price?.primaryValue > 0) return price.primaryValue
  const perChaos = data?.core?.rates?.divine
  return perChaos > 0 ? 1 / perChaos : null
}

async function exchangeRate(league) {
  const leagueName = encodeURIComponent(league)
  const exchangeUrl = `${NINJA}/economy/exchange/current/overview?league=${leagueName}&type=Currency`
  const currencyUrl = `${NINJA}/economy/stash/current/currency/overview?league=${leagueName}&type=Currency`
  const [exchange, currency] = await Promise.all([
    getJson(exchangeUrl),
    getJson(currencyUrl),
  ])
  const lines = currency?.lines || []
  const chaos = lines.find((line) => line.currencyTypeName === 'Chaos Orb')
  const divine = lines.find((line) => line.currencyTypeName === 'Divine Orb')
  const chaosItem = exchange?.items?.find((item) => item.name === 'Chaos Orb')
  const divineItem = exchange?.items?.find((item) => item.name === 'Divine Orb')
  return {
    league,
    chaosPerDivine: rateFromExchange(exchange),
    chaosIcon: absoluteIcon(chaosItem?.image) || chaos?.icon || CHAOS_ICON,
    divineIcon: absoluteIcon(divineItem?.image) || divine?.icon || DIVINE_ICON,
    updatedAt: oldestAt([exchangeUrl, currencyUrl]),
  }
}

function lineName(line) {
  return line.name || line.currencyTypeName || ''
}

function lineChaos(line) {
  const value = line.chaosValue ?? line.chaosEquivalent
  return value == null ? null : Number(value)
}

function absoluteIcon(icon) {
  if (!icon) return ''
  if (icon.startsWith('http')) return icon
  if (icon.startsWith('/')) return `https://web.poecdn.com${icon}`
  return icon
}

function quoteItem(name, lines, divineRate) {
  const wanted = name.toLowerCase()
  let matches = lines.filter((line) => lineName(line).toLowerCase() === wanted)
  const variant = name.match(/^(.*)\s+\(([^)]+)\)$/)
  if (variant) {
    const base = variant[1].toLowerCase()
    const detail = variant[2].toLowerCase()
    const variantMatches = lines.filter((line) => {
      if (lineName(line).toLowerCase() !== base) return false
      const text = `${line.variant || ''}`.toLowerCase()
      if (!text) return false
      return text.includes(detail) || detail.includes(text) || detail.split(/\s+/).some((word) => word.length > 2 && text.includes(word))
    })
    if (variantMatches.length) matches = variantMatches
    else if (!matches.length) matches = lines.filter((line) => lineName(line).toLowerCase() === base)
  }
  const priced = matches
    .map((line) => ({ chaos: lineChaos(line), icon: absoluteIcon(line.icon) }))
    .filter((entry) => entry.chaos != null && entry.chaos > 0)
  if (!priced.length) return null
  const chaos = Math.min(...priced.map((entry) => entry.chaos))
  const icon = priced.find((entry) => entry.chaos === chaos)?.icon || priced.find((entry) => entry.icon)?.icon || ''
  return {
    chaos,
    divine: divineRate ? chaos / divineRate : null,
    from: priced.length > 1 && Math.max(...priced.map((entry) => entry.chaos)) > chaos * 1.25,
    icon,
  }
}

async function economyLines(league) {
  const leagueName = encodeURIComponent(league)
  const stashUrls = [
    ...ITEM_TYPES.map((type) => `${NINJA}/economy/stash/current/item/overview?league=${leagueName}&type=${type}`),
    ...['Currency', 'Fragment'].map((type) => `${NINJA}/economy/stash/current/currency/overview?league=${leagueName}&type=${type}`),
  ]
  const exchangeUrls = EXCHANGE_TYPES.map((type) => `${NINJA}/economy/exchange/current/overview?league=${leagueName}&type=${type}`)
  const [stashPayloads, exchangePayloads] = await Promise.all([
    Promise.all(stashUrls.map((url) => getJson(url))),
    Promise.all(exchangeUrls.map((url) => getJson(url))),
  ])
  const lines = []
  let divineRate = null
  for (const data of stashPayloads) {
    for (const line of data?.lines || []) lines.push(line)
  }
  const byName = new Map(lines.map((line) => [lineName(line).toLowerCase(), line]))
  for (const data of exchangePayloads) {
    const priced = new Map((data?.lines || []).map((line) => [line.id, line]))
    for (const item of data?.items || []) {
      if (!item?.name || item.name === 'Chaos Orb') continue
      const price = priced.get(item.id)
      if (item.name === 'Divine Orb') {
        if (price?.primaryValue > 0) divineRate = price.primaryValue
        continue
      }
      if (price?.primaryValue == null || price.primaryValue <= 0) continue
      const icon = absoluteIcon(item.image)
      const existing = byName.get(item.name.toLowerCase())
      if (existing) {
        existing.chaosValue = price.primaryValue
        if (!existing.icon && icon) existing.icon = icon
        continue
      }
      const line = { name: item.name, chaosValue: price.primaryValue, icon }
      lines.push(line)
      byName.set(item.name.toLowerCase(), line)
    }
  }
  const iconUrl = `${NINJA}/economy/stash/current/search?league=${encodeURIComponent(league)}&query=a`
  const icons = await iconIndex(league)
  for (const line of lines) {
    if (!line.icon) line.icon = icons.get(lineName(line).toLowerCase()) || ''
  }
  return { lines, divineRate, updatedAt: oldestAt([...stashUrls, ...exchangeUrls, iconUrl]) }
}

const DIV_CARD_ICON = 'https://web.poecdn.com/image/Art/2DItems/Divination/InventoryIcon.png'

async function iconIndex(league) {
  const data = await getJson(`${NINJA}/economy/stash/current/search?league=${encodeURIComponent(league)}&query=a`)
  const icons = new Map()
  for (const group of Object.values(data?.items || {})) {
    for (const item of group || []) {
      const name = item?.name?.toLowerCase()
      if (!name || icons.has(name)) continue
      const icon = item.icon?.includes('/Divination/InventoryIcon') ? DIV_CARD_ICON : item.icon
      if (icon) icons.set(name, icon)
    }
  }
  return icons
}

const UNIDENTIFIED_JEWELS = [
  { name: "Watcher's Eye", type: 'Prismatic Jewel', corrupted: false },
  { name: 'Forbidden Flesh', type: 'Cobalt Jewel', corrupted: true },
  { name: 'Forbidden Flame', type: 'Crimson Jewel', corrupted: true },
  { name: "Zana's Ingenuity", type: 'Prismatic Ring', corrupted: false },
  { name: 'Sublime Vision', type: 'Prismatic Jewel', corrupted: false },
]
const JEWEL_ILVLS = [85, 86, 87]
const unidCache = new Map()
const tierJobs = new Map()
let catalogPromise

function bossCatalog() {
  if (!catalogPromise) {
    catalogPromise = readFile(path.join(PUBLIC, 'bosses.json'), 'utf8')
      .then((text) => JSON.parse(text))
      .catch((error) => {
        catalogPromise = null
        throw error
      })
  }
  return catalogPromise
}

function tierTargets(bosses) {
  const levels = new Map()
  const unidentified = new Set()
  for (const boss of bosses) {
    for (const difficulty of boss.difficulties || []) {
      for (const item of difficulty.items || []) {
        if (!item?.name) continue
        if (item.unidentified) unidentified.add(item.name)
        if (!item.minIlvl && !item.maxIlvl) continue
        if (!levels.has(item.name)) levels.set(item.name, new Set())
        const wanted = levels.get(item.name)
        for (const ilvl of JEWEL_ILVLS) {
          if (item.minIlvl && ilvl < item.minIlvl) continue
          if (item.maxIlvl && ilvl > item.maxIlvl) continue
          wanted.add(ilvl)
        }
      }
    }
  }
  const byIlvl = UNIDENTIFIED_JEWELS
    .filter((jewel) => levels.has(jewel.name))
    .map((jewel) => ({ ...jewel, ilvls: [...levels.get(jewel.name)].sort((a, b) => a - b) }))
  const byPrice = UNIDENTIFIED_JEWELS
    .filter((jewel) => unidentified.has(jewel.name) && !levels.has(jewel.name))
    .map((jewel) => ({ ...jewel, ilvls: [null] }))
  return [...byIlvl, ...byPrice]
}

function tradePrice(amount, currency, divineRate) {
  if (amount == null || amount <= 0) return null
  if (currency === 'divine') return { chaos: divineRate ? amount * divineRate : amount, divine: amount }
  if (currency === 'chaos') return { chaos: amount, divine: divineRate ? amount / divineRate : null }
  return null
}

async function searchJewelTier(league, jewel, ilvl) {
  const misc = {
    identified: { option: 'false' },
    corrupted: { option: jewel.corrupted ? 'true' : 'false' },
  }
  if (ilvl != null) misc.ilvl = { min: ilvl, max: ilvl }
  const query = {
    status: { option: 'securable' },
    name: jewel.name,
    type: jewel.type,
    filters: {
      misc_filters: { filters: misc },
      type_filters: { filters: { rarity: { option: 'unique' } } },
    },
    stats: [{ type: 'and', filters: [] }],
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await runTradeSearch(league, query, jewel.name, jewel.type)
    } catch (error) {
      const wait = Number(String(error.message).match(/wait (\d+) seconds/)?.[1])
      if (error.status !== 429 || !wait || attempt === 3) throw error
      await sleep((wait + 2) * 1000)
    }
  }
}

async function cachedTiers(league) {
  const hit = freshEntry(unidCache.get(league))
  if (hit) return hit.data
  const stored = freshEntry(await readEntry(`tiers:${league}`))
  if (!stored) return null
  unidCache.set(league, stored)
  return stored.data
}

async function unidentifiedTiers(league, divineRate) {
  const jewels = tierTargets(await bossCatalog())
  const cached = await cachedTiers(league)
  const tiers = { ...(cached || {}) }
  const missing = jewels.filter((jewel) => !Array.isArray(tiers[jewel.name]))
  if (cached && !missing.length) return cached
  let failed = false
  for (const jewel of missing) {
    const rows = []
    for (const ilvl of jewel.ilvls) {
      let found
      try {
        found = await searchJewelTier(league, jewel, ilvl)
      } catch {
        failed = true
        break
      }
      const priced = found.listings
        .map((row) => {
          const price = tradePrice(row.price, row.currency, divineRate)
          if (!price) return null
          return ilvl == null ? price : { ilvl, ...price }
        })
        .filter(Boolean)
        .sort((a, b) => a.chaos - b.chaos)
      if (priced.length) rows.push(priced[0])
    }
    if (failed) break
    tiers[jewel.name] = rows
  }
  if (!failed) {
    const entry = { at: Date.now(), data: tiers }
    unidCache.set(league, entry)
    await writeEntry(`tiers:${league}`, entry)
  }
  return tiers
}

function jewelTiers(league) {
  const existing = tierJobs.get(league)
  if (existing) return existing
  const job = (async () => {
    const rate = await exchangeRate(league)
    return unidentifiedTiers(league, rate.chaosPerDivine)
  })()
  tierJobs.set(league, job)
  job.finally(() => {
    if (tierJobs.get(league) === job) tierJobs.delete(league)
  })
  return job
}

function applyTiers(prices, tiers) {
  for (const [name, rows] of Object.entries(tiers || {})) {
    if (!prices[name]) prices[name] = { chaos: rows[0]?.chaos ?? null, divine: rows[0]?.divine ?? null, icon: '' }
    prices[name].tiers = rows
  }
}

async function bossPrices(league) {
  const bosses = await bossCatalog()
  const names = [...new Set(bosses.flatMap((boss) => boss.difficulties.flatMap((difficulty) => [
    ...difficulty.items.map((item) => item.name || item),
    ...(difficulty.entry?.items || []).map((item) => item.name),
  ])))]
  const { lines, divineRate, updatedAt } = await economyLines(league)
  const prices = {}
  for (const name of names) prices[name] = quoteItem(name, lines, divineRate)
  applyTiers(prices, await cachedTiers(league))
  return { league, prices, updatedAt }
}

async function searchItems(league, query) {
  const needle = query.trim().toLowerCase()
  const itemUrls = ITEM_TYPES.map((type) => [
    type,
    `${NINJA}/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${type}`,
  ])
  const leagueName = encodeURIComponent(league)
  const currencyUrl = `${NINJA}/economy/stash/current/currency/overview?league=${leagueName}&type=Currency`
  const exchangeUrl = `${NINJA}/economy/exchange/current/overview?league=${leagueName}&type=Currency`
  const payloads = await Promise.all([
    getJson(currencyUrl).then((data) => ['Currency', data]),
    getJson(exchangeUrl).then((data) => ['Exchange', data]),
    ...itemUrls.map(async ([type, url]) => [type, await getJson(url)]),
  ])

  const divineRate = rateFromExchange(payloads.find(([category]) => category === 'Exchange')?.[1])
  const items = []
  for (const [category, data] of payloads) {
    for (const line of data?.lines || []) {
      const item = mapLine(line, category)
      if (!item) continue
      if (!item.name.toLowerCase().includes(needle) && !item.baseType.toLowerCase().includes(needle)) continue
      if (item.divine == null && divineRate && item.chaos) item.divine = item.chaos / divineRate
      items.push(item)
    }
  }

  items.sort((a, b) => {
    const aExact = a.name.toLowerCase() === needle ? 1 : 0
    const bExact = b.name.toLowerCase() === needle ? 1 : 0
    if (aExact !== bExact) return bExact - aExact
    return (b.chaos || 0) - (a.chaos || 0)
  })

  return { league, query, divineRate, items: attachDifferences(items).slice(0, 40) }
}

function mapListing(row, fallbackName, fallbackType) {
  return {
    name: row.item?.name || fallbackName,
    baseType: row.item?.typeLine || row.item?.baseType || fallbackType || '',
    icon: row.item?.icon || '',
    price: row.listing?.price?.amount ?? null,
    currency: row.listing?.price?.currency || '',
    account: row.listing?.account?.name || '',
    character: row.listing?.account?.lastCharacterName || '',
    indexed: row.listing?.indexed || '',
    ilvl: row.item?.ilvl ?? null,
    identified: row.item?.identified !== false,
    corrupted: Boolean(row.item?.corrupted),
    links: row.item?.sockets?.filter?.((socket) => socket.group === 0)?.length || null,
    mods: (row.item?.explicitMods || [])
      .slice(0, 8)
      .map((mod) => (typeof mod === 'string' ? mod : mod.description))
      .filter(Boolean),
    whisper: row.listing?.whisper || '',
  }
}

async function runTradeSearch(league, query, fallbackName, fallbackType) {
  let search
  try {
    search = await tradeFetch(`${TRADE}/search/${encodeURIComponent(league)}`, {
      method: 'POST',
      body: JSON.stringify({ query, sort: { price: 'asc' } }),
    })
  } catch (error) {
    if (error.status === 400) return { total: 0, listings: [] }
    throw error
  }
  const ids = (search.result || []).slice(0, 5)
  if (ids.length === 0) return { total: search.total || 0, listings: [] }
  const fetched = await tradeFetch(`${TRADE}/fetch/${ids.join(',')}?query=${encodeURIComponent(search.id)}`)
  return {
    total: search.total || 0,
    listings: (fetched.result || []).map((row) => mapListing(row, fallbackName, fallbackType)),
  }
}

async function tradeListings(league, name, baseType, category) {
  const identifiedQuery = {
    status: { option: 'securable' },
    name,
    stats: [{ type: 'and', filters: [] }],
  }
  if (baseType) identifiedQuery.type = baseType
  const identified = await runTradeSearch(league, identifiedQuery, name, baseType)
  const uniqueBase = category.startsWith('Unique') && Boolean(baseType)
  if (!uniqueBase) return { ...identified, unidentified: null }
  const unidentified = await runTradeSearch(
    league,
    {
      status: { option: 'securable' },
      type: baseType,
      filters: {
        misc_filters: { filters: { identified: { option: 'false' } } },
        type_filters: { filters: { rarity: { option: 'unique' } } },
      },
      stats: [{ type: 'and', filters: [] }],
    },
    baseType,
    baseType,
  )
  return { ...identified, unidentified, unidentifiedLabel: `Unidentified unique ${baseType}` }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`)
    if (url.pathname === '/api/leagues') {
      send(res, 200, { leagues: await leagues() })
      return
    }
    if (url.pathname === '/api/rates') {
      const league = url.searchParams.get('league') || 'Covens'
      send(res, 200, await exchangeRate(league))
      return
    }
    if (url.pathname === '/api/prices') {
      const league = url.searchParams.get('league') || 'Covens'
      send(res, 200, await bossPrices(league))
      return
    }
    if (url.pathname === '/api/tiers') {
      const league = url.searchParams.get('league') || 'Covens'
      send(res, 200, { league, tiers: await jewelTiers(league) })
      return
    }
    if (url.pathname === '/api/search') {
      const league = url.searchParams.get('league') || 'Covens'
      const query = url.searchParams.get('q') || ''
      if (query.trim().length < 2) {
        send(res, 400, { error: 'Type at least 2 letters.' })
        return
      }
      send(res, 200, await searchItems(league, query))
      return
    }
    if (url.pathname === '/api/trade') {
      const league = url.searchParams.get('league') || 'Covens'
      const name = url.searchParams.get('name') || ''
      const baseType = url.searchParams.get('type') || ''
      const category = url.searchParams.get('category') || ''
      if (!name.trim()) {
        send(res, 400, { error: 'An item name is required.' })
        return
      }
      send(res, 200, await tradeListings(league, name.trim(), baseType.trim(), category))
      return
    }
    const file = FILES[url.pathname]
    if (!file) {
      send(res, 404, { error: 'Not found' })
      return
    }
    const body = await readFile(path.join(PUBLIC, file[0]))
    send(res, 200, body, file[1])
  } catch (error) {
    send(res, error.status || 500, { error: error.message || 'Request failed' })
  }
})

server.listen(PORT, () => {
  console.log(`poe-items listening on http://localhost:${PORT}`)
})
