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
