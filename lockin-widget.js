// Lockin — widget « Gym » pour Scriptable (iOS)
// 75 jours, un après l'autre : le plus vieux en haut à gauche → aujourd'hui en bas à droite.
// 1re fois : lance ce script dans Scriptable pour te connecter (courriel + mot de passe Lockin).

const API_KEY = "AIzaSyD-ntbSenTgY07B48MSNNFBw5EkIQm0gaI";
const PROJECT = "lockin-db6d3";
const APP_URL = "https://lavageld.github.io/lockin/";
const DAYS = 75;
const COLOR = "#FF6B57";

// ---------- dates ----------
const pad = n => String(n).padStart(2, "0");
const dk = d => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const sod = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const startOfWeek = d => { const x = sod(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

// ---------- même logique que l'app ----------
function defaultGymDays(n) { return ({ 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] })[Math.max(1, Math.min(7, n || 4))]; }
function habitStart(S) {
  const c = []; if (S.profile && S.profile.at) c.push(dk(S.profile.at));
  if (S.workouts && S.workouts[0]) c.push(dk(S.workouts[0].start));
  const lk = Object.keys(S.log || {}).filter(k => (S.log[k] || []).length).sort()[0]; if (lk) c.push(lk);
  if (S.body && S.body[0]) c.push(S.body[0].d);
  const wk = Object.keys(S.water || {}).filter(k => S.water[k] > 0).sort()[0]; if (wk) c.push(wk);
  return c.length ? c.sort()[0] : dk(new Date());
}
function gymStatuses(S, weeks) {
  // flexible : (7 − séances visées) jours de repos par semaine, n'importe quel jour
  const today = dk(new Date()), start = habitStart(S), budget = S.settings.restAllowed != null ? Math.max(0, Math.min(7, S.settings.restAllowed)) : Math.max(0, 7 - (S.settings.weeklyTarget || 4)), t = Math.max(1, 7 - budget), R = S.restDays || {};
  const did = new Set((S.workouts || []).map(w => dk(w.start))), out = {}, curWs = startOfWeek(new Date()), W = [];
  for (let w = weeks; w >= 0; w--) {
    const ws = addDays(curWs, -7 * w);
    const days = Array.from({ length: 7 }, (_, i) => { const k = dk(addDays(ws, i)); return { k, did: did.has(k) }; });
    const off = days.filter(d => !d.did && d.k >= start && (d.k < today || (d.k === today && R[d.k])));
    off.sort((x, y) => (R[y.k] ? 1 : 0) - (R[x.k] ? 1 : 0) || (x.k < y.k ? -1 : 1));
    const restSet = new Set(off.slice(0, budget).map(d => d.k));
    days.forEach(d => {
      if (d.k > today) out[d.k] = d.did ? "gym" : "future";
      else if (d.k < start) out[d.k] = "off";
      else if (d.did) out[d.k] = "gym";
      else if (restSet.has(d.k)) out[d.k] = "rest";
      else if (d.k === today) out[d.k] = "pending";
      else out[d.k] = "skip";
    });
    const n = days.filter(d => d.did && d.k >= start).length;
    W.push({ extra: Math.max(0, n - t), left: days.filter(d => out[d.k] === "skip"), current: w === 0 });
  }
  for (let w = 0; w < W.length; w++) {
    const next = W[w + 1];
    W[w].left.forEach(d => {
      if (next && next.extra > 0) { next.extra--; out[d.k] = "swap"; }
      else out[d.k] = (W[w].current || (next && next.current)) ? "pending" : "miss";
    });
  }
  return out;
}
const GOOD = new Set(["gym", "rest", "swap"]);

// ---------- données ----------
const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), "lockin-cache.json");
async function askLogin() {
  const a = new Alert();
  a.title = "Lockin"; a.message = "Connecte-toi avec ton compte Lockin (une seule fois).";
  a.addTextField("Courriel", Keychain.contains("lockin_email") ? Keychain.get("lockin_email") : "");
  a.addSecureTextField("Mot de passe", "");
  a.addAction("Connexion"); a.addCancelAction("Annuler");
  if (await a.present() === -1) return false;
  Keychain.set("lockin_email", a.textFieldValue(0).trim()); Keychain.set("lockin_pw", a.textFieldValue(1));
  return true;
}
async function loadState() {
  if (!Keychain.contains("lockin_email") || !Keychain.contains("lockin_pw")) throw new Error("login");
  const r = new Request(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`);
  r.method = "POST"; r.headers = { "Content-Type": "application/json" };
  r.body = JSON.stringify({ email: Keychain.get("lockin_email"), password: Keychain.get("lockin_pw"), returnSecureToken: true });
  const auth = await r.loadJSON();
  if (!auth.idToken) throw new Error("login");
  const d = new Request(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/users/${auth.localId}`);
  d.headers = { Authorization: "Bearer " + auth.idToken };
  const doc = await d.loadJSON();
  if (!doc.fields || !doc.fields.data) throw new Error("Aucune donnée synchronisée");
  const S = JSON.parse(doc.fields.data.stringValue);
  fm.writeString(cachePath, JSON.stringify(S));
  return S;
}

// ---------- dessin ----------
function drawGrid(st, keys, cols, widthPt, maxH) {
  const scale = 3, rows = Math.ceil(keys.length / cols);
  const cell = Math.min((widthPt * scale) / (cols + (cols - 1) * 0.28), maxH ? (maxH * scale) / (rows + (rows - 1) * 0.28) : 1e9), gap = cell * 0.28;
  widthPt = (cols * cell + (cols - 1) * gap) / scale;
  const ctx = new DrawContext();
  ctx.size = new Size(widthPt * scale, rows * cell + (rows - 1) * gap);
  ctx.opaque = false; ctx.respectScreenScale = false;
  keys.forEach((k, i) => {
    const x = (i % cols) * (cell + gap), y = Math.floor(i / cols) * (cell + gap);
    const p = new Path(); p.addRoundedRect(new Rect(x, y, cell, cell), cell * 0.24, cell * 0.24);
    const s = st[k];
    if (s === "pending") {
      const q = new Path(); const b = cell * 0.08; q.addRoundedRect(new Rect(x + b, y + b, cell - 2 * b, cell - 2 * b), cell * 0.2, cell * 0.2);
      ctx.addPath(q); ctx.setStrokeColor(new Color(COLOR, 0.75)); ctx.setLineWidth(b * 1.6); ctx.strokePath();
      return;
    }
    ctx.addPath(p);
    ctx.setFillColor(s === "gym" || s === "rest" || s === "swap" ? new Color(COLOR) : s === "miss" ? new Color("#FF453A", 0.32) : new Color("#FFFFFF", 0.06));
    ctx.fillPath();
  });
  return { img: ctx.getImage(), w: widthPt, h: (rows * cell + (rows - 1) * gap) / scale };
}

// taille réelle du widget selon l'écran (points) — iOS donne pas la taille, on l'estime
function widgetSize(family) {
  let sw = 393; try { const z = Device.screenSize(); sw = Math.min(z.width, z.height); } catch (e) { }
  if (Device.isPad && Device.isPad()) return { small: [155, 155], medium: [329, 155], large: [329, 345], extraLarge: [690, 345] }[family] || [329, 155];
  const sq = Math.round(sw * 0.405), wide = Math.round(sw * 0.86), tall = Math.round(sw * 0.885);
  return { small: [sq, sq], medium: [wide, sq], large: [wide, tall] }[family] || [wide, sq];
}
// choisit le nombre de colonnes/rangées qui donne les plus grosses cases pour ~75 jours
function bestGrid(W, H, target) {
  let best = null;
  for (let cols = 4; cols <= 40; cols++) {
    const rows = Math.ceil(target / cols);
    const cell = Math.min(W / (cols + (cols - 1) * 0.28), H / (rows + (rows - 1) * 0.28));
    const n = cols * rows, waste = (n - target) / target;
    const score = cell * (1 - waste * 0.8);
    if (!best || score > best.score) best = { cols, rows, n, cell, score };
  }
  return best;
}
function build(S, family) {
  const big = family === "large" || family === "extraLarge", small = family === "small";
  const [ww, wh] = widgetSize(family), pad = small ? 12 : 14;
  const headH = small ? 22 : big ? 28 : 24, footH = small ? 14 : 16, gap = small ? 6 : 8;
  const gridW = ww - pad * 2, gridH = wh - pad * 2 - headH - footH - gap * 2;
  const L = bestGrid(gridW, gridH, DAYS), days = L.n; // grille pleine : aujourd'hui toujours en bas à droite
  const st = gymStatuses(S, Math.ceil(days / 7) + 3), today = new Date();
  const keys = []; for (let i = days - 1; i >= 0; i--) keys.push(dk(addDays(today, -i)));
  let good = 0, bad = 0; keys.forEach(k => { if (GOOD.has(st[k])) good++; else if (st[k] === "miss") bad++; });
  const all = Object.keys(st).filter(k => k <= dk(today)).sort(); let streak = 0;
  for (let i = all.length - 1; i >= 0; i--) { const s = st[all[i]]; if (s === "pending") continue; if (GOOD.has(s)) streak++; else break; }
  const pct = good + bad ? Math.round(good / (good + bad) * 100) : 100;

  const w = new ListWidget();
  w.backgroundColor = new Color("#0A0A0B"); w.url = APP_URL;
  w.setPadding(pad, pad, pad - 2, pad);
  const head = w.addStack(); head.centerAlignContent();
  const t = head.addText("Gym"); t.font = Font.boldSystemFont(small ? 14 : big ? 20 : 16); t.textColor = new Color(COLOR);
  head.addSpacer();
  const pill = head.addStack(); pill.backgroundColor = new Color("#1C1C1F"); pill.cornerRadius = 10; pill.setPadding(3, 8, 3, 8);
  const s = pill.addText(`🔥 ${streak}`); s.font = Font.boldSystemFont(small ? 12 : big ? 16 : 13); s.textColor = Color.white();
  w.addSpacer();
  const g = drawGrid(st, keys, L.cols, gridW, gridH);
  const row = w.addStack(); row.addSpacer(); const im = row.addImage(g.img); im.imageSize = new Size(g.w, g.h); row.addSpacer();
  w.addSpacer();
  const foot = w.addStack(); foot.centerAlignContent();
  const p1 = foot.addText(`${pct} %`); p1.font = Font.boldSystemFont(small ? 11 : big ? 15 : 13); p1.textColor = Color.white();
  const p2 = foot.addText(`  (${good}/${good + bad})`); p2.font = Font.systemFont(small ? 10 : big ? 13 : 12); p2.textColor = new Color("#8E8E93");
  foot.addSpacer(); const l = foot.addText(`${days} j`); l.font = Font.systemFont(small ? 10 : 11); l.textColor = new Color("#8E8E93");
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  return w;
}
function message(txt) {
  const w = new ListWidget(); w.backgroundColor = new Color("#0A0A0B"); w.url = "scriptable:///run/" + encodeURIComponent(Script.name());
  const t = w.addText("🔒 Lockin"); t.font = Font.boldSystemFont(15); t.textColor = new Color(COLOR);
  w.addSpacer(6); const m = w.addText(txt); m.font = Font.systemFont(12); m.textColor = Color.white();
  return w;
}

// ---------- mise à jour automatique du script ----------
async function selfUpdate() {
  try {
    const code = await new Request(APP_URL + "lockin-widget.js?" + Date.now()).loadString();
    if (!code.startsWith("// Lockin — widget") || code.length < 3000) return;
    const ic = FileManager.iCloud(), lc = FileManager.local();
    for (const f of [ic, lc]) {
      let p; try { p = f.joinPath(f.documentsDirectory(), Script.name() + ".js"); } catch (e) { continue; }
      if (f.fileExists(p)) { if (f.readString(p) !== code) f.writeString(p, code); return; }
    }
  } catch (e) { }
}

let PREVIEW = null;
// ---------- main ----------
async function main() {
  await selfUpdate();
  let family = config.widgetFamily || "medium";
  if (!config.runsInWidget) {
    if (Keychain.contains("lockin_email")) {
      const a = new Alert(); a.title = "Lockin"; a.message = `Connecté : ${Keychain.get("lockin_email")}`;
      a.addAction("Aperçu petit"); a.addAction("Aperçu moyen"); a.addAction("Aperçu grand"); a.addAction("Changer de compte"); a.addCancelAction("Fermer");
      const c = await a.present();
      if (c === -1) return;
      if (c === 3 && !(await askLogin())) return;
      PREVIEW = ["small", "medium", "large", "medium"][c];
    } else if (!(await askLogin())) return;
  }
  if (!config.runsInWidget && PREVIEW) family = PREVIEW;
  let widget;
  try { widget = build(await loadState(), family); }
  catch (e) {
    if (e.message === "login") widget = message("Ouvre Scriptable et lance le script « " + Script.name() + " » pour te connecter.");
    else if (fm.fileExists(cachePath)) widget = build(JSON.parse(fm.readString(cachePath)), family);
    else widget = message("Pas de connexion pour l’instant. " + e.message);
  }
  if (config.runsInWidget) Script.setWidget(widget);
  else { const f = family; await (f === "small" ? widget.presentSmall() : f === "large" ? widget.presentLarge() : widget.presentMedium()); }
}
await main();
Script.complete();
