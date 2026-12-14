/* Karaokê do cavaco — interface */
(function () {
  'use strict';
  const C = window.Core;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmt = t => { t = Math.max(0, Math.round(t || 0)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

  /* ---------- armazenamento (IndexedDB) ---------- */
  const store = (() => {
    let p;
    const db = () => p || (p = new Promise((res, rej) => {
      const r = indexedDB.open('karaoke-cavaco', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = (mode, fn) => db().then(d => new Promise((res, rej) => {
      const t = d.transaction('songs', mode); const r = fn(t.objectStore('songs'));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    }));
    return { get: id => tx('readonly', s => s.get(id)), put: o => tx('readwrite', s => s.put(o)), del: id => tx('readwrite', s => s.delete(id)), all: () => tx('readonly', s => s.getAll()) };
  })();

  /* ---------- estado ---------- */
  let song = null, player = null, mode = 'normal', results = [];
  const roda = { on: false, playing: false, base: 0, start: 0, speed: 1, lock: null };
  let listen = null;
  let markIdx = 0;
  let lastLine = -2, lastCur = '', lastNxt = '', userScrollAt = 0, model = null;

  let saveT = 0;
  function save() { if (!song) return; clearTimeout(saveT); saveT = setTimeout(() => { song.updated = Date.now(); store.put(song).catch(() => toast('Não consegui salvar no celular.')); }, 400); }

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
    let m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:\S*?&)?v=|shorts\/|embed\/|live\/|v\/))([\w-]{11})/);
    if (m) return { src: 'yt', vid: m[1], id: 'yt:' + m[1] };
    m = u.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/) || u.match(/spotify:track:([A-Za-z0-9]{22})/);
    if (m) return { src: 'sp', vid: m[1], id: 'sp:' + m[1] };
    if (/spotify\.com\/(?:intl-[a-z-]+\/)?(album|playlist|artist)/.test(u)) return { err: 'Esse link é de álbum, playlist ou artista. Cole o link de uma música.' };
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
        getTime: () => (p.getCurrentTime ? p.getCurrentTime() : 0),
        playing: () => !!p.getPlayerState && p.getPlayerState() === 1,
        seek: t => p.seekTo(Math.max(0, t), true),
        play: () => p.playVideo(), pause: () => p.pauseVideo(),
        duration: () => (p.getDuration ? p.getDuration() : 0),
        meta: () => { const d = p.getVideoData ? p.getVideoData() : {}; return { title: d.title || '', author: d.author || '' }; },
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
    const why = YT_ERR[code] || 'o YouTube recusou tocar (código ' + code + ')';
    modal(`<h3>O vídeo não toca aqui</h3><p>Motivo: ${esc(why)} (código ${esc(code)}).</p>
      <p>Você pode tocar a música em outro aparelho, ou no app do YouTube, enquanto o Karaokê do cavaco escuta pelo microfone. Ou pode colar outro link da mesma música: versões ao vivo, de áudio ou de canais menores costumam liberar.</p>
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
        try { const r = await fetch('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + s.vid)); if (r.ok) j = await r.json(); } catch (e) {}
        if (!j) { const r = await fetch('https://noembed.com/embed?url=' + encodeURIComponent('https://open.spotify.com/track/' + s.vid)); if (r.ok) j = await r.json(); }
        if (j && j.title) return { title: j.title, author: '' };
      } else {
        const r = await fetch('https://noembed.com/embed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + s.vid));
        if (r.ok) { const j = await r.json(); if (j.title) return { title: j.title, author: j.author_name || '' }; }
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
    const r = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent(q));
    if (!r.ok) throw new Error('lrclib ' + r.status);
    const j = await r.json();
    return Array.isArray(j) ? j.filter(x => !x.instrumental && (x.syncedLyrics || x.plainLyrics)) : [];
  }
  function rank(list, dur) {
    return list.map((x, i) => ({ x, s: (x.syncedLyrics ? 0 : 60) + (dur ? Math.abs((x.duration || 0) - dur) : i * 2) }))
      .sort((a, b) => a.s - b.s).map(o => o.x);
  }
  function applyLyrics(x) {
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
    parts.push(song.chords.length ? song.chords.length + ' acordes' : 'acordes ainda não ouvidos');
    return parts.join(' · ');
  }

  /* ---------- abrir música ---------- */
  async function openLink(raw) {
    const p = parseLink(raw);
    if (p.err) { toast(p.err, 5000); return; }
    let s = await store.get(p.id).catch(() => null);
    if (!s) s = { id: p.id, src: p.src, vid: p.vid, title: '', query: '', lyr: null, offset: 0, chords: [], key: null, tr: 0, simple: false, frames: {}, edited: false, dur: 0, updated: Date.now() };
    await openSong(s, true);
  }
  async function openSong(s, fresh) {
    await closeSong();
    song = s; mode = 'normal'; results = [];
    show('song');
    $('#s-title').textContent = song.title || 'Carregando…';
    $('#s-sub').textContent = subText();
    const box = $('#playerbox');
    box.className = 'playerbox ' + song.src;
    box.innerHTML = '<div id="player"></div>';
    box.hidden = !!song.ext; $('#extbar').hidden = !song.ext;
    renderAll();
    history.pushState({ v: 'song' }, '', '#musica');
    // player
    const pp = (song.ext ? Promise.resolve(makeExt()) : song.src === 'yt' ? makeYT(song.vid) : makeSP(song.vid)).then(pl => { if (!player || player.kind !== 'ext') player = pl; onMediaState(); updExt(); return pl; })
      .catch(() => { toast('Não consegui carregar o player. Confira a internet.', 5000); return null; });
    // título e letra
    if (!song.title || (!song.lyr && fresh)) {
      let m = await fetchMeta(song);
      if (!m && song.src === 'yt') { const pl = await pp; if (pl) { await new Promise(r => setTimeout(r, 600)); m = pl.meta(); } }
      if (m && m.title) { song.title = C.cleanTitle(m.title) || m.title; $('#s-title').textContent = song.title; save(); }
      if (!song.lyr) {
        if (m && m.title) await findLyrics(makeQuery(m.title, m.author), true);
        else { $('#s-title').textContent = song.title || 'Música'; pickLyrics(); }
      }
    }
    $('#s-title').textContent = song.title || 'Música';
  }
  async function closeSong() {
    stopListen();
    exitRoda();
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
    if (!song.chords.length) h += `<p class="note">Os acordes aparecem depois que o app ouvir a música. Toque em <b>Ouvir acordes</b>, deixe o volume alto e o celular perto do alto-falante. Dá para ouvir só um trecho e completar depois.</p>`;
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
  function tick() {
    requestAnimationFrame(tick);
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
    if (player && player.kind === 'ext') { const s = fmt(t); if ($('#x-time').textContent !== s) $('#x-time').textContent = s; }
  }
  ['touchmove', 'wheel'].forEach(ev => window.addEventListener(ev, () => { userScrollAt = Date.now(); }, { passive: true }));

  /* ---------- ouvir acordes (microfone) ---------- */
  async function startListen() {
    if (!player) { toast('Espere o player carregar.'); return; }
    if (song.edited && !(await ask('Ouvir de novo?', 'Ouvir de novo refaz os acordes e apaga as correções que você fez à mão.', 'Ouvir'))) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Este navegador não deixa usar o microfone.'); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) { toast('Sem permissão para o microfone. Libere nas configurações do site.', 5000); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser(); an.fftSize = 16384; an.smoothingTimeConstant = 0; src.connect(an);
    const buf = new Float32Array(an.frequencyBinCount);
    song.edited = false;
    listen = { ctx, stream, an, recent: [], live: null, n: 0, timer: 0, dec: 0 };
    listen.timer = setInterval(() => {
      if (!player || !player.playing()) return;
      an.getFloatFrequencyData(buf);
      const f = C.chromaFromSpectrum(buf, ctx.sampleRate, an.fftSize);
      const t = player.getTime() - 0.3; // janela de análise + atraso do microfone
      if (t < 0) return;
      song.frames[Math.round(t * 10)] = [Math.round(f.e * 1e5) / 1e5].concat(f.c.map(x => Math.round(x * 1000) / 1000));
      listen.recent.push(f.c); if (listen.recent.length > 8) listen.recent.shift();
      listen.live = C.quickChord(listen.recent);
      listen.n++;
      if (listen.n % 30 === 0) analyze();
      updateListenBtn();
    }, 100);
    $('#b-listen').classList.add('rec');
    updateListenBtn();
    if (!player.playing() && player.kind !== 'ext') player.play();
    if (player.kind === 'ext' && !player.playing()) toast('Dê o play no outro aparelho e aperte Começar.', 5000); else toast('Ouvindo. Volume alto e celular perto do som. Toque de novo para parar.', 5000);
  }
  function stopListen() {
    if (!listen) return;
    clearInterval(listen.timer);
    listen.stream.getTracks().forEach(t => t.stop());
    listen.ctx.close().catch(() => {});
    listen = null;
    $('#b-listen').classList.remove('rec');
    if (song) { analyze(); updateListenBtn(); }
  }
  function coverage() {
    const n = Object.keys(song.frames || {}).length;
    return song.dur ? Math.min(100, Math.round(n / (song.dur * 10) * 100)) : 0;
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
        picker('Corrigir acorde', song.chords[k], c => { song.chords[k].r = c.r; song.chords[k].q = c.q; song.edited = true; save(); renderSheet(); },
          () => { song.chords.splice(k, 1); song.edited = true; save(); renderSheet(); });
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
  async function enterRoda() {
    stopListen();
    roda.on = true; roda.playing = false; roda.base = player ? player.getTime() : 0; roda.start = performance.now();
    if (player && player.playing()) player.pause();
    document.body.classList.add('roda'); $('#rodabar').hidden = false; updRoda();
    try { roda.lock = await navigator.wakeLock.request('screen'); } catch (e) {}
    lastLine = -2;
  }
  function exitRoda() {
    if (!roda.on) return;
    roda.on = false; document.body.classList.remove('roda'); $('#rodabar').hidden = true;
    if (roda.lock) { roda.lock.release().catch(() => {}); roda.lock = null; }
  }
  function updRoda() { $('#r-play').textContent = roda.playing ? 'Pausar' : 'Tocar'; $('#r-speed').textContent = Math.round(roda.speed * 100) + '%'; }
  function rodaToggle() { roda.base = now(); roda.start = performance.now(); roda.playing = !roda.playing; updRoda(); }
  function rodaSpeed(d) { roda.base = now(); roda.start = performance.now(); roda.speed = Math.max(0.5, Math.min(1.5, Math.round((roda.speed + d) * 100) / 100)); updRoda(); }
  document.addEventListener('visibilitychange', async () => { if (roda.on && document.visibilityState === 'visible' && !roda.lock) { try { roda.lock = await navigator.wakeLock.request('screen'); } catch (e) {} } });

  /* ---------- telas ---------- */
  function show(v) { $('#home').hidden = v !== 'home'; $('#song').hidden = v !== 'song'; window.scrollTo(0, 0); }
  function renderAll() { updateKey(); updateListenBtn(); renderSheet(); lastCur = lastNxt = '#'; }
  async function renderLib() {
    const list = (await store.all().catch(() => [])).sort((a, b) => b.updated - a.updated);
    const ul = $('#lib');
    ul.innerHTML = list.length ? list.map(s => `<li><button class="open" data-id="${esc(s.id)}"><span>${esc(s.title || 'Sem título')}</span><small>${s.src === 'yt' ? 'YouTube' : 'Spotify'} · ${s.key ? 'tom ' + esc(C.keyName(s.key, s.tr, C.useFlats(s.key, s.tr))) : 'sem acordes'}${s.chords && s.chords.length ? ' · ' + s.chords.length + ' acordes' : ''}</small></button><button class="ghost icon" data-del="${esc(s.id)}" aria-label="Apagar">&#215;</button></li>`).join('')
      : '<li class="empty">Nenhuma música ainda. Cole um link acima.</li>';
  }
  $('#lib').addEventListener('click', async e => {
    const o = e.target.closest('[data-id]'), d = e.target.closest('[data-del]');
    if (o) { const s = await store.get(o.dataset.id); if (s) openSong(s, false); }
    if (d && await ask('Apagar música?', 'A cifra e as correções desta música vão embora.', 'Apagar')) { await store.del(d.dataset.del); renderLib(); }
  });

  $('#f-link').addEventListener('submit', e => { e.preventDefault(); openLink($('#link').value); });
  $('#b-paste').addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); $('#link').value = t; if (!parseLink(t).err) openLink(t); }
    catch (e) { toast('Não consegui ler a área de transferência. Segure no campo e cole.'); $('#link').focus(); }
  });
  $('#b-back').addEventListener('click', () => history.back());
  window.addEventListener('popstate', async () => { if (!$('#song').hidden) { await closeSong(); show('home'); renderLib(); } });
  $('#b-listen').addEventListener('click', () => (listen ? stopListen() : startListen()));
  $('#b-up').addEventListener('click', () => transpose(1));
  $('#b-down').addEventListener('click', () => transpose(-1));
  $('#b-simple').addEventListener('click', () => { song.simple = !song.simple; save(); renderAll(); });
  $('#b-edit').addEventListener('click', () => setMode(mode === 'edit' ? 'normal' : 'edit'));
  $('#b-sync').addEventListener('click', () => setMode('sync'));
  $('#b-mark').addEventListener('click', () => { if (!song.lyr) { toast('Escolha uma letra primeiro.'); return; } setMode('mark'); });
  $('#b-lyr').addEventListener('click', pickLyrics);
  $('#b-roda').addEventListener('click', enterRoda);
  $('#r-play').addEventListener('click', rodaToggle);
  $('#x-play').addEventListener('click', () => { if (!player) return; player.playing() ? player.pause() : player.play(); });
  $('#x-back').addEventListener('click', () => { if (player) { player.seek(player.getTime() - 1); lastLine = -2; } });
  $('#x-fwd').addEventListener('click', () => { if (player) { player.seek(player.getTime() + 1); lastLine = -2; } });
  $('#r-slow').addEventListener('click', () => rodaSpeed(-0.05));
  $('#r-fast').addEventListener('click', () => rodaSpeed(0.05));
  $('#r-exit').addEventListener('click', exitRoda);

  /* ---------- início ---------- */
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  renderLib();
  requestAnimationFrame(tick);
  const qs = new URLSearchParams(location.search);
  const shared = [qs.get('url'), qs.get('text'), qs.get('title')].filter(Boolean).join(' ');
  if (shared) { history.replaceState(null, '', location.pathname); $('#link').value = shared; openLink(shared); }
  if (qs.has('demo')) { window.__demo = s => openSong(s, false); window.__err = playerError; }
})();
