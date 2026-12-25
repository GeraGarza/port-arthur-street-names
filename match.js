// Turns what a player typed into the street name(s) it means.
(function (root) {
  const SUFFIXES = 'STREET ST AVENUE AVE DRIVE DR LANE LN ROAD RD BOULEVARD BLVD COURT CT PLACE PL CIRCLE CIR HIGHWAY HWY FREEWAY FWY PARKWAY PKWY TRAIL TRL COVE CV WAY CAUSEWAY EXTENSION EXT TRIANGLE CIRCUIT'.split(' ');
  const ONES = 'FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH THIRTEENTH FOURTEENTH FIFTEENTH SIXTEENTH SEVENTEENTH EIGHTEENTH NINETEENTH'.split(' ');
  const TENS = 'TWENT THIRT FORT FIFT SIXT SEVENT EIGHT NINET'.split(' ');
  const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH');
  const WORDS = { TWELVETH: '12TH' };
  ONES.forEach((w, i) => { WORDS[w] = ordinal(i + 1); });
  TENS.forEach((t, i) => {
    WORDS[t + 'IETH'] = ordinal((i + 2) * 10);
    ONES.slice(0, 9).forEach((w, j) => { WORDS[t + 'Y' + w] = ordinal((i + 2) * 10 + j + 1); });
  });
  const squash = s => s.replace(/[^0-9A-Z]/g, '');

  function buildIndex(streets) {
    const index = new Map();
    streets.forEach(({ properties: p }) => p.keys.forEach(k => {
      if (!index.has(k)) index.set(k, new Set());
      index.get(k).add(p.clean);
    }));
    return index;
  }

  function match(index, text) {
    let s = String(text || '').toUpperCase().replace(/[.']/g, '').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    const hwy = s.match(/^(?:(?:NORTH|SOUTH|N|S) )?(?:(?:US|TX|SH|FM|STATE|TEXAS|HWY|HIGHWAY|FARM ROAD|FARM TO MARKET(?: ROAD)?)[ -]?)*(\d+)(?: (?:NORTH|SOUTH|N|S))?(?: FRONTAGE(?: ROAD| RD)?)?$/);
    if (hwy && index.has('HWY' + hwy[1])) return [...index.get('HWY' + hwy[1])];

    const forms = new Set();
    const add = v => {
      const word = v.replace(/^(?:AVENUE|AVE) /, '');
      [v, word].forEach(x => {
        const dir = x.replace(/^([NSEW]) /, (_, d) => ({ N: 'NORTH', S: 'SOUTH', E: 'EAST', W: 'WEST' })[d] + ' ');
        [x, dir, dir.replace(/^(?:NORTH|SOUTH|EAST|WEST) /, '')].forEach(y => {
          forms.add(squash(y)); // "West 9th"
          const o = WORDS[squash(y)];
          if (o) forms.add(o); // "Twenty-first"
          const d = y.match(/^(NORTH|SOUTH|EAST|WEST) (.+)$/);
          if (d && WORDS[squash(d[2])]) forms.add(d[1] + WORDS[squash(d[2])]);
          forms.add(squash(y.replace(/^ST /, 'SAINT ')));
          forms.add(squash(y.replace(/\bFT\b/, 'FORT').replace(/\bMT\b/, 'MOUNT')));
        });
      });
    };
    const words = s.split(' ');
    if (words.length > 1 && SUFFIXES.includes(words[words.length - 1])) add(words.slice(0, -1).join(' '));
    add(s);
    const found = new Set();
    forms.forEach(f => (index.get(f) || []).forEach(c => found.add(c)));
    return [...found];
  }
  root.StreetMatch = { buildIndex, match };
  if (typeof module !== 'undefined') module.exports = root.StreetMatch;
})(typeof window === 'undefined' ? {} : window);
