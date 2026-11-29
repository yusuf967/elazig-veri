// Elazığspor canlı skor (mackolik) -> Supabase 'canli_mac' bayrağı. BİLDİRİM GÖNDERMEZ.
//
// .github/workflows/canli.yml maç saatlerinde 5 dk'da bir çalıştırır. Önce kendi yayınladığımız
// elazigspor.json'dan bugünkü maçı bulur; maç penceresinde (başlamadan 10 dk önce … 150 dk sonra)
// değilsek mackolik'e HİÇ istek atmadan çıkar. Pencerede çalıştırma başına 1 mackolik isteği.
//
// Yönetici panelinden elle giriş yapıldıysa (bayrakta `oto` işareti yoksa) o maçın durumu EZİLMEZ:
// panel öncelikli. Panelde "Maç bitti"ye basılınca da dokunulmaz.
//
// Kullanım:
//   node scripts/canli-skor.mjs                    -> pencere denetimiyle (iş akışı)
//   node scripts/canli-skor.mjs --zorla 2026-11-29 -> pencereyi atla, o günü çek (deneme)
// Ortam: SUPABASE_URL + SUPABASE_SERVICE_KEY (yoksa yalnız yazdırır).

const FIKSTUR_URL = 'https://yusuf967.github.io/elazig-veri/elazigspor.json';
const MACKOLIK_URL = (tarih) =>
  `https://www.mackolik.com/perform/p0/ajax/components/competition/livescores/json?sports%5B%5D=Soccer&matchDate=${encodeURIComponent(tarih)}`;
const ANAHTAR = 'canli_mac';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DK = 60_000;
const PENCERE_ONCE_DK = 10;
const PENCERE_SONRA_DK = 150;

const iso = (t) => new Date(t).toISOString();
const bugunTR = (t = Date.now()) => new Date(t + 3 * 3600_000).toISOString().slice(0, 10);
/** "Elazığspor" (ama "Elazığ 2023", "Elazığ İÖİ" değil). */
export const bizMi = (ad = '') => /^elaz[ıi]ğ?spor$/i.test(String(ad).normalize('NFC').replace(/\s+/g, ''));

async function getir(url, secenek = {}) {
  const r = await fetch(url, { ...secenek, headers: { 'User-Agent': UA, Accept: 'application/json', ...(secenek.headers || {}) }, signal: AbortSignal.timeout(25_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status} ${(await r.text().catch(() => '')).slice(0, 160)}`);
  return r;
}

const baslama = (m) => (m?.tarih && m?.saat ? Date.parse(`${m.tarih}T${m.saat.padStart(5, '0')}:00+03:00`) : NaN);

/** Fikstürde şu an penceresi açık Elazığspor maçı. */
export function penceredekiMac(fikstur, simdi = Date.now()) {
  for (const m of fikstur || []) {
    const ko = baslama(m);
    if (!Number.isFinite(ko)) continue; // skor gelmiş olsa da pencere sürer: son durum "bitti" yazılsın
    if (simdi >= ko - PENCERE_ONCE_DK * DK && simdi <= ko + PENCERE_SONRA_DK * DK) return { mac: m, ko };
  }
  return null;
}

/** mackolik yanıtında Elazığspor maçı (homeTeam/awayTeam nesneli biçim; 29.11.2026'da bakıldı). */
export function macBul(veri) {
  const yigin = [veri];
  const gorulen = new Set();
  while (yigin.length) {
    const o = yigin.pop();
    if (!o || typeof o !== 'object' || gorulen.has(o)) continue;
    gorulen.add(o);
    if (!Array.isArray(o) && o.homeTeam && o.awayTeam && o.score && (bizMi(o.homeTeam.name) || bizMi(o.awayTeam.name))) return o;
    for (const v of Object.values(o)) yigin.push(v);
  }
  return null;
}

const gol = (x) => {
  const n = Number(x);
  return Number.isInteger(n) && n >= 0 && n < 100 ? n : null;
};

/**
 * mackolik maç nesnesini sade duruma çevirir:
 * { ev, dep, evGol, depGol, evre: once|basladi|devre|ikinci|bitti, dk: { dk, ek } | null, ko }
 */
export function macCoz(o) {
  const state = String(o.state || '').toLowerCase();
  const sub = String(o.substate || '').toLowerCase();
  const kutu = String(o.statusBoxContent || '').trim();
  const dkM = kutu.match(/^(\d{1,3})\s*(?:\+\s*(\d{1,2}))?\s*'?$/);
  const dk = dkM ? { dk: Number(dkM[1]), ...(dkM[2] ? { ek: Number(dkM[2]) } : {}) } : null;
  let evre;
  if (state === 'post' || /full|end|finish/.test(sub) || /^(MS|FT)$/i.test(kutu)) evre = 'bitti';
  else if (state === 'pre' || /^pre|notstart|fixture/.test(sub)) evre = 'once';
  else if (/half.?time|break|^ht$/.test(sub) || /^(İY|IY|DA|HT)$/i.test(kutu)) evre = 'devre';
  else if (dk && (dk.dk > 45 || (dk.dk === 45 && Number(o.periodId) === 2)) || /second/.test(sub) || Number(o.periodId) === 2) evre = 'ikinci';
  else evre = 'basladi';
  return {
    ev: String(o.homeTeam?.name || ''),
    dep: String(o.awayTeam?.name || ''),
    evGol: gol(o.score?.home) ?? 0,
    depGol: gol(o.score?.away) ?? 0,
    evre,
    dk,
    ko: Number.isFinite(o.mstUtc) ? o.mstUtc : null,
  };
}

/** Uygulamanın okuduğu CanliDurum (src/lib/canli-mac.ts) şeklinde değer. `oto: true` = bu betik yazdı. */
export function durumUret({ mac, ko }, c, simdi = Date.now()) {
  const bizEv = bizMi(c.ev);
  const koMs = Number.isFinite(ko) ? ko : c.ko;
  const dakikaDan = (bas) => (c.dk ? iso(simdi - Math.max(0, c.dk.dk + (c.dk.ek ?? 0) - bas) * DK) : null);
  const baslamaIso = c.evre === 'basladi' ? dakikaDan(1) ?? (koMs ? iso(koMs) : null) : koMs ? iso(koMs) : null;
  const ikinciIso = c.evre === 'ikinci' ? dakikaDan(46) : null;
  const olaylar = [];
  const ekle = (tur, dk, ek = {}) => olaylar.push({ tur, dk, zaman: iso(simdi), ...ek });
  if (c.evre !== 'once') ekle('basladi', 1, { zaman: baslamaIso ?? iso(simdi) });
  for (let i = 0; i < c.evGol; i++) ekle('duzeltme', c.dk?.dk ?? null, { takim: 'ev', fark: 1 });
  for (let i = 0; i < c.depGol; i++) ekle('duzeltme', c.dk?.dk ?? null, { takim: 'dep', fark: 1 });
  if (c.evre === 'devre') ekle('devre', 45);
  if (c.evre === 'ikinci' || c.evre === 'bitti') ekle('ikinci', 46, ikinciIso ? { zaman: ikinciIso } : {});
  if (c.evre === 'bitti') ekle('bitti', 90);
  return {
    macId: mac.macId ?? bugunTR(simdi),
    // Adlar fikstürdeki gibi (uygulama maçı bununla eşler).
    ev: mac.evSahibi,
    dep: mac.deplasman,
    bizEv,
    evGol: c.evGol,
    depGol: c.depGol,
    durum: c.evre,
    dakika: c.dk?.dk ?? null,
    planlanan: koMs ? iso(koMs) : null,
    baslama: baslamaIso,
    ikinciBaslama: ikinciIso,
    olaylar,
    guncelleme: iso(simdi),
    kaynak: 'elle',
    oto: true,
  };
}

/** Bayraktaki mevcut durum bu maç için elle (panelden) yönetiliyor mu. */
export function elleYonetiliyor(mevcut, macId, simdi = Date.now()) {
  if (!mevcut || typeof mevcut !== 'object' || mevcut.macId !== macId || mevcut.oto) return false;
  const t = Date.parse(mevcut.guncelleme);
  return Number.isFinite(t) && simdi - t < 6 * 3600_000 && mevcut.durum !== 'once';
}

function supabase() {
  const sb = process.env.SUPABASE_URL;
  const anahtar = process.env.SUPABASE_SERVICE_KEY;
  if (!sb || !anahtar) return null;
  const bas = anahtar.startsWith('eyJ') ? { apikey: anahtar, Authorization: `Bearer ${anahtar}` } : { apikey: anahtar };
  return { taban: `${sb.replace(/\/$/, '')}/rest/v1`, bas };
}

async function main() {
  const argv = process.argv.slice(2);
  const zorla = argv.includes('--zorla');
  const simdi = Date.now();
  const tarih = argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? bugunTR(simdi);

  const j = await (await getir(`${FIKSTUR_URL}?_=${simdi}`)).json();
  const fikstur = Array.isArray(j?.fikstur) ? j.fikstur : [];
  let hedef = penceredekiMac(fikstur, simdi);
  if (!hedef && zorla) {
    const m = fikstur.find((x) => x.tarih === tarih);
    if (m) hedef = { mac: m, ko: baslama(m) };
  }
  if (!hedef) {
    console.log('· Maç penceresinde değiliz; mackolik\'e istek atılmadı.');
    return;
  }

  const ham = await (await getir(MACKOLIK_URL(tarih))).json();
  const o = macBul(ham);
  if (!o) {
    console.log(`· ${tarih}: mackolik listesinde Elazığspor maçı yok.`);
    return;
  }
  const c = macCoz(o);
  const durum = durumUret(hedef, c, simdi);
  console.log(`⚽ ${durum.ev} ${durum.evGol}-${durum.depGol} ${durum.dep} · ${c.evre}${c.dk ? ` ${c.dk.dk}${c.dk.ek ? `+${c.dk.ek}` : ''}'` : ''}`);
  if (c.evre === 'once') {
    console.log('· Maç başlamadı; bayrağa yazılmadı.');
    return;
  }

  const sb = supabase();
  if (!sb) {
    console.log('Supabase ayarı yok; yalnız yazdırıldı:\n' + JSON.stringify(durum, null, 1));
    return;
  }
  const satir = await (await getir(`${sb.taban}/flags?key=eq.${ANAHTAR}&select=value`, { headers: sb.bas })).json();
  const mevcut = satir?.[0]?.value ?? null;
  if (elleYonetiliyor(mevcut, durum.macId, simdi)) {
    console.log('· Bu maç yönetici panelinden elle yönetiliyor; dokunulmadı.');
    return;
  }
  await getir(`${sb.taban}/flags?on_conflict=key`, {
    method: 'POST',
    headers: { ...sb.bas, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key: ANAHTAR, value: durum, label: 'Canlı maç durumu (mackolik, otomatik)' }),
  });
  console.log('✔ canli_mac güncellendi (uygulamada ~1 dk içinde görünür).');
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('canli-skor.mjs')) {
  main().catch((e) => {
    console.error('Hata:', e.message ?? e);
    process.exitCode = 1;
  });
}
