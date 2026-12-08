const piece = (name, count = 1) => ({ name, count })
const set = (label, names) => ({ label, items: names.map((name) => piece(name)) })
const stack = (name, count) => ({ label: name, items: [piece(name, count)] })
const one = (name) => stack(name, 1)

export const entries = {
  Atziri: one('Apex of Atzoatl'),
  'Uber Atziri': one('Cradle of Creation (Tier 3)'),
  Shaper: set('Key to the Crucible', [
    'Fragment of the Hydra',
    'Fragment of the Chimera',
    'Fragment of the Phoenix',
    'Fragment of the Minotaur',
  ]),
  'Uber Shaper': stack('Cosmic Fragment', 4),
  Elder: set('Key to Decay', [
    'Fragment of Purification',
    'Fragment of Constriction',
    'Fragment of Enslavement',
    'Fragment of Eradication',
  ]),
  'Uber Elder': set('Maddening Object', [
    'Fragment of Knowledge',
    'Fragment of Shape',
    'Fragment of Terror',
    'Fragment of Emptiness',
  ]),
  'Uber Uber Elder': stack('Decaying Fragment', 4),
  Sirus: set('Crest of the Elderslayers', [
    "Al-Hezmin's Crest",
    "Veritania's Crest",
    "Drox's Crest",
    "Baran's Crest",
  ]),
  'Uber Sirus': stack('Awakening Fragment', 4),
  Maven: one("The Maven's Writ"),
  'Uber Maven': stack('Reality Fragment', 4),
  'The Black Star': one('Polaric Invitation'),
  'The Infinite Hunger': one('Writhing Invitation'),
  Exarch: one('Incandescent Invitation'),
  'Uber Exarch': stack('Blazing Fragment', 4),
  Eater: one('Screaming Invitation'),
  'Uber Eater': stack('Devouring Fragment', 4),
  'Regular Neglect': one('Echo of Loneliness'),
  'Uber Neglect': stack('Lonely Fragment', 4),
  'Regular Fear': one('Echo of Trauma'),
  'Uber Fear': stack('Traumatic Fragment', 4),
  'Regular Dread': one('Echo of Reverence'),
  'Uber Dread': stack('Reverent Fragment', 4),
}

export function applyEntries(bosses) {
  for (const boss of bosses) {
    for (const difficulty of boss.difficulties) {
      if (entries[difficulty.name]) difficulty.entry = entries[difficulty.name]
    }
  }
}
