import { writeFile } from 'node:fs/promises'
import { applyEntries } from './add-entries.mjs'

const bosses = [
  ['Izaro', 'The Labyrinth', 'Izaro'],
  ['Atziri', 'Alluring Abyss', 'Atziri, Queen of the Vaal'],
  ['The Shaper', "The Shaper's Realm", 'The Shaper'],
  ['The Elder', 'Absence of Value and Meaning', 'The Elder'],
  ['Al-Hezmin, the Hunter', "Hunter's Ambush", 'Al-Hezmin, the Hunter'],
  ['Veritania, the Redeemer', "Redeemer's Eyrie", 'Veritania, the Redeemer'],
  ['Drox, the Warlord', "Warlord's Keep", 'Drox, the Warlord'],
  ['Baran, the Crusader', "Crusader's Sanctum", 'Baran, the Crusader'],
  ['Sirus, Awakener of Worlds', 'Eye of the Storm', 'Sirus, Awakener of Worlds'],
  ['The Maven', 'Absence of Mercy and Empathy', 'The Maven'],
  ['The Black Star', 'Polaric Void', 'The Black Star'],
  ['The Infinite Hunger', 'Seething Chyme', 'The Infinite Hunger'],
  ['The Searing Exarch', 'Absence of Patience and Wisdom', 'The Searing Exarch'],
  ['The Eater of Worlds', 'Absence of Symmetry and Harmony', 'The Eater of Worlds'],
  ['Incarnation of Neglect', 'Courtyard of Wasting', 'Incarnation of Neglect'],
  ['Incarnation of Fear', 'Moment of Trauma', 'Incarnation of Fear'],
  ['Incarnation of Dread', 'Moment of Reverence', 'Incarnation of Dread'],
]

const headers = {
  'User-Agent': 'poe-items/0.1 (personal item lookup; reading public wiki sections)',
}

function decode(value) {
  return value
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
}

function keep(title) {
  if (!title || title.includes(':') || title.startsWith('List of') || title.length > 80) return false
  if (/ item$/.test(title) || title === 'Modifier' || title === 'Awakened exceptional support gem') return false
  if (['This claim needs confirmation.', 'Item quantity', 'Map fragment', 'Memory strand', 'Moment of Loneliness'].includes(title)) return false
  if (/^Version |^v t e /.test(title)) return false
  return true
}

function stripDisplays(html) {
  let out = ''
  let i = 0
  while (i < html.length) {
    const start = html.slice(i).search(/<span class="hoverbox(?:&#95;|_)_display/)
    if (start < 0) {
      out += html.slice(i)
      break
    }
    out += html.slice(i, i + start)
    let j = i + start
    let depth = 0
    while (j < html.length) {
      const open = html.indexOf('<span', j)
      const close = html.indexOf('</span>', j)
      if (close < 0) return out
      if (open !== -1 && open < close) {
        depth += 1
        j = open + 5
      } else {
        depth -= 1
        j = close + 7
        if (depth === 0) break
      }
    }
    i = j
  }
  return out
}

function itemNames(html) {
  const names = []
  const visible = stripDisplays(html)
  for (const match of visible.matchAll(/title="([^"]+)"/g)) {
    const title = decode(match[1])
    if (!keep(title) || names.includes(title)) continue
    names.push(title)
  }
  return names
}

function cleanOdds(odds) {
  if (!odds) return ''
  const text = odds
    .replace(/&#0*91;/g, '')
    .replace(/&#0*93;/g, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/confirmation needed[\s\S]*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  const oneOf = text.match(/always drops one of the (two|three|four|five)/i)
  if (oneOf) return `1 of ${{ two: 2, three: 3, four: 4, five: 5 }[oneOf[1].toLowerCase()]}`
  const parens = [...text.matchAll(/\(([^)]*)\)/g)].map((match) => `(${match[1].trim()})`)
  const percent = parens.filter((value) => /%/.test(value))
  if (percent.length) return percent[percent.length - 1]
  if (parens.some((value) => /quest/i.test(value)) || /quest item/i.test(text)) {
    return /first kill/i.test(text) ? '(Quest item, first kill)' : '(Quest item)'
  }
  const bare = text.match(/(?:≤|<|~)?\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?\s*%/)
  if (bare) return `(${bare[0].replace(/\s+/g, '')})`
  if (text === 'Guaranteed') return text
  return ''
}

function oddsText(chunk) {
  const text = plain(stripDisplays(chunk))
  const oneOf = text.match(/always drops one of the (two|three|four|five)/i)
  if (oneOf) return `1 of ${{ two: 2, three: 3, four: 4, five: 5 }[oneOf[1].toLowerCase()]}`
  const parts = chunk.split(/<\/span><\/span><\/span><\/span>/)
  const tail = parts.length > 1 ? plain(parts[parts.length - 1]) : ''
  return cleanOdds(tail)
}

function entriesFrom(html) {
  const lis = [...html.matchAll(/<li\b[\s\S]*?<\/li>/g)].map((match) => match[0])
  const chunks = lis.length ? lis : [html]
  const items = []
  for (const chunk of chunks) {
    const names = itemNames(chunk)
    if (!names.length) continue
    const odds = oddsText(chunk)
    for (const name of names) {
      if (!items.some((item) => item.name === name)) items.push({ name, odds })
    }
  }
  const oneOf = plain(html).match(/always drops one of the (two|three|four|five)/i)
  if (oneOf) {
    const odds = `1 of ${{ two: 2, three: 3, four: 4, five: 5 }[oneOf[1].toLowerCase()]}`
    for (const name of itemNames(html)) {
      if (!items.some((item) => item.name === name)) items.push({ name, odds })
    }
  }
  return items
}

function plain(html) {
  return decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
}

function dropsBlock(html) {
  const marks = [...html.matchAll(/id="(Item_drops|Drops|Related_items)"/g)]
  if (marks.length === 0) return ''
  const start = marks[marks.length - 1].index
  const rest = html.slice(start)
  const end = rest.indexOf('<h2', 10)
  return end > 0 ? rest.slice(0, end) : rest
}

function dropGroup(label) {
  const text = label.toLowerCase()
  if (text.includes('guaranteed')) return 'base'
  if (text.includes('soul core')) return 'soul'
  if (text.includes('encounter')) return 'encounter'
  if (text.includes('additional')) return 'additional'
  return ''
}

function difficultiesFrom(html, bossName) {
  const block = dropsBlock(html)
  const tables = [...block.matchAll(/<table\b[\s\S]*?<\/table>/g)].map((match) => match[0])
  for (const table of tables) {
    const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((match) => match[0])
    if (rows.length < 2) continue
    const header = rows[0].split(/<t[dh]\b[^>]*>/i).slice(1).map((cell) => plain(cell.split(/<\/t[dh]>/i)[0]))
    const dropLevel = header.some((cell) => /drop level/i.test(cell))
    const difficultyHeaders = header.slice(1).map((cell) => cell.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean)
    const looksLikeDifficulty = difficultyHeaders.some((cell) => /uber|shaper|elder|maven|exarch|eater|sirus|atziri|neglect|fear|dread|hunger|star/i.test(cell))
    if (!dropLevel && !looksLikeDifficulty) continue
    if (dropLevel) {
      const items = []
      for (const row of rows.slice(1)) {
        const cell = (row.split(/<t[dh]\b[^>]*>/i).slice(1)[0] || '').split(/<\/t[dh]>/i)[0]
        for (const item of entriesFrom(cell)) {
          if (!items.some((existing) => existing.name === item.name)) items.push({ name: item.name, odds: '' })
        }
      }
      return [{ name: bossName, items }]
    }
    const buckets = difficultyHeaders.map((name) => ({ name, items: [] }))
    for (const row of rows.slice(1)) {
      const cells = row.split(/<t[dh]\b[^>]*>/i).slice(1).map((cell) => cell.split(/<\/t[dh]>/i)[0])
      const group = dropGroup(plain(cells[0] || ''))
      buckets.forEach((bucket, index) => {
        for (const item of entriesFrom(cells[index + 1] || '')) {
          if (!bucket.items.some((existing) => existing.name === item.name)) {
            bucket.items.push(group ? { ...item, group } : item)
          }
        }
      })
    }
    return buckets.filter((bucket) => bucket.items.length > 0)
  }
  const items = entriesFrom(block)
  if (items.length === 0 && html.includes('title="Treasure Key"')) {
    return [{ name: bossName, items: [{ name: 'Treasure Key', odds: 'Guaranteed' }] }]
  }
  return [{ name: bossName, items }]
}

async function loadPage(page) {
  const url = `https://www.poewiki.net/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=text&format=json`
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(url, { headers })
    const raw = await response.text()
    if (raw.startsWith('{')) return JSON.parse(raw).parse?.text?.['*'] || ''
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  throw new Error(`Wiki blocked ${page}`)
}

const result = []
for (const [name, location, page] of bosses) {
  const html = await loadPage(page)
  const difficulties = difficultiesFrom(html, name)
  console.log(`\n${name}`)
  for (const difficulty of difficulties) {
    console.log(`  ${difficulty.name}: ${difficulty.items.map((item) => `${item.name}${item.odds ? ` ${item.odds}` : ''}`).join(', ')}`)
  }
  result.push({ name, location, difficulties })
  await new Promise((resolve) => setTimeout(resolve, 350))
}

const bossNames = new Set(bosses.map(([name]) => name))
for (const boss of result) {
  for (const difficulty of boss.difficulties) {
    difficulty.items = difficulty.items.filter((item) => !bossNames.has(item.name))
  }
}

applyEntries(result)
await writeFile(new URL('./public/bosses.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`)
