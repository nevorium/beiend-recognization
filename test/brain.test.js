'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { improveLocal, detectLanguage } = require('../lib/brain');

test('rapi: filler & slang Indonesia dinormalkan', () => {
  const r = improveLocal('eee gue udah ngirim emailnya kmrn tapi blm dibales kayaknya krn dia sibuk bgt', { mode: 'rapi' });
  assert.match(r.corrected, /saya/i);
  assert.match(r.corrected, /sudah/i);
  assert.match(r.corrected, /kemarin/);
  assert.doesNotMatch(r.corrected, /\beee\b/i);
  assert.ok(r.notes.length >= 2);
  assert.equal(r.language, 'id');
});

test('formal: ragam baku diterapkan', () => {
  const r = improveLocal('gue pengen nanya gimana sih caranya deploy', { mode: 'formal' });
  assert.match(r.corrected, /Saya/);
  assert.doesNotMatch(r.corrected, /\bgak\b|\bpengen\b|\bsih\b/i);
});

test('inggris: slang & filler dinormalkan', () => {
  const r = improveLocal('um i wanna ship the release tomorow but idk if the api is ready yet you know', { mode: 'rapi' });
  assert.match(r.corrected, /want to/);
  assert.match(r.corrected, /tomorrow/);
  assert.match(r.corrected, /I don't know/);
  assert.match(r.corrected, /API/);
  assert.equal(r.language, 'en');
});

test('istilah teknis diperbaiki kapitalisasinya', () => {
  const r = improveLocal('push ke git hub lalu buka json nya di vs code', { mode: 'rapi' });
  assert.match(r.corrected, /GitHub/);
  assert.match(r.corrected, /JSON/);
  assert.match(r.corrected, /VS Code/);
});

test('mode poin menghasilkan bullet list', () => {
  const r = improveLocal('selesaikan invoice hari ini lalu kabari client terus update project board besok pagi', { mode: 'poin' });
  assert.match(r.corrected, /•/);
  assert.ok(r.corrected.split('\n').length >= 3);
});

test('deteksi bahasa campuran', () => {
  const d = detectLanguage('jadi saya mau deploy ini ke production besok because the client needs it');
  assert.equal(d.language, 'mixed');
});

test('teks kosong ditangani dengan anggun', () => {
  const r = improveLocal('   ', { mode: 'rapi' });
  assert.equal(r.corrected, '');
  assert.equal(r.confidence, 0);
});

test('kata kembar berturut-turut dihapus', () => {
  const r = improveLocal('saya saya sudah sudah kirim kirim emailnya', { mode: 'rapi' });
  assert.doesNotMatch(r.corrected, /saya saya/i);
  assert.doesNotMatch(r.corrected, /kirim kirim/i);
});

test('ASR tanpa tanda baca dipecah jadi kalimat', () => {
  const r = improveLocal('pagi ini saya standup jam sembilan lalu saya lanjut coding fitur payment gateway setelah itu saya review pull request tim infra dan akhirnya deploy ke staging sore hari', { mode: 'rapi' });
  assert.ok(r.stats.sentences >= 2, 'harus dipecah minimal 2 kalimat, dapat: ' + r.stats.sentences);
  assert.match(r.corrected, /\.$/);
});

test('tanggal & bulan dikapitalisasi', () => {
  const r = improveLocal('meeting hari jumat tanggal 5 desember di jakarta', { mode: 'rapi' });
  assert.match(r.corrected, /Jumat/);
  assert.match(r.corrected, /Desember/);
  assert.match(r.corrected, /Jakarta/);
});

test('istilah CS degree: varian ASR diperbaiki (minterm/maxterm/k map)', () => {
  const r = improveLocal('min term dari fungsi ini tuh max term nya ada 5 terus kita bisa pake k map', { mode: 'rapi' });
  assert.match(r.corrected, /[Mm]interm/);
  assert.match(r.corrected, /maxterm/);
  assert.match(r.corrected, /Karnaugh map/);
});

test('akronim CS dikapitalisasi (dnf → DNF, de morgan → De Morgan)', () => {
  const r = improveLocal('fungsi ini bisa ditulis dalam dnf atau cnf terus kita buktikan pakai de morgan', { mode: 'rapi' });
  assert.match(r.corrected, /DNF/);
  assert.match(r.corrected, /CNF/);
  assert.match(r.corrected, /De Morgan/);
});

test('kode campuran + istilah CS: algoritma dijkstra & priority queue', () => {
  const r = improveLocal('algoritma dijkstra pakai priority queue kompleksitasnya big o n log n', { mode: 'rapi' });
  assert.match(r.corrected, /Dijkstra/i);
  assert.match(r.corrected, /Big-O/);
});

test('kamus personal: varian pengguna dipetakan ke istilah miliknya', () => {
  const r = improveLocal('aku pake willajax buat query data', {
    mode: 'rapi',
    vocab: [{ term: 'WillAjax', variants: ['willajax', 'will ajax'], meaning: 'library query internal' }],
  });
  assert.match(r.corrected, /WillAjax/);
});

test('kamus personal: istilah pengguna dipertahankan apa adanya', () => {
  const r = improveLocal('cek paket mintermaxx terbaru', {
    mode: 'rapi',
    vocab: [{ term: 'MinterMaxx', variants: ['minter maxx'], meaning: 'paket internal' }],
  });
  assert.match(r.corrected, /mintermaxx|MinterMaxx/i); // tidak dirusak otak lokal
});
