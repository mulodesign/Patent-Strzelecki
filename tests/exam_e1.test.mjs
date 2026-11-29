// Etap E1: test – jedno pytanie naraz, automatyczne przejście, nawigacja, podsumowanie, werdykt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, Storage, NO_ANALYTICS } from './harness.mjs';

const start = (mode = 'pzss') => { const a = createApp({ storage: new Storage(NO_ANALYTICS) }); a.run(`state.examMode='${mode}';beginExam()`); return a; };
const pick = (a, j) => { a.click('[data-exam]', el => el.dataset.answer === String(j)); };
const correct = (a, i) => a.run(`BANK[state.examIds[${i}]].answer`);

/* ---------- czyste funkcje ---------- */
const app = createApp({ storage: new Storage(NO_ANALYTICS) });
const ids = app.run(`pickExam('pzss',{}).ids`);
const key = ids.map(ix => app.run(`BANK[${ix}].answer`));
const ans = (wrong = [], missing = []) => Object.fromEntries(key.map((v, i) => [i, wrong.includes(i) ? (v + 1) % 3 : v]).filter(([i]) => !missing.includes(Number(i))));
const verdict = answers => app.run(`examVerdict(${JSON.stringify(ids)},${JSON.stringify(answers)})`);

test('examVerdict: 10/10 → zaliczony', () => { const v = verdict(ans()); assert.equal(v.score, 10); assert.equal(v.passed, true); assert.equal(v.firstFourOk, true); });
test('examVerdict: 9/10 z błędem poza 1–4 → zaliczony', () => { for (const w of [4, 5, 6, 7, 8, 9]) assert.equal(verdict(ans([w])).passed, true, `błąd w ${w + 1}`); });
test('examVerdict: 9/10 z błędem w pytaniu 1, 2, 3 lub 4 → niezaliczony', () => {
  for (const w of [0, 1, 2, 3]) { const v = verdict(ans([w])); assert.equal(v.score, 9); assert.equal(v.passed, false); assert.deepEqual(v.errorsFirstFour, [w + 1]); }
});
test('examVerdict: 8/10 → niezaliczony', () => assert.equal(verdict(ans([6, 8])).passed, false));
test('examVerdict: brak odpowiedzi = błąd', () => { const v = verdict(ans([], [9])); assert.equal(v.score, 9); assert.equal(v.passed, true); assert.equal(verdict(ans([], [2])).passed, false); });
test('examVerdict: przerwany czasem z brakami w 1–4 → niezaliczony', () => { const v = verdict(ans([], [0, 1])); assert.equal(v.passed, false); assert.deepEqual(v.errorsFirstFour, [1, 2]); });
test('nextUnanswered: pomija odpowiedziane, zawija, zwraca „summary”', () => {
  const nu = (a, n, f) => app.run(`nextUnanswered(${JSON.stringify(a)},${n},${f})`);
  assert.equal(nu({}, 10, 0), 0);
  assert.equal(nu({ 0: 1, 1: 2 }, 10, 0), 2);
  assert.equal(nu({ 0: 1, 2: 0 }, 10, 3), 3);
  assert.equal(nu({ 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 }, 10, 3), 0, 'zawija do początku');
  assert.equal(nu({ 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 }, 10, 4), 'summary');
});

/* ---------- interfejs ---------- */
test('jedno pytanie naraz: „Pytanie k z n”, trzy przyciski, zegar, pastylki 1…n; etykieta „bez błędu” dla 1–4', () => {
  const a = start();
  assert.equal((a.html().match(/data-exam="/g) || []).length, 3);
  assert.match(a.html(), /aria-live="polite">Pytanie 1 z 10 · Prawo · <b class="strict">bez błędu<\/b>/);
  assert.match(a.html(), /id="clock"/);
  assert.equal(a.$$('[data-goto]').length, 10);
  for (let i = 0; i < 4; i++) { pick(a, 0); a.runTimers(); }
  assert.match(a.html(), /Pytanie 5 z 10 · Budowa broni<\/p>/, 'od pytania 5 bez etykiety');
});

test('kliknięcie: zapis od razu, następne pytanie dopiero po ~250 ms; poprawność nie jest pokazywana', () => {
  const a = start();
  pick(a, 1);
  assert.equal(a.run('state.examAnswers[0]'), 1);
  assert.equal(a.run('saved.activeExam.answers[0]'), 1, 'zapisane w localStorage');
  assert.equal(a.run('state.examAt'), 0, 'jeszcze to samo pytanie');
  assert.doesNotMatch(a.html(), /class="option[^"]*(correct|wrong)|Dobrze!|Źle!/);
  a.runTimers();
  assert.equal(a.run('state.examAt'), 1);
});

test('skróty a/b/c i 1/2/3; pole tekstowe ignorowane', () => {
  const a = start();
  a.key('b'); a.runTimers(); assert.equal(a.run('state.examAnswers[0]'), 1);
  a.key('3'); a.runTimers(); assert.equal(a.run('state.examAnswers[1]'), 2);
  a.key('A'); a.runTimers(); assert.equal(a.run('state.examAnswers[2]'), 0);
  a.key('a', { tagName: 'INPUT' }); a.runTimers();
  assert.equal(a.run('state.examAnswers[3]'), undefined);
  a.key('x'); assert.equal(a.run('state.examAnswers[3]'), undefined);
});

test('pastylki i „Wstecz”; zmiana odpowiedzi przechodzi do następnego pytania bez odpowiedzi', () => {
  const a = start();
  for (let i = 0; i < 3; i++) { pick(a, 0); a.runTimers(); }
  assert.equal(a.run('state.examAt'), 3);
  a.clickId('exam-prev'); assert.equal(a.run('state.examAt'), 2);
  a.click('[data-goto]', el => el.dataset.goto === '0'); assert.equal(a.run('state.examAt'), 0);
  pick(a, 2); a.runTimers();
  assert.equal(a.run('state.examAnswers[0]'), 2);
  assert.equal(a.run('state.examAt'), 3, 'po zmianie – pierwsze bez odpowiedzi za bieżącym');
});

test('po ostatnim pytaniu – zawinięcie do braków; zakończenie z brakami wymaga potwierdzenia', () => {
  const a = start();
  a.click('[data-goto]', el => el.dataset.goto === '9');
  pick(a, 0); a.runTimers();
  assert.equal(a.run('state.examAt'), 0, 'zawija do pierwszego bez odpowiedzi');
  a.clickId('exam-to-summary');
  assert.match(a.html(), /Odpowiedziano na 1 z 10/);
  assert.equal(a.$$('[data-goto]').length, 10 + 9, 'pastylki + 9 numerów bez odpowiedzi');
  a.dialog.confirm = false; a.clickId('finish');
  assert.equal(a.run('state.examDone'), false, 'anulowane');
  assert.match(a.dialog.asked[0], /Bez odpowiedzi: 9 z 10/);
  a.dialog.confirm = true; a.clickId('finish');
  assert.equal(a.run('state.examDone'), true);
});

test('wszystkie odpowiedzi → podsumowanie; po zakończeniu werdykt na górze, scroll 0, wynik zapisany', () => {
  const a = start();
  for (let i = 0; i < 10; i++) { pick(a, correct(a, i)); a.runTimers(); }
  assert.equal(a.run('state.examAt'), 'summary');
  assert.match(a.html(), /Odpowiedziano na 10 z 10/);
  a.clickId('finish');
  assert.equal(a.dialog.asked.length, 0);
  const html = a.html();
  assert.ok(html.indexOf('ZALICZONY') < html.indexOf('<article'), 'werdykt przed przeglądem odpowiedzi');
  assert.match(html, /class="verdict pass"/);
  assert.match(html, /Wynik 10\/10 \(wymagane co najmniej 9\)/);
  assert.match(html, /Pytania 1–4: bez błędu/);
  assert.match(html, /To nie jest oficjalny wynik PZSS\./);
  assert.deepEqual(a.scrolls.at(-1), [0, 0]);
  assert.equal(a.run('saved.attempts.at(-1).passed'), true);
});

test('błąd w pytaniu 2 → NIEZALICZONY z powodem', () => {
  const a = start();
  for (let i = 0; i < 10; i++) { pick(a, i === 1 ? (correct(a, i) + 1) % 3 : correct(a, i)); a.runTimers(); }
  a.clickId('finish');
  assert.match(a.html(), /class="verdict fail"/);
  assert.match(a.html(), />NIEZALICZONY</);
  assert.match(a.html(), /Błąd w pytaniu nr 2/);
  assert.equal(a.run('saved.attempts.at(-1).passed'), false);
});

test('trening 20: wynik k/20 i procent, bez werdyktu; kolejność obszarów 4×5', () => {
  const a = start('training');
  assert.match(a.html(), /Pytanie 1 z 20 · Prawo<\/p>/, 'w treningu bez etykiety „bez błędu”');
  const cats = a.run('state.examIds.map(i=>BANK[i].cat)');
  assert.deepEqual(cats, ['Prawo', 'Bezpieczeństwo', 'Budowa broni', 'Regulaminy', 'Prawo karne'].flatMap(c => Array(4).fill(c)));
  for (let i = 0; i < 20; i++) { pick(a, correct(a, i)); a.runTimers(); }
  a.clickId('finish');
  assert.match(a.html(), /20\/20 <span class="muted">\(100%\)<\/span>/);
  assert.doesNotMatch(a.html(), /ZALICZONY|class="verdict/);
});

test('upływ czasu kończy test automatycznie (braki liczą się jako błędy)', () => {
  const a = start();
  pick(a, correct(a, 0)); a.runTimers();
  a.advance(20 * 60 * 1000 + 1000);
  a.run('tick()');
  assert.equal(a.run('state.examDone'), true);
  assert.match(a.html(), />NIEZALICZONY</);
  assert.match(a.html(), /Błąd w pytaniu nr 2, 3, 4/);
});

test('stary zapis activeExam (bez pola widoku) wznawia się na 1. pytaniu bez odpowiedzi', () => {
  const a = start();
  const ids2 = a.run('state.examIds.map(i=>BANK[i].id)');
  const storage = new Storage({ ...NO_ANALYTICS, 'pifpaf-progress-v2': JSON.stringify({ schema: 2, activeExam: { ids: ids2, answers: { 0: 1, 1: 0, 3: 2 }, start: a.clock.now, mode: 'pzss', testId: null } }) });
  const b = createApp({ storage, now: a.clock.now + 60000 });
  assert.equal(b.run('state.examAt'), 2);
  assert.match(b.html(), /Pytanie 3 z 10/);
});
