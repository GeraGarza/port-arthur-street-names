(async function () {
  const $ = s => document.querySelector(s);
  const CITIES = { 'port-arthur': 'Port Arthur', groves: 'Groves' };
  const cityInUrl = () => {
    const asked = new URLSearchParams(location.search).get('city');
    return Object.hasOwn(CITIES, asked) ? asked : 'port-arthur';
  };
  const KEY = () => `street-names:${city}`; // each city keeps its own progress
  let city, data, index, byClean, bounds;
  const game = $('#game'), field = $('#input-field'), inputEl = $('#input'), menu = $('.menu-overlay');
  const small = () => document.body.clientWidth <= 580;
  // Keep the opening view clear of the input box
  const room = () => small() ? { top: 90, bottom: 110, left: 16, right: 16 } : { top: 125, bottom: 30, left: 24, right: 24 };
  const fc = features => ({ type: 'FeatureCollection', features });

  const store = {
    load() { try { const v = JSON.parse(localStorage.getItem(KEY())); return Array.isArray(v) ? v : []; } catch { return []; } },
    save(v) { try { localStorage.setItem(KEY(), JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
  };

  const downloads = {};
  const download = slug => downloads[slug] ??= fetch(`data/${slug}.json`).then(r => {
    if (!r.ok) throw new Error(`Could not load ${slug}`);
    return r.json();
  }).catch(err => { delete downloads[slug]; throw err; });
  function useCity(slug, streets) {
    city = slug; data = streets;
    index = StreetMatch.buildIndex(data.streets);
    byClean = new Map();
    data.streets.forEach(f => {
      if (!byClean.has(f.properties.clean)) byClean.set(f.properties.clean, []);
      byClean.get(f.properties.clean).push(f);
    });
    const [w, s, e, n] = data.bounds;
    bounds = [[w, s], [e, n]];
    document.title = `Name ${CITIES[city]} Streets`;
    $('#city-name').textContent = CITIES[city];
    document.querySelectorAll('#cities a').forEach(a => a.dataset.city === city ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  }
  const first = cityInUrl();
  useCity(first, await download(first));

  let guessed = [], found = [], miles = 0, sortKey = 'found', labels = true, text = '', celebrated = false;
  const percent = () => found.length === data.streets.length ? 100 : Math.min(99.99, Math.round(miles / data.totalLength * 1e4) / 100);

  // ---------- map ----------
  const width = (a, b, c, d) => ['interpolate', ['exponential', 1.5], ['zoom'], 5, a, 13, b, 18, c, 22, d];
  const round = { 'line-join': 'round', 'line-cap': 'round' };
  const hoverOnly = ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0];
  const map = new maplibregl.Map({
    container: 'map', bounds, fitBoundsOptions: { padding: room() }, dragRotate: false, maxPitch: 0, minZoom: 9, attributionControl: false,
    style: {
      version: 8, glyphs: new URL('fonts/', location.href).href + '{fontstack}/{range}.pbf',
      sources: {
        water: { type: 'geojson', data: 'data/water.geojson' },
        parks: { type: 'geojson', data: 'data/parks.geojson' },
        all: { type: 'geojson', data: fc(data.streets) },
        guessed: { type: 'geojson', data: fc([]) },
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#1a1946' } },
        { id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': '#284967' } },
        { id: 'water', type: 'fill', source: 'water', paint: { 'fill-color': '#35346c' } },
        { id: 'streets', type: 'line', source: 'all', layout: round, paint: { 'line-color': '#35346C', 'line-width': width(.2, 1.5, 9, 11) } },
        { id: 'found-streets', type: 'line', source: 'guessed', layout: round, paint: { 'line-color': '#0F9CC9', 'line-width': width(.575, 3, 18, 20) } },
        { id: 'hover-case', type: 'line', source: 'guessed', layout: round, paint: { 'line-color': '#51432D', 'line-opacity': hoverOnly, 'line-width': width(3.45, 18, 108, 120) } },
        { id: 'hover', type: 'line', source: 'guessed', layout: round, paint: { 'line-color': '#EAB600', 'line-opacity': hoverOnly, 'line-width': width(1.15, 6, 36, 40) } },
        { id: 'labels', type: 'symbol', source: 'guessed', layout: { 'text-size': 13, 'text-field': ['get', 'display'], 'text-font': ['Open Sans Bold'], 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-padding': 2 }, paint: { 'text-halo-color': '#000', 'text-halo-width': 1.5, 'text-color': '#BAF6FC' } },
      ],
    },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a>' }), 'bottom-right');
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }));

  let hovered = null;
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: [0, -4] });
  function hover(id) {
    if (hovered !== null) map.removeFeatureState({ source: 'guessed', id: hovered }, 'hover');
    hovered = id ?? null;
    if (hovered !== null) map.setFeatureState({ source: 'guessed', id: hovered }, { hover: true });
  }
  // Closest point on the street to the cursor, in screen pixels
  function snap(street, p) {
    let best = Infinity, at = null;
    street.geometry.coordinates.forEach(line => {
      const px = line.map(c => map.project(c));
      for (let i = 1; i < px.length; i++) {
        const a = px[i - 1], dx = px[i].x - a.x, dy = px[i].y - a.y, len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
        const q = [a.x + t * dx, a.y + t * dy], d = (q[0] - p.x) ** 2 + (q[1] - p.y) ** 2;
        if (d < best) { best = d; at = q; }
      }
    });
    return map.unproject(at);
  }
  map.on('mousemove', ev => {
    if (!map.getLayer('found-streets')) return;
    const { x, y } = ev.point;
    const hit = map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], { layers: ['found-streets'] })[0];
    map.getCanvasContainer().style.cursor = hit ? 'pointer' : 'grab';
    if (!hit) { hover(); popup.remove(); return; }
    const street = found.find(f => f.id === hit.id);
    if (!street) return;
    hover(street.id);
    popup.setLngLat(snap(street, ev.point)).setHTML(`<div class="map-popup">${street.properties.display} <span class="subtle">+${street.properties.percent}%</span></div>`);
    if (!popup.isOpen()) popup.addTo(map);
  });
  map.on('mouseout', () => { hover(); popup.remove(); });
  function center(street) {
    const b = new maplibregl.LngLatBounds();
    street.geometry.coordinates.flat().forEach(c => b.extend(c));
    map.fitBounds(b, { maxZoom: map.getZoom(), padding: small() ? { top: 140, left: 40, bottom: 120, right: 40 } : { top: 120, left: 270, bottom: 120, right: 270 } });
  }

  // ---------- results ----------
  const bar = $('ul.progress');
  for (let i = 0; i < 20; i++) bar.append(document.createElement('li'));
  const rows = new Map();
  function row(f) {
    if (rows.has(f.id)) return rows.get(f.id);
    const li = document.createElement('li');
    li.innerHTML = `<div class="street-entry"><span class="street-name">${f.properties.display}</span><span class="percent-added">+${f.properties.percent}%</span></div>`;
    li.firstChild.onclick = () => { $('#sidebar').classList.remove('sidebarpopup'); center(f); hover(f.id); };
    li.firstChild.onmouseover = () => hover(f.id);
    rows.set(f.id, li);
    return li;
  }
  function render() {
    const pct = percent(), done = pct >= 100, count = found.length;
    game.classList.toggle('streetsfound', count > 0);
    game.classList.toggle('labelshidden', !labels);
    game.classList.toggle('customsort', sortKey !== 'found');
    game.classList.toggle('complete', done);
    $('.big-number .number').textContent = $('.small-screen-percent-number').textContent = pct + '%';
    [...bar.children].forEach((li, i) => li.classList.toggle('enabled', count > 0 && pct >= i * 5));
    $('#count').textContent = `${count} Street${count === 1 ? '' : 's'} Found`;
    $('.complete-message').hidden = $('.small-screen-complete-message').hidden = !done;
    $('#input-wrap').hidden = done;
    // Bottom of the list first, as the newest street sits on top
    const list = [...found];
    if (sortKey === 'alphabetical') list.sort((a, b) => b.properties.display.localeCompare(a.properties.display, 'en', { numeric: true }));
    if (sortKey === 'length') list.sort((a, b) => a.properties.miles - b.properties.miles);
    $('.fakeheight').style.height = 40 * count + 'px';
    const ul = $('ul.found-streets');
    ul.style.transform = `translate3d(0,${40 * count}px,0)`;
    const keep = new Set(list.map(f => f.id));
    rows.forEach((li, id) => { if (!keep.has(id)) { li.remove(); rows.delete(id); } });
    list.forEach((f, i) => {
      const li = row(f);
      li.firstChild.style.transform = `translate3d(0,${-40 * i}px,0)`;
      if (!li.isConnected) ul.append(li);
    });
    $('#toggle-labels').textContent = (labels ? 'Hide' : 'Show') + ' Street Names';
    map.getSource('guessed')?.setData(fc(found));
    if (done && !celebrated) celebrate();
    celebrated = done;
  }
  $('ul.found-streets').onmouseout = () => hover();

  function add(names) {
    names.forEach(c => {
      if (guessed.includes(c) || !byClean.has(c)) return;
      guessed.push(c);
      byClean.get(c).forEach(f => { found.push(f); miles += f.properties.miles; });
    });
  }
  function celebrate() {
    const fire = () => confetti({ particleCount: 8, angle: 90, spread: 120, startVelocity: 12, gravity: .7, ticks: 400, origin: { x: Math.random(), y: -.1 }, disableForReducedMotion: true });
    fire();
    const timer = setInterval(fire, 150);
    setTimeout(() => { clearInterval(timer); confetti.reset(); }, 5000);
  }

  // ---------- typing ----------
  let shakeTimer;
  function setText(v) {
    text = v.toUpperCase();
    if (field.value.toUpperCase() !== text) field.value = text;
    inputEl.classList.toggle('placeholder', !text);
    const cursor = document.createElement('span'); cursor.className = 'cursor';
    const label = document.createElement('span'); label.textContent = text || 'Enter a Street';
    inputEl.replaceChildren(...(text ? [label, cursor] : [cursor, label]));
  }
  const menuOpen = () => menu.classList.contains('shown');
  const ready = () => !game.classList.contains('waiting') && !menuOpen() && percent() < 100;
  function submit() {
    if (!ready() || !text.trim()) return;
    const hits = StreetMatch.match(index, text);
    $('#input-shake').classList.remove('shaking');
    clearTimeout(shakeTimer);
    if (!hits.length) {
      $('#input-shake').classList.add('shaking');
      shakeTimer = setTimeout(() => $('#input-shake').classList.remove('shaking'), 800);
      return;
    }
    add(hits); store.save(guessed); setText(''); render();
  }
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && menuOpen()) return hideMenu();
    if (ev.target === field || !ready() || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'Enter') { if (!ev.target.closest?.('a')) submit(); }
    else if (ev.key === 'Backspace') { ev.preventDefault(); setText(text.slice(0, -1)); }
    else if (/^[A-Za-z0-9 '/.\-]$/.test(ev.key)) { ev.preventDefault(); if (ev.key !== ' ' || (text && !text.endsWith(' '))) setText(text + ev.key); }
  });
  // Phones type into a hidden email field, whose keyboard has no autocorrect; @ and . sit where space is expected
  field.addEventListener('input', () => setText(field.value.replace(/[@.]/g, ' ')));
  $('.fake-form').onsubmit = ev => { ev.preventDefault(); submit(); };
  $('#input-wrap').onclick = () => field.focus();

  // ---------- menus ----------
  const click = (sel, fn) => $(sel).addEventListener('click', ev => { ev.preventDefault(); fn(ev); });
  function hideMenu() { menu.classList.remove('shown'); setTimeout(() => $('.menu-page').classList.remove('open'), 420); }
  click('.more-menu a', ev => { ev.currentTarget.blur(); field.blur(); menu.classList.add('shown'); });
  click('.overlay-block', hideMenu);
  click('.icon-button.close', hideMenu);
  click('.icon-button.back', () => $('.menu-page').classList.remove('open'));
  click('#about', () => $('.menu-page').classList.add('open'));
  click('#toggle-labels', () => { labels = !labels; map.setLayoutProperty('labels', 'visibility', labels ? 'visible' : 'none'); render(); hideMenu(); });
  click('#reset', () => {
    if (!confirm("Are you sure? This will clear all streets you've named.")) return;
    hover(); popup.remove(); guessed = []; found = []; miles = 0; store.save(guessed); setText(''); render();
    map.fitBounds(bounds, { padding: room() }); hideMenu();
  });
  const sortMenu = $('.sort-button .menu-outer');
  click('.menu-button', ev => { ev.currentTarget.blur(); sortMenu.classList.toggle('open'); });
  click('.menu-block', () => sortMenu.classList.remove('open'));
  document.querySelectorAll('[data-sort]').forEach(li => li.onclick = () => { sortKey = li.dataset.sort; sortMenu.classList.remove('open'); render(); });
  click('.small-screen-percent', () => { field.blur(); $('.sidebar-content').scrollTop = 0; $('#sidebar').classList.add('sidebarpopup'); });
  click('.popup-close', () => $('#sidebar').classList.remove('sidebarpopup'));

  // ---------- switching city, without reloading the page ----------
  let wanted = first;
  async function switchCity(slug) {
    if (slug === wanted) return;
    wanted = slug;
    let streets;
    try { streets = await download(slug); } catch { location.reload(); return; }
    if (wanted !== slug) return; // they already tapped the other tab
    hover(); popup.remove();
    rows.forEach(li => li.remove()); rows.clear(); // street ids repeat between cities
    guessed = []; found = []; miles = 0;
    useCity(slug, streets);
    add(store.load());
    celebrated = percent() >= 100; // confetti is for finishing, not for coming back
    setText('');
    $('.sidebar-content').scrollTop = 0;
    map.getSource('all').setData(fc(data.streets));
    render();
    map.fitBounds(bounds, { padding: room(), duration: 900 });
  }
  document.querySelectorAll('#cities a').forEach(a => a.addEventListener('click', ev => {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return; // let people open a new tab
    ev.preventDefault(); a.blur();
    if (a.dataset.city === wanted) return;
    history.pushState(null, '', a.href);
    switchCity(a.dataset.city);
  }));
  addEventListener('popstate', () => switchCity(cityInUrl()));

  // ---------- score photo ----------
  async function photo() {
    await Promise.all(['700 200px "Overpass Mono"', '800 60px Overpass', '400 40px Overpass'].map(f => document.fonts.load(f))).catch(() => {});
    const [w, s, e, n] = data.bounds, W = 1080, H = 1350, c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d');
    g.fillStyle = '#1a1946'; g.fillRect(0, 0, W, H);
    // Map, drawn from the street shapes to fill the middle of the card
    const box = { x: 60, y: 430, w: W - 120, h: 760 }, k = Math.cos((s + n) / 2 * Math.PI / 180);
    const scale = Math.min(box.w / ((e - w) * k), box.h / (n - s));
    const X = lon => box.x + box.w / 2 + (lon - (w + e) / 2) * k * scale, Y = lat => box.y + box.h / 2 - (lat - (s + n) / 2) * scale;
    g.save(); g.beginPath(); g.rect(0, box.y - 10, W, box.h + 20); g.clip(); g.lineCap = g.lineJoin = 'round';
    const draw = (list, color, size) => {
      g.strokeStyle = color; g.lineWidth = size; g.beginPath();
      list.forEach(f => f.geometry.coordinates.forEach(l => l.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](X(x), Y(y)))));
      g.stroke();
    };
    draw(data.streets, '#4a4988', 2.5); draw(found, '#22b8e8', 5);
    g.restore();
    g.textAlign = 'center'; g.fillStyle = '#fff';
    g.font = '800 60px Overpass, sans-serif'; g.fillText(`${CITIES[city]}, Texas`, W / 2, 110);
    g.fillStyle = '#eab600'; g.font = '700 180px "Overpass Mono", monospace'; g.fillText(percent() + '%', W / 2, 280);
    g.fillStyle = '#fff'; g.font = '400 38px Overpass, sans-serif';
    g.fillText(`of street miles named · ${found.length} street${found.length === 1 ? '' : 's'}`, W / 2, 345);
    for (let i = 0; i < 20; i++) { g.globalAlpha = found.length && percent() >= i * 5 ? 1 : .2; g.fillRect(140 + i * 40, 375, 34, 16); }
    g.globalAlpha = 1; g.font = '700 32px Overpass, sans-serif';
    g.fillText('How many can you name?', W / 2, 1250);
    g.globalAlpha = .7; g.font = '400 26px Overpass, sans-serif'; g.fillText((location.host + location.pathname).replace(/\/$/, ''), W / 2, 1292);
    g.font = '400 18px Overpass, sans-serif'; g.fillText('Map data © OpenStreetMap contributors', W / 2, 1328);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const file = new File([blob], `${city}-streets-${percent()}-percent.png`, { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  click('.share-button', photo);
  click('#save-photo', () => { photo(); hideMenu(); });

  // Keep the input above the on-screen keyboard
  function layout() {
    const full = document.body.clientHeight, vis = window.visualViewport?.height ?? full, s = small();
    const shift = s ? (vis - full) / 2 : 0;
    $('#below').hidden = !s;
    $('#map').style.transform = s && shift ? `translate3d(0,${shift}px,0)` : '';
    $('#instructions > span').style.cssText = `display:inline-block;transition:transform .25s cubic-bezier(.5,1,.5,1);transform:translate3d(0,${shift}px,0)`;
    $('#input-wrap').style.transform = s ? `translate3d(0,${vis - 88}px,0)` : '';
    game.style.setProperty('--geo-top', 94 - shift + 'px');
  }
  addEventListener('resize', layout);
  window.visualViewport?.addEventListener('resize', layout);

  setText(''); add(store.load()); layout();
  const start = () => { render(); game.classList.remove('waiting'); $('.lds-ring-wrap').classList.remove('enabled'); Object.keys(CITIES).forEach(c => download(c).catch(() => {})); };
  if (map.loaded()) start(); else map.once('load', start);
})().catch(err => {
  console.error(err);
  document.querySelector('.lds-ring-wrap').classList.remove('enabled');
  const el = document.querySelector('#instructions'); el.textContent = 'The map could not load. Please refresh.'; el.style.opacity = 1;
});
