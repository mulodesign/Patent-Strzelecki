// Generator testów: kryterium 3 Etapu A (A4) i kryterium 3 Etapu B (B4 – preferencja „nowe”).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createApp, Storage, NO_ANALYTICS, ROOT } from './harness.mjs';

// E1a: kolejność obszarów jak w arkuszu (regulamin § 19 ust. 1)
const KEYS = ['Prawo', 'Bezpieczeństwo', 'Budowa broni', 'Regulaminy', 'Prawo karne'];
const app = createApp({ storage: new Storage(NO_ANALYTICS) });
const info = ids => app.run(`[${ids.join(',')}].map(i=>({ix:i,id:BANK[i].id,cat:BANK[i].cat,status:statusOf(BANK[i]),stem:BANK[i].stem,topic:BANK[i].topic||null}))`);

function checkDraw(ids, per) {
  assert.equal(ids.length, per * 5);
  assert.equal(new Set(ids).size, ids.length, 'bez powtórzeń');
  const qs = info(ids);
  assert.deepEqual(qs.map(q => q.cat), KEYS.flatMap(c => Array(per).fill(c)), 'kolejność działów');
  assert.ok(qs.slice(0, 4).every(q => q.cat === 'Prawo' || q.cat === 'Bezpieczeństwo'), 'pierwsze 4 = Prawo + Bezpieczeństwo');
  const stems = qs.map(q => q.stem).filter(s => s != null), topics = qs.map(q => q.topic).filter(Boolean);
  assert.equal(new Set(stems).size, stems.length, 'powtórzony stem');
  assert.equal(new Set(topics).size, topics.length, 'powtórzony topic');
  return qs;
}

for (const [mode, per] of [['pzss', 2], ['training', 4]]) {
  test(`${mode}: 1000 losowań – ${per * 5} pytań, kolejność działów, bez powtórzeń, bez wspólnego stem/topic`, () => {
    let use = {};
    for (let n = 0; n < 1000; n++) {
      const r = app.run(`pickExam(${JSON.stringify(mode)},${JSON.stringify(use)})`);
      checkDraw(r.ids, per);
      use = r.use;
    }
  });

  test(`${mode}: 1000 losowań – w każdym dziale najpierw „nowe” (tyle, ile pozwalają różne stem/topic), potem „stare”`, () => {
    // liczba rozłącznych grup pytań „nowe” w dziale (wspólny topic lub stem = ta sama grupa) → maksimum „nowych” w jednym teście
    const nowe = app.run(`BANK.filter(q=>statusOf(q)==='nowe').map(q=>({id:q.id,cat:q.cat,topic:q.topic||null,stem:q.stem}))`);
    const groups = {};
    for (const cat of KEYS) {
      const qs = nowe.filter(q => q.cat === cat), parent = qs.map((_, i) => i);
      const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      qs.forEach((a, i) => qs.forEach((b, j) => { if (j > i && ((a.topic && a.topic === b.topic) || (a.stem != null && a.stem === b.stem))) parent[find(i)] = find(j); }));
      groups[cat] = new Set(qs.map((_, i) => find(i))).size;
    }
    let use = {};
    const got = Object.fromEntries(KEYS.map(c => [c, 0]));
    for (let n = 0; n < 1000; n++) {
      const r = app.run(`pickExam(${JSON.stringify(mode)},${JSON.stringify(use)})`);
      const qs = checkDraw(r.ids, per);
      use = r.use;
      for (const q of qs) if (q.status === 'nowe') got[q.cat]++;
    }
    for (const cat of KEYS) assert.equal(got[cat], 1000 * Math.min(per, groups[cat]), `${cat}: nowych ${got[cat]}, oczekiwano ${1000 * Math.min(per, groups[cat])} (grup: ${groups[cat]})`);
    // po E2 (dane techniczne z batch-03 → Budowa broni) każdy dział poza Prawem karnym ma pełną pulę „nowe”
    for (const cat of ['Prawo', 'Bezpieczeństwo', 'Budowa broni', 'Regulaminy']) assert.ok(groups[cat] >= per, cat);
  });

  test(`${mode}: w pierwszym cyklu każdej grupy (dział + status) pytania się nie powtarzają – 100 niezależnych startów`, () => {
    const groups = new Map();
    for (const q of app.run('BANK.map(q=>({cat:q.cat,status:statusOf(q)}))')) { const g = q.cat + '|' + q.status; groups.set(g, (groups.get(g) || 0) + 1); }
    for (let run = 0; run < 100; run++) {
      let use = {};
      const seen = new Map();
      // ostatni test cyklu może sięgnąć do bieżącego cyklu (gdy 2 ostatnie pytania mają wspólny stem/topic) – sprawdzamy cykl bez niego
      // pierwsza połowa cyklu najmniejszej grupy: pod koniec cyklu wspólne topic/stem mogą wymusić sięgnięcie do bieżącego cyklu
      const tests = Math.max(2, Math.floor(Math.min(...[...groups.entries()].filter(([, n]) => n >= 4 * per).map(([, n]) => n / per)) / 2));
      for (let n = 0; n < tests; n++) {
        const r = app.run(`pickExam(${JSON.stringify(mode)},${JSON.stringify(use)})`);
        use = r.use;
        for (const q of info(r.ids)) {
          const g = q.cat + '|' + q.status;
          if (groups.get(g) < 4 * per) continue; // mała grupa (np. 3 nowe w Prawie karnym) – rotuje szybciej
          const s = seen.get(g) || new Set();
          assert.ok(!s.has(q.ix), `start ${run}, test ${n}: ${q.id} powtórzone w pierwszym cyklu grupy ${g}`);
          s.add(q.ix); seen.set(g, s);
        }
      }
    }
  });
}

test('ACTIVE_STATUSES = [\'stare\'] wyłącza nowe pytania (gotowość na Etap C – tu tylko odwrotnie: same stare)', () => {
  const a = createApp({ storage: new Storage(NO_ANALYTICS) });
  a.run(`ACTIVE_STATUSES.splice(0,ACTIVE_STATUSES.length,'stare')`);
  for (let n = 0; n < 200; n++) {
    const r = a.run(`pickExam('pzss',{})`);
    assert.ok(a.run(`[${r.ids.join(',')}].every(i=>statusOf(BANK[i])==='stare')`));
  }
  assert.equal(a.run('activeIx().length'), 235);
  a.run(`ACTIVE_STATUSES.splice(0,ACTIVE_STATUSES.length,'nowe')`);
  assert.equal(a.run('activeIx().length'), a.run(`BANK.filter(q=>q.status==='nowe').length`));
  assert.equal(a.run(`byCat('Budowa broni').length`), a.run(`BANK.filter(q=>q.status==='nowe'&&q.cat==='Budowa broni').length`));
});

test('dane syntetyczne ze stem: nigdy dwa pytania z tym samym stem w jednym teście', () => {
  const syn = createApp({ storage: new Storage(NO_ANALYTICS) });
  syn.run(`BANK.forEach((q,i)=>{q.stem=i%9===0?null:(KEYS.indexOf(q.cat)*100+Math.floor(i/4)%12)})`);
  for (const [mode, per] of [['pzss', 2], ['training', 4]]) {
    let use = {};
    for (let n = 0; n < 1000; n++) {
      const r = syn.run(`pickExam(${JSON.stringify(mode)},${JSON.stringify(use)})`);
      assert.equal(r.ids.length, per * 5);
      const stems = syn.run(`[${r.ids.join(',')}].map(i=>BANK[i].stem).filter(s=>s!=null)`);
      assert.equal(new Set(stems).size, stems.length, `${mode} #${n}: powtórzony stem ${stems}`);
      use = r.use;
    }
  }
});

test('stem wspólny dla wielu działów też jest pilnowany', () => {
  const syn = createApp({ storage: new Storage(NO_ANALYTICS) });
  syn.run(`BANK.forEach((q,i)=>{q.stem=1+i%15})`);
  for (let n = 0; n < 500; n++) {
    const r = syn.run(`pickExam('pzss',{})`);
    assert.equal(new Set(syn.run(`[${r.ids.join(',')}].map(i=>BANK[i].stem)`)).size, 10);
  }
});

test('beginExam zapisuje examUsed po id i test w toku', () => {
  const a = createApp({ storage: new Storage(NO_ANALYTICS) });
  a.run(`state.examMode='pzss';beginExam()`);
  const s = a.run('saved');
  assert.ok(Object.values(s.examUsed.pzss).flat().every(id => /^(Q\d{4}|B\d{2}-\d{3})$/.test(id)));
  assert.equal(s.activeExam.ids.length, 10);
});

test('kolejność BANK: 235 pytań z v1 na swoich indeksach, nowe na końcu (analityka wysyła indeksy)', () => {
  const ids = app.run('BANK.map(q=>q.id)');
  ids.slice(0, 235).forEach((id, i) => assert.equal(id, 'Q' + String(i + 1).padStart(4, '0')));
  assert.ok(ids.slice(235).every(id => /^B0\d-\d{3}$/.test(id)));
  // partie w kolejności wczytania
  const parts = [...new Set(ids.slice(235).map(id => id.slice(0, 3)))];
  assert.deepEqual(parts, [...parts].sort(), 'partie dopisywane w kolejności numerów');
  assert.ok(parts.length >= 4);
});

test('pytania „wycofane” nie trafiają do nauki, fiszek ani testów', () => {
  // po poprawce B04-015 (29.11) baza nie ma pytań wycofanych – sprawdzamy na kopii z jednym wycofanym pytaniem w każdym dziale
  const app = createApp({ storage: new Storage(NO_ANALYTICS) });
  app.run(`KEYS.forEach(c=>{const i=BANK.findIndex(q=>q.cat===c&&q.status==='nowe');if(i>=0)BANK[i].status='wycofane'})`);
  const wyc = app.run(`BANK.map((q,i)=>statusOf(q)==='wycofane'?i:-1).filter(i=>i>=0)`);
  assert.ok(wyc.length >= 4);
  const active = new Set(app.run('activeIx()'));
  assert.ok(wyc.every(i => !active.has(i)));
  let use = {};
  for (let n = 0; n < 300; n++) { const r = app.run(`pickExam('training',${JSON.stringify(use)})`); use = r.use; assert.ok(r.ids.every(i => !wyc.includes(i))); }
});

test('E1a: test kontrolny – sloty 1–2 Prawo, 3–4 Bezpieczeństwo, 5–6 Budowa, 7–8 Regulaminy, 9–10 Prawo karne; 1–4 tylko zweryfikowane', () => {
  const verified = new Set(JSON.parse(readFileSync(path.join(ROOT, 'tools', 'zweryfikowane.json'), 'utf8')).ids);
  let use = {};
  for (let n = 0; n < 1000; n++) {
    const r = app.run(`pickExam('pzss',${JSON.stringify(use)})`);
    use = r.use;
    const qs = info(r.ids);
    assert.deepEqual(qs.map(q => q.cat), ['Prawo', 'Prawo', 'Bezpieczeństwo', 'Bezpieczeństwo', 'Budowa broni', 'Budowa broni', 'Regulaminy', 'Regulaminy', 'Prawo karne', 'Prawo karne']);
    qs.slice(0, 4).forEach(q => assert.ok(verified.has(q.id) && q.status === 'nowe', `slot 1–4 niezweryfikowany: ${q.id}`));
    const stems = qs.map(q => q.stem).filter(x => x != null), topics = qs.map(q => q.topic).filter(Boolean);
    assert.equal(new Set(stems).size, stems.length); assert.equal(new Set(topics).size, topics.length);
  }
});

test('lista zweryfikowanych w index.html = tools/zweryfikowane.json; wszystkie id istnieją i są „nowe”', () => {
  const file = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'zweryfikowane.json'), 'utf8')).ids;
  assert.deepEqual(app.run('[...VERIFIED_IDS]'), file);
  const info2 = app.run(`[...VERIFIED_IDS].map(id=>{const i=idxOf(id);return i===undefined?null:statusOf(BANK[i])})`);
  assert.ok(info2.every(s => s === 'nowe'));
});
