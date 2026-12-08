const form = document.querySelector('#search-form')
const leagueSelect = document.querySelector('#league')
const queryInput = document.querySelector('#query')
const status = document.querySelector('#status')
const results = document.querySelector('#results')
const rate = document.querySelector('#rate')

function money(value) {
  if (value == null || Number.isNaN(Number(value))) return ''
  const number = Number(value)
  if (number >= 100) return Math.round(number).toLocaleString()
  return number.toLocaleString(undefined, { maximumFractionDigits: 1 })
}

function priceText(item) {
  const parts = []
  if (item.chaos != null) parts.push(`${money(item.chaos)} chaos`)
  if (item.divine != null) parts.push(`${money(item.divine)} divine`)
  return parts.join(' · ') || 'No price'
}

function onlyDifference(item) {
  const mods = item.differences || []
  const flask = mods.find((mod) => /flasks constantly apply/i.test(mod))
  return flask || item.variant || mods[0] || ''
}

function setStatus(message) {
  status.textContent = message
}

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

async function loadRate(league) {
  const response = await fetch(`/api/rates?league=${encodeURIComponent(league)}`)
  const data = await response.json()
  if (!response.ok) return
  renderRate(data)
}

async function loadLeagues() {
  const response = await fetch('/api/leagues')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Could not load leagues')
  leagueSelect.replaceChildren(
    ...data.leagues.map((league) => {
      const option = document.createElement('option')
      option.value = league.id
      option.textContent = league.name
      return option
    }),
  )
}

function renderItems(payload) {
  results.replaceChildren()
  if (payload.items.length === 0) {
    setStatus(`No poe.ninja items match “${payload.query}”.`)
    return
  }
  setStatus(`${payload.items.length} match${payload.items.length === 1 ? '' : 'es'} in ${payload.league}.`)
  for (const item of payload.items) {
    const card = document.createElement('article')
    card.className = 'card'
    const icon = document.createElement('img')
    icon.alt = ''
    icon.src = item.icon
    const copy = document.createElement('div')
    const title = document.createElement('h2')
    title.textContent = item.name
    const difference = document.createElement('p')
    difference.className = 'difference'
    difference.textContent = onlyDifference(item)
    const price = document.createElement('p')
    price.className = 'price'
    price.textContent = priceText(item)
    copy.append(title, difference, price)
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = 'Live listings'
    button.addEventListener('click', () => loadTrade(item, card, button))
    card.append(icon, copy, button)
    results.append(card)
  }
}

function listingBlock(title, total, listings, emptyText) {
  const section = document.createElement('div')
  const heading = document.createElement('h3')
  heading.textContent = title
  section.append(heading)
  if (!listings.length) {
    const empty = document.createElement('p')
    empty.className = 'meta'
    empty.textContent = emptyText
    section.append(empty)
    return section
  }
  const note = document.createElement('p')
  note.className = 'meta'
  note.textContent = `${total.toLocaleString()} on trade. Showing the cheapest ${listings.length}.`
  section.append(note)
  const shared = listings
    .map((listing) => new Set(listing.mods))
    .reduce((common, mods) => new Set([...common].filter((mod) => mods.has(mod))))
  for (const listing of listings) {
    const row = document.createElement('div')
    row.className = 'listing'
    const line = document.createElement('p')
    const amount = document.createElement('strong')
    amount.textContent = listing.price == null ? 'No price' : `${listing.price} ${listing.currency}`
    line.append(amount)
    row.append(line)
    const different = listing.mods.filter((mod) => !shared.has(mod))
    if (different.length) {
      const mods = document.createElement('ul')
      mods.className = 'mods'
      for (const mod of different) {
        const li = document.createElement('li')
        li.textContent = mod
        mods.append(li)
      }
      row.append(mods)
    }
    section.append(row)
  }
  return section
}

async function loadTrade(item, card, button) {
  button.disabled = true
  button.textContent = 'Loading'
  card.querySelector('.listings')?.remove()
  try {
    const params = new URLSearchParams({
      league: leagueSelect.value,
      name: item.name,
      type: item.baseType || '',
      category: item.category || '',
    })
    const response = await fetch(`/api/trade?${params}`)
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Trade lookup failed')
    const box = document.createElement('div')
    box.className = 'listings'
    box.append(listingBlock(item.name, data.total, data.listings, 'No current trade listings.'))
    if (data.unidentified) {
      box.append(
        listingBlock(
          data.unidentifiedLabel || `Unidentified ${item.baseType}`,
          data.unidentified.total,
          data.unidentified.listings,
          `No unidentified ${item.baseType || item.name} listings.`,
        ),
      )
    }
    card.append(box)
  } catch (error) {
    setStatus(error.message)
  } finally {
    button.disabled = false
    button.textContent = 'Live listings'
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const query = queryInput.value.trim()
  if (query.length < 2) {
    setStatus('Type at least 2 letters.')
    return
  }
  setStatus('Searching poe.ninja…')
  results.replaceChildren()
  const button = form.querySelector('button')
  button.disabled = true
  try {
    const params = new URLSearchParams({ league: leagueSelect.value, q: query })
    const response = await fetch(`/api/search?${params}`)
    const data = await response.json()
    if (!response.ok) throw new Error(data.error || 'Search failed')
    renderItems(data)
  } catch (error) {
    setStatus(error.message)
  } finally {
    button.disabled = false
  }
})

leagueSelect.addEventListener('change', () => {
  loadRate(leagueSelect.value).catch((error) => setStatus(error.message))
})

loadLeagues()
  .then(() => {
    loadRate(leagueSelect.value)
    const preset = new URLSearchParams(location.search).get('q')
    if (preset) {
      queryInput.value = preset
      form.requestSubmit()
    }
  })
  .catch((error) => setStatus(error.message))
