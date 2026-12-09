// Ажилтны хуудас: QR уншуулсны дараа нээгдэнэ (index.html?doc=<id>)
const docId = new URLSearchParams(location.search).get("doc");
let authMode = "login";
let pad = null;
let currentUser = null;
let currentDoc = null;
let currentProfile = null;
let currentSchool = null;
let routeMap = null;
let homePoint = null;
let routeLine = null;
let schoolMarked = false;
let previewSeq = 0;
let hasRoute = false;
let bundleDocs = [];
let bundlePad = null;
let recovering = false;

function hideViews() {
  for (const id of ["view-auth", "view-join", "view-doc", "view-home", "view-route", "view-bundle", "view-reset"]) show(id, false);
}

async function route() {
  if (recovering) return;
  hideViews();
  setMsg("msg-global", "");
  if (!sb) {
    setMsg("msg-global", "config.js дотор Supabase тохиргоог бөглөөгүй байна.", "error");
    return;
  }
  const { data } = await sb.auth.getSession();
  const session = data.session;
  show("btn-logout", !!session);
  if (!session) {
    show("view-auth");
    return;
  }
  currentUser = session.user;
  const { data: profile, error } = await sb
    .from("profiles").select("*").eq("id", currentUser.id).maybeSingle();
  if (error) {
    setMsg("msg-global", translateError(error), "error");
    return;
  }
  if (!profile) {
    show("view-join");
    return;
  }
  currentProfile = profile;
  if (!docId) {
    await loadHome();
    return;
  }
  await loadDoc();
}

// ---- Нүүр: миний зам + миний зааварчилгаанууд ----
async function onMyGroups() {
  const gs = readGroupChecks($("my-groups"));
  if (!gs.length) { setMsg("msg-global", "Дор хаяж нэг ажлын бүлэг сонгоно уу.", "error"); return; }
  const { error } = await sb.rpc("set_staff_groups", { p_user: currentUser.id, p_groups: gs });
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  currentProfile.staff_groups = gs;
  currentProfile.staff_group = gs[0];
  setMsg("msg-global", "Ажлын бүлэг шинэчлэгдлээ.");
  await loadHome();
}

async function loadHome() {
  const [routeRes, schoolRes] = await Promise.all([
    sb.from("commute_routes").select("*").eq("user_id", currentUser.id).maybeSingle(),
    sb.from("schools").select("work_lat, work_lng, work_name").eq("id", currentProfile.school_id).maybeSingle()
  ]);
  currentSchool = schoolRes.data;
  hasRoute = !!routeRes.data;
  if (!routeRes.data) {
    showRouteSetup(false);
    return;
  }
  const r = routeRes.data;
  $("route-summary").textContent =
    `${MODES[r.mode] || r.mode} · ойролцоогоор ${fmtKm(r.distance_m)} · ${r.duration_min} минут`;
  const mine = groupsOf(currentProfile);
  buildGroupChecks($("my-groups"), mine);
  $("my-groups-summary").textContent = "Миний ажлын бүлэг: " + (mine.join(", ") || "сонгоогүй") + " (өөрчлөх)";
  show("view-home");
  loadAttendance();
  if (!window.__rqInit) {
    window.__rqInit = true;
    $("rq-from").value = todayUB();
    $("rq-to").value = todayUB();
    $("btn-rq").addEventListener("click", sendRequest);
  }
  loadRequests();
  await loadMyDocs(r);
}

async function loadMyDocs(route) {
  const box = $("my-docs");
  box.replaceChildren();
  const { data: docs, error } = await sb
    .from("documents").select("id, title, audience, kind, commute_mode, frequency, target_users, active, extra_type")
    .eq("active", true).order("created_at", { ascending: false });
  if (error) {
    box.append(el("p", { class: "muted" }, translateError(error)));
    return;
  }
  // Хэрэгтэй үед авдаг зааварчилгаа (төрлөөр сонгоно): өдрийн багцад орохгүй, хүн бүрт харагдана
  const OPT = ["extra", "initial", "pre", "repeat", "general"];
  const optDocs = docs.filter((d) => OPT.includes(d.kind));
  const mine = docs.filter((d) => {
    if (OPT.includes(d.kind)) return false;
    if (d.kind === "commute") return d.commute_mode === route.mode;
    if (d.target_users && d.target_users.length) return d.target_users.includes(currentUser.id);
    return !d.audience || !d.audience.length || groupsOf(currentProfile).some((g) => d.audience.includes(g));
  });
  const { data: acks } = await sb.from("acknowledgements").select("document_id, sign_date").eq("user_id", currentUser.id);
  const today = todayUB();
  const freq = new Map(docs.map((d) => [d.id, d.frequency]));
  const signed = new Set((acks || []).filter((a) => freq.get(a.document_id) !== "daily" || a.sign_date === today).map((a) => a.document_id));
  const docRow = (d, done, extra) => el("div", { class: "doc-link" },
    el("div", {},
      el("strong", {}, d.title),
      el("div", { class: "muted" }, d.kind === "extra" ? "Нэмэлт" : (KIND_LABELS[d.kind] || "Ерөнхий"))),
    el("div", { class: "row", style: "margin:0" },
      el("span", { class: "badge " + (done ? "ok" : (extra ? "" : "no")) },
        d.frequency === "daily" ? (done ? "Өнөөдөр зурсан" : (extra ? "Өнөөдөр аваагүй" : "Өнөөдөр зураагүй")) : (done ? "Зурсан" : "Зураагүй")),
      el("a", { class: "btn", href: "index.html?doc=" + encodeURIComponent(d.id) }, done ? "Харах" : "Унших")));
  const xbox = $("extra-docs");
  xbox.replaceChildren();
  show("extra-wrap", optDocs.length > 0);
  const CATS = [["initial", "Анхан шатны зааварчилгаа"], ["pre", "Урьдчилсан зааварчилгаа"], ["repeat", "Давтан зааварчилгаа"], ["general", "Бусад зааварчилгаа"]];
  const groups = []; // [нэр, жагсаалт]
  const extraList = optDocs.filter((d) => d.kind === "extra");
  const byType = new Map();
  for (const d of extraList) {
    const t = d.extra_type || "Бусад";
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t).push(d);
  }
  for (const [t, l] of byType) groups.push(["Нэмэлт: " + t, l]);
  for (const [k, label] of CATS) {
    const l = optDocs.filter((d) => d.kind === k);
    if (l.length) groups.push([label, l]);
  }
  const sel = el("select", { id: "opt-type" },
    el("option", { value: "" }, "— Зааварчилгааны төрлөө сонгоно уу —"),
    ...groups.map(([n, l], i) => el("option", { value: String(i) }, n + " (" + l.length + ")")));
  const listBox = el("div", {});
  sel.addEventListener("change", () => {
    listBox.replaceChildren();
    const g = groups[Number(sel.value)];
    if (sel.value === "" || !g) return;
    for (const d of g[1]) listBox.append(docRow(d, signed.has(d.id), true));
  });
  xbox.append(sel, listBox);
  if (!mine.length) {
    box.append(el("p", { class: "muted" }, "Танд хамаарах зааварчилгаа одоогоор алга."));
    show("bundle-cta", false);
    return;
  }
  bundleDocs = mine.filter((d) => !signed.has(d.id));
  show("bundle-cta", bundleDocs.length >= 2);
  if (bundleDocs.length >= 2) $("btn-bundle").textContent = `Зураагүй ${bundleDocs.length} зааврыг нэг дор унших, нэг гарын үсэг зурах`;
  // Гэр–ажлын зам эхэндээ
  mine.sort((a, b) => (a.kind === "commute" ? -1 : 0) - (b.kind === "commute" ? -1 : 0));
  for (const d of mine) box.append(docRow(d, signed.has(d.id), false));
}

// ---- Маршрут тохируулах (OpenStreetMap) ----
function showRouteSetup(canCancel) {
  setMsg("msg-route", "");
  show("view-home", false);
  show("view-route");
  show("btn-route-cancel", canCancel);
  if (!currentSchool || currentSchool.work_lat == null) {
    setMsg("msg-route", "Сургуулийн байршлыг админ тохируулаагүй байна. Админд хэлнэ үү.", "error");
  }
  const work = currentSchool && currentSchool.work_lat != null
    ? { lat: currentSchool.work_lat, lng: currentSchool.work_lng } : null;
  homePoint = null;
  if (!routeMap) {
    routeMap = makePickMap("map", work ? [work.lat, work.lng] : UB_CENTER, (p) => { homePoint = p; previewRoute(); });
  }
  if (work) {
    routeMap.map.setView([work.lat, work.lng], 15);
    if (!schoolMarked) {
      routeMap.addFixed(work.lat, work.lng, currentSchool.work_name || "Сургууль");
      schoolMarked = true;
    }
    if (routeLine) { routeMap.map.removeLayer(routeLine); routeLine = null; }
  }
  setTimeout(() => routeMap.map.invalidateSize(), 150);
}

// Гэр сонгогдмогц сургууль хүртэлх маршрутыг газрын зураг дээр автоматаар зурна (сургуулийн цэг хөдөлдөггүй)
async function previewRoute() {
  if (!homePoint || !currentSchool || currentSchool.work_lat == null) return;
  const seq = ++previewSeq;
  const work = { lat: currentSchool.work_lat, lng: currentSchool.work_lng };
  const mode = $("route-mode").value;
  try {
    const r = await calcRoute(mode, homePoint, work, true);
    if (seq !== previewSeq) return;
    if (routeLine) routeMap.map.removeLayer(routeLine);
    routeLine = L.polyline(r.coords, { color: "#1d6fd8", weight: 5, opacity: 0.8, dashArray: r.approx ? "8 8" : null }).addTo(routeMap.map);
    routeMap.map.fitBounds(routeLine.getBounds().pad(0.2));
    setMsg("msg-route", (currentSchool.work_name || "Сургууль") + " хүртэл (" + MODES[mode] + "): " + fmtKm(r.distance_m) + ", ойролцоогоор " + r.duration_min + " мин" +
      (r.approx ? " (шулуун зайгаас тооцсон)" : "") + ". Гэрийн тэмдэг буруу бол газрын зураг дээр хашаагаа товшиж засна уу.");
  } catch (_) { /* маршрут зурагдаагүй ч хадгалах боломжтой */ }
}

function pickHome(lat, lng, zoom) {
  homePoint = { lat, lng };
  routeMap.setPoint(lat, lng);
  routeMap.map.setView([lat, lng], zoom || 17);
  previewRoute();
}

async function onSearch() {
  const q = $("route-search").value.trim();
  if (!q) return;
  const box = $("route-results");
  box.replaceChildren();
  setMsg("msg-route", "Хайж байна...");
  try {
    const near = currentSchool && currentSchool.work_lat != null
      ? { lat: currentSchool.work_lat, lng: currentSchool.work_lng } : null;
    const { results, exact, local } = await geocode(q, near);
    if (!results.length) {
      setMsg("msg-route", "Хаяг олдсонгүй. Дүүрэг/сум, баг/хорооны нэрээр хайж үзэх эсвэл газрын зургаас гараараа товшиж сонгоно уу.", "error");
      return;
    }
    const f = results[0];
    pickHome(f.lat, f.lon, exact ? 17 : 15);
    setMsg("msg-route", (local ? "Сумын төвөөс олдлоо" : exact ? "Олдлоо" : "Яг хаяг олдсонгүй, ойролцоо газрыг харууллаа") +
      ": " + f.name + ". Улаан тэмдэг гэрийн байршил биш бол газрын зураг дээр хашаагаа товшиж засна уу.");
    if (results.length > 1) {
      results.slice(1).forEach((r) => {
        const b = el("button", { type: "button", class: "secondary result-btn" }, r.name);
        b.addEventListener("click", () => {
          pickHome(r.lat, r.lon, 17);
          setMsg("msg-route", "Сонгосон: " + r.name + ". Буруу бол газрын зураг дээр хашаагаа товшиж засна уу.");
        });
        box.append(b);
      });
    }
  } catch (err) {
    setMsg("msg-route", "Хайлт ажиллахгүй байна. Газрын зургаас гараараа товшиж сонгоно уу.", "error");
  }
}

async function onMyLoc() {
  setMsg("msg-route", "Байршил тодорхойлж байна...");
  try {
    const p = await getMyLocation();
    homePoint = { lat: p.lat, lng: p.lng };
    routeMap.setPoint(p.lat, p.lng);
    routeMap.map.setView([p.lat, p.lng], 15);
    previewRoute();
    setMsg("msg-route", "Одоогийн байршлыг гэр болгон сонголоо. Буруу бол газрын зураг дээр товшиж засна уу. Хадгалахад зөвхөн ~1 км-ийн нарийвчлалтай бүс хадгална.");
  } catch (err) {
    setMsg("msg-route", err.message, "error");
  }
}

async function onRouteSave(e) {
  e.preventDefault();
  if (!currentSchool || currentSchool.work_lat == null) {
    setMsg("msg-route", "Сургуулийн байршлыг админ тохируулаагүй байна.", "error");
    return;
  }
  if (!homePoint) {
    setMsg("msg-route", "Газрын зураг дээр гэрийнхээ байршлыг товшиж сонгоно уу.", "error");
    return;
  }
  if (!$("route-consent").checked) {
    setMsg("msg-route", "Зөвшөөрлийн нүдийг тэмдэглэнэ үү.", "error");
    return;
  }
  const mode = $("route-mode").value;
  $("btn-route-save").disabled = true;
  setMsg("msg-route", "Маршрут тооцоолж байна...");
  try {
    const work = { lat: currentSchool.work_lat, lng: currentSchool.work_lng };
    const r = await calcRoute(mode, homePoint, work);
    // Яг байршлыг илгээхгүй: ~1 км-ийн нарийвчлалтай болгож хадгална
    const round2 = (x) => Math.round(x * 100) / 100;
    const { error } = await sb.rpc("save_my_route", {
      p_mode: mode,
      p_lat: round2(homePoint.lat),
      p_lng: round2(homePoint.lng),
      p_distance: r.distance_m,
      p_duration: r.duration_min
    });
    if (error) throw error;
    setMsg("msg-route", "");
    await loadHome();
  } catch (err) {
    setMsg("msg-route", translateError(err), "error");
  } finally {
    $("btn-route-save").disabled = false;
  }
}

async function loadDoc() {
  const { data: doc, error } = await sb
    .from("documents").select("*").eq("id", docId).maybeSingle();
  if (error) {
    setMsg("msg-global", translateError(error), "error");
    return;
  }
  if (!doc) {
    setMsg("msg-global", "Зааварчилгаа олдсонгүй эсвэл танай сургуульд хамаарахгүй байна.", "error");
    return;
  }
  currentDoc = doc;
  $("doc-title").textContent = doc.title;
  renderRich($("doc-body"), doc.body);
  const aud = doc.audience && doc.audience.length ? "Хамрах бүлэг: " + doc.audience.join(", ") : "";
  const img = $("doc-image");
  if (doc.image_url) {
    img.src = doc.image_url;
    img.hidden = false;
  } else {
    img.hidden = true;
    img.removeAttribute("src");
  }
  show("btn-back", true);
  $("doc-meta").textContent = [doc.deadline ? "Дуусах хугацаа: " + doc.deadline : "", aud].filter(Boolean).join(" · ");
  show("view-doc");

  const { data: ackRows } = await sb
    .from("acknowledgements").select("signed_at, sign_date")
    .eq("document_id", doc.id).eq("user_id", currentUser.id)
    .order("signed_at", { ascending: false }).limit(1);
  let ack = ackRows && ackRows[0];
  if (ack && doc.frequency === "daily" && ack.sign_date !== todayUB()) ack = null;
  if (ack) {
    show("sign-area", false);
    show("signed-area");
    $("signed-at").textContent = fmtDate(ack.signed_at);
  } else {
    show("signed-area", false);
    show("sign-area");
    if (!pad) pad = new SignaturePad($("sign"));
    else pad.clear();
  }
}

function setAuthMode(mode) {
  authMode = mode;
  $("tab-login").classList.toggle("active", mode === "login");
  $("tab-register").classList.toggle("active", mode === "register");
  $("btn-auth").textContent = mode === "login" ? "Нэвтрэх" : "Бүртгүүлэх";
  $("password").autocomplete = mode === "login" ? "current-password" : "new-password";
  setMsg("msg-auth", "");
}

async function onAuth(e) {
  e.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  $("btn-auth").disabled = true;
  try {
    if (authMode === "login") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } else {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) throw error;
      if (!data.session) {
        setMsg("msg-auth", "Бүртгэл үүслээ. Имэйлээ шалгаж баталгаажуулаад дараа нь нэвтэрнэ үү.");
        return;
      }
    }
    await route();
  } catch (err) {
    setMsg("msg-auth", translateError(err), "error");
  } finally {
    $("btn-auth").disabled = false;
  }
}

async function onJoin(e) {
  e.preventDefault();
  const groups = readGroupChecks($("join-groups"));
  if (!groups.length) { setMsg("msg-join", "Ажлын бүлгээ сонгоно уу.", "error"); return; }
  const { error } = await sb.rpc("join_school", {
    p_code: $("join-code").value,
    p_name: $("join-name").value,
    p_position: $("join-position").value,
    p_group: groups[0]
  });
  if (error) {
    setMsg("msg-join", translateError(error), "error");
    return;
  }
  if (groups.length > 1) {
    await sb.rpc("set_staff_groups", { p_user: currentUser.id, p_groups: groups });
  }
  await route();
}

async function onSubmit() {
  setMsg("msg-sign", "");
  if (!$("agree").checked) {
    setMsg("msg-sign", "Эхлээд «танилцаж, ойлгосон» гэсэн нүдийг тэмдэглэнэ үү.", "error");
    return;
  }
  if (pad.isEmpty()) {
    setMsg("msg-sign", "Гарын үсгээ зурна уу.", "error");
    return;
  }
  $("btn-submit").disabled = true;
  const { error } = await sb.from("acknowledgements").insert({
    document_id: currentDoc.id,
    signature: pad.toDataURL()
  });
  $("btn-submit").disabled = false;
  if (error) {
    setMsg("msg-sign", translateError(error), "error");
    return;
  }
  await loadDoc();
}

// ---- Хэд хэдэн зааврыг нэг гарын үсгээр баталгаажуулах ----
async function openBundle() {
  setMsg("msg-bundle", "");
  const ids = bundleDocs.map((d) => d.id);
  const { data: docs, error } = await sb.from("documents").select("*").in("id", ids);
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  const order = new Map(ids.map((id, i) => [id, i]));
  docs.sort((a, b) => order.get(a.id) - order.get(b.id));
  bundleDocs = docs;
  const box = $("bundle-docs");
  box.replaceChildren();
  docs.forEach((d, i) => {
    const body = el("div", { class: "doc-body" });
    renderRich(body, d.body);
    box.append(el("div", { class: "bundle-item" },
      el("h3", {}, `${i + 1}. ${d.title}`),
      el("div", { class: "muted" }, KIND_LABELS[d.kind] || "Ерөнхий"),
      d.image_url ? el("img", { class: "poster", src: d.image_url, alt: "Постер" }) : "",
      body));
  });
  $("bundle-count").textContent = `Нийт ${docs.length} заавар. Бүгдийг уншаад доор нэг удаа гарын үсэг зурна.`;
  $("bundle-agree").checked = false;
  show("view-home", false);
  show("view-bundle");
  if (!bundlePad) bundlePad = new SignaturePad($("bundle-pad"));
  else bundlePad.clear();
  window.scrollTo(0, 0);
}

async function onBundleSubmit() {
  setMsg("msg-bundle", "");
  if (!$("bundle-agree").checked) {
    setMsg("msg-bundle", "Эхлээд «танилцаж, ойлгосон» гэсэн нүдийг тэмдэглэнэ үү.", "error");
    return;
  }
  if (bundlePad.isEmpty()) {
    setMsg("msg-bundle", "Гарын үсгээ зурна уу.", "error");
    return;
  }
  $("btn-bundle-submit").disabled = true;
  const sig = bundlePad.toDataURL();
  // Гарын үсгийг зөвхөн эхний зааварт бүтнээр хадгална, бусад нь түүнийг лавлана (сан хэмнэнэ)
  const first = await sb.from("acknowledgements").insert({ document_id: bundleDocs[0].id, signature: sig }).select("id").single();
  let error = first.error;
  if (!error && bundleDocs.length > 1) {
    const rest = await sb.from("acknowledgements").insert(
      bundleDocs.slice(1).map((d) => ({ document_id: d.id, signature: "same:" + first.data.id })));
    error = rest.error;
  }
  $("btn-bundle-submit").disabled = false;
  if (error) { setMsg("msg-bundle", translateError(error), "error"); return; }
  show("view-bundle", false);
  await loadHome();
  setMsg("msg-global", "Бүх зааварчилгаанд гарын үсэг амжилттай бүртгэгдлээ. Баярлалаа!");
}

try {
  const qc = new URLSearchParams(location.search).get("code");
  if (qc) localStorage.setItem("habea_code", qc);
  const saved = localStorage.getItem("habea_code");
  if (saved) $("join-code").value = saved;
} catch (_) {}

buildGroupChecks($("join-groups"), []);

$("form-route").addEventListener("submit", onRouteSave);
$("btn-save-groups").addEventListener("click", onMyGroups);
$("btn-my-loc").addEventListener("click", onMyLoc);
$("btn-search").addEventListener("click", onSearch);
$("route-mode").addEventListener("change", previewRoute);
$("route-search").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); onSearch(); } });
$("btn-change-route").addEventListener("click", () => showRouteSetup(true));
$("btn-route-cancel").addEventListener("click", () => { show("view-route", false); show("view-home"); });
$("btn-bundle").addEventListener("click", openBundle);
$("btn-bundle-back").addEventListener("click", () => { show("view-bundle", false); show("view-home"); });
$("btn-bundle-clear").addEventListener("click", () => bundlePad && bundlePad.clear());
$("btn-bundle-submit").addEventListener("click", onBundleSubmit);
$("btn-back").addEventListener("click", () => { location.href = location.pathname; });

$("tab-login").addEventListener("click", () => setAuthMode("login"));
$("tab-register").addEventListener("click", () => setAuthMode("register"));
$("form-auth").addEventListener("submit", onAuth);
$("btn-forgot").addEventListener("click", async () => {
  const email = $("email").value.trim();
  if (!email) { setMsg("msg-auth", "Эхлээд имэйлээ бичнэ үү, дараа нь «Нууц үг мартсан» дарна уу.", "error"); return; }
  setMsg("msg-auth", "Илгээж байна...");
  const { error } = await sb.functions.invoke("reset-password", { body: { email } });
  setMsg("msg-auth", error ? "Илгээж чадсангүй. Түр хүлээгээд дахин оролдоно уу." : "Хэрэв энэ имэйл бүртгэлтэй бол нууц үг шинэчлэх холбоосыг илгээлээ. Имэйлээ (мөн «Спам» хавтас) шалгана уу. Холбоос 1 цагийн хугацаатай.", error ? "error" : undefined);
});
$("form-reset").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pw = $("new-password").value;
  if (pw.length < 6) { setMsg("msg-reset", "Нууц үг дор хаяж 6 тэмдэгт байна.", "error"); return; }
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) { setMsg("msg-reset", translateError(error), "error"); return; }
  recovering = false;
  await route();
});
if (sb) sb.auth.onAuthStateChange((ev) => {
  if (ev === "PASSWORD_RECOVERY") { recovering = true; hideViews(); show("view-reset"); }
});
$("form-join").addEventListener("submit", onJoin);
$("btn-clear").addEventListener("click", () => pad && pad.clear());
$("btn-submit").addEventListener("click", onSubmit);
$("btn-logout").addEventListener("click", async () => {
  await sb.auth.signOut();
  await route();
});

(async () => {
  const q = new URLSearchParams(location.search);
  if (sb && q.get("type") === "recovery" && q.get("token_hash")) {
    recovering = true;
    const { error } = await sb.auth.verifyOtp({ token_hash: q.get("token_hash"), type: "recovery" });
    history.replaceState(null, "", location.pathname);
    hideViews();
    if (error) {
      recovering = false;
      await route();
      setMsg("msg-global", "Холбоос хүчингүй эсвэл хугацаа дууссан байна. «Нууц үг мартсан»-аар дахин авна уу.", "error");
      return;
    }
    show("view-reset");
    return;
  }
  route();
})();


// ---- Ирц: ирлээ / түр гарлаа / буцаж ирлээ / явлаа ----
function showPermHelp(on) {
  const box = $("att-help");
  if (!box) return;
  box.replaceChildren();
  show("att-help", !!on);
  if (!on) return;
  const isAndroid = /Android/i.test(navigator.userAgent);
  const retry = el("button", { type: "button", style: "margin:6px 6px 0 0" }, "Дахин оролдох (зөвшөөрөл асуувал «Зөвшөөрөх» дарна)");
  retry.addEventListener("click", async () => {
    try {
      await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 10000 }));
      setMsg("att-msg", "Байршил зөвшөөрөгдлөө. Одоо «Ирлээ» дарна уу.");
      showPermHelp(false);
    } catch (_) {
      setMsg("att-msg", "Одоо ч хаалттай байна. Доорх алхмаар зөвшөөрнө үү.", "error");
    }
  });
  box.append(retry);
  if (isAndroid) {
    const pkg = /SamsungBrowser/i.test(navigator.userAgent) ? "com.sec.android.app.sbrowser" : "com.android.chrome";
    box.append(el("a", { class: "btn-link", style: "display:inline-block;margin-top:6px;padding:8px 12px;border:1px solid #1d3f78;border-radius:8px", href: `intent:#Intent;action=android.settings.APPLICATION_DETAILS_SETTINGS;data=package:${pkg};end` }, "⚙ Хөтчийн тохиргоо нээх"));
  }
  box.append(el("p", { class: "muted" }, isAndroid
    ? "Алхам: Тохиргоо нээгдэх бол «Зөвшөөрөл (Permissions) → Байршил (Location) → Зөвхөн апп ашиглах үед зөвшөөрөх». Дараа нь энд буцаж ирээд «Дахин оролдох». Хэрэв тохиргоо нээгдэхгүй бол хаягийн мөрний зүүн талын цоожийг дараад «Зөвшөөрөл → Байршил → Зөвшөөрөх» болгоно."
    : "Алхам: хаягийн мөрний зүүн талын цоожийг дарж «Байршил → Зөвшөөрөх» болгоод хуудсыг дахин ачаална."));
}

function getPos() {
  const once = (opts) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition((p) => resolve(p.coords), reject, opts));
  return (async () => {
    if (!navigator.geolocation) throw new Error("Энэ хөтөч байршил дэмжихгүй байна. Chrome-оор нээнэ үү.");
    let err;
    // 1) нарийвчлалтай GPS, 2) сүлжээгээр (wifi/сүлжээний цамхаг) ойролцоо байршил, 3) сүүлийн мэдэгдэж буй байршил
    for (const o of [
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 0 },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 }
    ]) {
      try { return await once(o); } catch (e) {
        err = e;
        if (e.code === 1) break; // зөвшөөрөл өгөөгүй
      }
    }
    if (err && err.code === 1) throw new Error("Байршлын зөвшөөрөл хаалттай байна. Хөтчийн хаягийн хэсгийн цоожийг дарж «Байршил → Зөвшөөрөх» болгоно уу. Chrome-оор (QR уншигчийн цонхоор биш) нээнэ үү.");
    throw new Error("Байршил авч чадсангүй. Утасныхаа «Байршил / Location»-ыг асааж, Chrome-оор нээгээд гадаа эсвэл цонхны дэргэд дахин оролдоно уу.");
  })();
}

async function loadAttendance() {
  const [er, sr] = await Promise.all([
    sb.from("attendance_events").select("*").eq("user_id", currentUser.id).gte("work_date", new Date(Date.now() + 8 * 3600e3 - 86400e3).toISOString().slice(0, 10)).eq("voided", false).order("at"),
    sb.from("att_schedules").select("*").eq("school_id", currentProfile.school_id)
  ]);
  const { error } = er;
  if (error) { setMsg("att-msg", translateError(error), "error"); return; }
  const scs = sr.data || [];
  const sch = scs.find((s) => s.id === currentProfile.schedule_id) || scs.find((s) => s.is_default) || null;
  const all = er.data || [];
  const today = todayUB();
  let evs = all.filter((e) => e.work_date === today);
  if (!evs.length && sch && sch.overnight) {
    const yev = all.filter((e) => e.work_date !== today);
    const yl = yev[yev.length - 1];
    if (yl && yl.kind !== "out" && Date.now() - new Date(yl.at).getTime() < 16 * 3600e3) evs = yev;
  }
  const last = evs.length ? evs[evs.length - 1].kind : null;
  const next = !last ? ["in"] : (last === "in" || last === "back") ? ["out_temp", "out"] : last === "out_temp" ? ["back"] : [];
  const needConsent = !currentProfile.att_consent_at;
  show("att-consent-wrap", needConsent);
  const box = $("att-btns");
  box.replaceChildren();
  for (const k of next) {
    const b = el("button", { type: "button", class: k === "out" || k === "out_temp" ? "secondary" : "" }, ATT_KINDS[k]);
    b.addEventListener("click", () => punch(k, box));
    box.append(b);
  }
  if (!next.length) box.append(el("span", { class: "muted" }, "Өнөөдрийн ирц дууссан."));
  const list = $("att-list");
  list.replaceChildren(...evs.map((e) => el("div", { class: "muted" }, fmtTime(e.at) + " · " + ATT_KINDS[e.kind] + (e.manual ? " (админ засасан)" : ""))));
  const dd = sch ? schedDay(sch, new Date((evs.length ? evs[0].work_date : todayUB()) + "T00:00:00Z").getUTCDay() || 7, currentProfile.required_hours) : null;
  const lunchMin = dd ? dd.lunch : ATT_LUNCH_MIN;
  const s = attSummary(evs, dd ? dd.reqMin / 60 : currentProfile.required_hours, lunchMin);
  $("att-sum").textContent = s.workedMin !== null
    ? `Ажилласан: ${fmtHM(s.workedMin)} (цайны ${lunchMin} мин хасагдсан, түр гарсан ${s.gapMin} мин). Шаардлагатай ${fmtHM(s.reqMin)}, зөрүү ${fmtHM(s.diffMin)}.`
    : (evs.length ? "Ажил дуусаагүй байна. «Явлаа» дарахад өдрийн цаг тооцогдоно." : "");
}

async function loadRequests() {
  const box = $("rq-list");
  if (!box) return;
  const { data } = await sb.from("att_requests").select("*").eq("user_id", currentUser.id).order("created_at", { ascending: false }).limit(10);
  const K = { sick: "Өвчтэй", sick_note: "Өвчтэй (листтэй)", leave: "Чөлөө", leave_unpaid: "Чөлөө (цалингүй)", rest: "Ээлжийн амралт", trip: "Томилолт", other: "Бусад" };
  const S = { pending: "Хүлээгдэж буй", approved: "Зөвшөөрсөн", rejected: "Татгалзсан", cancelled: "Цуцалсан" };
  box.replaceChildren(...(data || []).map((r) => {
    const row = el("div", { class: "muted", style: "margin-top:6px" },
      `${r.from_day}${r.to_day !== r.from_day ? " – " + r.to_day : ""} · ${K[r.kind]} · ${S[r.status]}`);
    if (r.status === "pending") {
      row.append(" ", el("button", { type: "button", class: "secondary", style: "padding:2px 8px", onclick: async () => {
        await sb.rpc("att_request_cancel", { p_id: r.id });
        await loadRequests();
      } }, "Цуцлах"));
    }
    return row;
  }));
}

async function sendRequest() {
  const from = $("rq-from").value, to = $("rq-to").value || from;
  if (!from) { setMsg("rq-msg", "Эхлэх өдрөө сонгоно уу.", "error"); return; }
  const { error } = await sb.rpc("att_request_submit", { p_kind: $("rq-kind").value, p_from: from, p_to: to, p_note: $("rq-note").value });
  if (error) { setMsg("rq-msg", translateError(error), "error"); return; }
  $("rq-note").value = "";
  setMsg("rq-msg", "Админд илгээгдлээ. Зөвшөөрсний дараа ирцэд тэмдэглэгдэнэ.");
  await loadRequests();
}

async function punch(kind, box) {
  setMsg("att-msg", "");
  if (!currentProfile.att_consent_at && !$("att-consent").checked) {
    setMsg("att-msg", "Эхлээд байршил шалгахыг зөвшөөрөх нүдийг тэмдэглэнэ үү.", "error");
    return;
  }
  box.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  try {
    setMsg("att-msg", "Байршил шалгаж байна...");
    const pos = await getPos();
    if (!currentProfile.att_consent_at) {
      const { error: ce } = await sb.rpc("att_consent");
      if (ce) throw ce;
      currentProfile.att_consent_at = new Date().toISOString();
    }
    const { error } = await sb.rpc("att_punch", { p_kind: kind, p_lat: pos.latitude, p_lng: pos.longitude, p_acc: pos.accuracy || 0 });
    if (error) throw error;
    setMsg("att-msg", ATT_KINDS[kind] + ": бүртгэгдлээ.");
  } catch (e) {
    setMsg("att-msg", e.message || translateError(e), "error");
    showPermHelp(/зөвшөөрөл хаалттай/.test(e.message || ""));
  }
  await loadAttendance();
}
