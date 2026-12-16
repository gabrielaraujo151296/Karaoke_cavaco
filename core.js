/* Núcleo: acordes, croma, decodificação, tom, digitações do cavaco (D G B D), LRC */
(function (root) {
  'use strict';
  const SH = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FL = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const QUAL = { '': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10], 'm7': [0, 3, 7, 10], 'dim': [0, 3, 6] };
  const QPRIOR = { '': 1, 'm': 1, '7': 0.975, 'm7': 0.96, 'dim': 0.9 };
  const QLIST = Object.keys(QUAL);
  const TUNING = [50, 55, 59, 62]; // D3 G3 B3 D4 (4ª → 1ª corda)

  const mod = (a, n) => ((a % n) + n) % n;
  function norm(v) { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map(x => x / s); }
  function dot(a, b) { let s = 0; for (let i = 0; i < 12; i++) s += a[i] * b[i]; return s; }

  // Tons com bemol (maior): F Bb Eb Ab Db Gb
  const FLAT_KEYS = new Set([5, 10, 3, 8, 1]); // F Bb Eb Ab Db (F# fica com sustenido, como nas cifras de samba)
  function useFlats(key, transpose) {
    if (!key) return false;
    const r = mod(key.r + (transpose || 0) + (key.minor ? 3 : 0), 12);
    return FLAT_KEYS.has(r);
  }
  function noteName(r, flats) { return (flats ? FL : SH)[mod(r, 12)]; }
  function chordName(c, transpose, flats, simple) {
    if (!c || c.r < 0) return '';
    let q = c.q;
    if (simple) q = q === '7' ? '' : q === 'm7' ? 'm' : q;
    return noteName(c.r + (transpose || 0), flats) + (q === 'dim' ? '°' : q);
  }
  function keyName(key, transpose, flats) {
    if (!key) return '?';
    return noteName(key.r + (transpose || 0), flats) + (key.minor ? 'm' : '');
  }

  // Modelo de acorde com harmônicos (3º harmônico = quinta, 5º = terça maior)
  function template(r, q) {
    const t = new Array(12).fill(0);
    for (const iv of QUAL[q]) { const p = (r + iv) % 12; t[p] += 1; t[(p + 7) % 12] += 0.3; t[(p + 4) % 12] += 0.12; }
    return norm(t);
  }
  const STATES = [];
  for (let r = 0; r < 12; r++) for (const q of QLIST) STATES.push({ r, q, tpl: template(r, q), prior: QPRIOR[q] });

  // Croma a partir do espectro em dB (AnalyserNode.getFloatFrequencyData)
  function chromaFromSpectrum(db, sampleRate, fftSize) {
    const binHz = sampleRate / fftSize;
    const notes = new Float32Array(128);
    const k0 = Math.max(1, Math.ceil(70 / binHz)), k1 = Math.min(db.length - 1, Math.floor(2100 / binHz));
    let energy = 0;
    for (let k = k0; k <= k1; k++) {
      const a = Math.pow(10, db[k] / 20);
      energy += a * a;
      const m = 69 + 12 * Math.log2((k * binHz) / 440);
      const n = Math.round(m), d = Math.abs(m - n);
      if (d > 0.4) continue;
      const v = a * Math.cos((d / 0.4) * Math.PI / 2);
      if (v > notes[n]) notes[n] = v; // pico por semitom (independe da densidade de bins)
    }
    // tira o piso de ruído (mediana) e soma por classe de altura
    const lo = Math.round(69 + 12 * Math.log2(70 / 440)), hi = Math.round(69 + 12 * Math.log2(2100 / 440));
    const vals = []; for (let n = lo; n <= hi; n++) vals.push(notes[n]);
    vals.sort((a, b) => a - b);
    const floor = vals[Math.floor(vals.length / 2)] || 0;
    const c = new Array(12).fill(0);
    for (let n = lo; n <= hi; n++) {
      const v = notes[n] - floor * 1.2;
      if (v > 0) c[n % 12] += Math.sqrt(v);
    }
    return { c: norm(c), e: Math.sqrt(energy) };
  }

  // Krumhansl-Schmuckler
  const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  function corr(a, b) {
    const ma = a.reduce((s, x) => s + x, 0) / 12, mb = b.reduce((s, x) => s + x, 0) / 12;
    let n = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
    return n / (Math.sqrt(da * db) || 1);
  }
  function estimateKey(chroma) {
    let best = { r: 0, minor: false, s: -2 };
    for (let r = 0; r < 12; r++) {
      const rot = i => chroma[(i + r) % 12];
      const v = Array.from({ length: 12 }, (_, i) => rot(i));
      const sM = corr(v, KMAJ), sm = corr(v, KMIN);
      if (sM > best.s) best = { r, minor: false, s: sM };
      if (sm > best.s) best = { r, minor: true, s: sm };
    }
    return { r: best.r, minor: best.minor };
  }
  // acordes "esperados" num tom maior (inclui dominantes secundárias, comuns no samba)
  function diatonicSet(key) {
    const I = key.minor ? mod(key.r + 3, 12) : key.r;
    const set = new Set();
    const add = (iv, q) => set.add(mod(I + iv, 12) + q);
    add(0, ''); add(2, 'm'); add(4, 'm'); add(5, ''); add(7, ''); add(9, 'm'); add(11, 'dim');
    add(2, 'm7'); add(4, 'm7'); add(9, 'm7'); add(7, '7');
    add(9, '7'); add(11, '7'); add(0, '7'); add(2, '7'); add(4, '7'); // V7/ii V7/iii V7/IV V7/V V7/vi
    add(5, 'm'); add(11, 'm7'); // iv emprestado, iiø aproximado
    return set;
  }

  // Decodificação tipo Viterbi sobre os quadros {t, c, e}
  function decode(frames, opt) {
    opt = Object.assign({ beta: 22, switchCost: 4.5, minDur: 0.6, bonus: 0.025 }, opt || {});
    frames = frames.filter(f => f && f.c).sort((a, b) => a.t - b.t);
    if (!frames.length) return { chords: [], key: null };
    const es = frames.map(f => f.e).sort((a, b) => a - b);
    const eMed = es[Math.floor(es.length / 2)] || 0;
    const voiced = frames.map(f => f.e > eMed * 0.12);
    const sum = new Array(12).fill(0);
    frames.forEach((f, i) => { if (voiced[i]) for (let k = 0; k < 12; k++) sum[k] += f.c[k]; });
    const key = estimateKey(sum);
    const dia = diatonicSet(key);
    const S = STATES.length, NS = S; // índice S = sem acorde
    const T = frames.length;
    const back = new Array(T);
    let prev = new Float64Array(S + 1);
    const em = (i, s) => {
      if (s === NS) return voiced[i] ? 0.25 * opt.beta : 1.0 * opt.beta;
      if (!voiced[i]) return 0;
      const st = STATES[s];
      let sc = dot(frames[i].c, st.tpl) * st.prior;
      if (dia.has(st.r + st.q)) sc += opt.bonus;
      return sc * opt.beta;
    };
    for (let s = 0; s <= S; s++) prev[s] = em(0, s);
    for (let i = 1; i < T; i++) {
      let bi = 0; for (let s = 1; s <= S; s++) if (prev[s] > prev[bi]) bi = s;
      const gap = frames[i].t - frames[i - 1].t;
      const sw = gap > 1.5 ? 0 : opt.switchCost; // salto na reprodução: sem custo de troca
      const cur = new Float64Array(S + 1), bk = new Int16Array(S + 1);
      for (let s = 0; s <= S; s++) {
        const stay = prev[s], move = prev[bi] - sw;
        if (stay >= move) { cur[s] = stay; bk[s] = s; } else { cur[s] = move; bk[s] = bi; }
        cur[s] += em(i, s);
      }
      back[i] = bk; prev = cur;
    }
    let s = 0; for (let k = 1; k <= S; k++) if (prev[k] > prev[s]) s = k;
    const path = new Array(T); path[T - 1] = s;
    for (let i = T - 1; i > 0; i--) { s = back[i][s]; path[i - 1] = s; }
    // segmentos
    let segs = [];
    for (let i = 0; i < T; i++) {
      const st = path[i] === NS ? { r: -1, q: '' } : STATES[path[i]];
      const last = segs[segs.length - 1];
      if (last && last.r === st.r && last.q === st.q && frames[i].t - last.end < 1.5) last.end = frames[i].t + 0.1;
      else segs.push({ t: frames[i].t, end: frames[i].t + 0.1, r: st.r, q: st.q });
    }
    // remove segmentos curtos
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        if (segs[i].end - segs[i].t < opt.minDur && segs.length > 1) {
          const j = i > 0 ? i - 1 : i + 1;
          if (j < i) segs[j].end = segs[i].end; else segs[j].t = segs[i].t;
          segs.splice(i, 1); changed = true; break;
        }
      }
      for (let i = 1; i < segs.length; i++) {
        if (segs[i].r === segs[i - 1].r && segs[i].q === segs[i - 1].q) { segs[i - 1].end = segs[i].end; segs.splice(i, 1); changed = true; break; }
      }
    }
    const chords = segs.map(g => ({ t: Math.round(g.t * 10) / 10, r: g.r, q: g.q }));
    return { chords, key };
  }

  // Acorde instantâneo (para mostrar ao vivo enquanto escuta)
  function quickChord(cs) {
    if (!cs.length) return null;
    const c = new Array(12).fill(0);
    cs.forEach(x => { for (let k = 0; k < 12; k++) c[k] += x[k]; });
    const v = norm(c);
    let best = null, bs = -1;
    for (const st of STATES) { const s = dot(v, st.tpl) * st.prior; if (s > bs) { bs = s; best = st; } }
    return { r: best.r, q: best.q };
  }

  // Digitações no cavaquinho (D G B D), geradas para qualquer acorde
  const VCACHE = {};
  function voicing(r, q) {
    const id = r + q; if (VCACHE[id]) return VCACHE[id];
    const ivs = QUAL[q];
    const tones = ivs.map(i => (r + i) % 12);
    const need = q === 'dim' ? tones : q.endsWith('7') ? [tones[0], tones[1], tones[3]] : tones;
    let best = null, bs = 1e9;
    for (let base = 1; base <= 10; base++) {
      const opts = TUNING.map(o => {
        const a = [];
        for (let f = 0; f <= base + 3; f++) {
          if (f > 0 && f < base) continue;
          if (tones.includes((o + f) % 12)) a.push(f);
        }
        return a;
      });
      for (const a of opts[0]) for (const b of opts[1]) for (const c of opts[2]) for (const d of opts[3]) {
        const fr = [a, b, c, d];
        const pcs = fr.map((f, i) => (TUNING[i] + f) % 12);
        let ok = need.every(n => pcs.includes(n));
        let rootless = false;
        if (!ok && q === '7') { ok = [tones[1], tones[2], tones[3]].every(n => pcs.includes(n)); rootless = ok; }
        if (!ok) continue;
        const pressed = fr.filter(f => f > 0);
        const mx = pressed.length ? Math.max(...pressed) : 0, mn = pressed.length ? Math.min(...pressed) : 0;
        if (mx - mn > 3) continue;
        let sc = mx + (mx - mn) * 0.6 + (pcs[0] === r ? 0 : 0.8) + (rootless ? 2.5 : 0);
        const fingers = new Set(pressed).size === 1 && pressed.length > 2 ? 1 : pressed.length;
        sc += fingers * 0.15;
        if (fr.includes(0) && mx >= 4) sc += 1.5;
        if (sc < bs) { bs = sc; best = fr; }
      }
    }
    VCACHE[id] = best;
    return best;
  }

  // LRC: "[mm:ss.xx] texto"
  function parseLRC(txt) {
    const out = [];
    for (const raw of String(txt || '').split(/\r?\n/)) {
      const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      if (!tags.length) continue;
      const text = raw.replace(/\[[^\]]*\]/g, '').trim();
      for (const m of tags) out.push({ t: +m[1] * 60 + +m[2], text });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  function cleanTitle(s) {
    return String(s || '')
      .replace(/\(.*?\)|\[.*?\]|【.*?】/g, ' ')
      .replace(/[|｜].*$/, ' ')
      .replace(/\b(official|oficial|clipe|music video|v[ií]deo ?clipe|v[ií]deo|lyrics?|letra|ao vivo|live|[aá]udio|hd|4k|visualizer|dvd)\b/gi, ' ')
      .replace(/\s+(ft\.?|feat\.?|part\.?|participa[cç][aã]o)\s.*$/i, ' ')
      .replace(/["“”]/g, '')
      .replace(/\s+/g, ' ').replace(/\s*-\s*$/, '').trim();
  }


  // ---------- pulsação e compassos ----------
  // onset: { índice (1/50 s) : força }. Devolve batidas (s), bpm e fase do 1º tempo.
  function beatTrack(onset, chords) {
    const keys = Object.keys(onset || {}).map(Number);
    if (keys.length < 50 * 15) return null;
    const n = Math.max(...keys) + 1, FS = 50;
    const o = new Float32Array(n), has = new Uint8Array(n);
    for (const k of keys) { o[k] = onset[k]; has[k] = 1; }
    // tira a média local e normaliza
    const w = 25; let acc = 0; const m = new Float32Array(n);
    for (let i = 0; i < n; i++) { acc += o[i]; if (i >= w) acc -= o[i - w]; m[i] = acc / Math.min(i + 1, w); }
    let s2 = 0, c = 0;
    for (let i = 0; i < n; i++) { o[i] = has[i] ? Math.max(0, o[i] - m[i]) : 0; if (has[i]) { s2 += o[i] * o[i]; c++; } }
    const sd = Math.sqrt(s2 / Math.max(1, c)) || 1;
    for (let i = 0; i < n; i++) o[i] /= sd;
    // autocorrelação 60–180 bpm, com preferência perto de 100
    const ac = L => { let s = 0, k = 0; for (let i = 0; i + L < n; i++) if (has[i] && has[i + L]) { s += o[i] * o[i + L]; k++; } return k ? s / k : 0; };
    let bestL = 0, bs = -1e9;
    for (let L = Math.round(FS * 60 / 180); L <= Math.round(FS * 60 / 60); L++) {
      const bpm = FS * 60 / L;
      const wt = Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.8) ** 2);
      const sc = wt * (ac(L) + 0.5 * ac(2 * L) + 0.25 * ac(4 * L));
      if (sc > bs) { bs = sc; bestL = L; }
    }
    if (!bestL) return null;
    const P = bestL;
    // programação dinâmica (rastreador de batidas de Ellis)
    const score = new Float32Array(n), prev = new Int32Array(n).fill(-1), alpha = 60;
    for (let i = 0; i < n; i++) {
      let best = 0, bi = -1;
      for (let j = i - 2 * P; j <= i - Math.round(P / 2); j++) {
        if (j < 0) continue;
        const v = score[j] - alpha * Math.log((i - j) / P) ** 2;
        if (v > best || bi < 0) { best = v; bi = j; }
      }
      score[i] = o[i] + (bi >= 0 ? best : 0); prev[i] = bi;
    }
    let end = n - 1, be = -1e9;
    for (let i = Math.max(0, n - P); i < n; i++) if (score[i] > be) { be = score[i]; end = i; }
    const beats = [];
    for (let i = end; i >= 0; i = prev[i]) { beats.push(i / FS); if (prev[i] < 0) break; }
    beats.reverse();
    // 1º tempo: as trocas de acorde caem mais no 1º (e no 3º) tempo do compasso
    let ph = 0;
    if (chords && chords.length > 2) {
      const pos = new Array(4).fill(0);
      for (const ch of chords) {
        let bi = 0, bd = 1e9;
        for (let i = 0; i < beats.length; i++) { const d = Math.abs(beats[i] - ch.t); if (d < bd) { bd = d; bi = i; } }
        if (bd < 0.4 * P / FS) pos[bi % 4] += 1;
      }
      let bsc = -1;
      for (let p = 0; p < 4; p++) { const sc = pos[p] + 0.45 * pos[(p + 2) % 4]; if (sc > bsc) { bsc = sc; ph = p; } }
    }
    return { beats: beats.map(b => Math.round(b * 1000) / 1000), bpm: Math.round(FS * 60 / P), ph };
  }

  // Compassos com até 2 acordes cada. opt: { bpb: tempos por compasso, shift: ajuste manual em tempos }
  function buildBars(chords, grid, dur, opt) {
    if (!grid || !grid.beats || grid.beats.length < 8) return null;
    opt = opt || {};
    const bpb = opt.bpb === 2 ? 2 : 4;
    const B = grid.beats, P = (B[B.length - 1] - B[0]) / (B.length - 1);
    const beats = B.slice();
    while (beats[0] - P > -P * 0.5) beats.unshift(beats[0] - P);
    const end = Math.max(dur || 0, B[B.length - 1]);
    while (beats[beats.length - 1] + P < end + P * bpb) beats.push(beats[beats.length - 1] + P);
    // o acorde é percebido um pouco depois da troca real: compensa antes de encaixar na batida
    const LAG = opt.lag != null ? opt.lag : Math.min(0.25, P * 0.35);
    // 1) acorde-fantasma (menos de 1 tempo) some: fica o anterior
    const minDur = P * (opt.minBeats != null ? opt.minBeats : 1);
    // tira primeiro o mais curto, junta vizinhos iguais e repete (assim o acorde certo ao lado do fantasma não some junto)
    let clean = [];
    for (const c of chords) { const l = clean[clean.length - 1]; if (!(l && l.r === c.r && l.q === c.q)) clean.push(c); }
    for (let guard = 0; guard < 2000; guard++) {
      let wi = -1, wd = minDur;
      for (let i = 1; i < clean.length; i++) { const d = (clean[i + 1] ? clean[i + 1].t : clean[i].t + 99) - clean[i].t; if (d < wd) { wd = d; wi = i; } }
      if (wi < 0) break;
      clean.splice(wi, 1);
      if (clean[wi] && clean[wi - 1] && clean[wi].r === clean[wi - 1].r && clean[wi].q === clean[wi - 1].q) clean.splice(wi, 1);
    }
    // 2) a troca vai para o começo do compasso; só fica no meio se o horário estiver claramente lá
    const snapFor = ph => t => {
      t -= LAG;
      let bB = null, dB = 1e9, bM = null, dM = 1e9;
      beats.forEach((b, i) => {
        const k = ((i - ph) % bpb + bpb) % bpb;
        const d = Math.abs(b - t);
        if (k === 0 && d < dB) { dB = d; bB = b; }
        if (bpb >= 4 && k === bpb / 2 && d < dM) { dM = d; bM = b; }
      });
      if (bB == null) return t;
      return bM != null && dM < dB * 0.5 ? bM : bB;
    };
    let ch2 = [], moveCost = 0;
    const setPh = ph => {
      const sn = snapFor(ph);
      moveCost = 0;
      const arr = clean.map(c => { const s = sn(c.t); moveCost += Math.abs(s - (c.t - LAG)) / P; return { t: Math.max(0, s), r: c.r, q: c.q }; });
      // duas trocas no mesmo ponto: vale a última
      ch2 = [];
      for (const c of arr) { const l = ch2[ch2.length - 1]; if (l && Math.abs(l.t - c.t) < 0.02) ch2[ch2.length - 1] = c; else ch2.push(c); }
    };
    setPh(0);
    const atq = t => { let k = -1; for (let i = 0; i < ch2.length && ch2[i].t <= t + 0.02; i++) k = i; return k >= 0 ? ch2[k] : null; };
    const same = (a, b) => a && b && a.r === b.r && a.q === b.q;
    const mk = (t0, t1) => {
      const first = atq(t0);
      const list = first ? [first] : [];
      for (const c of ch2) if (c.t > t0 + 0.02 && c.t < t1 - 0.02) { if (!same(list[list.length - 1], c)) list.push(c); }
      return { t0, t1, ch: list.slice(0, 2).map(c => ({ r: c.r, q: c.q })), n: list.filter(c => c.r >= 0).length };
    };
    const build = ph => {
      setPh(ph);
      const bars = [];
      if (ph > 0) bars.push(mk(Math.max(0, beats[0]), beats[ph]));
      for (let i = ph; i + bpb < beats.length; i += bpb) bars.push(mk(beats[i], beats[i + bpb]));
      return bars;
    };
    // escolhe onde começa o compasso: a fase que menos corta acordes no meio
    let best = null, bestPh = 0, bestSc = 1e9;
    for (let ph = 0; ph < bpb; ph++) {
      const bars = build(ph);
      let sc = moveCost; for (const b of bars) if (b.n > 1) sc += (b.n - 1) * 0.5; // menor deslocamento das trocas + poucos cortes
      if (sc < bestSc - 0.5) { bestSc = sc; best = bars; bestPh = ph; }
    }
    let ph = bestPh;
    if (opt.shift) { ph = ((bestPh + opt.shift) % bpb + bpb) % bpb; best = build(ph); }
    return { bars: best, beatDur: P, bpm: grid.bpm, bpb, ph };
  }

  // ---------- cifra colada (texto copiado de um site de cifras) ----------
  const NOTE_IX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const CHORD_RE = /^[A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|°|º|\+|-|#|b|\d|\(|\)|,|\/[A-G][#b]?|\/\d+)*$/;
  function parseChordToken(tok) {
    const t = tok.replace(/^\(|\)$/g, m => (tok.startsWith('(') && tok.endsWith(')') ? '' : m));
    if (!CHORD_RE.test(t)) return null;
    let r = NOTE_IX[t[0]], i = 1;
    if (t[1] === '#') { r++; i++; } else if (t[1] === 'b') { r--; i++; }
    const suf = t.slice(i).replace(/\/[A-G][#b]?$/, '');
    let q;
    if (/dim|°|º|m7\(?b5|7\(b5\)/.test(suf) && /^(m7\(?b5|dim|°|º)/.test(suf)) q = 'dim';
    else {
      const minor = /^m(?!aj)/.test(suf) || /^min/.test(suf);
      const seven = /7/.test(suf) && !/(maj7|7M|M7|7\+)/.test(suf);
      q = minor ? (seven ? 'm7' : 'm') : (seven ? '7' : '');
    }
    return { r: ((r % 12) + 12) % 12, q };
  }
  // linha só de acordes? (tolera separadores | e marcas de repetição 2x)
  function chordLine(line) {
    const toks = [];
    const re = /\S+/g; let m;
    while ((m = re.exec(line))) {
      let w = m[0];
      if (/^[|\-–—.:()]+$/.test(w) || /^\(?\d+x\)?$/i.test(w) || /^x\d+$/i.test(w)) continue;
      w = w.replace(/^[|(]+|[|)]+$/g, x => x);
      const c = parseChordToken(w.replace(/^\|+|\|+$/g, ''));
      if (!c) return null;
      toks.push({ col: m.index, r: c.r, q: c.q, raw: w });
    }
    return toks.length ? toks : null;
  }
  function parseCifra(text) {
    const raw = String(text || '').replace(/\r/g, '').replace(/\t/g, '    ').split('\n');
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const line = raw[i].replace(/\s+$/, '');
      if (!line.trim()) continue;
      if (/^\s*(\[.*\]|tom\s*:|afinação|capotraste|composição|intro\s*:?\s*$)/i.test(line)) {
        const rest = line.replace(/^\s*(\[[^\]]*\]|intro\s*:)\s*/i, '');
        const cl = rest && chordLine(rest);
        if (cl) out.push({ type: 'chords', ch: cl.map(c => ({ col: 0, r: c.r, q: c.q })), text: '' });
        continue;
      }
      if (/^[\s|EBGDAe]*[|\-]{6,}/.test(line) || /^[eBGDAE]\|/.test(line.trim())) continue; // tablatura
      const cl = chordLine(line);
      if (cl) {
        const next = raw[i + 1] != null ? raw[i + 1].replace(/\s+$/, '') : '';
        if (next.trim() && !chordLine(next) && !/^\s*\[/.test(next)) { out.push({ type: 'pair', ch: cl, text: next }); i++; }
        else out.push({ type: 'chords', ch: cl, text: '' });
      } else out.push({ type: 'lyric', ch: [], text: line });
    }
    return out;
  }
  const normTxt = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function simTxt(a, b) {
    const A = normTxt(a).split(' ').filter(Boolean), B = normTxt(b).split(' ').filter(Boolean);
    if (!A.length || !B.length) return 0;
    const sb = new Set(B); let k = 0; for (const w of A) if (sb.has(w)) k++;
    return k / Math.max(A.length, B.length);
  }
  // encaixa a cifra na letra sincronizada: devolve acordes com tempo
  function alignCifra(parsed, lines, offset, dur) {
    offset = offset || 0;
    const L = lines.map(l => ({ t: l.t + offset, text: l.text || '' }));
    const end = dur || (L.length ? L[L.length - 1].t + 10 : 60);
    const sing = i => { const span = (i + 1 < L.length ? L[i + 1].t : end) - L[i].t; return Math.min(span, Math.max(1.6, L[i].text.length * 0.09)); };
    const at = (i, frac) => L[i].t + Math.max(0, Math.min(1, frac)) * sing(i);
    const lineChords = {}; // índice da linha da letra -> [{frac, r, q}]
    const pending = []; // acordes soltos esperando a próxima linha
    const gaps = [];    // {after: índice da linha anterior ou -1, ch: [...]}
    let ptr = 0, lastMatched = -1;
    for (const row of parsed) {
      if (row.type === 'chords') { pending.push(...row.ch); continue; }
      // acha a linha da letra correspondente, andando sempre para frente
      let best = -1, bs = 0.5;
      for (let j = ptr; j < Math.min(L.length, ptr + 12); j++) { const s = simTxt(row.text, L[j].text); if (s > bs + (j - ptr) * 0.01) { bs = s; best = j; } }
      if (best < 0) { if (row.type === 'pair') pending.push(...row.ch); continue; }
      if (pending.length) { gaps.push({ after: lastMatched, before: best, ch: pending.splice(0) }); }
      if (row.type === 'pair') {
        const len = Math.max(row.text.length, 1);
        lineChords[best] = row.ch.map(c => ({ frac: Math.min(c.col, len) / len, r: c.r, q: c.q }));
      }
      lastMatched = best; ptr = best + 1;
    }
    if (pending.length) gaps.push({ after: lastMatched, before: -1, ch: pending.splice(0) });
    // refrão repetido: a cifra costuma escrever uma vez só
    for (let i = 0; i < L.length; i++) {
      if (lineChords[i] || !L[i].text) continue;
      const n = normTxt(L[i].text);
      for (const k of Object.keys(lineChords)) if (normTxt(L[k].text) === n) { lineChords[i] = lineChords[k]; break; }
    }
    const out = [];
    for (const [i, arr] of Object.entries(lineChords)) for (const c of arr) out.push({ t: at(+i, c.frac), r: c.r, q: c.q });
    for (const g of gaps) {
      const a = g.after >= 0 ? L[g.after].t + sing(g.after) : 0;
      const b = g.before >= 0 ? L[g.before].t : Math.min(end, a + g.ch.length * 2.5);
      const step = Math.max(0.3, (b - a) / g.ch.length);
      g.ch.forEach((c, k) => out.push({ t: a + k * step, r: c.r, q: c.q }));
    }
    out.sort((x, y) => x.t - y.t);
    const res = [];
    for (const c of out) { const l = res[res.length - 1]; if (l && l.r === c.r && l.q === c.q) continue; if (l && c.t - l.t < 0.25) { res[res.length - 1] = { t: l.t, r: c.r, q: c.q }; continue; } res.push({ t: Math.round(c.t * 10) / 10, r: c.r, q: c.q }); }
    return { chords: res, matched: Object.keys(lineChords).length };
  }

  const api = { SH, FL, QUAL, QLIST, TUNING, mod, chordName, noteName, keyName, useFlats, template, chromaFromSpectrum, estimateKey, decode, quickChord, voicing, parseLRC, cleanTitle, norm, beatTrack, buildBars, parseCifra, alignCifra, parseChordToken, at: null };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
