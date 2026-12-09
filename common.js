// Ерөнхий туслах функцүүд (index.html, admin.html хоёрт хамтдаа ашиглана)
const cfg = window.APP_CONFIG || {};
const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT");
const sb = configured ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

const STAFF_GROUPS = [
  "Захирал", "Сургалтын менежер", "Багш", "Бага ангийн багш", "Биеийн тамирын багш",
  "Нярав", "Нягтлан бодогч", "Архив бичиг хэрэг", "Номын санч",
  "Нийгмийн ажилтан", "Сэтгэлзүйч", "Эмч",
  "Сантехникч", "Цахилгаанчин", "Усны машины жолооч", "Үйлчлэгч", "Сахиул",
  "Тогооч", "Тогоочийн туслах", "Угаагч",
  "Дотуур байрны багш", "Дотуур байрны үйлчлэгч", "Дотуур байрны сахиул",
  "Гар багаж ашиглах", "Бусад"
];

function $(id) {
  return document.getElementById(id);
}

function show(id, on = true) {
  const node = $(id);
  if (node) node.hidden = !on;
}

function setMsg(id, text, kind) {
  const node = $(id);
  if (!node) return;
  node.textContent = text || "";
  node.className = "msg" + (kind ? " " + kind : "");
  node.hidden = !text;
}

// Аюулгүй DOM бүтээгч: хэрэглэгчийн текстийг зөвхөн textContent-оор оруулна
function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c === null || c === undefined) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

function ubParts(iso) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const o = {};
  for (const x of f.formatToParts(new Date(iso))) o[x.type] = x.value;
  return o;
}
// Бүх цагийг Улаанбаатарын цагаар, 24 цагийн хэлбэрээр харуулна
function fmtDate(iso) {
  if (!iso) return "";
  const o = ubParts(iso);
  return `${o.year}-${o.month}-${o.day} ${o.hour}:${o.minute}`;
}
function fmtTime(iso) {
  if (!iso) return "";
  const o = ubParts(iso);
  return `${o.hour}:${o.minute}`;
}

function translateError(err) {
  const m = (err && err.message) || String(err);
  if (/Invalid login credentials/i.test(m)) return "Имэйл эсвэл нууц үг буруу байна.";
  if (/already registered/i.test(m)) return "Энэ имэйл бүртгэлтэй байна. Нэвтрэх хэсгээр орно уу.";
  if (/Password should be at least/i.test(m)) return "Нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.";
  if (/Email not confirmed/i.test(m)) return "Имэйлээ баталгаажуулаагүй байна. Ирсэн имэйлээ шалгана уу.";
  if (/row-level security/i.test(m)) return "Үйлдэл хийх эрхгүй эсвэл сургуулийн лицензийн хугацаа дууссан байна.";
  if (/duplicate key/i.test(m)) return "Та энэ зааварт аль хэдийн гарын үсэг зурсан байна.";
  return m;
}

// Гарын үсэг зурах талбар (хуруу, хулгана, стилус)
class SignaturePad {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.drawing = false;
    this.dirty = false;
    this.resize();
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", (e) => this.start(e));
    canvas.addEventListener("pointermove", (e) => this.move(e));
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) {
      canvas.addEventListener(ev, () => this.end());
    }
  }
  resize() {
    // Дотоод нягтрал тогтмол: 300x120 (PNG ~3-4 КБ, сан хэмнэнэ)
    this.canvas.width = 300;
    this.canvas.height = 120;
    this.ctx.lineWidth = 2.2;
    this.ctx.lineCap = "round";
    this.ctx.lineJoin = "round";
    this.ctx.strokeStyle = "#111";
    this.ctx.fillStyle = "#fff";
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }
  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * this.canvas.width) / r.width,
      y: ((e.clientY - r.top) * this.canvas.height) / r.height
    };
  }
  start(e) {
    e.preventDefault();
    this.drawing = true;
    const p = this.pos(e);
    this.ctx.beginPath();
    this.ctx.moveTo(p.x, p.y);
    this.ctx.lineTo(p.x + 0.01, p.y + 0.01);
    this.ctx.stroke();
    this.dirty = true;
    try { this.canvas.setPointerCapture(e.pointerId); } catch (_) { /* зарим хөтөч дэмждэггүй */ }
  }
  move(e) {
    if (!this.drawing) return;
    e.preventDefault();
    const p = this.pos(e);
    this.ctx.lineTo(p.x, p.y);
    this.ctx.stroke();
  }
  end() {
    this.drawing = false;
  }
  clear() {
    this.dirty = false;
    this.resize();
  }
  isEmpty() {
    return !this.dirty;
  }
  toDataURL() {
    return this.canvas.toDataURL("image/png");
  }
}

// ---- Гэр–ажлын зам: тээврийн хэлбэр, газрын зураг (OpenStreetMap), маршрут ----
const MODES = { walk: "Явган", car: "Өөрийн машин", bus: "Нийтийн тээвэр", bike: "Дугуй" };
const UB_CENTER = [47.9184, 106.9177];

function haversineM(a, b) {
  const R = 6371000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Хаяг хайх: эхлээд OpenStreetMap Nominatim, олдохгүй бол Photon, дараа нь хаягийн төгсгөлийг
// (байшин, хашааны дугаар) хасаж давтана. near = {lat,lng} өгвөл сургуулийн орчмыг түрүүлнэ.
async function geocodeOnce(q, near, boundKm) {
  const out = [];
  const inside = (lat, lon) => !boundKm || !near || haversineM(near, { lat, lng: lon }) <= boundKm * 1000;
  try {
    let url = "https://nominatim.openstreetmap.org/search?format=json&limit=8&countrycodes=mn&accept-language=mn&q=" + encodeURIComponent(q);
    if (near) {
      const d = boundKm ? boundKm / 111 : 0.5;
      url += `&viewbox=${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}` + (boundKm ? "&bounded=1" : "");
    }
    const res = await fetch(url);
    if (res.ok) {
      (await res.json()).forEach((f) => out.push({ lat: parseFloat(f.lat), lon: parseFloat(f.lon), name: f.display_name }));
    }
  } catch (_) { /* Photon руу шилжинэ */ }
  if (out.length) return out;
  try {
    let url = "https://photon.komoot.io/api/?limit=10&q=" + encodeURIComponent(q);
    if (near) url += `&lat=${near.lat}&lon=${near.lng}`;
    const res = await fetch(url);
    if (res.ok) {
      const j = await res.json();
      (j.features || []).forEach((f) => {
        const p = f.properties || {};
        if (p.countrycode && p.countrycode !== "MN") return;
        const lat = f.geometry.coordinates[1], lon = f.geometry.coordinates[0];
        if (!inside(lat, lon)) return;
        out.push({ lat, lon, name: [p.name, p.street, p.district, p.city, p.state].filter(Boolean).join(", ") });
      });
    }
  } catch (_) { /* хоосон буцаана */ }
  return out;
}

// Эхлээд сургуулийн орчим (сумын төв, ~6 км) дотроос хайна. Олдохгүй бол өргөн хүрээнд хайна.
async function geocode(q, near) {
  const words = q.trim().split(/\s+/);
  const passes = near ? [6, 0] : [0];
  for (const km of passes) {
    for (let n = words.length; n >= Math.min(2, words.length); n--) {
      const found = await geocodeOnce(words.slice(0, n).join(" "), near, km);
      if (found.length) return { results: found, exact: n === words.length, local: km > 0 };
    }
  }
  return { results: [], exact: false, local: false };
}

// Маршрутын зай, хугацаа. Сервер хариу өгөхгүй бол шулуун зайгаас ойролцоо тооцно.
async function calcRoute(mode, from, to, withGeom) {
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const base = {
    walk: "https://routing.openstreetmap.de/routed-foot/route/v1/driving/",
    bike: "https://routing.openstreetmap.de/routed-bike/route/v1/driving/",
    car: "https://router.project-osrm.org/route/v1/driving/",
    bus: "https://router.project-osrm.org/route/v1/driving/"
  }[mode];
  try {
    const res = await fetch(base + coords + (withGeom ? "?overview=full&geometries=geojson" : "?overview=false"));
    const j = await res.json();
    if (j.code === "Ok" && j.routes && j.routes[0]) {
      const r = j.routes[0];
      let min = r.duration / 60;
      // Нийтийн тээвэр: машины хугацаанаас удаан (буудал, хүлээлт) гэж тооцно
      if (mode === "bus") min = min * 1.6 + 8;
      // Явган, дугуйн хугацааг ажиллах серверийн профайл буруу байж болзошгүй тул зайгаар шалгана
      const speed = { walk: 5, bike: 15 }[mode];
      if (speed) min = Math.max(min, (r.distance / 1000 / speed) * 60 * 0.9);
      return { distance_m: Math.round(r.distance), duration_min: Math.max(1, Math.round(min)), approx: false,
        coords: withGeom && r.geometry ? r.geometry.coordinates.map((p) => [p[1], p[0]]) : null };
    }
  } catch (_) { /* доорх ойролцоо тооцоонд шилжинэ */ }
  const d = haversineM(from, to) * 1.35;
  const kmh = { walk: 5, bike: 14, car: 25, bus: 18 }[mode];
  return { distance_m: Math.round(d), duration_min: Math.max(1, Math.round((d / 1000 / kmh) * 60)), approx: true,
    coords: withGeom ? [[from.lat, from.lng], [to.lat, to.lng]] : null };
}

function fmtKm(m) {
  return (m / 1000).toFixed(1) + " км";
}

// Leaflet газрын зураг: товшиж цэг сонгоно
function makePickMap(elId, center, onPick) {
  // Хуудас гүйлгэх үед зураг санамсаргүй томрохоос сэргийлж, товшсоны дараа дугуйгаар томруулна
  const map = L.map(elId, { scrollWheelZoom: false }).setView(center, 13);
  map.once("focus", () => map.scrollWheelZoom.enable());
  map.on("click", () => map.scrollWheelZoom.enable());
  const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: "© OpenStreetMap"
  });
  // Сансрын зураг (Esri World Imagery, түлхүүр шаардахгүй): хашаа, байшинг нүдээр харж товшино
  const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19, maxNativeZoom: 17, attribution: "Tiles © Esri, Maxar, Earthstar Geographics"
  });
  street.addTo(map);
  L.control.layers({ "Гудамж": street, "Сансар": sat }, null, { position: "topright", collapsed: false }).addTo(map);
  let marker = null;
  const api = {
    map,
    setPoint(lat, lng) {
      if (marker) marker.setLatLng([lat, lng]);
      else marker = L.marker([lat, lng]).addTo(map);
    },
    addFixed(lat, lng, label) {
      L.circleMarker([lat, lng], { radius: 9, color: "#0a5", fillOpacity: 0.7 }).addTo(map).bindTooltip(label);
    }
  };
  map.on("click", (e) => {
    api.setPoint(e.latlng.lat, e.latlng.lng);
    onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
  });
  return api;
}

/* Зааварчилгааны текстийг гарчиг/жагсаалт/тодруулга болгон харуулна (аюулгүй: зөвхөн textContent) */
function renderRich(container, text) {
  container.replaceChildren();
  let ul = null;
  const inline = (parent, s) => {
    s.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) {
        const b = document.createElement("strong");
        b.textContent = part.slice(2, -2);
        parent.append(b);
      } else if (part) parent.append(document.createTextNode(part));
    });
  };
  (text || "").split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line) { ul = null; return; }
    const bullet = line.match(/^([*\-•])\s+(.*)$/);
    if (bullet) {
      if (!ul) { ul = document.createElement("ul"); container.append(ul); }
      const li = document.createElement("li");
      inline(li, bullet[2]);
      ul.append(li);
      return;
    }
    ul = null;
    const isCaps = line.length >= 3 && line.length <= 90 &&
      line === line.toUpperCase() && line !== line.toLowerCase() && !/[.:]$/.test(line);
    const node = document.createElement(isCaps ? "h3" : "p");
    if (isCaps) node.textContent = line; else inline(node, line);
    container.append(node);
  });
}

const KIND_LABELS = {
  general: "Ерөнхий", daily: "Өдөр тутмын", initial: "Анхан шатны", pre: "Урьдчилсан",
  repeat: "Давтан", extra: "Нэмэлт (хэрэгтэй үед)", trip: "Томилолт, тэмцээн", commute: "Гэр–ажлын зам"
};

// Төхөөрөмжийн GPS/байршлыг авна (хэрэглэгч зөвшөөрөл өгнө). Утсан дээр нарийвчлал өндөр.
function getMyLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Таны хөтөч байршил авахыг дэмжихгүй байна.")); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }),
      (err) => reject(new Error(
        err.code === 1 ? "Байршил авахыг зөвшөөрөөгүй байна. Хөтчийн хаягийн мөрний хажууд байршлын зөвшөөрлийг «Зөвшөөрөх» болгоно уу."
        : err.code === 3 ? "Байршил авах хугацаа хэтэрлээ. Дахин оролдоно уу."
        : "Байршлыг тодорхойлж чадсангүй. Газрын зураг дээр гараараа товшино уу.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

// Улаанбаатарын өнөөдрийн огноо (YYYY-MM-DD)
function todayUB() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ulaanbaatar" }).format(new Date());
}

// "same:<id>" гэж лавласан гарын үсгийг жинхэнэ зургаар солино (сан хэмнэх зорилгоор нэг өдөр нэг удаа хадгалдаг)
async function resolveSignatures(acks) {
  const need = [...new Set(acks.filter((a) => a.signature && a.signature.startsWith("same:")).map((a) => a.signature.slice(5)))];
  if (!need.length) return acks;
  const { data } = await sb.from("acknowledgements").select("id, signature").in("id", need);
  const map = new Map((data || []).map((r) => [r.id, r.signature]));
  for (const a of acks) {
    if (a.signature && a.signature.startsWith("same:")) a.signature = map.get(a.signature.slice(5)) || "";
  }
  return acks;
}

// Ажилтны бүх ажлын бүлэг (давхар ажил хавсардаг хүн олон бүлэгтэй)
function groupsOf(p) {
  if (p && p.staff_groups && p.staff_groups.length) return p.staff_groups;
  return p && p.staff_group ? [p.staff_group] : [];
}
function buildGroupChecks(container, selected) {
  container.replaceChildren();
  container.classList.add("groups");
  const sel = new Set(selected || []);
  for (const g of STAFF_GROUPS) {
    const input = el("input", { type: "checkbox", value: g });
    input.checked = sel.has(g);
    container.append(el("label", { class: "check" }, input, el("span", {}, g)));
  }
}
function readGroupChecks(container) {
  return [...container.querySelectorAll("input:checked")].map((i) => i.value);
}

// ---- Ирц ----
const ATT_LUNCH_MIN = 60; // цайны цаг автоматаар хасагдана
const ATT_KINDS = { in: "Ирлээ", out_temp: "Түр гарлаа", back: "Буцаж ирлээ", out: "Явлаа" };

function fmtHM(min) {
  if (min === null || min === undefined) return "";
  const s = min < 0 ? "-" : "";
  const a = Math.abs(min);
  return `${s}${Math.floor(a / 60)} ц ${String(a % 60).padStart(2, "0")} мин`;
}

// Хуваарийн тухайн өдрийн цаг. sc.day_times[өдрийн дугаар 1..7] = {s: ирэх, e: тарах, l: цайны минут} байвал
// тэр өдөр өөрийн цагаар (ажлын цаг = тарах - ирэх - цай, шөнийн ээлж ч зөв), үгүй бол хуваарийн ерөнхий цаг,
// ажлын цаг нь ажилтны "өдрийн ажлын цаг" хэвээр.
function schedDay(sc, dow, reqHours) {
  const tm = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
  const o = sc && sc.day_times ? sc.day_times[dow] : null;
  const s = String((o && o.s) || (sc && sc.start_time) || "09:00").slice(0, 5);
  const e = String((o && o.e) || (sc && sc.end_time) || "18:00").slice(0, 5);
  const l = o && o.l !== undefined && o.l !== null && o.l !== "" ? Number(o.l) : (sc && sc.lunch_min !== undefined && sc.lunch_min !== null ? sc.lunch_min : ATT_LUNCH_MIN);
  let span = tm(e) - tm(s); if (span <= 0) span += 1440;
  return { startMin: tm(s), lunch: l, own: !!o, reqMin: o ? Math.max(0, span - l) : Math.round((reqHours || 8) * 60) };
}

// Нэг хүний нэг өдрийн бүртгэлээс ажилласан цагийг тооцно
function attSummary(events, reqH, lunchMin) {
  const lunch = lunchMin === undefined || lunchMin === null ? ATT_LUNCH_MIN : lunchMin;
  const ev = events.filter((e) => !e.voided).sort((a, b) => new Date(a.at) - new Date(b.at));
  const res = { events: ev, first: null, last: null, open: false, gapMin: 0, workedMin: null, reqMin: Math.round((reqH || 8) * 60), diffMin: null, manual: ev.some((e) => e.manual) };
  if (!ev.length) return res;
  const inEv = ev.find((e) => e.kind === "in") || ev[0];
  const outEv = [...ev].reverse().find((e) => e.kind === "out");
  res.first = inEv.at;
  let gapStart = null, gap = 0;
  for (const e of ev) {
    const t = new Date(e.at).getTime();
    if (e.kind === "out_temp" && gapStart === null) gapStart = t;
    else if (e.kind === "back" && gapStart !== null) { gap += t - gapStart; gapStart = null; }
  }
  if (outEv) {
    const to = new Date(outEv.at).getTime();
    if (gapStart !== null && to > gapStart) gap += to - gapStart;
    res.last = outEv.at;
    res.gapMin = Math.round(gap / 60000);
    const span = to - new Date(inEv.at).getTime();
    res.workedMin = Math.max(0, Math.round((span - gap) / 60000) - lunch);
    res.diffMin = res.workedMin - res.reqMin;
  } else {
    res.open = true;
    res.gapMin = Math.round(gap / 60000);
  }
  return res;
}
