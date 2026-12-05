// Shared helpers: data loading, teams, favourites (localStorage).
const DATA_BASE = "../data/";

async function loadJSON(path) {
  const r = await fetch(DATA_BASE + path, { cache: "no-cache" });
  if (!r.ok) throw new Error(path + " → HTTP " + r.status);
  return r.json();
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Same rule as admin/cardlib.py player_key()
function playerKey(name) {
  return String(name).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}
function splitMulti(s) { return String(s).split(" / ").map(x => x.trim()).filter(Boolean); }

// ── Teams ──
let TEAMS = { teams: {}, legacy: {} };
async function loadTeams() { try { TEAMS = await loadJSON("teams.json"); } catch (e) { console.warn(e); } }
function franchise(t) { return TEAMS.legacy[t] || t; }
function teamInfo(t) {
  const info = TEAMS.teams[t] || TEAMS.teams[franchise(t)];
  return info || { abbr: t.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase(), color: "#6366f1" };
}

// ── Favourites ──
// Stored as { v:1, cards: { "<slug>/<id>": {p, n, s, t, at} }, players: { "<key>": {name, at} } }
// Card entries carry a small snapshot so the favourites page works even if a product fails to load.
const FAV_KEY = "cardchecklist.favs.v1";
const Fav = {
  data: { v: 1, cards: {}, players: {} },
  load() {
    try {
      const d = JSON.parse(localStorage.getItem(FAV_KEY) || "null");
      if (d && d.cards && d.players) this.data = d;
    } catch (e) { /* private mode etc. */ }
  },
  save() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(this.data)); }
    catch (e) { toast("無法儲存最愛（瀏覽器封鎖了儲存空間）"); }
  },
  cardKey(slug, card) { return slug + "/" + card.id; },
  hasCard(slug, card) { return !!this.data.cards[this.cardKey(slug, card)]; },
  toggleCard(slug, card) {
    const k = this.cardKey(slug, card);
    if (this.data.cards[k]) delete this.data.cards[k];
    else this.data.cards[k] = { p: card.player, n: card.no, s: card.set, t: card.team, at: Date.now() };
    this.save(); return !!this.data.cards[k];
  },
  hasPlayer(name) { return !!this.data.players[playerKey(name)]; },
  anyPlayer(name) { return splitMulti(name).some(n => this.hasPlayer(n)); },
  togglePlayer(name) {
    const k = playerKey(name);
    if (this.data.players[k]) delete this.data.players[k];
    else this.data.players[k] = { name, at: Date.now() };
    this.save(); return !!this.data.players[k];
  },
  // Export/import as a compact base64 string so it can be pasted on another device.
  exportCode() { return btoa(unescape(encodeURIComponent(JSON.stringify(this.data)))); },
  importCode(code, merge = true) {
    const d = JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
    if (!d || typeof d.cards !== "object" || typeof d.players !== "object") throw new Error("格式不正確");
    if (merge) {
      Object.assign(this.data.cards, d.cards);
      Object.assign(this.data.players, d.players);
    } else this.data = { v: 1, cards: d.cards, players: d.players };
    this.save();
  },
};
Fav.load();
// Keep multiple open tabs in sync.
window.addEventListener("storage", e => { if (e.key === FAV_KEY) { Fav.load(); window.onFavsChanged && window.onFavsChanged(); } });

function toast(msg) {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; document.body.appendChild(el); }
  el.textContent = msg; el.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("show"), 1600);
}

// Natural sort for card numbers: "2" < "10", "BCP-2" < "BCP-10"
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// One card row. data-k is used by click delegation: "<slug>|<index>"
function cardRow(slug, card, idx) {
  const teams = splitMulti(card.team);
  const t0 = teamInfo(teams[0] || "");
  const players = splitMulti(card.player);
  const favP = Fav.anyPlayer(card.player);
  const tags = (card.tags || []).map(t => `<span class="badge tag">${esc(t)}</span>`).join("");
  const stars = players.map(p =>
    `<button class="icon star ${Fav.hasPlayer(p) ? "on" : ""}" data-act="player" data-name="${esc(p)}" title="最愛球員：${esc(p)}" aria-label="最愛球員 ${esc(p)}">${Fav.hasPlayer(p) ? "★" : "☆"}</button>`).join("");
  return `<div class="card ${favP ? "favplayer" : ""} ${card.pulled ? "is-pulled" : ""}" style="--team:${esc(t0.color)}">
    <div class="no">#${esc(card.no)}</div>
    <div class="who">
      <div class="player">${esc(card.player)} ${card.rc ? '<span class="badge rc">RC</span>' : ""}${card.first ? '<span class="badge first">1st</span>' : ""}${card.pulled ? '<span class="badge pulled">已抽出</span>' : ""}${tags}</div>
      <div class="meta">${esc(card.set)}${card.note ? " · " + esc(card.note) : ""}</div>
    </div>
    <div class="team">${teams.map(t => `<span class="abbr" style="background:${esc(teamInfo(t).color)}">${esc(teamInfo(t).abbr)}</span>`).join("")}<span class="full">${esc(card.team)}</span></div>
    <div class="icons">${reportable(card) ? `<button class="icon report" data-report="${esc(slug)}|${esc(card.id)}" title="通報這張卡（附圖片或網址）" aria-label="通報">📣</button>` : ""}${card.ref_image ? `<button class="refimg" data-refimg="${esc(DATA_BASE + card.ref_image)}?v=${esc(card.ref_image_v || "")}" data-cap="${esc("#" + card.no + " " + card.player)}" title="參考圖片" aria-label="參考圖片">🖼</button>` : ""}${stars}<button class="icon heart ${Fav.hasCard(slug, card) ? "on" : ""}" data-act="card" data-k="${esc(slug)}|${idx}" title="最愛卡片" aria-label="最愛卡片">${Fav.hasCard(slug, card) ? "♥" : "♡"}</button></div>
  </div>`;
}

// In-page confirmation dialog (works everywhere, unlike window.confirm in some embedded browsers).
// confirmDialog("訊息", { ok: "移除", danger: true }) -> Promise<boolean>
function confirmDialog(message, opt = {}) {
  let d = document.getElementById("confirm-dlg");
  if (!d) {
    d = document.createElement("dialog");
    d.id = "confirm-dlg"; d.className = "confirm";
    d.innerHTML = `<p class="msg"></p><div class="actions"><button class="btn" data-r="0">取消</button><button class="btn ok" data-r="1">確定</button></div>`;
    document.body.appendChild(d);
  }
  d.querySelector(".msg").textContent = message;
  const ok = d.querySelector(".ok");
  ok.textContent = opt.ok || "確定";
  ok.classList.toggle("danger", !!opt.danger);
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (done) return; done = true; d.close(); resolve(v); };
    d.onclick = e => {
      const b = e.target.closest("[data-r]");
      if (b) finish(b.dataset.r === "1");
      else if (e.target === d) finish(false);          // click on the backdrop
    };
    d.onclose = () => finish(false);                     // Esc
    d.showModal(); ok.focus();
  });
}

// Reference image lightbox: any [data-refimg] button opens it. Runs in the capture phase and
// stops the click, so page-level [data-act] handlers never see it.
document.addEventListener("click", e => {
  const b = e.target.closest("[data-refimg]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  let d = document.getElementById("refimg-dlg");
  if (!d) {
    d = document.createElement("div"); d.id = "refimg-dlg"; d.className = "refimg-dlg";
    d.innerHTML = `<figure><img alt=""><figcaption></figcaption></figure><button class="refimg-x" aria-label="關閉">✕</button>`;
    d.addEventListener("click", ev => { if (ev.target.tagName !== "IMG") d.hidden = true; });
    document.addEventListener("keydown", ev => { if (ev.key === "Escape") d.hidden = true; });
    document.body.appendChild(d);
  }
  d.querySelector("img").src = b.dataset.refimg;
  d.querySelector("figcaption").textContent = b.dataset.cap || "";
  d.hidden = false;
  if (typeof track === "function") try { track("ref_image_open", { card: b.dataset.cap }); } catch (_) {}
}, true);

// ── Report button: send a photo and/or link to the admin (via a Google Apps Script) ──
// Pages set REPORT_CTX = { product, sets:Set, cards:{id->card} } to show 📣 on cards in
// pulled-tracked sets that are not pulled yet. Hidden entirely when no endpoint is configured.
var REPORT_CTX = null;
function reportOn() { return !!(window.SITE_CONFIG && SITE_CONFIG.reportEndpoint); }
function reportable(card) {
  return reportOn() && REPORT_CTX && !card.pulled && REPORT_CTX.sets.has(card.set);
}
function shrinkImage(file, max = 1600) {
  // Phone photos are often 5-10 MB; send a JPEG of at most `max` px instead.
  return new Promise((ok, bad) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
      ok(cv.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(u); bad(new Error("無法讀取這張圖片")); };
    img.src = u;
  });
}
function openReport(card) {
  let d = document.getElementById("report-dlg");
  if (!d) {
    d = document.createElement("div"); d.id = "report-dlg"; d.className = "report-dlg";
    d.innerHTML = `<form class="report-box" novalidate>
      <h3>📣 通報</h3>
      <div class="report-card"></div>
      <label>圖片 <small>（照片或截圖）</small><input type="file" name="image" accept="image/*"></label>
      <img class="report-prev" alt="" hidden>
      <label>網址 <small>（例如拍賣或社群貼文）</small><input type="url" name="url" placeholder="https://…" maxlength="500"></label>
      <label>說明 <small>（選填）</small><textarea name="note" rows="3" maxlength="1000"></textarea></label>
      <label>你的暱稱 <small>（選填）</small><input type="text" name="nick" maxlength="60"></label>
      <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
      <div class="report-err"></div>
      <div class="report-actions"><button type="button" class="btn" data-x>取消</button><button type="submit" class="btn primary">送出</button></div>
    </form>`;
    document.body.appendChild(d);
    const f = d.querySelector("form");
    d.addEventListener("click", e => { if (e.target === d || e.target.hasAttribute("data-x")) d.hidden = true; });
    document.addEventListener("keydown", e => { if (e.key === "Escape") d.hidden = true; });
    f.image.onchange = async () => {
      const prev = d.querySelector(".report-prev"); d._img = null; prev.hidden = true;
      const file = f.image.files[0]; if (!file) return;
      try { d._img = await shrinkImage(file); prev.src = d._img; prev.hidden = false; }
      catch (e) { d.querySelector(".report-err").textContent = e.message; f.image.value = ""; }
    };
    f.onsubmit = async e => {
      e.preventDefault();
      const err = d.querySelector(".report-err"), btn = f.querySelector("[type=submit]");
      const url = f.url.value.trim();
      err.textContent = "";
      if (!d._img && !url) { err.textContent = "請附上圖片或網址"; return; }
      if (url && !/^https?:\/\//i.test(url)) { err.textContent = "網址要以 http:// 或 https:// 開頭"; return; }
      let last = 0; try { last = +(localStorage.getItem("reportAt") || 0); } catch (_) {}
      if (Date.now() - last < 20000) { err.textContent = "請稍等幾秒再送出下一筆"; return; }
      btn.disabled = true; btn.textContent = "送出中…";
      try {
        const r = await fetch(SITE_CONFIG.reportEndpoint, {
          method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },   // text/plain = no CORS preflight
          body: JSON.stringify({ card: d._card, url, image: d._img, note: f.note.value.trim(), name: f.nick.value.trim(), website: f.website.value, page: location.href }),
        });
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || "送出失敗");
        try { localStorage.setItem("reportAt", String(Date.now())); } catch (_) {}
        d.hidden = true; toast("已送出，謝謝你的通報！");
        if (typeof track === "function") try { track("report_sent", { card: d._card.no || "" }); } catch (_) {}
      } catch (e2) { err.textContent = (e2 instanceof TypeError || e2 instanceof SyntaxError) ? "送出失敗，請檢查網路後再試" : e2.message; }
      finally { btn.disabled = false; btn.textContent = "送出"; }
    };
  }
  const f = d.querySelector("form"); f.reset(); d._img = null;
  d.querySelector(".report-prev").hidden = true; d.querySelector(".report-err").textContent = "";
  const ctx = REPORT_CTX || {};
  d._card = card ? { product: ctx.product || "", no: card.no, player: card.player, set: card.set, team: card.team, id: card.id } : { product: ctx.product || "" };
  d.querySelector(".report-card").textContent = card ? `${ctx.product || ""}　#${card.no} ${card.player}（${card.set}）` : (ctx.product ? `${ctx.product}（一般通報）` : "一般通報");
  d.hidden = false;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-report]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const id = b.dataset.report.split("|").slice(1).join("|");
  openReport(id ? (REPORT_CTX && REPORT_CTX.cards[id]) || null : null);
}, true);
