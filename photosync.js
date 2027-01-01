/* ===== LOCKIN — photos de progrès synchronisées avec ton compte ===== */
const PH = { missing: new Set(), busy: false, err: null };
const cloudOK = () => AUTH.user && AUTH.mod && AUTH.mod.photoPut;
async function shrinkForCloud(data) {
  if (data.length < 900000) return data;
  return new Promise(res => { const img = new Image(); img.onload = () => { const r = Math.min(1, 800 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.6)); }; img.onerror = () => res(data); img.src = data; });
}
// envoie les photos de ce téléphone qui sont pas encore dans le cloud
async function photoUpload() {
  if (!cloudOK() || PH.busy) return; PH.busy = true;
  try {
    for (const p of S.photos) {
      if (p.up) continue;
      const data = await IDB.get(p.id); if (!data) continue;
      await AUTH.mod.photoPut(p.id, await shrinkForCloud(data), p.d); p.up = true; save();
    }
    PH.err = null;
  } catch (e) { PH.err = e.code || e.message; console.warn('photos', e); }
  PH.busy = false;
}
// photo absente de ce téléphone → on la prend dans le cloud
async function photoFetch(id) {
  if (!cloudOK()) return null;
  try { const d = await AUTH.mod.photoGet(id); if (d) { await IDB.put(id, d); const p = S.photos.find(x => x.id === id); if (p && !p.up) { p.up = true; save(); } } return d; }
  catch (e) { PH.err = e.code || e.message; return null; }
}
// chargement des vignettes : local d'abord, sinon cloud, sinon « pas sur ce téléphone »
function loadThumbs() {
  $$('img[data-photo]').forEach(async img => {
    const id = img.dataset.photo; let src = await IDB.get(id).catch(() => null);
    if (!src) src = await photoFetch(id);
    if (src) { img.src = src; PH.missing.delete(id); return; }
    PH.missing.add(id);
    const b = img.closest('.ph'); if (b && !b.querySelector('.ph-miss')) b.insertAdjacentHTML('afterbegin', `<div class="ph-miss" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12px;color:var(--mute);text-align:center;padding:8px">📵<span>Pas sur ce téléphone</span></div>`);
  });
}
(function hookBody() {
  const P = POST.body; POST.body = () => { if (P) P(); loadThumbs(); photoUpload(); };
})();
// ajout → envoyer ; suppression → effacer du cloud aussi
(function () {
  const _del = A.delPhoto; A.delPhoto = el => { const id = el.dataset.id; _del(el); setTimeout(() => { if (!S.photos.some(p => p.id === id) && cloudOK()) AUTH.mod.photoDel(id).catch(() => { }); }, 1500); };
  const _vp = A.viewPhoto; A.viewPhoto = async el => {
    const id = el.dataset.id; if (!(await IDB.get(id).catch(() => null))) await photoFetch(id);
    if (PH.missing.has(id) && !(await IDB.get(id).catch(() => null))) {
      const p = S.photos.find(x => x.id === id);
      return openSheet(() => `<h2 class="sh-t">📵 Photo introuvable</h2><p class="muted">Cette photo du ${p ? cap(dateLong(parseDk(p.d))) : ''} a été prise sur un autre appareil (ou dans Safari au lieu de l’app), avant que les photos se synchronisent avec ton compte.</p><p class="muted sm mt8">Ouvre Lockin là où tu l’as prise, connecté à ton compte : elle va s’envoyer toute seule.</p><button class="btn block danger-ghost mt" data-a="delPhoto" data-id="${id}">Supprimer</button>`);
    }
    return _vp(el);
  };
})();
// au login + au retour dans l'app
setTimeout(photoUpload, 4000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(photoUpload, 2000); });

/* ---------- mise à jour automatique : si une nouvelle version est en ligne, on la charge ---------- */
async function checkUpdate() {
  try {
    const t = await (await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' })).text();
    const m = t.match(/lockin-v([\d.]+)/); if (!m || m[1] === VERSION) return;
    if (sessionStorage.getItem('lk_upd') === m[1]) return; // déjà essayé pour cette version
    sessionStorage.setItem('lk_upd', m[1]);
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg) await reg.update().catch(() => { });
    const ks = await caches.keys(); await Promise.all(ks.filter(k => k.startsWith('lockin-v')).map(k => caches.delete(k)));
    toast('Mise à jour de Lockin…', 1500); setTimeout(() => location.reload(), 900);
  } catch (e) { }
}
setTimeout(checkUpdate, 2500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(checkUpdate, 1000); });
