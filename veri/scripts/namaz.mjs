// Elazığ (merkez) namaz vakitleri — Diyanet'in resmî takvimi.
// Uygulama vakitleri telefonda da hesaplıyor; resmî takvimle 1-2 dk fark olabildiği için bu dosya
// varsa onu kullanır, yoksa (ya da tarih dosyada yoksa) hesaba düşer.
//  A: namazvakitleri.diyanet.gov.tr ilçe sayfası (Elazığ merkez = 9432). Tek istekte o takvim yılının tamamı gelir.
//     Yıl sonunda gelecek ocak sayfada olmadığından, önümüzdeki 25 gün eksikse B'den tamamlanır (tek ek istek).
//  B: ezanvakti.emushaf.net (Diyanet aynası, anahtarsız JSON, ~32 gün).
//  C: önceki dosya korunur, durum:'eski'.
// Önceki dosyadaki gelecek günler de birleştirilir: kaynak bir gün kısa liste verse bile ileri tarihler kaybolmaz.
// Günde bir kez çalışır ("gunluk" grubu); siteye yük bindirmez.
import { bugunTR, getir, getirJson, oncekiniOku, planlarlaYaz, calistir, temizle, trTarihMetin, noktaliTarih } from '../lib/ortak.mjs';

export const AD = 'namaz';
export const DIYANET_URL = 'https://namazvakitleri.diyanet.gov.tr/tr-TR/9432/elazig-icin-namaz-vakti';
export const EMUSHAF_URL = 'https://ezanvakti.emushaf.net/vakitler/9432';

const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;
const ALANLAR = ['imsak', 'gunes', 'ogle', 'ikindi', 'aksam', 'yatsi'];

/** Bir öğe geçerli mi: tarih + 6 vakit, HH:MM biçiminde ve gün içinde sıralı. */
export function gecerli(o) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o?.tarih || '')) return false;
  const v = ALANLAR.map((k) => o[k]);
  if (!v.every((s) => SAAT.test(s || ''))) return false;
  return v.every((s, i) => i === 0 || s > v[i - 1]);
}

/** Diyanet ilçe sayfası -> [{ tarih, imsak, gunes, ogle, ikindi, aksam, yatsi }] (haftalık/aylık/yıllık tablolar tekilleştirilir). */
export function diyanetAyristir(html = '') {
  const gunler = new Map();
  for (const [, satir] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const td = [...satir.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => temizle(m[1]));
    if (td.length !== 8) continue;
    const tarih = trTarihMetin(td[0]);
    if (!tarih) continue;
    const [imsak, gunes, ogle, ikindi, aksam, yatsi] = td.slice(2);
    gunler.set(tarih, { tarih, imsak, gunes, ogle, ikindi, aksam, yatsi });
  }
  return [...gunler.values()];
}

/** ezanvakti.emushaf.net /vakitler yanıtı -> aynı biçim. */
export function emushafCevir(j) {
  if (!Array.isArray(j)) return [];
  return j
    .map((g) => ({
      tarih: noktaliTarih(g?.MiladiTarihKisa || ''),
      imsak: g?.Imsak, gunes: g?.Gunes, ogle: g?.Ogle, ikindi: g?.Ikindi, aksam: g?.Aksam, yatsi: g?.Yatsi,
    }))
    .filter((o) => o.tarih);
}

/**
 * Listeleri sırayla tarihe göre birleştirir (sonraki ezer), dünden eskileri atar, tarihe göre sıralar.
 * Saf fonksiyon.
 */
export function birlestir(listeler, dun = bugunTR(-1)) {
  const m = new Map();
  for (const liste of listeler) for (const o of liste || []) if (gecerli(o)) m.set(o.tarih, o);
  return [...m.values()].filter((o) => o.tarih >= dun).sort((a, b) => a.tarih.localeCompare(b.tarih));
}

/** Bugünden itibaren n gün listede var mı. */
export function kapsiyor(ogeler, n, gunEkle = bugunTR) {
  const set = new Set(ogeler.map((o) => o.tarih));
  for (let i = 0; i < n; i++) if (!set.has(gunEkle(i))) return false;
  return true;
}

async function emushaf() {
  return emushafCevir(await getirJson(EMUSHAF_URL));
}

export async function main() {
  const onceki = (await oncekiniOku(AD))?.ogeler || [];
  return planlarlaYaz(AD, [
    {
      kod: 'A', kaynak: 'Diyanet İşleri Başkanlığı', kaynakUrl: DIYANET_URL,
      calis: async () => {
        const { text } = await getir(DIYANET_URL);
        const diyanet = diyanetAyristir(text).filter(gecerli);
        if (diyanet.length < 25) throw new Error(`Diyanet sayfasında ${diyanet.length} gün bulundu (yapı değişmiş olabilir)`);
        let ek = [];
        if (!kapsiyor(birlestir([onceki, diyanet]), 25)) {
          try { ek = await emushaf(); } catch (e) { console.warn(`  ! ${AD}: yıl sonu tamamlaması olmadı (${e.message})`); }
        }
        // Diyanet en son birleşir: aynı günde ikisi varsa resmî sayfa geçerli.
        return { ogeler: birlestir([onceki, ek, diyanet]) };
      },
    },
    {
      kod: 'B', kaynak: 'Diyanet takvimi (ezanvakti.emushaf.net aynası)', kaynakUrl: EMUSHAF_URL,
      calis: async () => ({ ogeler: birlestir([onceki, await emushaf()]) }),
    },
  ], {
    dogrula: gecerli,
    enAz: 7,
    ek: { ilce: 'Elazığ merkez', ilceId: 9432 },
  });
}

calistir(import.meta, main);
