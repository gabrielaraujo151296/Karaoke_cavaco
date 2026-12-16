/* Karaokê Ojuara — interface */
(function () {
  'use strict';
  const C = window.Core;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmt = t => { t = Math.max(0, Math.round(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

  /* ---------- robustez ---------- */
  // erros inesperados: avisa uma vez e guarda os últimos para diagnóstico
  let lastReport = 0;
  function report(e) {
    const m = (e && (e.message || e.reason && e.reason.message)) || String(e || 'erro');
    try { const l = JSON.parse(localStorage.getItem('kc-erros') || '[]'); l.unshift(new Date().toISOString().slice(0, 19) + ' ' + String(m).slice(0, 200)); localStorage.setItem('kc-erros', JSON.stringify(l.slice(0, 20))); } catch (x) {}
    if (Date.now() - lastReport > 20000) { lastReport = Date.now(); try { toast('Algo deu errado, mas o app continua: ' + String(m).slice(0, 80), 5000); } catch (x) {} }
  }
  window.addEventListener('error', e => { if (e && e.message && !/Script error/.test(e.message)) report(e.error || e.message); });
  window.addEventListener('unhandledrejection', e => { const r = e && e.reason; if (r && r.name === 'AbortError') return; report(r || 'erro'); });
  // busca com prazo: internet ruim não pode travar nada
  function fetchT(url, ms) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = setTimeout(() => { try { ac && ac.abort(); } catch (e) {} }, ms || 9000);
    return fetch(url, ac ? { signal: ac.signal } : undefined).finally(() => clearTimeout(t));
  }
  async function fetchText(url, ms) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer;
    const dead = new Promise((_, rej) => { timer = setTimeout(() => { try { ac && ac.abort(); } catch (e) {} const er = new Error('demorou demais'); er.name = 'AbortError'; rej(er); }, ms); });
    try {
      return await Promise.race([dead, (async () => {
        const r = await fetch(url, ac ? { signal: ac.signal } : undefined);
        const text = await r.text();
        return { ok: r.ok, status: r.status, text };
      })()]);
    } finally { clearTimeout(timer); }
  }
  function withTimeout(pr, ms, msg) {
    return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error(msg || 'tempo esgotado')), ms); pr.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });
  }
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const QS = ['', 'm', '7', 'm7', 'dim'];
  function cleanChords(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(c => c && isFinite(c.t) && Number.isInteger(c.r) && c.r >= -1 && c.r < 12)
      .map(c => ({ t: +c.t, r: c.r, q: QS.includes(c.q) ? c.q : '' })).sort((x, y) => x.t - y.t).slice(0, 3000);
  }
  function cleanKey(k) { return k && Number.isInteger(k.r) && k.r >= 0 && k.r < 12 ? { r: k.r, minor: !!k.minor } : null; }
  function cleanGrid(g) {
    if (!g || !Array.isArray(g.beats)) return null;
    const beats = g.beats.filter(b => isFinite(b)).map(Number).slice(0, 6000);
    if (beats.length < 8) return null;
    for (let i = 1; i < beats.length; i++) if (!(beats[i] > beats[i - 1])) return null;
    return { beats, bpm: num(g.bpm, 0), ph: Number.isInteger(g.ph) ? ((g.ph % 4) + 4) % 4 : 0 };
  }
  function cleanLyr(l) {
    if (!l || !Array.isArray(l.lines)) return null;
    const lines = l.lines.filter(x => x && typeof x === 'object').map(x => ({ t: x.t == null || !isFinite(x.t) ? null : +x.t, text: String(x.text == null ? '' : x.text).slice(0, 500) })).slice(0, 2000);
    const synced = !!l.synced && lines.every(x => x.t != null);
    return { id: l.id, name: String(l.name || ''), artist: String(l.artist || ''), dur: num(l.dur, 0), synced, lines };
  }
  // música lida do celular: completa campos que versões antigas não tinham e descarta lixo
  function normSong(s) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string') return null;
    if (!/^(yt|sp):/.test(s.id) || typeof s.vid !== 'string') return null;
    s.src = s.id.slice(0, 2);
    s.title = typeof s.title === 'string' ? s.title : '';
    s.chords = cleanChords(s.chords);
    s.key = cleanKey(s.key);
    s.grid = cleanGrid(s.grid);
    s.lyr = cleanLyr(s.lyr);
    s.frames = s.frames && typeof s.frames === 'object' ? s.frames : {};
    s.onset = s.onset && typeof s.onset === 'object' ? s.onset : {};
    s.tr = Number.isInteger(s.tr) ? Math.max(-11, Math.min(11, s.tr)) : 0;
    s.offset = num(s.offset, 0); s.dur = Math.max(0, num(s.dur, 0));
    s.simple = !!s.simple; s.edited = !!s.edited;
    s.cover = typeof s.cover === 'string' ? s.cover : '';
    s.updated = num(s.updated, 0);
    if (s.chordSrc !== 'colada' && s.chords.length) { s.audioOld = { chords: s.chords, grid: s.grid, key: s.key }; s.chords = []; s.grid = null; s.key = null; }
    if (s.chordSrc !== 'colada') { s.grid = null; s.learnFail = false; }
    if (s.barAdj && typeof s.barAdj === 'object') s.barAdj = { shift: Number.isInteger(s.barAdj.shift) ? s.barAdj.shift : 0, bpb: s.barAdj.bpb === 2 ? 2 : 4 }; else s.barAdj = null;
    s.chordSrc = s.chordSrc === 'colada' ? 'colada' : '';
    s.tapBpm = num(s.tapBpm, 0) >= 40 && s.tapBpm <= 240 ? s.tapBpm : 0;
    s.cifraUrl = typeof s.cifraUrl === 'string' ? s.cifraUrl.slice(0, 300) : '';
    s.webTried = num(s.webTried, 0);
    s.learnFail = !!s.learnFail;
    s.paste = Array.isArray(s.paste) ? s.paste.filter(r => r && /^(pair|chords|lyric)$/.test(r.type)).map(r => ({ type: r.type, text: String(r.text || '').slice(0, 300), ch: cleanChords((r.ch || []).map(c => ({ t: num(c.col, 0), r: c.r, q: c.q }))).map(c => ({ col: c.t, r: c.r, q: c.q })) })).slice(0, 400) : null;
    delete s.ready;
    return s;
  }
  const realChords = s => (s.chords || []).filter(c => c.r >= 0).length;

  /* ---------- armazenamento (IndexedDB) ---------- */
  const store = (() => {
    let p;
    const db = () => p || (p = new Promise((res, rej) => {
      if (typeof indexedDB === 'undefined') { rej(new Error('sem armazenamento')); return; }
      const r = indexedDB.open('karaoke-cavaco', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = (mode, fn) => db().then(d => new Promise((res, rej) => {
      const t = d.transaction('songs', mode); const r = fn(t.objectStore('songs'));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    }));
    return {
      get: id => tx('readonly', s => s.get(id)).then(normSong),
      put: o => tx('readwrite', s => s.put(plain(o))),
      del: id => tx('readwrite', s => s.delete(id)),
      all: () => tx('readonly', s => s.getAll()).then(l => (l || []).map(normSong).filter(Boolean))
    };
  })();

  /* ---------- estado ---------- */
  let song = null, player = null, mode = 'normal', results = [], songReady = null;
  const roda = { on: false, playing: false, base: 0, start: 0, speed: 1, lock: null };
  let listen = null;
  let markIdx = 0;
  let lastLine = -2, lastCur = '', lastNxt = '', userScrollAt = 0, model = null;

  let saveT = 0;
  // guarda só dados simples (o banco do celular recusa funções, promessas etc.)
  function plain(o) { return JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'function' || (v && typeof v.then === 'function')) ? undefined : v)); }
  let saveErr = 0;
  function save() {
    rvDirty = true; if (!song) return; clearTimeout(saveT);
    const s = song;
    saveT = setTimeout(() => {
      s.updated = Date.now();
      store.put(plain(s)).then(() => { saveErr = 0; }).catch(e => { if (Date.now() - saveErr > 60000) { saveErr = Date.now(); toast('Não consegui salvar no celular (' + ((e && e.name) || 'erro') + ').', 5000); } });
    }, 400);
  }

  /* ---------- utilidades de tela ---------- */
  let toastT = 0;
  function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 3200); }
  function modal(html, bind) {
    const m = $('#modal'), b = m.querySelector('.box');
    b.innerHTML = html; m.hidden = false;
    const close = () => { m.hidden = true; b.innerHTML = ''; };
    m.onclick = e => { if (e.target === m) close(); };
    if (bind) bind(b, close);
    return close;
  }
  function ask(title, text, okLabel) {
    return new Promise(res => modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="acts"><button class="ghost" data-a="n">Cancelar</button><button class="primary" data-a="y">${esc(okLabel || 'OK')}</button></div>`,
      (b, close) => b.querySelectorAll('[data-a]').forEach(x => x.onclick = () => { close(); res(x.dataset.a === 'y'); })));
  }
  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Falha ao carregar ' + src)); document.head.appendChild(s); }); }

  /* ---------- links ---------- */
  function parseLink(u) {
    u = String(u || '').trim();
    const urlIn = u.match(/https?:\/\/\S+/); if (urlIn) u = urlIn[0];
    const pl = u.match(/youtube\.com\/(?:playlist|watch)\?(?:\S*?&)?list=([\w-]+)/);
    if (pl && !/[?&]v=/.test(u)) return { pl: pl[1] };
    let m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:\S*?&)?v=|shorts\/|embed\/|live\/|v\/))([\w-]{11})/);
    if (m) return { src: 'yt', vid: m[1], id: 'yt:' + m[1] };
    m = u.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/) || u.match(/spotify:track:([A-Za-z0-9]{22})/);
    if (m) return { src: 'sp', vid: m[1], id: 'sp:' + m[1] };
    if (/spotify\.com\/(?:intl-[a-z-]+\/)?(album|playlist|artist)/.test(u)) return { err: 'Playlist e álbum do Spotify não dá para importar. Use uma playlist do YouTube, ou cole as músicas uma a uma.' };
    if (/spotify\.link|spotify\.app\.link/.test(u)) return { err: 'Link curto do Spotify: abra ele no navegador e copie o endereço completo (open.spotify.com/track/…).' };
    return { err: 'Não reconheci o link. Use um link do YouTube ou de uma música do Spotify.' };
  }

  /* ---------- players ---------- */
  let ytP = null, spP = null;
  const ytAPI = () => ytP || (ytP = new Promise((res, rej) => { window.onYouTubeIframeAPIReady = () => res(window.YT); loadScript('https://www.youtube.com/iframe_api').catch(e => { ytP = null; rej(e); }); }));
  const spAPI = () => spP || (spP = new Promise((res, rej) => { window.onSpotifyIframeApiReady = api => res(api); loadScript('https://open.spotify.com/embed/iframe-api/v1').catch(e => { spP = null; rej(e); }); }));

  async function makeYT(vid) {
    const YT = await ytAPI();
    return new Promise(res => {
      let w;
      const p = new YT.Player('player', {
        videoId: vid, width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin, widget_referrer: location.href },
        events: { onReady: () => res(w), onStateChange: onMediaState, onError: e => playerError(e.data) }
      });
      w = {
        kind: 'yt',
        getTime: () => {
          const v = p.getCurrentTime ? p.getCurrentTime() : 0, n = performance.now();
          if (v !== w._v) { w._v = v; w._at = n; return v; }
          return p.getPlayerState && p.getPlayerState() === 1 ? v + Math.min(1.5, (n - (w._at || n)) / 1000) * (w.rate || 1) : v;
        },
        rawTime: () => (p.getCurrentTime ? p.getCurrentTime() : 0),
        playing: () => !!p.getPlayerState && p.getPlayerState() === 1,
        seek: t => p.seekTo(Math.max(0, t), true),
        play: () => p.playVideo(), pause: () => p.pauseVideo(),
        rate: 1, setRate: r => { try { p.setPlaybackRate(r); w.rate = r; } catch (e) {} },
        ended: () => !!p.getPlayerState && p.getPlayerState() === 0,
        duration: () => (p.getDuration ? p.getDuration() : 0),
        meta: () => { const d = p.getVideoData ? p.getVideoData() : {}; return { title: d.title || '', author: d.author || '' }; },
        state: () => (p.getPlayerState ? p.getPlayerState() : -1),
        vidNow: () => { try { return (p.getVideoData() || {}).video_id || ''; } catch (e) { return ''; } },
        cue: v => { try { p.cueVideoById({ videoId: v }); } catch (e) {} },
        destroy: () => { try { p.destroy(); } catch (e) {} }
      };
    });
  }
  async function makeSP(id) {
    const api = await spAPI();
    return new Promise(res => {
      const st = { pos: 0, dur: 0, paused: true, at: performance.now(), started: false };
      api.createController($('#player'), { uri: 'spotify:track:' + id, width: '100%', height: 152 }, ctl => {
        ctl.addListener('playback_update', e => {
          const d = e.data || {};
          st.pos = (d.position || 0) / 1000; st.dur = (d.duration || 0) / 1000; st.paused = !!d.isPaused; st.at = performance.now();
          if (!st.paused) st.started = true;
          onMediaState();
        });
        res({
          kind: 'sp',
          getTime: () => (st.paused ? st.pos : st.pos + (performance.now() - st.at) / 1000),
          playing: () => !st.paused,
          seek: t => ctl.seek(Math.max(0, t)),
          play: () => (st.started ? ctl.resume() : ctl.play()), pause: () => ctl.pause(),
          rate: 1, setRate: () => {},
          ended: () => st.started && st.paused && st.dur > 0 && st.pos >= st.dur - 1.5,
          duration: () => st.dur,
          meta: () => ({ title: '', author: '' }),
          destroy: () => { try { ctl.destroy(); } catch (e) {} }
        });
      });
    });
  }
  function makeExt() {
    const st = { base: 0, start: 0, run: false };
    return {
      kind: 'ext',
      getTime: () => (st.run ? st.base + (performance.now() - st.start) / 1000 : st.base),
      playing: () => st.run,
      seek: t => { st.base = Math.max(0, t); st.start = performance.now(); },
      play: () => { st.start = performance.now(); st.run = true; updExt(); },
      rate: 1, setRate: () => {}, ended: () => false,
      pause: () => { st.base = st.base + (st.run ? (performance.now() - st.start) / 1000 : 0); st.run = false; updExt(); },
      duration: () => song ? (song.dur || (song.lyr && song.lyr.dur) || 0) : 0,
      meta: () => ({ title: '', author: '' }),
      destroy: () => {}
    };
  }
  function updExt() { if (player && player.kind === 'ext') $('#x-play').textContent = player.playing() ? 'Pausar' : (player.getTime() > 0 ? 'Continuar' : 'Começar'); }
  function useExt() {
    if (player) player.destroy();
    player = makeExt();
    song.ext = true; save();
    $('#playerbox').hidden = true; $('#extbar').hidden = false; updExt();
  }
  const YT_ERR = {
    2: 'o link do vídeo parece inválido',
    5: 'o player do YouTube falhou neste celular',
    100: 'o vídeo não existe mais ou é privado',
    101: 'o dono do vídeo proibiu tocar fora do YouTube',
    150: 'o dono do vídeo proibiu tocar fora do YouTube',
    152: 'o dono do vídeo proibiu tocar fora do YouTube',
    153: 'o YouTube recusou tocar dentro de outro app'
  };
  function playerError(code) {
    if (!song || (player && player.kind === 'ext')) return;
    if (prep) { prep.err = true; return; }
    const why = YT_ERR[code] || 'o YouTube recusou tocar (código ' + code + ')';
    modal(`<h3>O vídeo não toca aqui</h3><p>Motivo: ${esc(why)} (código ${esc(code)}).</p>
      <p>Você pode tocar a música em outro aparelho, ou no app do YouTube, enquanto o Karaokê Ojuara escuta pelo microfone. Ou pode colar outro link da mesma música: versões ao vivo, de áudio ou de canais menores costumam liberar.</p>
      <div class="acts"><button class="ghost" data-a="back">Trocar o link</button><button class="primary" data-a="ext">Tocar em outro aparelho</button></div>`,
      (b, close) => {
        b.querySelector('[data-a=ext]').onclick = () => { close(); useExt(); };
        b.querySelector('[data-a=back]').onclick = () => { close(); history.back(); };
      });
  }
  function onMediaState() {
    if (song && !song.dur && player && player.duration() > 0) { song.dur = player.duration(); save(); maybeRepick(); }
  }

  /* ---------- tempo ---------- */
  function now() {
    if (roda.on) return roda.playing ? roda.base + (performance.now() - roda.start) / 1000 * roda.speed : roda.base;
    return player ? player.getTime() : 0;
  }
  function seekTo(t) {
    t = Math.max(0, t);
    if (roda.on) { roda.base = t; roda.start = performance.now(); }
    else if (player) player.seek(t);
    lastLine = -2;
  }

  /* ---------- letra (LRCLIB) ---------- */
  async function fetchMeta(s) {
    try {
      if (s.src === 'sp') {
        let j = null;
        try { const r = await fetchT('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + s.vid), 6000); if (r.ok) j = await r.json(); } catch (e) {}
        if (!j) { const r = await fetchT('https://noembed.com/embed?url=' + encodeURIComponent('https://open.spotify.com/track/' + s.vid), 6000); if (r.ok) j = await r.json(); }
        if (j && j.title) return { title: j.title, author: '', thumb: j.thumbnail_url || '' };
      } else {
        const r = await fetchT('https://noembed.com/embed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + s.vid), 6000);
        if (r.ok) { const j = await r.json(); if (j.title) return { title: j.title, author: j.author_name || '', thumb: 'https://i.ytimg.com/vi/' + s.vid + '/hqdefault.jpg' }; }
      }
    } catch (e) {}
    return null;
  }
  function makeQuery(title, author) {
    const t = C.cleanTitle(title);
    if (/\s[-–—]\s/.test(t) || !author) return t.replace(/\s[-–—]\s/, ' ');
    const a = String(author).replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\b(oficial|official|canal|tv)\b/gi, '').trim();
    return (a + ' ' + t).trim();
  }
  async function searchLyrics(q) {
    const r = await fetchT('https://lrclib.net/api/search?q=' + encodeURIComponent(q), 8000);
    if (!r.ok) throw new Error('lrclib ' + r.status);
    const j = await r.json();
    return Array.isArray(j) ? j.filter(x => !x.instrumental && (x.syncedLyrics || x.plainLyrics)) : [];
  }
  function rank(list, dur) {
    return list.map((x, i) => ({ x, s: (x.syncedLyrics ? 0 : 60) + (dur ? Math.abs((x.duration || 0) - dur) : i * 2) }))
      .sort((a, b) => a.s - b.s).map(o => o.x);
  }
  function applyLyrics(x) { applyLyricsTo(song, x); }
  function applyLyricsTo(song, x) {
    if (!x) { song.lyr = null; return; }
    const synced = !!x.syncedLyrics;
    const lines = synced ? C.parseLRC(x.syncedLyrics) : String(x.plainLyrics || '').split(/\r?\n/).map(text => ({ t: null, text: text.trim() }));
    song.lyr = { id: x.id, name: x.trackName || '', artist: x.artistName || '', dur: x.duration || 0, synced, lines };
    song.offset = 0;
    if (!song.dur && x.duration) song.dur = x.duration;
  }
  async function findLyrics(q, auto) {
    song.query = q;
    $('#s-sub').textContent = 'Procurando a letra…';
    try {
      results = await searchLyrics(q);
    } catch (e) {
      results = [];
      $('#s-sub').textContent = subText();
      toast('Sem conexão com o banco de letras agora.');
      return;
    }
    const best = rank(results, song.dur)[0];
    if (auto) { applyLyrics(best || null); song.autoPicked = true; }
    $('#s-sub').textContent = subText();
    save(); renderSheet();
    if (!best) toast('Não achei a letra. Toque em "Trocar letra" para buscar com outro nome.', 5000);
  }
  // quando a duração da mídia chega depois, confere se a letra escolhida é a mais próxima
  function maybeRepick() {
    if (!song || !song.autoPicked || !results.length || !song.dur || song.edited) return;
    const best = rank(results, song.dur)[0];
    if (best && song.lyr && best.id !== song.lyr.id) { applyLyrics(best); save(); renderSheet(); $('#s-sub').textContent = subText(); }
    song.autoPicked = false;
  }
  function subText() {
    const parts = [];
    if (song.lyr) parts.push((song.lyr.artist ? song.lyr.artist + ' · ' : '') + (song.lyr.synced ? 'letra sincronizada' : 'letra sem tempo'));
    else parts.push('sem letra');
    parts.push(song.chordSrc === 'colada' ? 'cifra da internet' : 'sem cifra');
    return parts.join(' · ');
  }

  // título, capa e letra (também usado em segundo plano para a fila)
  async function prepareMeta(s, pp) {
    let m = await fetchMeta(s);
    if (!m && pp && s.src === 'yt') { const pl = await pp; if (pl && pl.kind === 'yt') { await new Promise(r => setTimeout(r, 600)); m = pl.meta(); } }
    if (m && m.title) { s.title = C.cleanTitle(m.title) || m.title; if (m.thumb) s.cover = m.thumb; }
    if (!s.cover && s.src === 'yt') s.cover = 'https://i.ytimg.com/vi/' + s.vid + '/hqdefault.jpg';
    if (s.lyr || !(m && m.title)) return null;
    try {
      s.query = makeQuery(m.title, m.author);
      const list = await searchLyrics(s.query);
      const best = rank(list, s.dur)[0];
      if (best) { applyLyricsTo(s, best); s.autoPicked = true; }
      return list;
    } catch (e) { return null; }
  }

  /* ---------- playlist do YouTube ---------- */
  async function playlistIds(list) {
    const YT = await ytAPI();
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;left:-400px;top:0;width:220px;height:220px';
    const inner = document.createElement('div'); div.appendChild(inner); document.body.appendChild(div);
    return new Promise(res => {
      let done = false, p;
      const finish = ids => { if (done) return; done = true; try { p.destroy(); } catch (e) {} div.remove(); res(ids || []); };
      const tryGet = () => { const ids = p && p.getPlaylist ? p.getPlaylist() : null; if (ids && ids.length) finish(ids); };
      p = new YT.Player(inner, {
        width: 220, height: 220,
        playerVars: { listType: 'playlist', list, origin: location.origin },
        events: {
          onReady: () => { try { p.cuePlaylist({ listType: 'playlist', list }); } catch (e) {} setTimeout(tryGet, 800); },
          onStateChange: tryGet,
          onError: () => setTimeout(() => { tryGet(); finish([]); }, 500)
        }
      });
      const iv = setInterval(() => { if (done) return clearInterval(iv); tryGet(); }, 700);
      setTimeout(() => { clearInterval(iv); tryGet(); finish([]); }, 15000);
    });
  }
  async function importPlaylist(list, toQueue) {
    toast('Lendo a playlist…', 15000);
    let ids = [];
    try { ids = await playlistIds(list); } catch (e) {}
    ids = [...new Set(ids)];
    if (!ids.length) { toast('Não consegui ler essa playlist. Ela precisa ser pública ou não listada.', 6000); return; }
    $('#toast').hidden = true;
    modal(`<h3>Playlist com ${ids.length} vídeos</h3><p>As letras e os títulos chegam aos poucos, em segundo plano. Os acordes, como sempre, dependem de ouvir (Preparar acordes ou o celular preparador).</p>
      <div class="acts"><button class="ghost" data-a="x">Cancelar</button><button class="ghost" data-a="lib">Só salvar nas minhas músicas</button><button class="primary" data-a="q">Pôr tudo na fila</button></div>`,
      (b, close) => {
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=lib]').onclick = () => { close(); addMany(ids, false); };
        b.querySelector('[data-a=q]').onclick = () => { close(); addMany(ids, true); };
      });
  }
  async function addMany(ids, toQueue) {
    const q = getQ(); const fresh = [];
    for (const vid of ids) {
      const id = 'yt:' + vid;
      let s = await store.get(id).catch(() => null);
      if (!s) { s = { id, src: 'yt', vid, title: '', query: '', lyr: null, offset: 0, chords: [], key: null, tr: 0, simple: false, frames: {}, onset: {}, grid: null, edited: false, dur: 0, cover: '', updated: Date.now() }; await store.put(s); }
      if (toQueue && !q.includes(id)) q.push(id);
      if (!s.title || !s.lyr) fresh.push(s);
    }
    if (toQueue) setQ(q);
    renderLib();
    toast(`${ids.length} músicas ${toQueue ? 'na fila' : 'salvas'}. Buscando títulos e letras…`, 5000);
    for (const s of fresh) {
      await prepareMeta(s, null);
      const cur = await store.get(s.id).catch(() => null);
      if (cur) { cur.title = cur.title || s.title; cur.cover = cur.cover || s.cover; cur.query = s.query; if (!cur.lyr) { cur.lyr = s.lyr; cur.offset = s.offset; cur.autoPicked = s.autoPicked; } await store.put(cur); }
      renderLib(); queueChanged();
      await new Promise(r => setTimeout(r, 400));
    }
  }

  /* ---------- abrir música ---------- */
  async function openLink(raw) {
    const p = parseLink(raw);
    if (p.pl) { importPlaylist(p.pl, true); return; }
    if (p.err) { toast(p.err, 5000); return; }
    let s = await store.get(p.id).catch(() => null);
    if (!s) s = { id: p.id, src: p.src, vid: p.vid, title: '', query: '', lyr: null, offset: 0, chords: [], key: null, tr: 0, simple: false, frames: {}, onset: {}, grid: null, edited: false, dur: 0, cover: '', updated: Date.now() };
    await openSong(s, true);
  }
  async function openSong(s, fresh, keepRoda) {
    await closeSong(keepRoda);
    song = s; mode = 'normal'; results = [];
    show('song');
    $('#s-title').textContent = song.title || 'Carregando…';
    $('#s-sub').textContent = subText();
    const box = $('#playerbox');
    box.className = 'playerbox ' + song.src;
    box.innerHTML = '<div id="player"></div>';
    box.hidden = !!song.ext; $('#extbar').hidden = !song.ext;
    renderAll();
    if (!keepRoda && !prep) history.pushState({ v: 'song' }, '', '#musica');
    if (!prep && getQ().includes(song.id)) setCurQ(song.id);
    rvDirty = true;
    // player
    const mine = song;
    const pp = withTimeout(song.ext ? Promise.resolve(makeExt()) : song.src === 'yt' ? makeYT(song.vid) : makeSP(song.vid), 25000, 'player')
      .then(pl => {
        if (song !== mine) { try { pl.destroy(); } catch (e) {} return null; } // abriu outra música nesse meio-tempo
        if (!player || player.kind !== 'ext') player = pl; onMediaState(); updExt(); return pl;
      })
      .catch(() => { toast('Não consegui carregar o player. Confira a internet.', 5000); return null; });
    songReady = pp;
    // título e letra
    if (!song.title || (!song.lyr && fresh) || !song.cover) {
      const s0 = song;
      $('#s-sub').textContent = 'Procurando a letra…';
      const list = await prepareMeta(s0, pp);
      if (song !== s0) return;
      if (list) results = list;
      save(); renderSheet(); rvDirty = true;
      $('#s-sub').textContent = subText();
      if (!song.lyr && fresh && !prep) { if (song.title) toast('Não achei a letra. Toque em "Trocar letra" para buscar com outro nome.', 5000); else pickLyrics(); }
    }
    $('#s-title').textContent = song.title || 'Música';
    if (song.chordSrc !== 'colada' && Date.now() - (song.webTried || 0) > 6 * 3600 * 1000) webAsk(song.id);
  }
  async function closeSong(keepRoda) {
    stopListen();
    if (!keepRoda) exitRoda();
    if (player) { player.destroy(); player = null; }
    song = null; model = null;
  }

  /* ---------- modelo da cifra ---------- */
  function buildModel() {
    const L = song.lyr, ch = song.chords;
    const m = { rows: [], lineRow: [], times: [] };
    if (!L || !L.lines.length) {
      for (let i = 0; i < ch.length; i += 4) m.rows.push({ type: 'inst', chords: ch.slice(i, i + 4).map((c, j) => i + j), t: ch[i].t });
      return m;
    }
    if (!L.synced) { m.rows.push({ type: 'plain' }); return m; }
    const lines = L.lines, off = song.offset || 0;
    const lt = lines.map(l => l.t + off);
    const end = (song.dur || (lt[lt.length - 1] + 30));
    const pre = [], perLine = lines.map(() => ({ words: [], after: [] }));
    lines.forEach((l, i) => {
      const words = l.text ? l.text.split(/\s+/).filter(Boolean) : [];
      let pos = 0; perLine[i].words = words.map(w => { const o = { w, at: pos, ch: [] }; pos += w.length + 1; return o; });
      perLine[i].len = Math.max(1, pos - 1);
      const next = i + 1 < lt.length ? lt[i + 1] : end;
      perLine[i].span = next - lt[i];
      perLine[i].sing = l.text ? Math.min(perLine[i].span, Math.max(1.6, l.text.length * 0.09)) : 0;
    });
    ch.forEach((c, k) => {
      if (c.r < 0) return;
      let i = -1; for (let j = 0; j < lt.length && lt[j] <= c.t + 0.05; j++) i = j;
      if (i < 0) { pre.push(k); return; }
      const P = perLine[i];
      const dt = c.t - lt[i];
      if (!P.words.length || (dt > P.sing && P.span - P.sing > 1.5 && dt > P.sing + 0.3)) { P.after.push(k); return; }
      const ci = Math.min(P.len - 1, Math.max(0, dt / Math.max(0.5, P.sing) * P.len));
      let wi = 0; for (let j = 0; j < P.words.length; j++) if (P.words[j].at <= ci + 1) wi = j;
      P.words[wi].ch.push(k);
    });
    if (pre.length) m.rows.push({ type: 'inst', chords: pre, label: 'Intro', t: ch[pre[0]].t });
    lines.forEach((l, i) => {
      m.lineRow[i] = m.rows.length;
      m.times.push(lt[i]);
      m.rows.push({ type: l.text ? 'line' : 'inst', i, t: lt[i], words: perLine[i].words, chords: perLine[i].words.length ? [] : perLine[i].after.slice(), lineStart: true });
      if (l.text && perLine[i].after.length) m.rows.push({ type: 'inst', chords: perLine[i].after, t: ch[perLine[i].after[0]].t });
    });
    return m;
  }
  const flats = () => C.useFlats(song.key, song.tr);
  const cname = c => C.chordName(c, song.tr, flats(), song.simple);

  function renderSheet() {
    if (!song) return;
    model = buildModel();
    const el = $('#sheet');
    const L = song.lyr;
    let h = '';
    if (song.chordSrc === 'colada') h += `<p class="note web">Cifra da internet${song.cifraUrl ? ' (' + (song.cifraUrl.includes('cifraclub') ? 'Cifra Club' : 'Cifras.com.br') + ')' : ', colada'}${realChords(song) ? ', encaixada na letra' : ''}. Pode ter diferenças da gravação.</p>`;
    if (song.chordSrc === 'colada' && !realChords(song) && song.paste) { el.innerHTML = h + pasteHTML(); lastLine = -2; return; }
    if (!realChords(song)) h += `<p class="note fail">Esta música ainda não tem cifra. Toque em <b>Cifra da internet</b>: busque, copie e cole.</p>`;
    if (L && !L.synced) {
      if (song.chords.length) h += `<div class="strip">${song.chords.map((c, k) => c.r < 0 ? '' : `<b class="ch" data-k="${k}">${esc(cname(c))}</b>`).join('')}</div>`;
      h += `<p class="note">Esta letra veio sem tempo. Use <b>Marcar linhas</b> para sincronizar e ver os acordes em cima da letra.</p>`;
      h += `<div class="plain">${L.lines.map((l, i) => `<div class="ln" data-li="${i}">${esc(l.text) || '&nbsp;'}</div>`).join('')}</div>`;
      el.innerHTML = h; lastLine = -2; return;
    }
    if (!L) h += `<p class="note">Sem letra para esta música. Os acordes aparecem em sequência.</p>`;
    model.rows.forEach((r, ri) => {
      if (r.type === 'line') {
        h += `<div class="ln${r.words.some(w => w.ch.length) ? '' : ' nc'}" data-r="${ri}" data-li="${r.i}">` + r.words.map((w, wi) =>
          `<span class="w" data-li="${r.i}" data-wi="${wi}"><span class="ch">${w.ch.map(k => `<b data-k="${k}">${esc(cname(song.chords[k]))}</b>`).join(' ')}</span><span>${esc(w.w)}</span></span>`).join('') + '</div>';
      } else {
        h += `<div class="ln inst" data-r="${ri}"${r.lineStart ? ` data-li="${r.i}"` : ''}>${r.label ? `<span class="tag">${r.label}</span>` : ''}${r.chords.map(k => `<b class="ch" data-k="${k}">${esc(cname(song.chords[k]))}</b>`).join('')}${mode === 'edit' ? `<button class="add" data-add="${r.t}">+ acorde</button>` : ''}</div>`;
      }
    });
    if (mode === 'edit') h += `<p><button class="add" data-add="end">+ acorde no fim</button></p>`;
    el.innerHTML = h;
    lastLine = -2;
  }

  /* ---------- diagramas ---------- */
  function diagram(c) {
    if (!c || c.r < 0) return '';
    let q = c.q; if (song.simple) q = q === '7' ? '' : q === 'm7' ? 'm' : q;
    const fr = C.voicing(C.mod(c.r + song.tr, 12), q);
    if (!fr) return '';
    const pressed = fr.filter(f => f > 0);
    const mx = pressed.length ? Math.max(...pressed) : 0;
    const base = mx <= 4 ? 1 : Math.min(...pressed);
    const X = i => 12 + i * 15, Y = f => 18 + (f - base) * 16 + 8;
    let s = `<svg viewBox="0 0 76 92" role="img" aria-label="digitação ${fr.join(' ')}">`;
    for (let i = 0; i < 4; i++) s += `<line class="s" x1="${X(i)}" y1="18" x2="${X(i)}" y2="82"/>`;
    for (let f = 0; f <= 4; f++) s += `<line class="s" x1="12" y1="${18 + f * 16}" x2="57" y2="${18 + f * 16}"/>`;
    if (base === 1) s += `<line class="n" x1="11" y1="17" x2="58" y2="17"/>`; else s += `<text x="60" y="${Y(base) + 4}">${base}ª</text>`;
    fr.forEach((f, i) => { s += f === 0 ? `<circle class="o" cx="${X(i)}" cy="9" r="4"/>` : `<circle class="d" cx="${X(i)}" cy="${Y(f)}" r="6"/>`; });
    return s + '</svg>';
  }

  /* ---------- laço de atualização ---------- */
  function chordAt(t) {
    const ch = song.chords; let k = -1;
    for (let i = 0; i < ch.length && ch[i].t <= t + 0.05; i++) k = i;
    return k;
  }
  let tickErr = 0;
  function tick() {
    requestAnimationFrame(tick);
    try { tickBody(); } catch (e) { if (Date.now() - tickErr > 30000) { tickErr = Date.now(); report(e); } }
  }
  function tickBody() {
    if (!song || $('#song').hidden) return;
    const t = now();
    // acorde atual e próximo
    const k = chordAt(t);
    const cur = k >= 0 ? song.chords[k] : null;
    let nx = null; for (let i = k + 1; i < song.chords.length; i++) { const c = song.chords[i]; if (c.r >= 0 && (!cur || c.r !== cur.r || c.q !== cur.q)) { nx = c; break; } }
    let curName = cur && cur.r >= 0 ? cname(cur) : '—';
    if (listen && listen.live && !song.chords.length) curName = cname(listen.live);
    const nxName = nx ? cname(nx) : '—';
    if (curName !== lastCur) { lastCur = curName; $('#c-cur').textContent = curName; $('#d-cur').innerHTML = cur && cur.r >= 0 ? diagram(cur) : (listen && listen.live && !song.chords.length ? diagram(listen.live) : ''); }
    if (nxName !== lastNxt) { lastNxt = nxName; $('#c-nxt').textContent = nxName; $('#d-nxt').innerHTML = nx ? diagram(nx) : ''; }
    // linha atual
    if (model && model.times.length) {
      let li = -1; for (let i = 0; i < model.times.length && model.times[i] <= t + 0.15; i++) li = i;
      if (li !== lastLine) {
        lastLine = li;
        document.querySelectorAll('#sheet .ln.on').forEach(e => e.classList.remove('on'));
        document.querySelectorAll('#sheet .ln[data-li]').forEach(e => e.classList.toggle('past', +e.dataset.li < li));
        const el = li >= 0 ? document.querySelector(`#sheet .ln[data-li="${li}"]`) : null;
        if (el) {
          el.classList.add('on');
          if (Date.now() - userScrollAt > 3500) {
            const y = el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.36;
            window.scrollTo({ top: Math.max(0, y), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          }
        }
      }
    }
    if (mode === 'mark') updateMarkBanner();
    if (roda.on) { rodaTick(t); if (performance.now() - (rodaSave.at || 0) > 3000) { rodaSave.at = performance.now(); rodaSave(); } }
    if (mirror) mirrorTick(t);
    if (player && player.kind === 'ext') { const s = fmt(t); if ($('#x-time').textContent !== s) $('#x-time').textContent = s; }
  }
  ['touchmove', 'wheel'].forEach(ev => window.addEventListener(ev, () => { userScrollAt = Date.now(); }, { passive: true }));

  /* ---------- ouvir acordes (microfone) ---------- */
  async function startListen(quiet) {
    if (!player) { toast('Espere o player carregar.'); return; }
    if (!quiet && song.edited && !(await ask('Ouvir de novo?', 'Ouvir de novo refaz os acordes e apaga as correções que você fez à mão.', 'Ouvir'))) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Este navegador não deixa usar o microfone.'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) { toast('Sem permissão para o microfone. Libere nas configurações do site.', 5000); return; }
    let ctx;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch (e) { stream.getTracks().forEach(t => t.stop()); toast('Não consegui abrir o áudio do celular. Feche outros apps de áudio e tente de novo.', 6000); return; }
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
    const src = ctx.createMediaStreamSource(stream);
    const rate = (player && player.rate) || 1;
    song.learnRate = Object.keys(song.frames || {}).length ? Math.max(song.learnRate || 1, rate) : rate;
    // em velocidade maior a janela encolhe, para cobrir o mesmo trecho de música
    const an = ctx.createAnalyser(); an.fftSize = rate >= 1.4 ? 8192 : 16384; an.smoothingTimeConstant = 0; src.connect(an);
    const lagReal = an.fftSize / ctx.sampleRate / 2 + 0.13;
    const buf = new Float32Array(an.frequencyBinCount);
    song.edited = false;
    if (!song.onset) song.onset = {};
    // envelope de ataques (surdo + pandeiro) para achar a pulsação
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const mg = ctx.createChannelMerger(2); src.connect(lp); src.connect(hp); lp.connect(mg, 0, 0); hp.connect(mg, 0, 1);
    const sp = ctx.createScriptProcessor(1024, 2, 1); const mute = ctx.createGain(); mute.gain.value = 0;
    mg.connect(sp); sp.connect(mute); mute.connect(ctx.destination);
    let pL = 0, pH = 0;
    sp.onaudioprocess = e => {
      if (!player || !player.playing() || !song || performance.now() - movedAt > 1500) return;
      const a0 = e.inputBuffer.getChannelData(0), a1 = e.inputBuffer.getChannelData(1);
      let s0 = 0, s1 = 0; for (let i = 0; i < a0.length; i++) { s0 += a0[i] * a0[i]; s1 += a1[i] * a1[i]; }
      const l0 = Math.log(1e-10 + s0 / a0.length), l1 = Math.log(1e-10 + s1 / a1.length);
      const fl = Math.max(0, l0 - pL) + Math.max(0, l1 - pH); pL = l0; pH = l1;
      const t = player.getTime() - 0.12 * (player.rate || 1);
      if (t > 0) song.onset[Math.round(t * 50)] = Math.round(fl * 1000) / 1000;
    };
    listen = { ctx, stream, an, sp, recent: [], live: null, n: 0, timer: 0, dec: 0 };
    let lastRaw = -1, movedAt = 0;
    const advancing = () => {
      const raw = player.rawTime ? player.rawTime() : player.getTime();
      if (raw !== lastRaw) { lastRaw = raw; movedAt = performance.now(); }
      return performance.now() - movedAt < 1500;
    };
    listen.timer = setInterval(() => {
      if (!player || !player.playing() || !advancing()) return;
      an.getFloatFrequencyData(buf);
      const f = C.chromaFromSpectrum(buf, ctx.sampleRate, an.fftSize);
      const t = player.getTime() - lagReal * (player.rate || 1); // meia janela de análise + atraso do microfone
      if (t < 0) return;
      song.frames[Math.round(t * 10)] = [Math.round(f.e * 1e5) / 1e5].concat(f.c.map(x => Math.round(x * 1000) / 1000));
      listen.recent.push(f.c); if (listen.recent.length > 8) listen.recent.shift();
      listen.live = C.quickChord(listen.recent);
      listen.n++;
      if (listen.n % Math.round(30 * rate) === 0) analyze();
      updateListenBtn();
    }, Math.round(100 / rate)); // mesma quantidade de medições por segundo de música
    $('#b-listen').classList.add('rec');
    updateListenBtn();
    if (!player.playing() && player.kind !== 'ext') player.play();
    if (quiet) return;
    if (player.kind === 'ext' && !player.playing()) toast('Dê o play no outro aparelho e aperte Começar.', 5000); else toast('Ouvindo. Volume alto e celular perto do som. Toque de novo para parar.', 5000);
  }
  function stopListen() {
    if (!listen) return;
    clearInterval(listen.timer);
    if (listen.sp) listen.sp.onaudioprocess = null;
    listen.stream.getTracks().forEach(t => t.stop());
    listen.ctx.close().catch(() => {});
    listen = null;
    $('#b-listen').classList.remove('rec');
    if (song) { analyze(); updateListenBtn(); }
  }
  function coverage(s) {
    s = s || song;
    const n = Object.keys(s.frames || {}).length;
    return s.dur ? Math.min(100, Math.round(n / (s.dur * 10) * 100)) : 0;
  }
  function updateListenBtn() {
    const b = $('#b-listen');
    if (listen) b.textContent = 'Parar · ' + (song.dur ? coverage() + '% ouvido' : fmt(listen.n / 10));
    else b.textContent = Object.keys(song.frames || {}).length ? 'Ouvir mais' : 'Ouvir acordes';
  }
  function analyze() {
    const fr = Object.entries(song.frames || {}).map(([b, v]) => ({ t: +b / 10, e: v[0], c: v.slice(1) }));
    if (fr.length < 20) return;
    const r = C.decode(fr);
    song.chords = r.chords; song.key = r.key;
    song.grid = C.beatTrack(song.onset, song.chords) || song.grid || null;
    song.cov = coverage();
    rvDirty = true;
    $('#s-sub').textContent = subText(); updateKey();
    save(); renderSheet();
  }

  /* ---------- tom / simplificar ---------- */
  function updateKey() {
    const k = song.key ? C.keyName(song.key, song.tr, flats()) : '?';
    $('#s-key').textContent = k + (song.tr ? ` (${song.tr > 0 ? '+' : ''}${song.tr})` : '');
    $('#b-simple').setAttribute('aria-pressed', song.simple ? 'true' : 'false');
  }
  function transpose(d) { song.tr = Math.max(-11, Math.min(11, song.tr + d)); save(); renderAll(); }

  /* ---------- edição ---------- */
  function picker(title, c, onOk, onDel) {
    const fl = flats();
    let r = c ? C.mod(c.r + song.tr, 12) : 0, q = c ? c.q : '';
    const qs = [['', 'maior'], ['m', 'm'], ['7', '7'], ['m7', 'm7'], ['dim', '°']];
    modal(`<h3>${esc(title)}</h3><div class="prev"><b id="pv"></b><span class="dg" id="pd"></span></div>
      <div class="grid" id="pr">${C.SH.map((_, i) => `<button data-r="${i}">${C.noteName(i, fl)}</button>`).join('')}</div>
      <div class="grid q" id="pq">${qs.map(([v, l]) => `<button data-q="${v}">${l}</button>`).join('')}</div>
      <div class="acts">${onDel ? '<button class="ghost" data-a="del">Apagar</button>' : ''}<button class="ghost" data-a="no">Cancelar</button><button class="primary" data-a="ok">Salvar</button></div>`,
      (b, close) => {
        const upd = () => {
          b.querySelectorAll('[data-r]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.r === r));
          b.querySelectorAll('[data-q]').forEach(x => x.setAttribute('aria-pressed', x.dataset.q === q));
          const cc = { r: C.mod(r - song.tr, 12), q };
          b.querySelector('#pv').textContent = C.chordName(cc, song.tr, fl, false);
          const keep = song.simple; song.simple = false; b.querySelector('#pd').innerHTML = diagram(cc); song.simple = keep;
        };
        b.querySelectorAll('[data-r]').forEach(x => x.onclick = () => { r = +x.dataset.r; upd(); });
        b.querySelectorAll('[data-q]').forEach(x => x.onclick = () => { q = x.dataset.q; upd(); });
        b.querySelector('[data-a=no]').onclick = close;
        b.querySelector('[data-a=ok]').onclick = () => { close(); onOk({ r: C.mod(r - song.tr, 12), q }); };
        if (onDel) b.querySelector('[data-a=del]').onclick = () => { close(); onDel(); };
        upd();
      });
  }
  function insertChord(t, base) {
    picker('Novo acorde', base, c => {
      song.chords.push({ t: Math.round(t * 10) / 10, r: c.r, q: c.q });
      song.chords.sort((a, b) => a.t - b.t); song.edited = true; save(); renderSheet();
    });
  }
  function wordTime(li, wi) {
    const row = model.rows[model.lineRow[li]];
    const lt = model.times[li];
    const next = li + 1 < model.times.length ? model.times[li + 1] : lt + 4;
    const text = song.lyr.lines[li].text;
    const sing = Math.min(next - lt, Math.max(1.6, text.length * 0.09));
    const len = Math.max(1, text.length);
    return lt + (row.words[wi].at / len) * sing;
  }
  $('#sheet').addEventListener('click', e => {
    if (!song) return;
    const chEl = e.target.closest('[data-k]');
    const add = e.target.closest('[data-add]');
    const w = e.target.closest('.w');
    const ln = e.target.closest('.ln[data-li]');
    if (mode === 'edit') {
      if (chEl) {
        const k = +chEl.dataset.k;
        if (!song.chords[k]) { renderSheet(); return; }
        const target = song.chords[k];
        picker('Corrigir acorde', target, c => { target.r = c.r; target.q = c.q; song.edited = true; save(); renderSheet(); },
          () => { const i = song.chords.indexOf(target); if (i >= 0) song.chords.splice(i, 1); song.edited = true; save(); renderSheet(); });
        return;
      }
      if (add) {
        const last = song.chords[song.chords.length - 1];
        const t = add.dataset.add === 'end' ? (last ? last.t + 2 : 0) : +add.dataset.add + 0.5;
        insertChord(t, last); return;
      }
      if (w && song.lyr && song.lyr.synced) { const t = wordTime(+w.dataset.li, +w.dataset.wi); insertChord(t, song.chords[chordAt(t)]); return; }
      return;
    }
    if (!ln) return;
    const li = +ln.dataset.li;
    if (mode === 'sync' && song.lyr && song.lyr.synced) {
      song.offset = Math.round((now() - song.lyr.lines[li].t) * 10) / 10;
      save(); renderSheet(); syncBanner(); toast('Sincronia ajustada.'); return;
    }
    if (song.lyr && song.lyr.synced && model.times[li] != null) seekTo(model.times[li] - 0.4);
  });

  /* ---------- cifra da internet (colada) ---------- */
  function cifraQuery(s) {
    const name = s.lyr && s.lyr.name ? s.lyr.name + ' ' + (s.lyr.artist || '') : C.cleanTitle(s.title || '');
    return 'cifra ' + name.trim();
  }
  function keyFromChords(ch) {
    const sum = new Array(12).fill(0);
    ch.forEach((c, i) => { if (c.r < 0) return; const d = Math.min(8, Math.max(0.5, ((ch[i + 1] || {}).t || c.t + 2) - c.t)); C.template(c.r, c.q).forEach((v, k) => { sum[k] += v * d; }); });
    return C.estimateKey(sum);
  }
  function diagText() {
    try { const d = JSON.parse(localStorage.getItem('kc-weblog') || 'null'); if (!d) return 'Nenhuma busca ainda.'; return d.t + ' · ' + d.song + '\n' + d.log.join('\n'); } catch (e) { return '—'; }
  }
  function cifraModal() {
    const url = 'https://www.google.com/search?q=' + encodeURIComponent(cifraQuery(song));
    modal(`<h3>Cifra da internet</h3>
      <p>1. Abra a busca, entre na cifra da música (Cifra Club, Cifras…) e, se o site tiver, escolha a versão simplificada.<br>2. Segure o dedo no texto da cifra, <b>Selecionar tudo</b>, <b>Copiar</b>.<br>3. Volte aqui e cole abaixo.</p>
      <button class="primary" data-a="auto">Buscar sozinho na internet</button>
      <a class="ghost btnlink" href="${esc(url)}" target="_blank" rel="noopener">Buscar eu mesmo: "${esc(cifraQuery(song))}"</a>
      <textarea id="cf-text" rows="7" placeholder="Cole aqui a cifra (acordes em cima da letra)"></textarea>
      <div class="acts"><button class="ghost" data-a="paste">Colar</button><button class="ghost" data-a="x">Cancelar</button><button class="primary" data-a="ok">Usar esta cifra</button></div>
      <details id="cf-diag"><summary>Diagnóstico da última busca automática</summary><pre class="diag">${esc(diagText())}</pre></details>`,
      (b, close) => {
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=paste]').onclick = async () => { try { b.querySelector('#cf-text').value = await navigator.clipboard.readText(); } catch (e) { b.querySelector('#cf-text').focus(); toast('Segure no campo e cole.'); } };
        b.querySelector('[data-a=ok]').onclick = () => { const t = b.querySelector('#cf-text').value; if (useCifra(t)) close(); };
        b.querySelector('[data-a=auto]').onclick = async e => {
          e.target.disabled = true; e.target.textContent = 'Buscando…';
          let ok = false;
          try { ok = await webCifra(song, false); } catch (er) { ok = false; }
          if (ok) { close(); renderAll(); } else { e.target.disabled = false; e.target.textContent = 'Buscar sozinho na internet'; const d = document.querySelector('#cf-diag'); if (d) { d.open = true; d.querySelector('pre').textContent = diagText(); } toast('Não achei automaticamente. O diagnóstico está aberto embaixo.', 5000); }
        };
      });
  }
  // aplica a cifra numa música qualquer (a aberta ou outra da fila)
  async function cifraApply(s, text) {
    let parsed;
    try { parsed = C.parseCifra(String(text || '').slice(0, 60000)); } catch (e) { parsed = []; }
    if (parsed.reduce((n, r) => n + r.ch.length, 0) < 2) return { ok: false, msg: 'Não achei acordes nesse texto. Copie a cifra com os acordes em cima da letra.' };
    s.paste = parsed; s.chordSrc = 'colada'; s.learnFail = false; s.edited = true; s.grid = null; s.barAdj = null;
    let fit = false;
    if (s.lyr && s.lyr.synced && s.lyr.lines.length) {
      const r = C.alignCifra(parsed, s.lyr.lines, s.offset || 0, songEnd(s));
      if (r.matched >= 2) { s.chords = r.chords; fit = true; } else s.chords = [];
    } else s.chords = [];
    s.key = keyFromChords(s.chords.length ? s.chords : parsed.flatMap(r => r.ch.map((c, i) => ({ t: i, r: c.r, q: c.q }))));
    if (s === song) { stopListen(); save(); renderAll(); $('#s-sub').textContent = subText(); rvDirty = true; }
    else { s.updated = Date.now(); await store.put(s); }
    renderLib(); queueChanged();
    return { ok: true, fit, msg: fit ? 'Cifra encaixada na letra.' : 'Cifra guardada como texto (a letra não bateu ou não é sincronizada).' };
  }
  async function cifraFromRoda(j) {
    const s = (song && song.id === j.id) ? song : await store.get(j.id).catch(() => null);
    if (!s) { reply(j.n, { st: 'cifra-err', msg: 'Essa música não está mais na fila.' }); return; }
    if (s.chordSrc !== 'colada' && realChords(s) > 2 && s.grid && !j.force) { reply(j.n, { st: 'cifra-err', msg: 'Essa música já tem acordes aprendidos.' }); return; }
    const r = await cifraApply(s, j.text);
    reply(j.n, { st: r.ok ? 'cifra-ok' : 'cifra-err', msg: r.msg, title: s.title || '' });
    if (r.ok) toast((j.by ? String(j.by).slice(0, 30) : 'Alguém da roda') + ' mandou a cifra de ' + (s.title || 'uma música') + '.', 5000);
  }
  function useCifra(text) {
    let parsed;
    try { parsed = C.parseCifra(String(text || '').slice(0, 60000)); } catch (e) { parsed = []; }
    const nCh = parsed.reduce((n, r) => n + r.ch.length, 0);
    if (nCh < 2) { toast('Não achei acordes nesse texto. Copie a cifra com os acordes em cima da letra.', 6000); return false; }
    stopListen();
    song.paste = parsed; song.chordSrc = 'colada'; song.learnFail = false; song.edited = true; song.grid = null; song.barAdj = null;
    let msg;
    if (song.lyr && song.lyr.synced && song.lyr.lines.length) {
      const r = C.alignCifra(parsed, song.lyr.lines, song.offset || 0, songEnd());
      if (r.matched >= 2) { song.chords = r.chords; msg = 'Cifra encaixada na letra (' + r.matched + ' linhas). Confira e corrija no Editar cifra se precisar.'; }
      else { song.chords = []; msg = 'A cifra não bateu com a letra sincronizada: vou mostrar como texto.'; }
    } else { song.chords = []; msg = 'Sem letra sincronizada: a cifra aparece como texto.'; }
    const all = song.chords.length ? song.chords : parsed.flatMap(r => r.ch.map((c, i) => ({ t: i, r: c.r, q: c.q })));
    song.key = keyFromChords(all);
    save(); renderAll(); $('#s-sub').textContent = subText(); queueChanged(); rvDirty = true;
    toast(msg, 6000);
    return true;
  }
  // cifra colada sem tempo: mostra como texto, transposta e simplificada como o resto
  function pasteHTML() {
    const name = c => cname(c);
    const line = ch => {
      let s = '', pos = 0;
      for (const c of ch.slice().sort((x, y) => x.col - y.col)) {
        const n = name(c);
        const pad = Math.max(pos ? 1 : 0, c.col - pos);
        s += ' '.repeat(pad) + '<b>' + esc(n) + '</b>'; pos += pad + n.length;
      }
      return s;
    };
    return '<pre class="cifra">' + song.paste.map(r => r.type === 'pair' ? line(r.ch) + '\n' + esc(r.text) : r.type === 'chords' ? line(r.ch.map((c, i) => ({ col: i * 5, r: c.r, q: c.q }))) : esc(r.text)).join('\n') + '</pre>';
  }

  // ---- cifra da internet buscada pelo app ----
  // o navegador não deixa um site ler outro: a página passa por um intermediário público
  const PROXIES = [
    ['allorigins', u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u), 'raw'],
    ['allorigins-json', u => 'https://api.allorigins.win/get?url=' + encodeURIComponent(u), 'json'],
    ['codetabs', u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u), 'raw'],
    ['cors.eu.org', u => 'https://cors.eu.org/' + u, 'raw']
  ];
  const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' e ').replace(/['’`´]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  function cifraNames(s) {
    let artist = s.lyr && s.lyr.artist || '', name = s.lyr && s.lyr.name || '';
    if (!name || !artist) {
      const parts = C.cleanTitle(s.title || '').split(/\s[-–—|]\s/);
      if (parts.length > 1) { artist = artist || parts[0]; name = name || parts[parts.length - 1]; } else name = name || parts[0];
    }
    artist = artist.split(/\s*(?:,|&| e | feat\.?| ft\.?| part\.?)\s*/i)[0];
    return { artist, name };
  }
  function cifraUrls(s) { const { artist, name } = cifraNames(s); return urlsFor(artist, name); }
  function urlsFor(artist, name) {
    const a = slug(artist), n = slug(name);
    if (!a || !n) return [];
    const as = [a]; const a2 = a.replace(/^(grupo|banda|os|as|o|a)-/, ''); if (a2 !== a) as.push(a2); else as.push('grupo-' + a);
    const urls = [];
    for (const x of as) urls.push('https://www.cifras.com.br/cifra/' + x + '/' + n);
    urls.push('https://www.cifraclub.com.br/' + as[0] + '/' + n + '/simplificada.html');
    return urls;
  }
  // todos os intermediários ao mesmo tempo: vale o primeiro que trouxer a página
  async function getPage(url, log) {
    const tries = PROXIES.map(([name, mk, kind]) => (async () => {
      let r;
      try { r = await fetchText(mk(url), name.startsWith('allorigins') ? 25000 : 12000); } catch (e) { log.push(name + ': ' + (e && e.name === 'AbortError' ? 'demorou demais' : 'sem resposta')); throw 0; }
      if (!r.ok) { log.push(name + ': erro ' + r.status); throw 0; }
      let html = r.text || '';
      if (kind === 'json') { try { html = JSON.parse(html).contents || ''; } catch (e) { html = ''; } }
      if (!html || html.length < 500) { log.push(name + ': página vazia'); throw 0; }
      if (/<title>\s*(just a moment|attention required|access denied)/i.test(html.slice(0, 3000)) || /cf-chl-/i.test(html.slice(0, 3000))) { log.push(name + ': o site bloqueou'); throw 0; }
      log.push(name + ': ok'); return html;
    })());
    try { return await Promise.any(tries); } catch (e) { return null; }
  }
  // tira o texto da cifra da página, sem executar nada dela
  function cifraFromHtml(html) {
    let doc; try { doc = new DOMParser().parseFromString(html, 'text/html'); } catch (e) { return ''; }
    doc.querySelectorAll('script, style, noscript, .tablatura, .tab').forEach(x => x.remove());
    const cands = [...doc.querySelectorAll('pre, [class*="cifra"], [id*="cifra"], [class*="chord"], [class*="letra"]')];
    let best = '', bestN = 0;
    for (const el of cands) {
      const cl = el.cloneNode(true);
      cl.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
      cl.querySelectorAll('p, div, li').forEach(x => x.append('\n'));
      const t = (cl.textContent || '').replace(/\u00a0/g, ' ');
      if (t.length > 20000) continue;
      const n = C.parseCifra(t).reduce((k, r) => k + r.ch.length, 0);
      if (n > bestN) { bestN = n; best = t; }
    }
    return best;
  }
  function saveWebLog(s, log) { try { localStorage.setItem('kc-weblog', JSON.stringify({ t: new Date().toLocaleString('pt-BR'), song: s.title || '', log: log.slice(0, 60) })); } catch (e) {} }
  async function webCifra(s, quiet) {
    let done = false;
    const guard = new Promise(res => setTimeout(() => { if (!done) res('tempo'); }, 150000));
    const r = await Promise.race([webCifraInner(s, quiet).then(v => { done = true; return v; }, e => { done = true; report(e); return false; }), guard]);
    if (r === 'tempo') { try { const d = JSON.parse(localStorage.getItem('kc-weblog') || 'null') || { log: [] }; } catch (e) {} saveWebLog(s, ['A busca passou de 2 minutos e meio e foi interrompida.']); return false; }
    return r;
  }
  async function findCifra(artist, name, log, step) {
    for (const url of urlsFor(artist, name)) {
      step('→ ' + url.replace('https://www.', ''));
      const html = await getPage(url, log);
      if (!html) continue;
      const text = cifraFromHtml(html);
      const nCh = C.parseCifra(text).reduce((k, r) => k + r.ch.length, 0);
      if (nCh < 4) { log.push('página sem cifra legível (' + nCh + ' acordes)'); continue; }
      log.push('cifra achada: ' + nCh + ' acordes');
      return { text, url };
    }
    return null;
  }
  async function webCifraInner(s, quiet) {
    const log = [];
    const step = m => { log.push(m); const b = document.querySelector('[data-a=auto]'); if (b && b.disabled) b.textContent = 'Buscando… ' + m.slice(0, 40); };
    const { artist, name } = cifraNames(s);
    // pot-pourri ("Música A / Música B"): busca cada uma e junta
    const parts = String(name || '').split(/\s+[\/+]\s+|\s+\|\s+/).map(x => x.trim()).filter(Boolean).slice(0, 4);
    if (!artist || !parts.length) log.push('Sem artista ou nome da música para montar o endereço.');
    if (parts.length > 1) log.push('Pot-pourri: ' + parts.length + ' músicas');
    const texts = []; let src = '';
    for (const part of (artist ? parts : [])) {
      const f = await findCifra(artist, part, log, step);
      if (f) { texts.push(f.text); src = src || f.url; } else log.push('não achei: ' + part);
    }
    if (texts.length) {
      const r = await cifraApply(s, texts.join('\n\n'));
      if (r.ok) {
        log.push('cifra aplicada' + (r.fit ? ', encaixada na letra' : ', como texto') + (parts.length > 1 ? ' (' + texts.length + ' de ' + parts.length + ' músicas)' : ''));
        s.cifraUrl = src; s.webTried = Date.now();
        if (s === song) save(); else await store.put(s);
        saveWebLog(s, log);
        renderLib(); queueChanged();
        if (!quiet) toast('Cifra da internet encontrada (' + (src.includes('cifraclub') ? 'Cifra Club' : 'Cifras.com.br') + ') ' + (r.fit ? 'e encaixada na letra.' : 'e mostrada como texto.'), 5000);
        return true;
      }
      log.push('cifra recusada: ' + r.msg);
    }
    s.webTried = Date.now();
    if (s === song) save(); else await store.put(s).catch(() => {});
    saveWebLog(s, log);
    return false;
  }
  // busca em segundo plano, uma música por vez
  const webQueue = []; let webBusy = false;
  function webAsk(id) { if (!webQueue.includes(id)) webQueue.push(id); webRun(); }
  async function webRun() {
    if (webBusy) return; webBusy = true;
    try {
      while (webQueue.length) {
        const id = webQueue.shift();
        const s = (song && song.id === id) ? song : await store.get(id).catch(() => null);
        if (!s || s.chordSrc === 'colada') continue;
        if (!s.lyr && !s.title) continue;
        const ok = await webCifra(s, true);
        if (ok) toast('Cifra encontrada: ' + (s.title || 'música'), 3000);
      }
    } finally { webBusy = false; }
  }
  async function pegarCifras() {
    const all = await store.all().catch(() => []);
    const byId = {}; all.forEach(s => { byId[s.id] = s; });
    const q = getQ().filter(id => byId[id]);
    const pend = q.filter(id => chordState(byId[id]) !== 'web').concat(all.filter(s => !q.includes(s.id) && chordState(s) !== 'web').map(s => s.id));
    if (!pend.length) { toast('Todas as músicas já têm cifra.'); return; }
    // primeiro o app tenta sozinho
    const bar = $('#prepbar'); bar.hidden = false;
    let found = 0;
    for (let k = 0; k < pend.length; k++) {
      bar.innerHTML = `<p>Buscando cifras na internet: ${k + 1} de ${pend.length}${found ? ' · ' + found + ' encontrada(s)' : ''}…</p>`;
      const s0 = (song && song.id === pend[k]) ? song : byId[pend[k]];
      try { if (await webCifra(s0, true)) { found++; byId[pend[k]] = s0; } } catch (e) {}
    }
    bar.hidden = true;
    const left = pend.filter(id => byId[id].chordSrc !== 'colada');
    toast(`Achei ${found} de ${pend.length} cifra(s) sozinho.` + (left.length ? ' As outras: busca manual.' : ''), 5000);
    pend.length = 0; pend.push(...left);
    if (!pend.length) { renderLib(); return; }
    let i = 0, done = 0;
    const step = () => {
      if (i >= pend.length) { toast(`Pronto: ${done} cifra(s) colada(s).`, 5000); renderLib(); return; }
      const s = byId[pend[i]];
      const url = 'https://www.google.com/search?q=' + encodeURIComponent(cifraQuery(s));
      modal(`<h3>Pegar cifras · ${i + 1} de ${pend.length}</h3><p><b>${esc(s.title || 'Música')}</b>${q.includes(s.id) ? ' <small>(na fila)</small>' : ''}</p>
        <a class="ghost btnlink" href="${esc(url)}" target="_blank" rel="noopener">1. Buscar a cifra</a>
        <p class="hint">2. No site, escolha a versão simplificada se tiver, segure no texto, Selecionar tudo, Copiar. 3. Volte aqui.</p>
        <button class="primary" data-a="clip">Colar e ir para a próxima</button>
        <textarea id="cf-text" rows="4" placeholder="ou cole aqui à mão"></textarea>
        <div class="acts"><button class="ghost" data-a="stop">Parar</button><button class="ghost" data-a="skip">Pular</button><button class="ghost" data-a="use">Usar o texto colado</button></div>`,
        (b, close) => {
          const apply = async text => {
            const r = await cifraApply(s, text);
            if (!r.ok) { toast(r.msg, 5000); return; }
            done++; toast('Cifra de ' + (s.title || 'música') + ': ' + (r.fit ? 'encaixada na letra.' : 'guardada como texto.'), 3000);
            close(); i++; step();
          };
          b.querySelector('[data-a=clip]').onclick = async () => { let t = ''; try { t = await navigator.clipboard.readText(); } catch (e) { toast('Não consegui ler o que foi copiado. Segure no campo e cole.', 5000); b.querySelector('#cf-text').focus(); return; } apply(t); };
          b.querySelector('[data-a=use]').onclick = () => apply(b.querySelector('#cf-text').value);
          b.querySelector('[data-a=skip]').onclick = () => { close(); i++; step(); };
          b.querySelector('[data-a=stop]').onclick = () => { close(); renderLib(); toast(`${done} cifra(s) colada(s).`); };
        });
    };
    step();
  }

  /* ---------- modos ---------- */
  function setMode(m) {
    mode = m;
    document.body.classList.toggle('editing', m === 'edit');
    $('#b-edit').setAttribute('aria-pressed', m === 'edit' ? 'true' : 'false');
    $('#banner').hidden = true;
    if (m === 'edit') { banner(`<p>Toque num acorde para corrigir ou apagar. Toque numa palavra para pôr um acorde nela.</p><div class="row"><button class="primary" data-b="done">Pronto</button></div>`); }
    if (m === 'sync') syncBanner();
    if (m === 'mark') { markIdx = 0; updateMarkBanner(true); }
    renderSheet();
  }
  function banner(html) {
    const b = $('#banner'); b.innerHTML = html; b.hidden = false;
    b.querySelectorAll('[data-b]').forEach(x => x.onclick = () => bannerAct(x.dataset.b));
  }
  function bannerAct(a) {
    if (a === 'done') return setMode('normal');
    if (a === 'm') { song.offset = Math.round(((song.offset || 0) - 0.3) * 10) / 10; save(); renderSheet(); syncBanner(); }
    if (a === 'p') { song.offset = Math.round(((song.offset || 0) + 0.3) * 10) / 10; save(); renderSheet(); syncBanner(); }
    if (a === 'next') markNext();
    if (a === 'undo') { if (markIdx > 0) { markIdx--; updateMarkBanner(true); } }
    if (a === 'start') { if (player) player.play(); }
  }
  function syncBanner() {
    if (!song.lyr || !song.lyr.synced) { toast('A letra não tem tempo. Use Marcar linhas.'); mode = 'normal'; return; }
    banner(`<p>Com a música tocando, toque na linha que está sendo cantada agora. Ou ajuste fino: letra ${(song.offset || 0) >= 0 ? 'atrasada' : 'adiantada'} ${Math.abs(song.offset || 0).toFixed(1)} s.</p>
      <div class="row"><button class="ghost" data-b="m">Letra mais cedo</button><button class="ghost" data-b="p">Letra mais tarde</button><button class="primary" data-b="done">Pronto</button></div>`);
  }
  function updateMarkBanner(force) {
    const L = song.lyr; if (!L) return;
    const idx = nextTextLine(markIdx);
    const key = idx + ':' + (player && player.playing());
    if (!force && updateMarkBanner.k === key) return; updateMarkBanner.k = key;
    if (idx >= L.lines.length) {
      banner(`<p>Pronto! Todas as linhas marcadas.</p><div class="row"><button class="primary" data-b="done">Fechar</button></div>`); return;
    }
    banner(`<p>Toque o botão grande no instante em que começa cada linha. Próxima: <b>${esc(L.lines[idx].text)}</b></p>
      <div class="row"><button class="primary big" data-b="next">Começou</button></div>
      <div class="row"><button class="ghost" data-b="undo">Voltar uma</button>${player && !player.playing() ? '<button class="ghost" data-b="start">Tocar música</button>' : ''}<button class="ghost" data-b="done">Sair</button></div>`);
  }
  function nextTextLine(i) { const L = song.lyr.lines; while (i < L.length && !L[i].text) i++; return i; }
  function markNext() {
    const L = song.lyr; const idx = nextTextLine(markIdx);
    if (idx >= L.lines.length) return;
    if (!L.synced) { L.lines.forEach(l => { l.t = null; }); L.synced = true; song.offset = 0; }
    L.lines[idx].t = Math.max(0, now() - (song.offset || 0) - 0.15);
    for (let i = markIdx; i < idx; i++) L.lines[i].t = L.lines[idx].t; // linhas vazias
    markIdx = idx + 1;
    // linhas ainda não marcadas ficam depois da última marcada
    let lastT = L.lines[idx].t;
    for (let i = markIdx; i < L.lines.length; i++) { lastT += 3; if (L.lines[i].t == null || L.lines[i].t < L.lines[idx].t) L.lines[i].t = lastT; }
    L.lines.forEach(l => { if (l.t == null) l.t = 0; });
    song.edited = true; save(); renderSheet(); updateMarkBanner(true);
  }
  async function pickLyrics() {
    const q0 = song.query || song.title || '';
    const render = (b, list) => {
      const r = b.querySelector('.res');
      r.innerHTML = list.length ? list.slice(0, 12).map((x, i) => `<button data-i="${i}"><b>${esc(x.trackName)}</b><br><small>${esc(x.artistName)} · ${fmt(x.duration)} · ${x.syncedLyrics ? 'sincronizada' : 'sem tempo'}${song.lyr && song.lyr.id === x.id ? ' · atual' : ''}</small></button>`).join('') : '<p>Nada encontrado. Tente outro nome.</p>';
      r.querySelectorAll('[data-i]').forEach(x => x.onclick = () => { applyLyrics(list[+x.dataset.i]); song.autoPicked = false; save(); renderSheet(); $('#s-sub').textContent = subText(); b.closeIt(); });
    };
    modal(`<h3>Escolher a letra</h3><form class="row" id="lq"><input id="lqi" value="${esc(q0)}" placeholder="artista e nome da música"><button class="primary">Buscar</button></form>
      <div class="res"><p>${results.length ? '' : 'Buscando…'}</p></div><div class="acts"><button class="ghost" data-a="none">Usar sem letra</button><button class="ghost" data-a="x">Fechar</button></div>`,
      (b, close) => {
        b.closeIt = close;
        let list = rank(results, song.dur);
        const go = async q => { b.querySelector('.res').innerHTML = '<p>Buscando…</p>'; try { results = await searchLyrics(q); song.query = q; list = rank(results, song.dur); render(b, list); } catch (e) { b.querySelector('.res').innerHTML = '<p>Sem conexão com o banco de letras.</p>'; } };
        b.querySelector('#lq').onsubmit = e => { e.preventDefault(); go(b.querySelector('#lqi').value.trim()); };
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=none]').onclick = () => { song.lyr = null; save(); renderSheet(); $('#s-sub').textContent = subText(); close(); };
        if (list.length) render(b, list); else if (q0) go(q0); else b.querySelector('.res').innerHTML = '<p>Digite o nome da música.</p>';
      });
  }

  /* ---------- modo roda ---------- */
  async function enterRoda(fromStart) {
    setTimeout(rodaQueue, 50);
    stopListen();
    roda.on = true; roda.playing = false; roda.base = fromStart ? 0 : (player ? player.getTime() : 0); roda.start = performance.now();
    if (player && player.playing()) player.pause();
    document.body.classList.add('roda'); document.body.classList.toggle('gridv', rodaGrid); $('#rodaview').hidden = !rodaGrid; $('#rodabar').hidden = false; updRoda(); rvDirty = true;
    try { roda.lock = await navigator.wakeLock.request('screen'); } catch (e) {}
    lastLine = -2;
  }
  function exitRoda() {
    if (!roda.on) return;
    rodaSave();
    roda.on = false; document.body.classList.remove('roda', 'gridv'); $('#rodabar').hidden = true; $('#rodaview').hidden = true; $('#r-nextsong').hidden = true;
    if (roda.lock) { roda.lock.release().catch(() => {}); roda.lock = null; }
    $('#rq').hidden = true;
  }
  function updRoda() { $('#r-play').textContent = roda.playing ? 'Pausar' : 'Tocar'; $('#r-speed').textContent = Math.round(roda.speed * 100) + '%'; }
  function rodaToggle() { roda.base = now(); roda.start = performance.now(); roda.playing = !roda.playing; updRoda(); }
  function rodaSpeed(d) { roda.base = now(); roda.start = performance.now(); roda.speed = Math.max(0.5, Math.min(1.5, Math.round((roda.speed + d) * 100) / 100)); updRoda(); }
  document.addEventListener('visibilitychange', async () => { if (roda.on && document.visibilityState === 'visible' && !roda.lock) { try { roda.lock = await navigator.wakeLock.request('screen'); } catch (e) {} } });

  /* ---------- modo roda: grade de compassos ---------- */
  let rodaGrid = true, rvDirty = true, rv = null, rvBar = -2, rvRow = -2, rvBeat = -1, rvProx = '#', rvLabel = '#';
  function songEnd(s) {
    s = s || song;
    const lastL = s.lyr && s.lyr.synced && s.lyr.lines.length ? s.lyr.lines[s.lyr.lines.length - 1].t + (s.offset || 0) + 8 : 0;
    const lastC = s.chords.length ? s.chords[s.chords.length - 1].t + 4 : 0;
    return s.dur || Math.max(lastL, lastC) || 0;
  }
  // andamento: o marcado no dedo; senão a pulsação medida antes pela escuta
  function songGrid(s) {
    const ch = s.chords.filter(c => c.r >= 0);
    if (s.tapBpm && ch.length) {
      const P = 60 / s.tapBpm, end = songEnd(s) + 8, beats = [];
      let t = ch[0].t; while (t - P > 0) t -= P;
      for (; t < end; t += P) beats.push(Math.round(t * 1000) / 1000);
      return beats.length >= 8 ? { beats, bpm: s.tapBpm, ph: 0 } : null;
    }
    return s.audioOld ? cleanGrid(s.audioOld.grid) : null;
  }
  function buildRV() {
    rvDirty = false; rvBar = rvRow = -2; rvProx = rvLabel = '#';
    const chords = song.chords.filter(c => c.r >= 0);
    const adj = song.barAdj || {};
    const grid = songGrid(song);
    let B = grid && chords.length ? C.buildBars(song.chords, grid, songEnd(), { bpb: adj.bpb || 4, shift: adj.shift || 0, lag: 0, half: song.chordSrc === 'colada' }) : null;
    let bars, beatsOk = !!B;
    if (B) {
      bars = B.bars;
      while (bars.length && (!bars[0].ch.length || bars[0].ch.every(c => c.r < 0))) bars.shift();
    } else {
      bars = chords.map((c, i) => ({ t0: c.t, t1: i + 1 < chords.length ? chords[i + 1].t : c.t + 4, ch: [c] }));
    }
    rv = { bars, beatsOk, beatDur: B ? B.beatDur : 0, bpb: B ? B.bpb : 4 };
    $('#rv-dots').innerHTML = '<i></i>'.repeat(rv.bpb); rvBeat = -1;
    const img = $('#rv-img'), ph = $('#rv-ph');
    ph.textContent = song.title || '';
    if (song.cover) { img.hidden = false; ph.hidden = true; img.onerror = () => { img.hidden = true; ph.hidden = false; }; if (img.getAttribute('src') !== song.cover) img.src = song.cover; }
    else { img.hidden = true; ph.hidden = false; img.removeAttribute('src'); }
    $('#rv-key').textContent = (song.key ? 'Tom: ' + C.keyName(song.key, song.tr, flats()) : '') + (song.chordSrc === 'colada' ? ' · cifra da internet' : '');
    $('#rv-dots').hidden = !beatsOk;
    const hint = $('#rv-hint');
    hint.hidden = !!chords.length && beatsOk;
    hint.textContent = chords.length ? 'Sem andamento: cada quadro é um acorde. Mais > Marcar o andamento para ver em compassos.' : song.chordSrc === 'colada' ? 'A cifra desta música está como texto (a letra não é sincronizada): Mais > Ver a letra com cifra.' : 'Esta música ainda não tem cifra: Mais > Cifra da internet, ou peça para alguém da roda mandar.';
  }
  function barText(b, i) {
    if (!b) return { h: '', two: false, empty: true };
    const names = b.ch.filter(c => c.r >= 0).map(c => cname(c));
    if (!names.length) return { h: '·', two: false, empty: true };
    const prev = rv.bars[i - 1];
    if (rv.beatsOk && prev && prev.ch.length === b.ch.length && prev.ch.every((c, k) => c.r === b.ch[k].r && c.q === b.ch[k].q)) return { h: '%', two: false };
    return { h: names.map(esc).join(' '), two: names.length > 1 };
  }
  function rowHTML(r, cur) {
    let h = '';
    for (let j = 0; j < 4; j++) {
      const i = r * 4 + j, b = rv.bars[i];
      if (!b) { h += '<div class="bar empty" style="visibility:hidden"></div>'; continue; }
      const x = barText(b, i);
      h += `<div class="bar${x.two ? ' two' : ''}${x.empty ? ' empty' : ''}${i === cur ? ' on' : ''}" data-i="${i}">${x.h}${i === cur ? '<span class="pg"></span>' : ''}</div>`;
    }
    return h;
  }
  function rodaTick(t) {
    if (rvDirty || !rv) buildRV();
    const end = songEnd();
    const nb = $('#r-nextsong'), q = getQ(), qi = q.indexOf(song.id);
    const showNext = qi >= 0 && qi + 1 < q.length && end && t > end - 4;
    if (showNext !== !nb.hidden) { nb.hidden = !showNext; if (showNext) rodaQueue(); }
    if (roda.playing && end && t > end + 2) { roda.base = end + 2; roda.playing = false; roda.start = performance.now(); updRoda(); }
    if (!rodaGrid) return;
    const bars = rv.bars;
    let i = -1; for (let k = 0; k < bars.length && bars[k].t0 <= t + 0.03; k++) i = k;
    const row = Math.max(0, Math.floor(Math.max(0, i) / 4));
    if (i !== rvBar || row !== rvRow) {
      rvBar = i; rvRow = row;
      $('#rv-row').innerHTML = rowHTML(row, i);
      $('#rv-next').innerHTML = rowHTML(row + 1, -1);
      // próximo acorde diferente
      const cur = i >= 0 ? bars[i].ch[bars[i].ch.length - 1] : null;
      let nx = null;
      if (i >= 0 && bars[i].ch.length > 1 && t < bars[i].t0 + (bars[i].t1 - bars[i].t0) / 2) nx = bars[i].ch[1];
      for (let k = Math.max(0, i + 1); !nx && k < bars.length; k++) for (const c of bars[k].ch) if (c.r >= 0 && (!cur || c.r !== cur.r || c.q !== cur.q)) { nx = c; break; }
      const pn = nx ? cname(nx) : '—';
      if (pn !== rvProx) { rvProx = pn; $('#rv-prox').textContent = pn; $('#rv-dg').innerHTML = nx ? diagram(nx) : ''; }
    }
    const b = bars[i];
    const pg = document.querySelector('#rv-row .pg');
    if (b && pg) pg.style.width = 'calc(' + Math.min(100, Math.max(0, (t - b.t0) / (b.t1 - b.t0) * 100)) + '% - 16px)';
    if (rv.beatsOk && b) {
      const beat = Math.min(rv.bpb - 1, Math.max(0, Math.floor((t - b.t0) / rv.beatDur)));
      if (beat !== rvBeat) { rvBeat = beat; document.querySelectorAll('#rv-dots i').forEach((d, k) => d.classList.toggle('on', k === beat)); }
    }
    // rótulo: linha da letra
    let lab = '';
    if (song.lyr && song.lyr.synced && model && model.times.length) {
      if (t < model.times[0] - 0.3) lab = 'Intro';
      else {
        let li = 0; for (let k = 0; k < model.times.length && model.times[k] <= t + 0.3; k++) li = k;
        const txt = song.lyr.lines[li].text;
        const nextT = li + 1 < model.times.length ? model.times[li + 1] : end;
        lab = !txt || (t > model.times[li] + Math.max(1.6, txt.length * 0.09) + 2 && nextT - t > 2) ? 'Instrumental' : txt;
      }
    }
    if (lab !== rvLabel) { rvLabel = lab; $('#rv-label').textContent = lab; }
  }
  $('#rodaview').addEventListener('click', e => {
    const b = e.target.closest('.bar[data-i]');
    if (b && rv && rv.bars[+b.dataset.i]) seekTo(rv.bars[+b.dataset.i].t0);
  });
  async function nextInQueue() {
    const q = getQ(), qi = q.indexOf(song && song.id);
    const id = q[qi + 1]; if (!id) return;
    const s = await store.get(id); if (!s) return;
    const wasPlaying = roda.playing;
    await openSong(s, false, true);
    if (!roda.on) await enterRoda(true);
    roda.base = 0; roda.start = performance.now(); roda.playing = wasPlaying; updRoda(); rvDirty = true; lastLine = -2; rodaQueue();
  }
  function rodaMore() {
    const q = getQ(), qi = q.indexOf(song.id);
    modal(`<h3>Modo roda</h3>
      <div class="res">
        <button data-a="view">${rodaGrid ? 'Ver a letra com cifra' : 'Ver a grade de compassos'}</button>
        ${realChords(song) ? '<button data-a="tap">Marcar o andamento (bater o pulso)</button>' : ''}
        ${rv && rv.beatsOk ? '<button data-a="bars">Ajustar compasso</button>' : ''}
        <button data-a="cifra">Cifra da internet</button>
        <button data-a="mirror">Espelhar letra para o cantor</button>
        ${q.length ? `<button data-a="queue">Fila (${q.length} músicas)</button><button data-a="shuf">Embaralhar a fila</button>` : ''}
        ${qi >= 0 && qi + 1 < q.length ? '<button data-a="next">Pular para a próxima da fila</button>' : ''}
        ${qi > 0 ? '<button data-a="first">Voltar para o começo da fila</button>' : ''}
      </div><div class="acts"><button class="ghost" data-a="x">Fechar</button></div>`,
      (b, close) => {
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=view]').onclick = () => { close(); rodaGrid = !rodaGrid; document.body.classList.toggle('gridv', rodaGrid); $('#rodaview').hidden = !rodaGrid; rvDirty = true; lastLine = -2; lastCur = lastNxt = '#'; };
        b.querySelector('[data-a=mirror]').onclick = () => { close(); mirrorStart(); };
        const ba = b.querySelector('[data-a=bars]'); if (ba) ba.onclick = () => { close(); barAdjust(); };
        const tp = b.querySelector('[data-a=tap]'); if (tp) tp.onclick = () => { close(); tapTempo(); };
        b.querySelector('[data-a=cifra]').onclick = () => { close(); cifraModal(); };
        const qb = b.querySelector('[data-a=queue]'); if (qb) qb.onclick = () => { close(); queuePicker(); };
        const sb = b.querySelector('[data-a=shuf]'); if (sb) sb.onclick = () => { close(); shuffleQueue(); };
        const nb = b.querySelector('[data-a=next]'); if (nb) nb.onclick = () => { close(); nextInQueue(); };
        const fb = b.querySelector('[data-a=first]'); if (fb) fb.onclick = async () => { close(); const s = await store.get(getQ()[0]); if (!s) return; await openSong(s, false, true); if (!roda.on) await enterRoda(true); roda.base = 0; roda.start = performance.now(); updRoda(); rodaQueue(); };
      });
  }
  function tapTempo() {
    const taps = [];
    modal(`<h3>Marcar o andamento</h3><p>Toque no botão grande no ritmo do pulso da música (como quem bate o pé), umas 8 vezes ou mais.</p>
      <button class="primary taptap" data-a="t">Toque no pulso</button>
      <p class="tapbpm" id="tp-bpm">${song.tapBpm ? 'Atual: ' + song.tapBpm + ' bpm' : '—'}</p>
      <div class="acts"><button class="ghost" data-a="clr">Tirar o andamento</button><button class="ghost" data-a="x">Cancelar</button><button class="primary" data-a="ok">Salvar</button></div>`,
      (b, close) => {
        let bpm = 0;
        b.querySelector('[data-a=t]').addEventListener('pointerdown', e => {
          e.preventDefault();
          const n = performance.now();
          if (taps.length && n - taps[taps.length - 1] > 2500) taps.length = 0;
          taps.push(n); if (taps.length > 16) taps.shift();
          if (taps.length >= 4) {
            const d = []; for (let i = 1; i < taps.length; i++) d.push(taps[i] - taps[i - 1]);
            d.sort((x, y) => x - y);
            bpm = Math.round(60000 / d[Math.floor(d.length / 2)]);
            b.querySelector('#tp-bpm').textContent = bpm + ' bpm (' + taps.length + ' toques)';
          } else b.querySelector('#tp-bpm').textContent = 'continue… (' + taps.length + ')';
        });
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=clr]').onclick = () => { song.tapBpm = 0; save(); rvDirty = true; close(); };
        b.querySelector('[data-a=ok]').onclick = () => {
          if (bpm < 40 || bpm > 240) { toast('Toque pelo menos 4 vezes no ritmo.'); return; }
          song.tapBpm = bpm; song.barAdj = null; save(); rvDirty = true; close();
          toast('Andamento ' + bpm + ' bpm. Se os compassos ficarem tortos: Mais > Ajustar compasso.', 5000);
        };
      });
  }
  function barAdjust() {
    const adj = song.barAdj || (song.barAdj = { shift: 0, bpb: 4 });
    const apply = () => { rvDirty = true; save(); };
    modal(`<h3>Ajustar compasso</h3><p>Se os quadros mostram dois acordes onde devia ter um, o compasso está começando no lugar errado: mude o início até cada acorde cair inteiro no seu quadro. Vale só para esta música.</p>
      <div class="res">
        <button data-a="back">Começar o compasso 1 tempo antes</button>
        <button data-a="fwd">Começar o compasso 1 tempo depois</button>
        <button data-a="bpb">${(adj.bpb || 4) === 4 ? 'Usar compasso de 2 tempos' : 'Usar compasso de 4 tempos'}</button>
        <button data-a="reset">Voltar ao automático</button>
      </div><div class="acts"><button class="primary" data-a="x">Pronto</button></div>`,
      (b, close) => {
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=back]').onclick = () => { adj.shift = (adj.shift || 0) - 1; apply(); };
        b.querySelector('[data-a=fwd]').onclick = () => { adj.shift = (adj.shift || 0) + 1; apply(); };
        b.querySelector('[data-a=bpb]').onclick = e => { adj.bpb = (adj.bpb || 4) === 4 ? 2 : 4; adj.shift = 0; e.target.textContent = adj.bpb === 4 ? 'Usar compasso de 2 tempos' : 'Usar compasso de 4 tempos'; apply(); };
        b.querySelector('[data-a=reset]').onclick = () => { song.barAdj = { shift: 0, bpb: 4 }; close(); apply(); };
      });
  }
  async function queuePicker(refresh) {
    const q = getQ();
    const songs = await Promise.all(q.map(id => store.get(id)));
    if (refresh && !document.getElementById('qpick')) return;
    modal(`<h3>Fila</h3><div class="res" id="qpick">${songs.map((s, i) => s ? `<button data-i="${i}">${i + 1}. ${esc(s.title || 'Sem título')}${s.id === song.id ? ' · tocando' : ''}<br><small>${realChords(s) ? 'com acordes' : 'sem acordes'}</small></button>` : '').join('')}</div><div class="acts"><button class="ghost" data-a="x">Fechar</button></div>`,
      (b, close) => {
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelectorAll('[data-i]').forEach(x => x.onclick = async () => { close(); const s = songs[+x.dataset.i]; await openSong(s, false, true); if (!roda.on) await enterRoda(true); roda.base = 0; roda.start = performance.now(); updRoda(); rodaQueue(); });
      });
  }

  /* ---------- fila ---------- */
  // pedidos entram como a 2ª música depois da que está tocando (uma no meio, para dar tempo de preparar)
  let curQ = null, lastIns = null;
  try { curQ = localStorage.getItem('kc-cur'); } catch (e) {}
  function setCurQ(id) { curQ = id; try { localStorage.setItem('kc-cur', id); } catch (e) {} }
  function queueInsert(id) {
    const q = getQ();
    let ci = curQ ? q.indexOf(curQ) : -1;
    const old = q.indexOf(id);
    if (old >= 0 && old >= ci) return { pos: old, dup: true, ci };
    if (old >= 0) { q.splice(old, 1); ci = curQ ? q.indexOf(curQ) : -1; } // já tocou: volta para a fila
    let pos = q.length;
    if (ci >= 0) {
      pos = ci + 2;
      const li = lastIns ? q.indexOf(lastIns) : -1;
      if (li >= pos) pos = li + 1;
      pos = Math.min(pos, q.length);
    }
    q.splice(pos, 0, id); lastIns = ci >= 0 ? id : null; setQ(q);
    return { pos, ci };
  }
  // música pedida que já está mais para trás na fila: sobe para onde um pedido entraria
  function queueBump(id) {
    const q = getQ(), ci = curQ ? q.indexOf(curQ) : -1, idx = q.indexOf(id);
    if (idx < 0 || ci < 0 || id === curQ) return { moved: false };
    let target = ci + 2;
    const li = lastIns && lastIns !== id ? q.indexOf(lastIns) : -1;
    if (li >= target) target = li + 1;
    if (idx <= target) return { moved: false };
    q.splice(idx, 1); q.splice(target, 0, id); lastIns = id; setQ(q);
    return { moved: true };
  }
  function insertMsg(r) { return r.dup ? 'Já está na fila.' : r.ci >= 0 ? 'Na fila: entra como a ' + (r.pos - r.ci) + 'ª depois da atual.' : 'Na fila (' + (r.pos + 1) + 'ª).'; }
  function shuffleQueue() {
    const q = getQ(); const ci = curQ ? q.indexOf(curQ) : -1;
    const head = q.slice(0, ci + 1), rest = q.slice(ci + 1);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    setQ(head.concat(rest)); lastIns = null; renderLib();
    toast(ci >= 0 ? 'Fila embaralhada (a que está tocando ficou no lugar).' : 'Fila embaralhada.');
  }
  function getQ() {
    try {
      const v = JSON.parse(localStorage.getItem('kc-fila') || '[]');
      if (!Array.isArray(v)) return [];
      return [...new Set(v.filter(x => typeof x === 'string' && /^(yt|sp):[\w-]+$/.test(x)))];
    } catch (e) { return []; }
  }
  function setQ(q) { try { localStorage.setItem('kc-fila', JSON.stringify(q)); } catch (e) {} queueChanged(); }
  function queueChanged() { if (mirror) mirror.qKey = ''; clearTimeout(queueChanged.t); queueChanged.t = setTimeout(rodaQueue, 150); }
  // faixa da fila no modo roda + lista aberta + botão "Próxima", sempre atualizados
  async function rodaQueue() {
    const el = $('#rq');
    if (!roda.on || !song) { el.hidden = true; return; }
    const q = getQ(), qi = q.indexOf(song.id);
    const next = qi >= 0 ? q.slice(qi + 1) : q.filter(id => id !== song.id);
    const songs = (await Promise.all(next.slice(0, 3).map(id => store.get(id).catch(() => null)))).filter(Boolean);
    if (!roda.on) return;
    el.hidden = false;
    el.innerHTML = next.length
      ? '<span class="lbl">Fila</span>' + songs.map((s, i) => `<span class="it${i ? '' : ' n1'}">${i ? '' : '<b>Próxima:</b> '}${esc(s.title || 'Buscando…')}${s.chordSrc === 'colada' ? ' <i>cifra da internet</i>' : realChords(s) ? '' : s.learnFail ? ' <i>falhou</i>' : ' <i>sem acordes</i>'}</span>`).join('') + (next.length > 3 ? `<span class="it">+${next.length - 3}</span>` : '')
      : '<span class="lbl">Fila</span><span class="it">Nenhuma música depois desta.</span>';
    const nb = $('#r-nextsong');
    if (songs[0]) nb.textContent = 'Próxima: ' + (songs[0].title || 'música');
    nb.dataset.has = songs[0] && qi >= 0 ? '1' : '';
    if (document.getElementById('qpick')) queuePicker(true);
  }
  // ---- repetidas e outras versões ----
  function normName(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\b(ao vivo|live|ac[uú]stico|acustico|remaster(izado)?|vers[aã]o|official|oficial|clipe|video|audio|lyrics?|letra|hd|dvd|cover)\b/g, ' ')
      .replace(/\s+(feat|ft|part|participacao|com)\.?\s.*$/, ' ')
      .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  // nome da música: o do banco de letras; sem ele, o título do vídeo sem o artista
  function songName(s) {
    if (s.lyr && s.lyr.name) return normName(s.lyr.name);
    let t = C.cleanTitle(s.title || '');
    const parts = t.split(/\s[-–—|]\s/);
    if (parts.length > 1) t = parts[parts.length - 1];
    return normName(t);
  }
  function sameSong(a, b) {
    if (!a || !b || a.id === b.id) return false;
    if (a.lyr && b.lyr && a.lyr.id && a.lyr.id === b.lyr.id) return true;
    const na = songName(a), nb = songName(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    // títulos de vídeo sem letra: compara as palavras
    if (!(a.lyr && b.lyr)) {
      const wa = new Set(normName(a.title).split(' ').filter(w => w.length > 2)), wb = new Set(normName(b.title).split(' ').filter(w => w.length > 2));
      const nA = new Set(na.split(' ').filter(w => w.length > 2)), nB = new Set(nb.split(' ').filter(w => w.length > 2));
      const inside = (x, y) => x.size >= 2 && [...x].every(w => y.has(w));
      if (inside(nA, wb) || inside(nB, wa)) return true;
    }
    return false;
  }
  function upcoming(q) { const ci = curQ ? q.indexOf(curQ) : -1; return ci >= 0 ? q.slice(ci) : q; }
  function posText(id) {
    const q = getQ(), ci = curQ ? q.indexOf(curQ) : -1, i = q.indexOf(id);
    if (i < 0) return '';
    if (id === curQ) return 'tocando agora';
    return ci >= 0 ? (i - ci) + 'ª depois da atual' : (i + 1) + 'ª da fila';
  }
  async function findVersion(s) {
    for (const id of upcoming(getQ())) {
      if (id === s.id) continue;
      const o = await store.get(id).catch(() => null);
      if (sameSong(s, o)) return o;
    }
    return null;
  }
  function reply(n, o) {
    if (!n || !mirror || !mirror.ok) return;
    mirror.cli.publish('kcavaco/v1/' + mirror.code + '/reply', JSON.stringify(Object.assign({ n, at: Date.now() }, o)), { qos: 1 });
  }
  async function addToQueue(raw, by, n, force) {
    const p = parseLink(raw);
    if (p.pl) { if (!by) importPlaylist(p.pl, true); else reply(n, { st: 'err', msg: 'Playlist não dá para pedir; peça uma música de cada vez.' }); return; }
    if (p.err) { if (!by) toast(p.err, 5000); else reply(n, { st: 'err', msg: p.err }); return; }
    let s = await store.get(p.id).catch(() => null);
    if (!s) s = { id: p.id, src: p.src, vid: p.vid, title: '', query: '', lyr: null, offset: 0, chords: [], key: null, tr: 0, simple: false, frames: {}, onset: {}, grid: null, edited: false, dur: 0, cover: '', updated: Date.now() };
    return enqueue(s, by, n, force);
  }
  async function enqueue(s, by, n, force) {
    try { return await enqueueInner(s, by, n, force); }
    catch (e) { report(e); if (by) reply(n, { st: 'err', msg: 'Deu um erro no celular do cavaco. Tente de novo.' }); else toast('Não consegui pôr na fila. Tente de novo.'); }
  }
  async function enqueueInner(s, by, n, force) {
    // a mesma música (mesmo vídeo) ainda por tocar
    if (upcoming(getQ()).includes(s.id)) {
      const r = queueBump(s.id);
      if (r.moved) renderLib();
      const pos = posText(s.id);
      if (by) {
        reply(n, { st: r.moved ? 'moved' : 'dup', title: s.title || '', pos });
        if (r.moved) toast(by + ' pediu ' + (s.title || 'uma música') + ' de novo: subiu para ' + pos + '.', 4500);
      } else toast(r.moved ? (s.title || 'A música') + ' já estava na fila e subiu para ' + pos + '.' : 'Essa música já está na fila (' + pos + ').', 4500);
      return;
    }
    // descobre o nome antes de comparar versões
    if (!s.title || !s.lyr) {
      if (!by) toast('Buscando a música…', 3000);
      await prepareMeta(s, null);
      const cur = await store.get(s.id).catch(() => null);
      if (cur) { cur.title = cur.title || s.title; cur.cover = cur.cover || s.cover; cur.query = s.query || cur.query; if (!cur.lyr) { cur.lyr = s.lyr; cur.offset = s.offset; cur.autoPicked = s.autoPicked; } s = cur; }
    }
    if (!force) {
      const other = await findVersion(s);
      if (other) {
        if (by) {
          const r = queueBump(other.id); if (r.moved) renderLib();
          const pos = posText(other.id);
          reply(n, { st: 'ver', title: s.title || '', other: other.title || '', pos, moved: r.moved });
          if (r.moved) toast(by + ' pediu ' + (other.title || 'uma música da fila') + ' (outra versão): subiu para ' + pos + '.', 4500);
          return;
        }
        const pos0 = posText(other.id);
        const choice = await new Promise(res => modal(`<h3>Essa música já está na fila</h3><p>Parece outra versão de <b>${esc(other.title || 'uma música da fila')}</b> (${esc(pos0)}).</p>
          <div class="res"><button data-a="bump">Subir a que já está na fila</button><button data-a="add">Pôr esta versão também</button></div><div class="acts"><button class="ghost" data-a="x">Cancelar</button></div>`,
          (b, close) => b.querySelectorAll('[data-a]').forEach(x => x.onclick = () => { close(); res(x.dataset.a); })));
        if (choice === 'bump') { const r = queueBump(other.id); renderLib(); toast(r.moved ? (other.title || 'A música') + ' subiu para ' + posText(other.id) + '.' : 'Ela já está perto: ' + posText(other.id) + '.', 4500); return; }
        if (choice !== 'add') return;
      }
    }
    if (by) s.by = String(by).slice(0, 30);
    await store.put(s);
    const ins = queueInsert(s.id);
    renderLib(); queueChanged();
    if (s.chordSrc !== 'colada') webAsk(s.id);
    const where = posText(s.id);
    toast((by ? by + ' pôs na fila: ' : 'Na fila: ') + (s.title || 'música') + ' (' + where + ').', 4500);
    reply(n, { st: 'ok', title: s.title || '', pos: where });
  }
  // preparar: toca as músicas sem acordes uma atrás da outra e ouve
  let prep = null;
  // situação dos acordes de uma música
  function chordState(s) {
    if (s.chordSrc === 'colada' && (realChords(s) || (s.paste && s.paste.length))) return 'web';
    return 'none'; // a escuta foi desligada: só vale a cifra da internet
    if (!realChords(s)) return s.learnFail ? 'fail' : 'none';
    if ((s.learnRate || 1) > 1.01) return 'fast';
    const cov = s.cov != null ? s.cov : (Object.keys(s.frames || {}).length ? coverage(s) : 100);
    if (s.dur && cov < 80) return 'part';
    if (!s.grid) return 'part';
    return 'ok';
  }
  function chordLabel(s) {
    const st = chordState(s);
    if (st === 'none') return '<span class="fail">sem cifra</span>';
    return st === 'ok' ? '<span class="st">acordes ok</span>' : st === 'web' ? '<span class="st web">cifra da internet</span>' : st === 'fail' ? '<span class="fail">aprendizado falhou: use a cifra da internet</span>' : st === 'fast' ? 'acordes em ' + String(s.learnRate).replace('.', ',') + '× (refazer)' : st === 'part' ? 'acordes incompletos' : 'sem acordes';
  }
  async function prepAsk() {
    const all = await store.all().catch(() => []);
    const byId = {}; all.forEach(s => { byId[s.id] = s; });
    const q = getQ().filter(id => byId[id]);
    const pendQ = q.filter(id => !['ok', 'web'].includes(chordState(byId[id])));
    const pendAll = all.filter(s => !['ok', 'web'].includes(chordState(s))).map(s => s.id);
    // fila primeiro, na ordem da fila; depois o resto da biblioteca
    const allOrdered = pendQ.concat(pendAll.filter(id => !pendQ.includes(id)));
    if (!allOrdered.length) { toast('Todas as músicas já estão com acordes ok.'); return; }
    let scope = pendQ.length ? 'q' : 'all';
    modal(`<h3>Aprender pendentes</h3><p>Só as músicas que ainda não estão ok: sem acordes, ouvidas pela metade ou aprendidas acelerado (essas são refeitas do zero). O celular toca cada uma e ouve pelo microfone: volume alto, tela ligada, ambiente quieto.</p>
      <div class="res" id="pscope">
        <button data-s="q" ${pendQ.length ? '' : 'disabled'}>Da fila: ${pendQ.length} pendente(s)</button>
        <button data-s="all">De todas as minhas músicas: ${allOrdered.length} pendente(s)</button>
      </div>
      <p><b>Velocidade</b></p>
      <div class="res"><button data-r="1">Normal (mais preciso)</button><button data-r="1.5">1,5× (só YouTube, erra um pouco mais)</button><button data-r="2">2× (só YouTube, erra bem mais)</button></div>
      <div class="acts"><button class="ghost" data-a="x">Cancelar</button></div>`,
      (b, close) => {
        const upd = () => b.querySelectorAll('[data-s]').forEach(x => x.setAttribute('aria-pressed', x.dataset.s === scope));
        b.querySelectorAll('[data-s]').forEach(x => x.onclick = () => { if (!x.disabled) { scope = x.dataset.s; upd(); } });
        upd();
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelectorAll('[data-r]').forEach(x => x.onclick = () => { close(); prepQueue(+x.dataset.r, scope === 'q' ? pendQ : allOrdered); });
      });
  }
  async function prepQueue(rate, ids) {
    if (prep) { toast('Já estou aprendendo músicas.'); return; }
    if (!ids || !ids.length) { toast('Nada pendente.'); return; }
    prep = { rate, stop: false, done: 0, skipped: 0 };
    try { await prepQueueInner(rate, ids); }
    catch (e) { report(e); }
    finally {
      const r = prep; prep = null;
      if (r && r.lock) r.lock.release().catch(() => {});
      $('#prepbar').hidden = true;
      if (r) toast(r.stop ? 'Aprendizado interrompido.' : `Pronto: ${r.done} música(s) ouvidas${r.skipped ? ', ' + r.skipped + ' pulada(s)' : ''}.`, 6000);
    }
  }
  async function prepQueueInner(rate, ids) {
    try { prep.lock = await navigator.wakeLock.request('screen'); } catch (e) {}
    history.pushState({ v: 'song' }, '', '#musica');
    for (let i = 0; i < ids.length && !prep.stop; i++) {
      const s = await store.get(ids[i]); if (!s) continue;
      const st = chordState(s);
      if (st === 'ok' || st === 'web') continue;
      // aprendida acelerado, ou mais rápido que agora: refaz do zero; incompleta: completa
      if (st === 'fast' && rate <= (s.learnRate || 1)) { s.frames = {}; s.onset = {}; s.chords = []; s.grid = null; s.key = null; s.edited = false; s.cov = null; s.learnRate = 1; await store.put(s); }
      await openSong(s, !s.lyr);
      prepBar(i, ids.length);
      const pl = await songReady;
      if (prep.stop) break;
      if (!pl || pl.kind === 'ext' || prep.err) { prep.skipped++; prep.err = false; continue; }
      if (rate !== 1) pl.setRate(rate);
      pl.seek(0);
      await startListen(true);
      if (!listen) { prep.stop = true; break; }
      let still = 0, last = -1, ads = 0;
      while (!prep.stop && !prep.err) {
        await new Promise(r => setTimeout(r, 1000));
        if (!player) break;
        const t = player.rawTime ? player.rawTime() : player.getTime();
        if (player.ended() || (song.dur && t >= song.dur - 0.8)) break;
        const stt = player.state ? player.state() : -1;
        if (Math.abs(t - last) < 0.05 && (stt === 1 || stt === 3)) { still = 0; ads = (ads || 0) + 1; if (ads > 240) { prep.skipped++; break; } prepBar(i, ids.length, true); continue; } // propaganda: espera sem ouvir
        ads = 0;
        still = Math.abs(t - last) < 0.05 ? still + 1 : 0; last = t;
        if (still >= 8) { player.play(); if (still >= 20) { prep.skipped++; break; } }
      }
      const hadErr = prep.err;
      if (prep.err) { prep.skipped++; prep.err = false; }
      stopListen();
      if (player) { try { player.pause(); if (rate !== 1) player.setRate(1); } catch (e) {} }
      if (song && !prep.stop) { song.learnFail = hadErr || realChords(song) <= 2; save(); }
      prep.done++;
    }
  }
  function prepBar(i, n, ad) {
    const b = $('#prepbar'); b.hidden = false;
    const msg = ad ? `Música ${i + 1} de ${n}: propaganda tocando. Esperando acabar sem ouvir.` : `Aprendendo pendentes: música ${i + 1} de ${n}. Deixe tocar até o fim.`;
    if (b.dataset.msg === msg) return; b.dataset.msg = msg;
    b.innerHTML = `<p>${msg}</p><div class="row"><button class="ghost" data-p="skip">Pular esta</button><button class="primary" data-p="stop">Parar</button></div>`;
    b.querySelector('[data-p=stop]').onclick = () => { if (prep) prep.stop = true; };
    b.querySelector('[data-p=skip]').onclick = () => { if (prep) prep.err = true; };
  }
  function rodaSaved() { try { const v = JSON.parse(localStorage.getItem('kc-roda') || 'null'); return v && typeof v.id === 'string' && isFinite(v.t) ? v : null; } catch (e) { return null; } }
  function rodaSave() { if (!roda.on || !song) return; try { localStorage.setItem('kc-roda', JSON.stringify({ id: song.id, t: Math.round(now() * 10) / 10 })); } catch (e) {} }
  async function startQueueRoda() {
    const q = getQ(); if (!q.length) { toast('A fila está vazia.'); return; }
    // continua na última música que estava tocando (se ainda estiver na fila)
    const id = curQ && q.includes(curQ) ? curQ : q[0];
    const s = await store.get(id) || await store.get(q[0]); if (!s) return;
    await openSong(s, false);
    await enterRoda(true);
    const sv = rodaSaved();
    if (sv && sv.id === s.id && sv.t > 5 && (!songEnd(s) || sv.t < songEnd(s) - 5)) {
      roda.base = Math.max(0, sv.t - 3); roda.start = performance.now(); lastLine = -2; rvDirty = true;
      toast('Continuando de onde parou (' + fmt(roda.base) + '). Toque num compasso ou numa linha para mudar.', 5000);
    }
  }

  /* ---------- espelhar para o cantor (MQTT público) ---------- */
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  let mirror = null, mqttP = null;
  try { const tb = localStorage.getItem('kc-test-broker'); if (tb) BROKERS[0] = tb; } catch (e) {}
  const mqttLib = () => mqttP || (mqttP = loadScript('lib/mqtt.min.js').catch(e => { mqttP = null; throw e; }));
  function roomCode() {
    let c = ''; try { c = localStorage.getItem('kc-sala') || ''; } catch (e) {}
    if (!c) { c = Math.random().toString(36).slice(2, 8); try { localStorage.setItem('kc-sala', c); } catch (e) {} }
    return c;
  }
  function connect(b, onMsg, onStatus, will) {
    const o = { clientId: 'kc' + Math.random().toString(36).slice(2, 10), clean: true, connectTimeout: 8000, reconnectPeriod: 3000, keepalive: 30 };
    if (will) o.will = { topic: will.topic, payload: will.payload, retain: true, qos: 1 };
    const cli = window.mqtt.connect(BROKERS[b], o);
    cli.on('connect', () => onStatus('ok'));
    cli.on('reconnect', () => onStatus('re'));
    cli.on('offline', () => onStatus('off'));
    cli.on('error', () => onStatus('err'));
    if (onMsg) cli.on('message', onMsg);
    return cli;
  }
  async function mirrorStart(quiet) {
    quiet = quiet === true;
    try { await mqttLib(); } catch (e) { if (!quiet) toast('Não consegui carregar o espelhamento.'); return; }
    try { localStorage.setItem('kc-mirror', '1'); } catch (e) {}
    if (!mirror) {
      const code = roomCode();
      mirror = { code, b: 0, ok: false, songKey: '', lastPub: 0, lastT: 0, lastP: null, tries: 0 };
      const start = b => {
        mirror.b = b;
        const P = 'kcavaco/v1/' + code + '/';
        mirror.cli = connect(b, (topic, msg) => {
          let j; try { j = JSON.parse(msg.toString()); } catch (e) { return; }
          if (!j || typeof j !== 'object') return;
          if (topic.startsWith(P + 'chords/')) { receiveChords(j); try { mirror.cli.publish(topic, '', { retain: true, qos: 1 }); } catch (e) {} return; } // recebeu: apaga do servidor
          if (topic.endsWith('/chords')) { receiveChords(j); return; }
          if (topic.endsWith('/prep')) { prepStatus(j); return; }
          if (topic.endsWith('/cifra')) {
            if (!mirror.seen) mirror.seen = new Set();
            if (!j.n || mirror.seen.has(j.n) || typeof j.id !== 'string' || typeof j.text !== 'string') return; mirror.seen.add(j.n);
            cifraFromRoda(j); return;
          }
          if (topic.endsWith('/move')) {
            if (!j || !j.id || (j.at && Date.now() - j.at > 60000)) return;
            if (!mirror.seen) mirror.seen = new Set();
            if (j.n && mirror.seen.has(j.n)) return; if (j.n) mirror.seen.add(j.n);
            if (typeof j.id !== 'string') return;
            const q = getQ(), i = q.indexOf(j.id), k = i + (j.d < 0 ? -1 : 1);
            if (i < 0 || k < 0 || k >= q.length) return;
            [q[i], q[k]] = [q[k], q[i]]; setQ(q); renderLib();
            return;
          }
          if (!topic.endsWith('/add')) return;
          if (typeof j.url !== 'string' || !j.url || (j.at && Date.now() - j.at > 10 * 60 * 1000)) return;
          if (!mirror.seen) mirror.seen = new Set();
          const id = j.n || j.url; if (mirror.seen.has(id)) return; mirror.seen.add(id);
          addToQueue(String(j.url).slice(0, 300), String(j.by || 'Alguém da roda').slice(0, 30), String(j.n || '').slice(0, 20), !!j.force);
        }, st => {
          if (st === 'ok') {
            mirror.ok = true; mirror.songKey = ''; mirror.qKey = ''; mirror.lastPub = 0; mirrorStatus();
            mirror.cli.subscribe('kcavaco/v1/' + mirror.code + '/add', { qos: 1 });
            mirror.cli.subscribe('kcavaco/v1/' + mirror.code + '/chords', { qos: 1 });
            mirror.cli.subscribe('kcavaco/v1/' + mirror.code + '/chords/#', { qos: 1 });
            mirror.cli.subscribe('kcavaco/v1/' + mirror.code + '/prep', { qos: 1 });
            mirror.cli.subscribe('kcavaco/v1/' + mirror.code + '/cifra', { qos: 1 });
            mirror.cli.publish('kcavaco/v1/' + mirror.code + '/host', '1', { retain: true, qos: 1 });
            mirror.cli.subscribe('kcavaco/v1/' + mirror.code + '/move', { qos: 1 });
          }
          else if (!mirror.ok && (st === 'err' || st === 'off') && b === 0 && !mirror.tries++) { try { mirror.cli.end(true); } catch (e) {} start(1); if (!quiet) mirrorShow(); }
          else mirrorStatus(st);
        }, { topic: P + 'host', payload: '0' });
      };
      start(0);
    }
    if (!quiet) mirrorShow();
  }
  function mirrorURL() { return location.origin + location.pathname + '?sala=' + mirror.code; }
  // tenta um servidor e, se não conectar, o outro (o link é sempre o mesmo)
  function connectAny(b, onMsg, onStatus, will) {
    let cur = b, ok = false, cli;
    const go = () => {
      cli = connect(cur, onMsg, st => {
        if (st === 'ok') ok = true;
        if (!ok && (st === 'err' || st === 'off')) { try { cli.end(true); } catch (e) {} cur = 1 - cur; setTimeout(go, 1500); onStatus('re'); return; }
        onStatus(st);
      }, will);
    };
    go();
    return { publish: (...x) => cli.publish(...x), subscribe: (...x) => cli.subscribe(...x), ready: () => !!(cli && cli.connected) };
  }
  function mirrorStatus(st) {
    const el = document.getElementById('mr-st'); if (!el) return;
    el.textContent = mirror && mirror.ok && (!st || st === 'ok') ? 'Conectado. A letra já está indo para o outro celular.' : 'Conectando…';
  }
  function mirrorShow() {
    const url = mirrorURL();
    let svg = '';
    let prepSvg = '';
    try { const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make(); svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) {}
    try { const qr = window.qrcode(0, 'M'); qr.addData(url + '&prep=1'); qr.make(); prepSvg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) {}
    modal(`<h3>Espelhar para a roda</h3><p>Quem ler o código (ou abrir o link) vê a letra acompanhando a música aberta aqui e pode pedir músicas para a fila. Vale para quantos celulares quiser.</p>
      <div class="qr">${svg}<code>${esc(url)}</code><small id="mr-st">Conectando…</small></div>

      <button class="primary wide" data-a="share">Compartilhar QR code</button>
      <div class="acts"><button class="ghost" data-a="off">Parar de espelhar</button><button class="ghost" data-a="copy">Copiar link</button><button class="ghost" data-a="x">Fechar</button></div>`,
      (b, close) => {
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=copy]').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copiado.'); } catch (e) { toast('Não deu para copiar. Segure no link.'); } };
        b.querySelector('[data-a=off]').onclick = () => { close(); mirrorStop(); };
        b.querySelector('[data-a=share]').onclick = () => shareQR(url);
        if (b.querySelector('[data-a=copyp]')) b.querySelector('[data-a=copyp]').onclick = async () => { try { await navigator.clipboard.writeText(url + '&prep=1'); toast('Link do preparador copiado.'); } catch (e) { toast('Não deu para copiar. Segure no link.'); } };
      });
    mirrorStatus();
  }
  // cifra pronta vinda do celular preparador
  async function receiveChords(j) {
    return; // escuta desligada: cifras do preparador não são mais usadas
    if (j && j.fail && typeof j.id === 'string') {
      const s = (song && song.id === j.id) ? song : await store.get(j.id).catch(() => null);
      if (!s || realChords(s)) return;
      s.learnFail = true;
      if (s === song) { save(); $('#s-sub').textContent = subText(); } else await store.put(s);
      renderLib(); queueChanged();
      toast('O preparador não conseguiu: ' + (s.title || 'música') + '. Use "Cifra da internet" nela.', 6000);
      return;
    }
    if (!j || !j.id || !Array.isArray(j.chords) || !j.chords.length) return;
    const s = (song && song.id === j.id) ? song : await store.get(j.id).catch(() => null);
    if (!s) return;
    if (j.old && ['ok', 'web'].includes(chordState(s))) return; // reenvio antigo: não troca o que já está bom
    if (s.edited && realChords(s)) return; // não apaga correções feitas à mão
    const ch = cleanChords(j.chords);
    if (!ch.filter(c => c.r >= 0).length) return;
    s.chords = ch;
    s.key = cleanKey(j.key) || s.key; s.grid = cleanGrid(j.grid) || s.grid; if (!s.dur && num(j.dur, 0) > 0) s.dur = j.dur;
    s.learnRate = [1, 1.5, 2].includes(j.rate) ? j.rate : 1; s.cov = Math.max(0, Math.min(100, num(j.cov, 100)));
    if (s === song) { save(); renderSheet(); updateKey(); $('#s-sub').textContent = subText(); rvDirty = true; }
    else { s.updated = Date.now(); await store.put(s); }
    renderLib(); queueChanged();
    toast('Acordes prontos: ' + (s.title || 'música da fila'), 4000);
  }
  async function pubQueue() {
    if (!mirror || !mirror.ok) return;
    const q = getQ();
    const songs = await Promise.all(q.map(id => store.get(id).catch(() => null)));
    const list = songs.filter(Boolean).map(s => ({ id: s.id, t: s.title || 'Buscando…', by: s.by || '', src: s.src, vid: s.vid, c: realChords(s) && s.grid ? 1 : 0, st: chordState(s), dur: s.dur || (s.lyr && s.lyr.dur) || 0 }));
    mirror.cli.publish('kcavaco/v1/' + mirror.code + '/queue', JSON.stringify({ cur: curQ || (song ? song.id : ''), list }), { retain: true, qos: 1 });
  }
  // imagem com a logo, o QR code e o link, para mandar no grupo da roda
  async function qrImage(url) {
    const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#e3e5cf'; g.fillRect(0, 0, W, H);
    const logo = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = 'logo.jpg'; });
    if (logo) { g.save(); g.beginPath(); g.arc(W / 2, 170, 120, 0, Math.PI * 2); g.clip(); g.drawImage(logo, W / 2 - 120, 50, 240, 240); g.restore(); }
    g.fillStyle = '#17110c'; g.textAlign = 'center';
    g.font = '800 64px system-ui, sans-serif'; g.fillText('Karaokê Ojuara', W / 2, 370);
    g.font = '500 36px system-ui, sans-serif'; g.fillStyle = '#4a4238';
    g.fillText('Aponte a câmera para ler a letra', W / 2, 430);
    g.fillText('e pedir músicas para a roda', W / 2, 476);
    const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
    const n = qr.getModuleCount(), size = 700, cell = Math.floor(size / (n + 4)), qs = cell * (n + 4), x0 = Math.round((W - qs) / 2), y0 = 530;
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect ? g.roundRect(x0 - 10, y0 - 10, qs + 20, qs + 20, 28) : g.rect(x0 - 10, y0 - 10, qs + 20, qs + 20); g.fill();
    g.fillStyle = '#17110c';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(x0 + (c + 2) * cell, y0 + (r + 2) * cell, cell, cell);
    g.font = '500 30px system-ui, sans-serif'; g.fillStyle = '#4a4238';
    g.fillText(url.replace(/^https?:\/\//, ''), W / 2, y0 + qs + 80);
    return new Promise(r => cv.toBlob(r, 'image/png'));
  }
  async function shareQR(url) {
    let blob;
    try { blob = await qrImage(url); } catch (e) { toast('Não consegui montar a imagem.'); return; }
    const file = new File([blob], 'karaoke-ojuara-qr.png', { type: 'image/png' });
    const data = { files: [file], title: 'Karaokê Ojuara', text: 'Letra da roda e pedidos de música: ' + url };
    try {
      if (navigator.canShare && navigator.canShare(data)) { await navigator.share(data); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    // sem compartilhar arquivo: baixa a imagem
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'karaoke-ojuara-qr.png';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Imagem do QR code salva nos downloads.');
  }
  function mirrorStop() {
    if (!mirror) return;
    try { localStorage.removeItem('kc-mirror'); } catch (e) {}
    try { mirror.cli.publish('kcavaco/v1/' + mirror.code + '/host', '0', { retain: true, qos: 1 }); } catch (e) {}
    setTimeout(() => { try { mirror && mirror.cli.end(); } catch (e) {} }, 300);
    const m = mirror; mirror = null; setTimeout(() => { try { m.cli.end(); } catch (e) {} }, 400);
    toast('Espelhamento parado.');
  }
  // o que o preparador está fazendo (aparece na tela inicial)
  let prepInfo = null;
  function prepStatus(j) {
    prepInfo = { st: String(j.st || ''), t: String(j.t || '').slice(0, 120), pct: num(j.pct, -1), at: Date.now(), done: num(j.done, 0), fail: num(j.fail, 0) };
    drawPrepStatus();
  }
  function drawPrepStatus() {
    const el = $('#prep-st'); if (!el) return;
    if (!prepInfo || prepInfo.st === 'off' || Date.now() - prepInfo.at > 5 * 60 * 1000) { el.hidden = true; return; }
    const i = prepInfo, nome = i.t ? ': ' + i.t : '';
    const msg = i.st === 'ouvindo' ? 'ouvindo' + nome + (i.pct >= 0 ? ' (' + i.pct + '%)' : '')
      : i.st === 'propaganda' ? 'esperando propaganda' + nome
      : i.st === 'toque' ? 'precisa de um toque no play' + nome
      : i.st === 'medindo' ? 'medindo o ruído'
      : i.st === 'esperando' ? 'tudo pronto, esperando músicas novas'
      : i.st === 'parado' ? 'parado'
      : i.st === 'aguardando' ? 'conectado, esperando tocarem em Começar nele'
      : i.st === 'conectando' ? 'conectando' : 'ligado';
    el.hidden = false;
    el.textContent = 'Preparador: ' + msg + (i.done || i.fail ? ` · ${i.done} pronta(s)${i.fail ? ', ' + i.fail + ' falhou' : ''}` : '');
  }
  setInterval(drawPrepStatus, 30000);
  function mirrorTick(t) {
    if (!mirror || !mirror.ok || !song) return;
    const L = song.lyr;
    const key = song.id + '|' + (song.offset || 0) + '|' + (L ? L.id + ':' + L.synced + ':' + L.lines.length + ':' + (L.lines[0] && L.lines[0].t) : '') + '|' + song.tr;
    const pre = 'kcavaco/v1/' + mirror.code + '/';
    if (key !== mirror.songKey || performance.now() - (mirror.songAt || 0) > 10000) {
      mirror.songKey = key; mirror.songAt = performance.now();
      if (performance.now() - (mirror.qAt || 0) > 10000) { mirror.qAt = performance.now(); mirror.qKey = ''; }
      const lines = L ? L.lines.map(l => [L.synced ? Math.round((l.t + (song.offset || 0)) * 100) / 100 : null, l.text]) : [];
      mirror.cli.publish(pre + 'song', JSON.stringify({ id: song.id, title: song.title || '', key: song.key ? C.keyName(song.key, song.tr, flats()) : '', synced: !!(L && L.synced), lines }), { retain: true, qos: 1 });
      mirror.lastPub = 0;
    }
    const qk = getQ().join(',') + '|' + song.id + '|' + curQ;
    if (qk !== mirror.qKey) { mirror.qKey = qk; pubQueue(); }
    const playing = roda.on ? roda.playing : !!(player && player.playing());
    const speed = roda.on ? roda.speed : (player && player.rate) || 1;
    const nowMs = performance.now();
    const expect = mirror.lastP ? mirror.lastT + (nowMs - mirror.lastPub) / 1000 * speed : mirror.lastT;
    if (nowMs - mirror.lastPub > 1000 || playing !== mirror.lastP || Math.abs(expect - t) > 0.4) {
      mirror.lastPub = nowMs; mirror.lastT = t; mirror.lastP = playing;
      mirror.cli.publish(pre + 'clock', JSON.stringify({ id: song.id, t: Math.round(t * 100) / 100, p: playing ? 1 : 0, s: speed }), { retain: true, qos: 0 });
    }
  }

  /* ---------- medidor de ruído (preparador) ---------- */
  const meter = { on: false, lvl: -90, amb: null, mus: null, recent: [] };
  async function startMeter() {
    if (meter.on) return true;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
      const an = ctx.createAnalyser(); an.fftSize = 2048; ctx.createMediaStreamSource(st).connect(an);
      const buf = new Float32Array(an.fftSize);
      meter.on = true; $('#pv-meter').hidden = false; $('#pv-mbtn').hidden = true;
      setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        const db = Math.max(-90, 10 * Math.log10(s / buf.length + 1e-12));
        meter.lvl = meter.lvl * 0.6 + db * 0.4;
        const playing = !!(player && player.playing());
        if (playing) meter.mus = meter.mus == null ? db : meter.mus * 0.97 + db * 0.03;
        else {
          // ruído de fundo: o nível típico dos últimos 4 s (ignora uma batida ou outra)
          meter.recent.push(db); if (meter.recent.length > 40) meter.recent.shift();
          const srt = meter.recent.slice().sort((x, y) => x - y);
          meter.amb = srt[Math.floor(srt.length * 0.5)];
        }
        drawMeter(playing);
      }, 100);
      return true;
    } catch (e) { toast('Não consegui usar o microfone para medir o ruído.', 5000); return false; }
  }
  function drawMeter(playing) {
    const pct = v => Math.max(0, Math.min(100, (v + 80) / 60 * 100));
    $('#pv-needle').style.left = pct(meter.lvl) + '%';
    if (meter.amb != null) $('#pv-amb').style.left = pct(meter.amb) + '%';
    const amb = meter.amb, el = $('#pv-mtxt');
    let cls = '', txt = '';
    if (playing && meter.mus != null && amb != null) {
      const m = meter.mus - amb;
      cls = m >= 20 ? 'g' : m >= 12 ? 'y' : 'r';
      txt = `Música ${m >= 0 ? m.toFixed(0) : 0} dB acima do ruído: ` + (m >= 20 ? 'ótimo.' : m >= 12 ? 'dá, mas suba o volume ou afaste da roda.' : 'ruim, a cifra vai errar. Volume no máximo e lugar mais quieto.');
    } else if (amb != null && amb <= -85) {
      cls = 'y'; txt = 'Quase nenhum som chegando. Bata palmas perto do celular: se o ponteiro não mexer, o microfone não está funcionando.';
    } else if (amb != null) {
      cls = amb < -52 ? 'g' : amb < -42 ? 'y' : 'r';
      txt = `Ruído do ambiente ${amb.toFixed(0)} dB: ` + (amb < -52 ? 'silencioso, ótimo.' : amb < -42 ? 'aceitável; com o volume alto deve dar.' : 'barulhento demais. Leve para outro lugar.');
    }
    if (el.textContent !== txt) el.textContent = txt;
    el.className = 'mtxt ' + cls;
  }

  /* ---------- celular preparador ---------- */
  async function preparerMode(code, b) {
    // a escuta foi desligada: o antigo celular preparador vira uma tela de letra da roda
    try { localStorage.removeItem('kc-prep'); } catch (e) {}
    try { history.replaceState(null, '', location.pathname + '?sala=' + code); } catch (e) {}
    toast('O preparador foi desligado. Este celular agora mostra a letra da roda.', 6000);
    return singerMode(code, b);
  }
  async function oldPreparerMode(code, b) {
    document.querySelectorAll('.view').forEach(v => { v.hidden = true; });
    const pv = $('#prepview'); pv.hidden = false;
    pv.insertBefore($('#playerbox'), $('#pv-start'));
    document.title = 'Preparador · Karaokê Ojuara';
    const st = $('#pv-st'), log = $('#pv-log');
    const stats = { done: 0, fail: 0 };
    let hostOn = null, lastStatus = '', cli = null;
    // conta para o celular do cavaco o que está fazendo
    const status = (stt, extra) => {
      const o = Object.assign({ st: stt, t: song ? song.title : '', done: stats.done, fail: stats.fail }, extra || {});
      const k = JSON.stringify(o); if (k === lastStatus) return; lastStatus = k;
      try { cli && cli.ready() && cli.publish(pre + 'prep', JSON.stringify(Object.assign(o, { at: Date.now() })), { qos: 0, retain: true }); } catch (e) {}
    };
    const say = (m) => {
      st.textContent = m + (hostOn === false ? ' · Celular do cavaco desconectado: as cifras ficam guardadas e chegam quando ele ligar o espelhamento.' : '');
      status(/^Ouvindo/.test(m) ? 'ouvindo' : /^Propaganda/.test(m) ? 'propaganda' : /não deixou/.test(m) ? 'toque' : /^Medindo/.test(m) ? 'medindo' : /^Tudo pronto/.test(m) ? 'esperando' : /^Parado/.test(m) ? 'parado' : /^Conectado/.test(m) ? 'aguardando' : /^Conectando/.test(m) ? 'conectando' : 'outro', { pct: (m.match(/(\d+)%/) || [])[1] ? +m.match(/(\d+)%/)[1] : -1 });
    };
    const addLog = (m) => { const li = document.createElement('li'); li.textContent = m; log.prepend(li); };
    try { await mqttLib(); } catch (e) { say('Sem internet.'); return; }
    const pre = 'kcavaco/v1/' + code + '/';
    let Q = null, running = false, rate = 1, ytPl = null;
    const tried = new Set();
    const showTap = on => { const el = $('#pv-tap'); if (on === !el.hidden) return; el.hidden = !on; if (on) { $('#playerbox').scrollIntoView({ behavior: 'smooth', block: 'center' }); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {} } };
    // celular dedicado: abrir sempre como preparador
    const fixed = () => { try { return JSON.parse(localStorage.getItem('kc-prep') || 'null'); } catch (e) { return null; } };
    const updFix = () => { const f = fixed(); $('#pv-fix').textContent = f && f.code === code ? 'Deixar de abrir sempre como preparador' : 'Abrir sempre como preparador neste celular'; };
    $('#pv-fix').onclick = () => { const f = fixed(); try { if (f && f.code === code) localStorage.removeItem('kc-prep'); else localStorage.setItem('kc-prep', JSON.stringify({ code, b })); } catch (e) {} updFix(); toast(fixed() ? 'Pronto: instale o app neste celular (menu ⋮ > Instalar app) e ele já abre aqui.' : 'Ok, o app volta a abrir na tela inicial.', 6000); };
    updFix();
    cli = connectAny(b, (topic, msg) => {
      if (topic === pre + 'host') { hostOn = String(msg) === '1'; $('#pv-host').textContent = hostOn ? 'Celular do cavaco: conectado' : 'Celular do cavaco: desconectado (abra o app e o Espelhar)'; $('#pv-host').className = 'pvhost ' + (hostOn ? 'on' : 'off'); return; }
      if (topic !== pre + 'queue') return;
      let nq; try { nq = JSON.parse(msg.toString()); } catch (e) { return; }
      if (!nq || !Array.isArray(nq.list)) return;
      nq.list = nq.list.filter(x => x && typeof x === 'object' && typeof x.id === 'string').map(x => ({ id: x.id, t: String(x.t || 'Música').slice(0, 200), src: x.src, vid: x.vid, c: x.c ? 1 : 0, dur: num(x.dur, 0) }));
      nq.cur = typeof nq.cur === 'string' ? nq.cur : '';
      Q = nq;
      Q.list.forEach(x => { if (x.c) tried.delete(x.id); }); // cifra apagada depois volta a ser preparada
      if (running && !song) loop();
      if (!running) say('Conectado. ' + Q.list.filter(x => !x.c).length + ' música(s) da fila sem acordes. Toque em Começar.');
    }, s => {
      if (s === 'ok') {
        cli.subscribe(pre + 'queue', { qos: 1 }); cli.subscribe(pre + 'host', { qos: 1 });
        if (!resent) { resent = true; resendLearned(); }
      } else if (!running) say('Conectando…');
    }, { topic: pre + 'prep', payload: JSON.stringify({ st: 'off' }) });
    let resent = false;
    async function resendLearned() {
      const all = await store.all().catch(() => []);
      let n = 0;
      for (const s of all) {
        if (s.chordSrc === 'colada' || realChords(s) <= 2) continue;
        cli.publish(pre + 'chords/' + s.id.replace(':', '_'), JSON.stringify({ id: s.id, chords: s.chords, key: s.key, grid: s.grid, dur: s.dur, rate: s.learnRate || 1, cov: s.cov != null ? s.cov : 100, old: 1 }), { qos: 1, retain: true });
        n++;
      }
      if (n) addLog('Reenviadas ' + n + ' cifra(s) aprendidas antes para o celular do cavaco.');
    }
    $('#pv-mbtn').onclick = () => startMeter();
    pv.querySelectorAll('[data-rate]').forEach(x => x.onclick = () => { rate = +x.dataset.rate; pv.querySelectorAll('[data-rate]').forEach(y => y.setAttribute('aria-pressed', y === x)); });
    let lock = null;
    $('#pv-start').onclick = async () => {
      if (running) { running = false; if (prep) prep.stop = true; $('#pv-start').textContent = 'Começar'; return; }
      // libera o microfone com o toque (pedido do Chrome)
      try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); } catch (e) { say('Sem permissão para o microfone.'); return; }
      startMeter();
      try { lock = await navigator.wakeLock.request('screen'); } catch (e) {}
      running = true; $('#pv-start').textContent = 'Parar'; loop();
    };
    async function loop() {
      if (!running || song) return;
      const item = Q && Array.isArray(Q.list) && Q.list.find(x => x && !x.c && !tried.has(x.id) && x.id !== Q.cur && /^(yt|sp)$/.test(x.src) && typeof x.vid === 'string' && /^[\w-]{6,40}$/.test(x.vid));
      if (!item) { say('Tudo pronto. Esperando novas músicas na fila…'); return; }
      tried.add(item.id);
      song = { id: item.id, src: item.src, vid: item.vid, title: item.t, frames: {}, onset: {}, chords: [], key: null, grid: null, tr: 0, simple: false, lyr: null, offset: 0, edited: false, dur: item.dur || 0, updated: Date.now() };
      say('Ouvindo: ' + item.t);
      prep = { rate, stop: false, err: false };
      // um player só para a noite toda: depois do primeiro toque no play, as próximas começam sozinhas
      try {
        if (song.src === 'yt' && ytPl) { player = ytPl; player.cue(song.vid); }
        else {
          if (ytPl) { ytPl.destroy(); ytPl = null; }
          const box = $('#playerbox'); box.className = 'playerbox ' + song.src; box.innerHTML = '<div id="player"></div>';
          player = await withTimeout(song.src === 'yt' ? makeYT(song.vid) : makeSP(song.vid), 25000, 'player');
          if (player.kind === 'yt') ytPl = player;
        }
      } catch (e) { player = null; addLog('O player não abriu: ' + item.t); }
      if (player) {
        if (player.vidNow) for (let i = 0; i < 20 && player.vidNow() !== song.vid; i++) await new Promise(r => setTimeout(r, 250));
        song.dur = 0;
        if (meter.on) { say('Medindo o ruído antes de ' + item.t + '…'); meter.recent = []; meter.mus = null; await new Promise(r => setTimeout(r, 2500)); }
        if (rate !== 1) player.setRate(rate);
        player.seek(0); player.play();
        await startListen(true);
        if (!listen) { running = false; addLog('Microfone indisponível: preparo parado.'); }
        let lastT = -1, movedAt = performance.now(), started = false, adSec = 0;
        while (listen && running && !prep.stop && !prep.err) {
          await new Promise(r => setTimeout(r, 1000));
          const t = player.rawTime ? player.rawTime() : player.getTime(), stt = player.state ? player.state() : (player.playing() ? 1 : 2);
          if (t !== lastT) { lastT = t; movedAt = performance.now(); if (t > 0.5) started = true; }
          if ((!player.vidNow || player.vidNow() === song.vid) && player.duration() > 0) song.dur = player.duration();
          if (player.ended() && started) break;
          if (started && song.dur && t >= song.dur - 0.8) break;
          const frozen = performance.now() - movedAt;
          if (frozen > 2500) {
            if (stt === 1 || stt === 3) {
              // "tocando" mas o tempo da música parado: é propaganda
              adSec++; showTap(false);
              say('Propaganda tocando: esperando acabar sem ouvir. Se aparecer "Pular", pode tocar.');
              if (adSec > 240) { addLog('Propaganda longa demais: ' + item.t); prep.err = true; break; }
            } else {
              // parado: o celular não deixou começar sozinho
              if (frozen > 3500 && frozen < 9000) player.play();
              if (frozen > 6000) { showTap(true); say('O celular não deixou começar sozinho. Toque no play do vídeo: depois as próximas seguem sozinhas.'); }
            }
          } else {
            adSec = 0; showTap(false);
            if (song.dur) say('Ouvindo: ' + item.t + ' · ' + Math.round(t / song.dur * 100) + '%');
          }
        }
        showTap(false);
        stopListen();
        try { player.pause(); if (rate !== 1) player.setRate(1); } catch (e) {}
      } else prep.err = true;
      const ok = !prep.err && realChords(song) > 2;
      if (ok) {
        cli.publish(pre + 'chords/' + song.id.replace(':', '_'), JSON.stringify({ id: song.id, chords: song.chords, key: song.key, grid: song.grid, dur: song.dur, rate, cov: coverage() }), { qos: 1, retain: true });
        stats.done++;
        const mg = meter.on && meter.mus != null && meter.amb != null ? Math.round(meter.mus - meter.amb) : null;
        addLog('Pronta: ' + item.t + ' (' + realChords(song) + ' acordes' + (song.grid ? ', ' + song.grid.bpm + ' bpm' : '') + (mg != null ? ', margem ' + mg + ' dB' + (mg < 12 ? ' — pode ter erros' : '') : '') + ')');
      } else {
        addLog((prep.stop || !running ? 'Parada: ' : 'Não deu: ') + item.t);
        if (!prep.stop && running) { cli.publish(pre + 'chords/' + song.id.replace(':', '_'), JSON.stringify({ id: song.id, fail: 1 }), { qos: 1, retain: true }); stats.fail++; }
      }
      if (player && player !== ytPl) player.destroy();
      player = null; song = null; prep = null;
      if (running) setTimeout(loop, 800);
      else { say('Parado.'); if (lock) { lock.release().catch(() => {}); lock = null; } }
    }
  }

  /* ---------- tela do cantor ---------- */
  async function singerMode(code, b) {
    document.querySelectorAll('.view').forEach(v => { v.hidden = true; });
    $('#singer').hidden = false;
    document.title = 'Letra · Karaokê Ojuara';
    const st = $('#sg-st');
    let S = null, clk = null, li = -2, Q = null, cli = null;
    const pre = 'kcavaco/v1/' + code + '/';
    const needs = x => ['fail', 'none', 'part', 'fast'].includes(x.st);
    const qList = () => !Q || !Q.list.length ? '<p>Fila vazia.</p>' : Q.list.map((x, i) => `<div class="gqi"><span>${i + 1}. ${esc(x.t)}${x.id === Q.cur ? ' · <b>tocando</b>' : ''}${x.by ? `<br><small>pedida por ${esc(x.by)}</small>` : ''}${x.st === 'web' ? '<br><small>cifra da internet</small>' : needs(x) ? `<br><button class="cfb" data-cf="${esc(x.id)}">Sem cifra: mandar cifra</button>` : ''}</span><button class="mv" data-mv="-1" data-id="${esc(x.id)}" aria-label="Subir"${i === 0 ? ' disabled' : ''}>&#8593;</button><button class="mv" data-mv="1" data-id="${esc(x.id)}" aria-label="Descer"${i === Q.list.length - 1 ? ' disabled' : ''}>&#8595;</button></div>`).join('');
    const pending = {};
    const posOf = id => {
      if (!Q) return '';
      const i = Q.list.findIndex(x => x.id === id), ci = Q.list.findIndex(x => x.id === Q.cur);
      if (i < 0) return '';
      if (id === Q.cur) return 'tocando agora';
      return ci >= 0 ? (i - ci) + 'ª depois da atual' : (i + 1) + 'ª da fila';
    };
    const tell = (title, text, again) => modal(`<h3>${esc(title)}</h3><p>${text}</p><div class="acts">${again ? '<button class="ghost" data-a="again">Pôr esta versão também</button>' : ''}<button class="primary" data-a="x">OK</button></div>`,
      (bx, close) => { bx.querySelector('[data-a=x]').onclick = close; const ag = bx.querySelector('[data-a=again]'); if (ag) ag.onclick = () => { close(); again(); }; });
    const send = (url, by, force) => {
      if (!cli || !cli.ready()) { toast('Ainda conectando à roda. Tente de novo em alguns segundos.', 4000); return; }
      // a mesma música ainda por tocar: avisa na hora, sem mandar
      const id = parseLink(url).id;
      if (!force && Q && id && id === Q.cur) { tell('Essa está tocando agora', `<b>${esc((Q.list.find(x => x.id === id) || {}).t || 'Essa música')}</b> é a que está tocando.`); $('#sg-link').value = ''; return; }
      const n = Math.random().toString(36).slice(2, 12);
      pending[n] = { url, by, t: setTimeout(() => { if (pending[n]) { delete pending[n]; toast('Pedido enviado. Se não aparecer na fila, peça de novo.', 5000); } }, 20000) };
      cli.publish(pre + 'add', JSON.stringify({ url, by, at: Date.now(), n, force: force ? 1 : 0 }), { qos: 1 });
      $('#sg-link').value = '';
      toast('Pedido enviado. Conferindo a fila…', 20000);
    };
    const sendCifra = x => {
      const url = 'https://www.google.com/search?q=' + encodeURIComponent('cifra ' + x.t);
      modal(`<h3>Mandar cifra</h3><p><b>${esc(x.t)}</b></p><p>1. Abra a busca e entre na cifra (se o site tiver, escolha a simplificada).<br>2. Segure no texto, <b>Selecionar tudo</b>, <b>Copiar</b>.<br>3. Volte aqui, cole e mande.</p>
        <a class="ghost btnlink" href="${esc(url)}" target="_blank" rel="noopener">Buscar a cifra</a>
        <textarea id="cf-text" rows="7" placeholder="Cole aqui a cifra (acordes em cima da letra)"></textarea>
        <div class="acts"><button class="ghost" data-a="paste">Colar</button><button class="ghost" data-a="x">Cancelar</button><button class="primary" data-a="ok">Mandar</button></div>`,
        (bx, close) => {
          bx.querySelector('[data-a=x]').onclick = close;
          bx.querySelector('[data-a=paste]').onclick = async () => { try { bx.querySelector('#cf-text').value = await navigator.clipboard.readText(); } catch (e) { bx.querySelector('#cf-text').focus(); } };
          bx.querySelector('[data-a=ok]').onclick = () => {
            const text = bx.querySelector('#cf-text').value;
            if (C.parseCifra(text).reduce((n, r) => n + r.ch.length, 0) < 2) { toast('Não achei acordes nesse texto. Copie a cifra com os acordes em cima da letra.', 5000); return; }
            if (!cli || !cli.ready()) { toast('Ainda conectando à roda.'); return; }
            let by = ''; try { by = localStorage.getItem('kc-nome') || ''; } catch (e) {}
            const n = Math.random().toString(36).slice(2, 12);
            pending[n] = { url: '', by, t: setTimeout(() => { delete pending[n]; }, 20000) };
            cli.publish(pre + 'cifra', JSON.stringify({ id: x.id, text: text.slice(0, 60000), by, n, at: Date.now() }), { qos: 1 });
            close(); toast('Cifra enviada…', 8000);
          };
        });
    };
    const onReply = j => {
      const pd = pending[j.n]; if (!pd) return;
      clearTimeout(pd.t); delete pending[j.n];
      $('#toast').hidden = true;
      if (j.st === 'ok') toast('Pedido aceito: ' + (j.title || 'música') + (j.pos ? ' (' + j.pos + ')' : '') + '.', 5000);
      else if (j.st === 'moved') tell('Já estava na fila', `<b>${esc(j.title || 'Essa música')}</b> já estava na fila e subiu para <b>${esc(j.pos)}</b>.`);
      else if (j.st === 'dup') tell('Já está na fila', `<b>${esc(j.title || 'Essa música')}</b> já está na fila, e perto: <b>${esc(j.pos)}</b>.`);
      else if (j.st === 'ver') tell('Já tem essa música na fila', `Parece outra versão de <b>${esc(j.other || 'uma música da fila')}</b>. Ela ${j.moved ? 'subiu para' : 'já está em'} <b>${esc(j.pos)}</b>.`, () => send(pd.url, pd.by, true));
      else if (j.st === 'cifra-ok') toast('Cifra recebida: ' + (j.title || 'música') + '. ' + (j.msg || ''), 6000);
      else if (j.st === 'cifra-err') tell('A cifra não entrou', esc(j.msg || 'Tente de novo.'));
      else tell('Não deu para pedir', esc(j.msg || 'Tente outro link.'));
    };
    $('#sg-form').addEventListener('submit', e => {
      e.preventDefault();
      const url = $('#sg-link').value.trim();
      const pl = parseLink(url);
      if (!url) { $('#sg-link').focus(); return; }
      if (pl.err) { toast(pl.err, 5000); return; }
      let nm = null; try { nm = localStorage.getItem('kc-nome'); } catch (e) {}
      if (nm !== null) { send(url, nm); return; }
      // na primeira vez, pergunta o nome (opcional)
      modal(`<h3>Seu nome</h3><p>Aparece na fila como quem pediu. É opcional e fica lembrado.</p><input id="gn" maxlength="30" placeholder="Seu nome">
        <div class="acts"><button class="ghost" data-a="none">Sem nome</button><button class="primary" data-a="ok">Pedir</button></div>`,
        (bx, close) => {
          const go = by => { try { localStorage.setItem('kc-nome', by); } catch (e) {} close(); send(url, by); };
          bx.querySelector('[data-a=ok]').onclick = () => go(bx.querySelector('#gn').value.trim());
          bx.querySelector('[data-a=none]').onclick = () => go('');
          bx.querySelector('#gn').focus();
        });
    });
    $('#sg-paste').addEventListener('click', async () => { try { $('#sg-link').value = await navigator.clipboard.readText(); } catch (e) { $('#sg-link').focus(); } });
    const openQueue = () => {
      let nm = ''; try { nm = localStorage.getItem('kc-nome') || ''; } catch (e) {}
      modal(`<h3>Fila da roda</h3><p class="hint">Use as setas para mudar a ordem.</p><div class="res" id="gq">${qList()}</div>
        <label for="gn2">Seu nome nos pedidos</label><input id="gn2" placeholder="Seu nome (opcional)" value="${esc(nm)}" maxlength="30">
        <div class="acts"><button class="primary" data-a="x">Fechar</button></div>`,
        (bx, close) => {
          bx.querySelector('[data-a=x]').onclick = () => { try { localStorage.setItem('kc-nome', bx.querySelector('#gn2').value.trim()); } catch (e) {} close(); };
          bx.querySelector('#gq').addEventListener('click', e => {
            const cf = e.target.closest('[data-cf]');
            if (cf) { const x = Q.list.find(y => y.id === cf.dataset.cf); if (x) sendCifra(x); return; }
            const m = e.target.closest('[data-mv]'); if (!m || m.disabled || !cli || !cli.ready()) return;
            cli.publish(pre + 'move', JSON.stringify({ id: m.dataset.id, d: +m.dataset.mv, at: Date.now(), n: Math.random().toString(36).slice(2) }), { qos: 1 });
            const i = Q.list.findIndex(x => x.id === m.dataset.id), k = i + +m.dataset.mv;
            if (i >= 0 && k >= 0 && k < Q.list.length) { [Q.list[i], Q.list[k]] = [Q.list[k], Q.list[i]]; bx.querySelector('#gq').innerHTML = qList(); }
          });
        });
    };
    $('#sg-q').addEventListener('click', openQueue);
    try { await mqttLib(); } catch (e) { st.textContent = 'Sem internet'; return; }
    cli = connectAny(b, (topic, msg) => {
      let j; try { j = JSON.parse(msg.toString()); } catch (e) { return; }
      if (!j || typeof j !== 'object') return;
      if (topic === pre + 'song') {
        if (!Array.isArray(j.lines) || typeof j.id !== 'string' || !/^(yt|sp):[\w-]+$/.test(j.id)) return;
        j.lines = j.lines.filter(l => Array.isArray(l)).map(l => [l[0] == null || !isFinite(l[0]) ? null : +l[0], String(l[1] == null ? '' : l[1]).slice(0, 500)]).slice(0, 2000);
        j.synced = !!j.synced && j.lines.every(l => l[0] != null);
        j.title = String(j.title || '').slice(0, 200);
        S = j; li = -2; drawSong();
      }
      if (topic === pre + 'clock') { if (!isFinite(j.t)) return; clk = { id: String(j.id || ''), t: +j.t, p: j.p ? 1 : 0, s: Math.max(0.25, Math.min(3, num(j.s, 1))), at: performance.now() }; }
      if (topic === pre + 'reply') { onReply(j); return; }
      if (topic === pre + 'queue') {
        if (!Array.isArray(j.list)) return;
        j.list = j.list.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id, t: String(x.t || 'Música').slice(0, 200), by: String(x.by || '').slice(0, 30), st: String(x.st || '') }));
        Q = j; const g = document.getElementById('gq'); if (g) g.innerHTML = qList(); $('#sg-q').textContent = 'Ver fila' + (Q.list.length ? ' (' + Q.list.length + ')' : ''); }
    }, s => { st.textContent = s === 'ok' ? 'Conectado' : 'Reconectando…'; if (s === 'ok') cli.subscribe(pre + '#', { qos: 1 }); });
    const drawSong = () => {
      $('#sg-title').textContent = S.title || 'Música';
      const box = $('#sg-lines');
      if (!S.lines.length) { box.innerHTML = '<p class="sgwait">Sem letra para esta música.</p>'; return; }
      box.innerHTML = S.lines.map((l, i) => `<p data-i="${i}"${l[1] ? '' : ' class="gap"'}>${esc(l[1])}</p>`).join('');
      window.scrollTo(0, 0);
    };
    let lock = null;
    const wl = async () => { if (!lock) { try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (e) {} } };
    wl(); document.addEventListener('click', wl); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wl(); });
    const loop = () => {
      requestAnimationFrame(loop);
      if (!S || !S.synced || !clk || clk.id !== S.id) return;
      const t = clk.t + (clk.p ? (performance.now() - clk.at) / 1000 * (clk.s || 1) + 0.15 : 0);
      let k = -1; for (let i = 0; i < S.lines.length && S.lines[i][0] <= t + 0.2; i++) k = i;
      if (k === li) return; li = k;
      document.querySelectorAll('#sg-lines p').forEach(p => { const i = +p.dataset.i; p.classList.toggle('on', i === k); p.classList.toggle('past', i < k); });
      const el = document.querySelector(`#sg-lines p[data-i="${k}"]`);
      if (el) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.3), behavior: 'smooth' });
    };
    requestAnimationFrame(loop);
  }

  /* ---------- telas ---------- */
  function show(v) { $('#home').hidden = v !== 'home'; $('#song').hidden = v !== 'song'; window.scrollTo(0, 0); }
  function renderAll() { updateKey(); updateListenBtn(); renderSheet(); lastCur = lastNxt = '#'; }
  async function renderLib() {
    const all = await store.all().catch(() => []);
    const byId = {}; all.forEach(s => { byId[s.id] = s; });
    let q = getQ().filter(id => byId[id]); setQ(q);
    $('#q-count').textContent = q.length ? q.length + (q.length > 1 ? ' músicas' : ' música') : '';
    $('#queue').innerHTML = q.length ? q.map((id, i) => { const s = byId[id]; return `<li><button class="open" data-id="${esc(id)}"><span>${i + 1}. ${esc(s.title || 'Buscando…')}${id === curQ ? ' · <b class="st">atual</b>' : ''}</span><small>${s.by ? 'pedida por ' + esc(s.by) + ' · ' : ''}${s.lyr ? 'letra ok' : 'sem letra'} · ${chordLabel(s)}</small></button><button class="mv" data-up="${i}" aria-label="Subir">&#8593;</button><button class="mv" data-rm="${i}" aria-label="Tirar da fila">&#215;</button></li>`; }).join('')
      : '<li class="empty">Fila vazia. Cole um link e toque em Pôr na fila, ou use + fila nas suas músicas.</li>';
    $('#q-roda').disabled = $('#q-shuffle').disabled = !q.length;
    $('#q-roda').textContent = curQ && q.indexOf(curQ) > 0 ? 'Continuar a roda' : 'Começar a roda';
    $('#q-prep').disabled = !all.length;
    const list = all.sort((a, b) => b.updated - a.updated);
    const ul = $('#lib');
    ul.innerHTML = list.length ? list.map(s => `<li><button class="open" data-id="${esc(s.id)}"><span>${esc(s.title || 'Sem título')}</span><small>${s.src === 'yt' ? 'YouTube' : 'Spotify'} · ${s.key ? 'tom ' + esc(C.keyName(s.key, s.tr, C.useFlats(s.key, s.tr))) + ' · ' : ''}${chordLabel(s)}</small></button><button class="mv" data-addq="${esc(s.id)}" aria-label="Pôr na fila">+</button><button class="ghost icon" data-del="${esc(s.id)}" aria-label="Apagar">&#215;</button></li>`).join('')
      : '<li class="empty">Nenhuma música ainda. Cole um link acima.</li>';
  }
  $('#queue').addEventListener('click', async e => {
    const o = e.target.closest('[data-id]'), up = e.target.closest('[data-up]'), rm = e.target.closest('[data-rm]');
    const q = getQ();
    if (up) { const i = +up.dataset.up; if (i > 0) { [q[i - 1], q[i]] = [q[i], q[i - 1]]; setQ(q); renderLib(); } return; }
    if (rm) { q.splice(+rm.dataset.rm, 1); setQ(q); renderLib(); return; }
    if (o) { const s = await store.get(o.dataset.id); if (s) openSong(s, false); }
  });
  $('#lib').addEventListener('click', async e => {
    const aq = e.target.closest('[data-addq]');
    if (aq) { const s = await store.get(aq.dataset.addq); if (s) enqueue(s); return; }
    const o = e.target.closest('[data-id]'), d = e.target.closest('[data-del]');
    if (o) { const s = await store.get(o.dataset.id); if (s) openSong(s, false); }
    if (d && await ask('Apagar música?', 'A cifra e as correções desta música vão embora.', 'Apagar')) { await store.del(d.dataset.del); renderLib(); }
  });

  $('#f-link').addEventListener('submit', e => { e.preventDefault(); openLink($('#link').value); });
  $('#b-paste').addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); $('#link').value = t; if (!parseLink(t).err) openLink(t); }
    catch (e) { toast('Não consegui ler a área de transferência. Segure no campo e cole.'); $('#link').focus(); }
  });
  $('#b-back').addEventListener('click', () => { if (prep) prep.stop = true; history.back(); });
  $('#b-queue').addEventListener('click', () => { addToQueue($('#link').value); $('#link').value = ''; });
  $('#q-prep').addEventListener('click', pegarCifras);
  // músicas da fila sem cifra: tenta sozinho ao abrir o app
  setTimeout(async () => { if (!$('#home').hidden) { for (const id of getQ()) { const s = await store.get(id).catch(() => null); if (s && s.chordSrc !== 'colada' && Date.now() - (s.webTried || 0) > 6 * 3600 * 1000) webAsk(id); } } }, 3000);
  $('#q-roda').addEventListener('click', startQueueRoda);
  $('#q-mirror').addEventListener('click', () => mirrorStart(false));
  // espelhar também com a tela inicial aberta: publica a fila
  setInterval(() => { if (mirror && mirror.ok && (!song || $('#song').hidden)) { const qk = getQ().join(',') + '|' + curQ; if (qk !== mirror.qKey) { mirror.qKey = qk; pubQueue(); } } }, 1500);
  $('#b-mirror').addEventListener('click', () => mirrorStart(false));
  $('#b-cifra').addEventListener('click', cifraModal);
  $('#b-redo').addEventListener('click', () => {
    const inQ = getQ().includes(song.id);
    modal(`<h3>Refazer os acordes</h3><p>Apaga a cifra e a pulsação desta música, inclusive as correções feitas à mão, e o app aprende de novo do zero.</p>
      <div class="res"><button data-a="now">Apagar e ouvir agora neste celular</button>${inQ ? '<button data-a="prep">Apagar e deixar para o celular preparador</button>' : ''}</div>
      <div class="acts"><button class="ghost" data-a="x">Cancelar</button></div>`,
      (b, close) => {
        const wipe = () => { stopListen(); song.frames = {}; song.onset = {}; song.chords = []; song.grid = null; song.key = null; song.edited = false; song.barAdj = null; song.cov = null; song.learnRate = 1; song.chordSrc = ''; song.paste = null; song.learnFail = false; save(); renderAll(); $('#s-sub').textContent = subText(); queueChanged(); };
        b.querySelector('[data-a=x]').onclick = close;
        b.querySelector('[data-a=now]').onclick = () => { close(); wipe(); if (player) { player.seek(0); startListen(); } };
        const p = b.querySelector('[data-a=prep]'); if (p) p.onclick = () => { close(); wipe(); toast('Cifra apagada. O preparador vai ouvir esta música de novo.', 4000); };
      });
  });
  $('#b-addq').addEventListener('click', () => { save(); enqueue(song); });
  $('#q-shuffle').addEventListener('click', shuffleQueue);
  $('#r-more').addEventListener('click', rodaMore);
  $('#r-nextsong').addEventListener('click', nextInQueue);
  window.addEventListener('popstate', async () => { if (prep) prep.stop = true; if (!$('#song').hidden) { await closeSong(); show('home'); renderLib(); } });
  $('#b-listen').addEventListener('click', () => (listen ? stopListen() : startListen()));
  $('#b-up').addEventListener('click', () => transpose(1));
  $('#b-down').addEventListener('click', () => transpose(-1));
  $('#b-simple').addEventListener('click', () => { song.simple = !song.simple; save(); renderAll(); });
  $('#b-edit').addEventListener('click', () => setMode(mode === 'edit' ? 'normal' : 'edit'));
  $('#b-sync').addEventListener('click', () => setMode('sync'));
  $('#b-mark').addEventListener('click', () => { if (!song.lyr) { toast('Escolha uma letra primeiro.'); return; } setMode('mark'); });
  $('#b-lyr').addEventListener('click', pickLyrics);
  $('#b-roda').addEventListener('click', () => enterRoda(false));
  $('#r-play').addEventListener('click', rodaToggle);
  $('#x-play').addEventListener('click', () => { if (!player) return; player.playing() ? player.pause() : player.play(); });
  $('#x-back').addEventListener('click', () => { if (player) { player.seek(player.getTime() - 1); lastLine = -2; } });
  $('#x-fwd').addEventListener('click', () => { if (player) { player.seek(player.getTime() + 1); lastLine = -2; } });
  $('#r-slow').addEventListener('click', () => rodaSpeed(-0.05));
  $('#r-fast').addEventListener('click', () => rodaSpeed(0.05));
  $('#r-exit').addEventListener('click', exitRoda);

  /* ---------- início ---------- */
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (isIOS) $('#hint').innerHTML = standalone ? 'No iPhone, copie o link no app do YouTube ou do Spotify (Compartilhar, Copiar link) e toque em Colar.'
    : 'Para instalar no iPhone: abra no Safari, toque em Compartilhar e depois em <b>Adicionar à Tela de Início</b>. Para trazer músicas, copie o link no YouTube ou Spotify e toque em Colar.';
  const qs0 = new URLSearchParams(location.search);
  if (!qs0.get('sala')) { renderLib(); requestAnimationFrame(tick); }
  const qs = new URLSearchParams(location.search);
  const shared = [qs.get('url'), qs.get('text'), qs.get('title')].filter(Boolean).join(' ');
  if (!qs.get('sala')) { let f = null; try { f = JSON.parse(localStorage.getItem('kc-prep') || 'null'); } catch (e) {} if (f && typeof f.code === 'string') { preparerMode(f.code.replace(/[^a-z0-9]/gi, ''), Math.min(1, +f.b || 0)); return; } }
  if (qs.get('sala') && qs.has('prep')) { preparerMode(qs.get('sala').replace(/[^a-z0-9]/gi, ''), Math.min(1, +qs.get('b') || 0)); return; }
  if (qs.get('sala')) { singerMode(qs.get('sala').replace(/[^a-z0-9]/gi, ''), Math.min(1, +qs.get('b') || 0)); return; }
  // o espelhamento volta sozinho se estava ligado
  try { if (localStorage.getItem('kc-mirror') === '1') mirrorStart(true); } catch (e) {}
  if (shared) {
    history.replaceState(null, '', location.pathname); $('#link').value = shared;
    if (getQ().length) modal(`<h3>Música recebida</h3><div class="acts"><button class="ghost" data-a="o">Abrir agora</button><button class="primary" data-a="q">Pôr na fila</button></div>`,
      (b, close) => { b.querySelector('[data-a=o]').onclick = () => { close(); openLink(shared); }; b.querySelector('[data-a=q]').onclick = () => { close(); addToQueue(shared); $('#link').value = ''; }; });
    else openLink(shared);
  }
  if (qs.has('demo')) { window.__demo = s => openSong(s, false); window.__err = playerError; window.__q = setQ; }
})();
