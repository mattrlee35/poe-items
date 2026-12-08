const status = document.querySelector('#status')
const bosses = document.querySelector('#bosses')
const rate = document.querySelector('#rate')
const leagueSelect = document.querySelector('#league')
let bossList = []

function renderRate(data) {
  rate.replaceChildren()
  if (data.chaosPerDivine == null) {
    rate.hidden = true
    return
  }
  const chaosIcon = document.createElement('img')
  chaosIcon.alt = 'Chaos Orb'
  chaosIcon.src = data.chaosIcon
  const chaosPrice = document.createElement('span')
  chaosPrice.textContent = Number(data.chaosPerDivine).toLocaleString(undefined, { maximumFractionDigits: 1 })
  const equals = document.createElement('span')
  equals.textContent = '='
  const divineIcon = document.createElement('img')
  divineIcon.alt = 'Divine Orb'
  divineIcon.src = data.divineIcon
  const one = document.createElement('span')
  one.textContent = '1'
  rate.append(chaosIcon, chaosPrice, equals, divineIcon, one)
  rate.hidden = false
}

function priceLabel(price) {
  if (!price || price.chaos == null) return '—'
  const number = price.divine != null && price.divine >= 1 ? price.divine : price.chaos
  const unit = price.divine != null && price.divine >= 1 ? 'div' : 'c'
  const text = Number(number).toLocaleString(undefined, { maximumFractionDigits: number >= 100 ? 0 : 1 })
  return `${price.from ? '~' : ''}${text} ${unit}`
}

const GROUP_LABELS = { base: 'Base', soul: 'Soul Cores', encounter: 'Encounter', additional: 'Additional' }
const GROUP_ORDER = ['base', 'soul', 'encounter', 'additional']

function groupedItems(items) {
  return [...items].sort((left, right) => {
    const leftRank = GROUP_ORDER.indexOf(left.group)
    const rightRank = GROUP_ORDER.indexOf(right.group)
    return (leftRank === -1 ? GROUP_ORDER.length : leftRank) - (rightRank === -1 ? GROUP_ORDER.length : rightRank)
  })
}

function pricedDifficulties(boss, prices) {
  return boss.difficulties
    .map((difficulty) => ({
      ...difficulty,
      items: difficulty.items.filter((item) => prices[item.name]?.chaos != null || prices[item.name]?.tiers?.length),
    }))
    .filter((difficulty) => difficulty.items.length > 0)
}

function dropChance(odds) {
  if (!odds || /quest/i.test(odds)) return 0
  const numbers = [...odds.matchAll(/(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*%/g)]
    .flatMap((match) => match.slice(1).filter(Boolean).map(Number))
  if (!numbers.length) return 0
  return Math.min(...numbers) / 100
}

function itemTiers(item, price) {
  const tiers = price?.tiers || []
  const min = item.minIlvl || 0
  const max = item.maxIlvl || Infinity
  return tiers.filter((tier) => tier.ilvl >= min && tier.ilvl <= max)
}

function itemWorth(item, price) {
  const tiers = itemTiers(item, price)
  if (tiers.length) return tiers.reduce((lowest, tier) => (tier.chaos < lowest.chaos ? tier : lowest))
  if (item.minIlvl || item.maxIlvl) return null
  return price?.chaos == null ? null : price
}

function signedPriceLabel(chaos, divine) {
  if (Math.abs(chaos) < 0.05) return '0 c'
  const label = priceLabel({ chaos: Math.abs(chaos), divine: divine == null ? null : Math.abs(divine) })
  return chaos < 0 ? `−${label}` : label
}

function expectedProfit(difficulty, prices) {
  let chaos = 0
  let divine = 0
  let counted = 0
  for (const item of difficulty.items) {
    const chance = dropChance(item.odds)
    const worth = itemWorth(item, prices[item.name])
    if (!worth || chance <= 0) continue
    chaos += chance * worth.chaos
    if (worth.divine != null) divine += chance * worth.divine
    counted += 1
  }
  if (!counted) return null
  const entry = entryCost(difficulty.entry, prices)
  if (entry) {
    chaos -= entry.chaos
    if (entry.divine != null) divine -= entry.divine
  }
  return { chaos, divine }
}

function renderProfit(difficulty, prices) {
  const profit = expectedProfit(difficulty, prices)
  if (!profit) return null
  const row = document.createElement('div')
  row.className = 'profit'
  row.title = 'Drop value minus entry. Ranges use the low end, and a drop with no rate adds nothing.'
  const label = document.createElement('span')
  label.className = 'profit-label'
  label.textContent = 'Per kill'
  const value = document.createElement('span')
  value.className = 'profit-value'
  if (profit.chaos < -0.05) value.classList.add('loss')
  value.textContent = signedPriceLabel(profit.chaos, profit.divine)
  row.append(label, value)
  return row
}

function entryCost(entry, prices) {
  if (!entry?.items?.length) return null
  let chaos = 0
  let divine = 0
  let priced = 0
  let from = false
  for (const piece of entry.items) {
    const price = prices[piece.name]
    if (price?.chaos == null) continue
    const count = piece.count || 1
    chaos += price.chaos * count
    if (price.divine != null) divine += price.divine * count
    if (price.from) from = true
    priced += 1
  }
  if (!priced) return null
  return { chaos, divine: divine || null, from: from || priced < entry.items.length }
}

function renderEntry(entry, prices) {
  if (!entry?.items?.length) return null
  const row = document.createElement('div')
  row.className = 'entry'
  const label = document.createElement('span')
  label.className = 'entry-label'
  label.textContent = 'Entry'
  row.append(label)
  for (const piece of entry.items) {
    const iconUrl = prices[piece.name]?.icon
    if (!iconUrl) continue
    for (let index = 0; index < (piece.count || 1); index += 1) {
      const icon = document.createElement('img')
      icon.alt = ''
      icon.title = piece.name
      icon.src = iconUrl
      row.append(icon)
    }
  }
  const cost = entryCost(entry, prices)
  if (cost) {
    const price = document.createElement('span')
    price.className = 'entry-cost'
    price.textContent = priceLabel(cost)
    row.append(price)
  }
  return row
}

function renderBosses(list, prices) {
  bosses.replaceChildren()
  for (const boss of list) {
    const difficulties = pricedDifficulties(boss, prices)
    if (!difficulties.length) continue
    const section = document.createElement('article')
    section.className = 'boss'
    const title = document.createElement('h2')
    title.textContent = boss.name
    const location = document.createElement('p')
    location.className = 'location'
    location.textContent = difficulties[0].location || boss.location
    const heading = document.createElement('div')
    heading.className = 'boss-head'
    const names = document.createElement('div')
    names.append(title, location)
    heading.append(names)
    section.append(heading)

    const lists = difficulties.map((difficulty) => {
      const items = document.createElement('ul')
      items.className = 'drops'
      items.hidden = true
      const visible = groupedItems(difficulty.items)
      const present = new Set(visible.map((item) => item.group).filter((group) => GROUP_LABELS[group]))
      let lastGroup = ''
      for (const item of visible) {
        if (present.size > 1 && item.group && item.group !== lastGroup) {
          const heading = document.createElement('li')
          heading.className = 'drop-group'
          heading.textContent = GROUP_LABELS[item.group]
          items.append(heading)
          lastGroup = item.group
        }
        const price = prices[item.name]
        const matched = itemTiers(item, price)
        const tiers = matched.length ? matched : item.minIlvl || item.maxIlvl ? [] : [null]
        for (const tier of tiers) {
          const row = document.createElement('li')
          const link = document.createElement('a')
          link.href = `/?q=${encodeURIComponent(item.name)}`
          if (price?.icon) {
            const icon = document.createElement('img')
            icon.alt = ''
            icon.src = price.icon
            link.append(icon)
          }
          link.append(tier ? `${item.name} ilvl ${tier.ilvl}` : item.name)
          const odds = document.createElement('span')
          odds.className = 'odds'
          odds.textContent = item.odds || ''
          const cost = document.createElement('span')
          cost.className = 'drop-price'
          cost.textContent = priceLabel(tier || price)
          row.append(link, odds, cost)
          items.append(row)
        }
      }
      return items
    })

    const entryRows = difficulties.map((difficulty) => {
      const row = renderEntry(difficulty.entry, prices)
      if (row) row.hidden = true
      return row
    })

    const profitRows = difficulties.map((difficulty) => {
      const row = renderProfit(difficulty, prices)
      if (row) row.hidden = true
      return row
    })

    let picker = null
    if (difficulties.length > 1) {
      picker = document.createElement('div')
      picker.className = 'picker'
      difficulties.forEach((difficulty, index) => {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = difficulty.name
        button.classList.toggle('active', index === 0)
        button.addEventListener('click', () => {
          for (const other of picker.querySelectorAll('button')) other.classList.toggle('active', other === button)
          location.textContent = difficulty.location || boss.location
          lists.forEach((items, itemIndex) => {
            items.hidden = itemIndex !== index
          })
          entryRows.forEach((row, itemIndex) => {
            if (row) row.hidden = itemIndex !== index
          })
          profitRows.forEach((row, itemIndex) => {
            if (row) row.hidden = itemIndex !== index
          })
        })
        picker.append(button)
      })
    }

    if (entryRows[0]) entryRows[0].hidden = false
    heading.append(...entryRows.filter(Boolean))
    if (picker) section.append(picker)
    lists[0].hidden = false
    if (profitRows[0]) profitRows[0].hidden = false
    section.append(...lists, ...profitRows.filter(Boolean))
    bosses.append(section)
  }
}

async function loadLeagueData(league) {
  status.textContent = 'Loading prices…'
  const [rateResponse, priceResponse] = await Promise.all([
    fetch(`/api/rates?league=${encodeURIComponent(league)}`),
    fetch(`/api/prices?league=${encodeURIComponent(league)}`),
  ])
  const rateData = await rateResponse.json()
  const priceData = await priceResponse.json()
  if (rateResponse.ok) renderRate(rateData)
  if (!priceResponse.ok) throw new Error(priceData.error || 'Could not load prices')
  renderBosses(bossList, priceData.prices)
  status.textContent = ''
}

async function load() {
  status.textContent = 'Loading bosses…'
  const [bossResponse, leagueResponse] = await Promise.all([
    fetch('/bosses.json'),
    fetch('/api/leagues'),
  ])
  bossList = await bossResponse.json()
  const leagues = await leagueResponse.json()
  if (!bossResponse.ok) throw new Error('Could not load bosses')
  leagueSelect.replaceChildren(
    ...(leagues.leagues || []).map((league) => {
      const option = document.createElement('option')
      option.value = league.id
      option.textContent = league.name
      return option
    }),
  )
  status.textContent = ''
  if (!leagueSelect.value) return
  await loadLeagueData(leagueSelect.value)
}

leagueSelect.addEventListener('change', () => {
  loadLeagueData(leagueSelect.value).catch((error) => {
    status.textContent = error.message
  })
})

load().catch((error) => {
  status.textContent = error.message
})
