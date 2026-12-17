import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { birlestir, diyanetAyristir, emushafCevir, gecerli, kapsiyor } from '../scripts/namaz.mjs';

const ornek = (ad) => readFile(new URL(`./ornekler/${ad}`, import.meta.url), 'utf8');

test('Diyanet sayfası: haftalık + yıllık tablo tekilleşir, tarih ve vakitler doğru', async () => {
  const g = diyanetAyristir(await ornek('diyanet-namaz.html'));
  const tarihler = g.map((o) => o.tarih);
  assert.equal(new Set(tarihler).size, tarihler.length);
  const bugun = g.find((o) => o.tarih === '2026-12-17');
  assert.deepEqual(bugun, { tarih: '2026-12-17', imsak: '05:59', gunes: '07:28', ogle: '12:24', ikindi: '14:50', aksam: '17:10', yatsi: '18:33' });
  // "Şubat" Türkçe karakterli ay adı ve yıl sonu satırları
  assert.ok(tarihler.includes('2026-02-01'));
  assert.ok(tarihler.includes('2026-12-31'));
  assert.ok(g.every(gecerli));
  // 8 sütunlu olmayan satır alınmaz
  assert.ok(!g.some((o) => o.imsak === 'satır'));
});

test('emushaf yanıtı aynı biçime çevrilir ve Diyanet ile aynı günde aynı değerleri verir', async () => {
  const e = emushafCevir(JSON.parse(await ornek('emushaf-vakitler.json')));
  const d = diyanetAyristir(await ornek('diyanet-namaz.html'));
  assert.ok(e.some((o) => o.tarih === '2027-01-01'));
  for (const o of e) {
    const r = d.find((x) => x.tarih === o.tarih);
    if (r) assert.deepEqual(o, r);
  }
  assert.deepEqual(emushafCevir(null), []);
});

test('geçerlilik: biçim ve gün içi sıra', () => {
  const iyi = { tarih: '2026-12-17', imsak: '05:59', gunes: '07:28', ogle: '12:24', ikindi: '14:50', aksam: '17:10', yatsi: '18:33' };
  assert.ok(gecerli(iyi));
  assert.ok(!gecerli({ ...iyi, ogle: '7:28' }));
  assert.ok(!gecerli({ ...iyi, aksam: '14:00' }));
  assert.ok(!gecerli({ ...iyi, tarih: '17.12.2026' }));
});

test('birleştirme: sonraki liste ezer, dünden eskiler atılır, sıralı; kapsama denetimi', () => {
  const v = (tarih, imsak = '05:59') => ({ tarih, imsak, gunes: '07:28', ogle: '12:24', ikindi: '14:50', aksam: '17:10', yatsi: '18:33' });
  const onceki = [v('2026-12-10'), v('2026-12-16'), v('2026-12-18', '06:00'), v('2027-01-05')];
  const yeni = [v('2026-12-18', '05:58'), v('2026-12-17'), { tarih: '2026-12-19', imsak: 'bozuk' }];
  const s = birlestir([onceki, yeni], '2026-12-16');
  assert.deepEqual(s.map((o) => o.tarih), ['2026-12-16', '2026-12-17', '2026-12-18', '2027-01-05']);
  assert.equal(s.find((o) => o.tarih === '2026-12-18').imsak, '05:58');

  const gun = (i) => new Date(Date.UTC(2026, 11, 17 + i)).toISOString().slice(0, 10);
  assert.ok(kapsiyor(s, 2, gun));
  assert.ok(!kapsiyor(s, 3, gun));
});
