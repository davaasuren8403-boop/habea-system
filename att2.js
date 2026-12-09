// Ирцийн нэмэлт: ажлын хуваарь, ажлын байршил, өдрийн төлөв, сарын нэгдсэн тайлан (Excel, PDF)
let attSchedules = [];
let attLocations = [];
let attHolidays = [];
const holMap = () => new Map(attHolidays.map((h) => [h.day, h.name || "Амралт"]));
let alMap = null;
let alPick = null;
let alLayer = null;

const DOW_NAMES = ["Да", "Мя", "Лх", "Пү", "Ба", "Бя", "Ня"]; // ISO 1..7
const STATUS_KINDS = {
  leave: ["Цалинтай чөлөө", "Ч"], leave_unpaid: ["Цалингүй чөлөө", "Ц"], sick_note: ["Өвчтэй (листтэй)", "Ө"], sick: ["Өвчтэй (листгүй)", "Ө"],
  rest: ["Ээлжийн амралт", "Э"], trip: ["Томилолт", "Т"], other: ["Бусад", "Б"]
};
// Цалинтай чөлөө, листтэй өвчтэй: цаг хасагдахгүй (ажилласанд тооцогдоно). Цалингүй чөлөө, листгүй өвчтэй: хасагдана.
const PAID_KINDS = ["leave", "sick_note"];
const UNPAID_KINDS = ["leave_unpaid", "sick"];
const ABSENT_KINDS = [...PAID_KINDS, ...UNPAID_KINDS];
function schedOf(p) {
  return attSchedules.find((s) => s.id === p.schedule_id) || attSchedules.find((s) => s.is_default) || { lunch_min: ATT_LUNCH_MIN, days: [1, 2, 3, 4, 5], start_time: "09:00", grace_min: 5, track_late: true };
}
const hh = (t) => String(t || "09:00").slice(0, 5);
const toMin = (t) => { const [h, m] = hh(t).split(":").map(Number); return h * 60 + (m || 0); };
const hrs1 = (min) => Math.round(min / 6) / 10;
// Минутыг 60-аас дээш болбол цаг руу шилжүүлж харуулна: 45 -> "45 мин", 93 -> "1 цаг 33 мин", 120 -> "2 цаг"
const fmtMin = (min) => { const m = Math.round(min); if (m < 60) return m + " мин"; const h = Math.floor(m / 60), r = m % 60; return r ? `${h} цаг ${r} мин` : `${h} цаг`; };

async function loadAttCfg() {
  const [s, l, hq] = await Promise.all([
    sb.from("att_schedules").select("*").eq("school_id", me.school_id).order("is_default", { ascending: false }).order("name"),
    sb.from("work_locations").select("*").eq("school_id", me.school_id).order("name"),
    sb.from("att_holidays").select("*").eq("school_id", me.school_id).order("day")
  ]);
  attHolidays = hq.data || [];
  if (s.error || l.error) { setMsg("msg-global", translateError(s.error || l.error), "error"); return; }
  attSchedules = s.data;
  attLocations = l.data;
  renderSchedules();
  renderLocations();
  renderHolidays();
}

// ---------- Бүх нийтийн амралт ----------
function renderHolidays() {
  const box = $("hol-list");
  box.replaceChildren();
  const yr = todayUB().slice(0, 4);
  const list = attHolidays.filter((h) => h.day.slice(0, 4) >= yr);
  if (!list.length) box.append(el("p", { class: "muted" }, "Амралтын өдөр оруулаагүй байна."));
  for (const h of list) {
    box.append(el("div", { class: "doc-item" }, el("span", {}, `${h.day} · ${h.name || ""}`),
      el("button", { type: "button", class: "secondary", style: "color:#b00020", onclick: async () => {
        const { error } = await sb.from("att_holidays").delete().eq("id", h.id);
        if (error) { setMsg("msg-global", translateError(error), "error"); return; }
        await loadAttCfg();
      } }, "Устгах")));
  }
}
async function addHoliday() {
  const day = $("hol-date").value;
  if (!day) { setMsg("msg-global", "Огноогоо сонгоно уу.", "error"); return; }
  const { error } = await sb.from("att_holidays").upsert({ school_id: me.school_id, day, name: $("hol-name").value.trim() }, { onConflict: "school_id,day" });
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  $("hol-name").value = "";
  await loadAttCfg();
}
// Тухайн хүнд тухайн өдөр ажлын бус өдөр (амралт, баяр) мөн эсэх
function isOffDay(p, date, hm) {
  const dow = new Date(date + "T00:00:00Z").getUTCDay() || 7;
  return hm.has(date) || !(schedOf(p).days || []).includes(dow);
}

// ---------- Хуваарь ----------
function renderSchedules() {
  const box = $("sch-list");
  box.replaceChildren();
  for (const sc of attSchedules) {
    const name = el("input", { type: "text", value: sc.name });
    const st = el("input", { type: "time", value: hh(sc.start_time) });
    const en = el("input", { type: "time", value: hh(sc.end_time) });
    const gr = el("input", { type: "number", min: "0", max: "60", value: String(sc.grace_min) });
    const dayBox = el("div", { class: "groups" });
    DOW_NAMES.forEach((n, i) => {
      const c = el("input", { type: "checkbox", value: String(i + 1) });
      if ((sc.days || []).includes(i + 1)) c.checked = true;
      dayBox.append(el("label", { class: "check" }, c, el("span", {}, n)));
    });
    const lu = el("input", { type: "number", min: "0", max: "240", value: String(sc.lunch_min ?? 60) });
    // Өдөр тусгай цаг (заавал биш): хоосон бол дээрх ерөнхий цагийг ашиглана. Бөглөвөл тэр өдрийн ажлын цаг = тарах - ирэх - цай
    const dt0 = sc.day_times || {};
    const dayRows = DOW_NAMES.map((n, i) => {
      const o = dt0[i + 1] || {};
      const ds = el("input", { type: "time", value: o.s ? hh(o.s) : "" });
      const de = el("input", { type: "time", value: o.e ? hh(o.e) : "" });
      const dl = el("input", { type: "number", min: "0", max: "240", placeholder: "цай", value: o.l !== undefined && o.l !== null ? String(o.l) : "", style: "width:70px" });
      return { ds, de, dl, node: el("div", { class: "row", style: "align-items:center" }, el("strong", { style: "width:28px" }, n), ds, de, dl) };
    });
    const dayTimesBox = el("details", {}, el("summary", { style: "cursor:pointer" }, "Өдөр тусгай цаг (бямба, ням өөр цагтай бол)"),
      el("p", { class: "muted" }, "Ирэх, тарах цаг, цайны минутыг бөглөсөн өдөр тэр цагаараа тооцогдоно. Хоосон өдөр дээрх ерөнхий цагаар."), ...dayRows.map((x) => x.node));
    const ov = el("input", { type: "checkbox" }); ov.checked = !!sc.overnight;
    const tl = el("input", { type: "checkbox" }); tl.checked = sc.track_late !== false;
    const def = el("input", { type: "checkbox" });
    def.checked = !!sc.is_default;
    const save = el("button", { type: "button", class: "secondary" }, "Хадгалах");
    save.addEventListener("click", async () => {
      const days = [...dayBox.querySelectorAll("input:checked")].map((c) => Number(c.value));
      if (!name.value.trim() || !days.length) { setMsg("msg-global", "Нэр болон ажлын өдрүүдээ бөглөнө үү.", "error"); return; }
      if (def.checked && !sc.is_default) {
        const r0 = await sb.from("att_schedules").update({ is_default: false }).eq("school_id", me.school_id);
        if (r0.error) { setMsg("msg-global", translateError(r0.error), "error"); return; }
      }
      const day_times = {};
      dayRows.forEach((x, i) => {
        if (days.includes(i + 1) && (x.ds.value || x.de.value || x.dl.value !== "")) {
          day_times[i + 1] = { s: x.ds.value || st.value, e: x.de.value || en.value, l: x.dl.value !== "" ? Math.max(0, Number(x.dl.value) || 0) : Math.max(0, Number(lu.value) || 0) };
        }
      });
      const { error } = await sb.from("att_schedules").update({
        ...("day_times" in sc ? { day_times } : {}),
        name: name.value.trim(), days, start_time: st.value, end_time: en.value,
        grace_min: Number(gr.value) || 0, lunch_min: Math.max(0, Number(lu.value) || 0), overnight: ov.checked, track_late: tl.checked, is_default: def.checked || sc.is_default
      }).eq("id", sc.id);
      setMsg("msg-global", error ? translateError(error) : "Хуваарь хадгалагдлаа.", error ? "error" : "");
      if (!error) await loadAttCfg();
    });
    const kids = [
      el("label", {}, "Нэр"), name,
      el("label", {}, "Ажлын өдрүүд"), dayBox, dayTimesBox,
      el("div", { class: "row" }, el("div", {}, el("label", {}, "Ирэх цаг"), st), el("div", {}, el("label", {}, "Тарах цаг"), en), el("div", {}, el("label", {}, "Хүлээх минут"), gr)),
      el("div", { class: "row" }, el("div", {}, el("label", {}, "Цайнд хасах минут (0 = хасахгүй)"), lu)),
      el("label", { class: "check" }, ov, el("span", {}, "Шөнийн ээлж (маргааш өглөө тарна, жишээ 20:00–07:00)")),
      el("label", { class: "check" }, tl, el("span", {}, "Хоцролтыг тооцох")),
      el("label", { class: "check" }, def, el("span", {}, "Үндсэн хуваарь (хуваарь оноогоогүй бүх хүнд)")),
      el("div", { class: "row" }, save)
    ];
    if (!sc.is_default) {
      kids[kids.length - 1].append(el("button", { type: "button", class: "secondary", style: "color:#b00020", onclick: async () => {
        if (!confirm("«" + sc.name + "» хуваарийг устгах уу? Үүнийг ашигладаг хүмүүс үндсэн хуваарьт шилжинэ.")) return;
        const r1 = await sb.from("profiles").update({ schedule_id: null }).eq("schedule_id", sc.id);
        const r2 = r1.error ? r1 : await sb.from("att_schedules").delete().eq("id", sc.id);
        if (r2.error) { setMsg("msg-global", translateError(r2.error), "error"); return; }
        await loadAttCfg(); await loadStaff();
      } }, "Устгах"));
    }
    const sum = `${sc.name}${sc.is_default ? " (үндсэн)" : ""} · ${(sc.days || []).map((d) => DOW_NAMES[d - 1]).join(" ")} · ${hh(sc.start_time)}–${hh(sc.end_time)} · цай ${sc.lunch_min ?? 60} мин${sc.day_times && Object.keys(sc.day_times).length ? " · өдөр тусгай цагтай" : ""}`;
    box.append(el("details", { class: "doc-item", style: "display:block" }, el("summary", { style: "cursor:pointer" }, sum), ...kids));
  }
}

async function addSchedule() {
  const { error } = await sb.from("att_schedules").insert({ school_id: me.school_id, name: "Шинэ хуваарь", is_default: false });
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  await loadAttCfg();
}

// Ажилтны мэдээллийн хэсэгт нэмэх: хуваарь, байршил сонголт
function staffAttBlock(p) {
  const sel = el("select", {});
  sel.append(el("option", { value: "" }, "Үндсэн хуваарь"));
  for (const sc of attSchedules.filter((x) => !x.is_default)) {
    const o = el("option", { value: sc.id }, sc.name);
    if (p.schedule_id === sc.id) o.selected = true;
    sel.append(o);
  }
  const locBox = el("div", { class: "groups" });
  for (const l of attLocations) {
    const c = el("input", { type: "checkbox", value: l.id });
    if ((p.location_ids || []).includes(l.id)) c.checked = true;
    locBox.append(el("label", { class: "check" }, c, el("span", {}, l.name)));
  }
  const btn = el("button", { type: "button", class: "secondary", style: "margin:6px 0" }, "Хуваарь, байршил хадгалах");
  btn.addEventListener("click", async () => {
    const ids = [...locBox.querySelectorAll("input:checked")].map((c) => c.value);
    const r1 = await sb.rpc("admin_set_schedule", { p_user: p.id, p_schedule: sel.value || null });
    const r2 = r1.error ? r1 : await sb.rpc("admin_set_locations", { p_user: p.id, p_ids: ids });
    setMsg("msg-global", r2.error ? translateError(r2.error) : "Хуваарь, байршил хадгалагдлаа.", r2.error ? "error" : "");
    if (!r2.error) { p.schedule_id = sel.value || null; p.location_ids = ids; }
  });
  return el("div", {},
    el("label", {}, "Ажлын хуваарь"), sel,
    el("label", {}, "Ирц бүртгэх байршил (юу ч сонгохгүй бол бүх байршил)"), locBox, btn);
}

// ---------- Байршил ----------
function renderLocations() {
  const box = $("loc-list");
  box.replaceChildren();
  if (!attLocations.length) box.append(el("p", { class: "muted" }, "Байршил алга. Доорх газрын зургаас нэмнэ үү."));
  for (const l of attLocations) {
    box.append(el("div", { class: "doc-item" },
      el("span", {}, `${l.name} · радиус ${l.radius_m} м · ${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}`),
      el("span", {},
        el("button", { type: "button", class: "secondary", onclick: () => alMap.map.setView([l.lat, l.lng], 17) }, "Харах"),
        el("button", { type: "button", class: "secondary", style: "color:#b00020", onclick: () => delLocation(l) }, "Устгах"))));
  }
  if (!alMap) {
    const c = attLocations[0] ? [attLocations[0].lat, attLocations[0].lng] : UB_CENTER;
    alMap = makePickMap("att-loc-map", c, (pt) => { alPick = pt; });
    alMap.map.setView(c, attLocations[0] ? 16 : 12);
    alLayer = L.layerGroup().addTo(alMap.map);
    setTimeout(() => alMap.map.invalidateSize(), 200);
  }
  alLayer.clearLayers();
  for (const l of attLocations) {
    L.circle([l.lat, l.lng], { radius: l.radius_m, color: "#0a5", fillOpacity: 0.12 }).addTo(alLayer).bindTooltip(l.name, { permanent: true });
  }
}

async function addLocation() {
  const name = $("al-name").value.trim();
  if (!alPick) { setMsg("msg-global", "Эхлээд газрын зураг дээр байршлаа товшино уу.", "error"); return; }
  if (!name) { setMsg("msg-global", "Байршлын нэрээ бичнэ үү.", "error"); return; }
  const { error } = await sb.from("work_locations").insert({
    school_id: me.school_id, name, lat: alPick.lat, lng: alPick.lng, radius_m: Math.max(30, Number($("al-rad").value) || 150)
  });
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  $("al-name").value = "";
  setMsg("msg-global", "Байршил нэмэгдлээ.");
  await loadAttCfg();
  await loadStaff();
}

async function delLocation(l) {
  if (!confirm("«" + l.name + "» байршлыг устгах уу?")) return;
  const { error } = await sb.from("work_locations").delete().eq("id", l.id);
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  for (const p of staffCache.filter((x) => (x.location_ids || []).includes(l.id))) {
    await sb.rpc("admin_set_locations", { p_user: p.id, p_ids: p.location_ids.filter((i) => i !== l.id) });
  }
  await loadAttCfg();
  await loadStaff();
}

async function useMyLocForAtt() {
  try {
    setMsg("msg-global", "Байршил тодорхойлж байна...");
    const p = await getMyLocation();
    alPick = { lat: p.lat, lng: p.lng };
    alMap.setPoint(p.lat, p.lng);
    alMap.map.setView([p.lat, p.lng], 17);
    setMsg("msg-global", "Одоогийн байршлыг сонголоо. Нэрээ бичээд «Байршил нэмэх» дарна уу.");
  } catch (e) { setMsg("msg-global", e.message, "error"); }
}

// ---------- Ажилтнуудын хүсэлт ----------
async function loadRequestsAdmin() {
  const box = $("rq-admin");
  if (!box) return;
  const { data, error } = await sb.from("att_requests").select("*").eq("school_id", me.school_id).order("created_at", { ascending: false }).limit(30);
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  const nm = new Map(staffCache.map((p) => [p.id, p.full_name]));
  const S = { pending: "Хүлээгдэж буй", approved: "Зөвшөөрсөн", rejected: "Татгалзсан", cancelled: "Цуцалсан" };
  box.replaceChildren();
  if (!data.length) box.append(el("p", { class: "muted" }, "Хүсэлт алга."));
  for (const r of data) {
    const isSick = r.kind === "sick" || r.kind === "sick_note";
    const isLeave = r.kind === "leave" || r.kind === "leave_unpaid";
    const needPick = isSick || isLeave; // өвчтэй: лист, чөлөө: цалин - админ өөрөө сонгоно
    const kindLabel = r.status === "pending" && isSick ? "Өвчтэй" : r.status === "pending" && isLeave ? "Чөлөө" : STATUS_KINDS[r.kind][0];
    const info = `${r.from_day}${r.to_day !== r.from_day ? " – " + r.to_day : ""} · ${nm.get(r.user_id) || "?"} · ${kindLabel} · ${r.note || ""}`;
    if (r.status !== "pending") { box.append(el("div", { class: "doc-item" }, el("span", { class: "muted" }, `${info} · ${S[r.status]}`))); continue; }
    const counts = el("input", { type: "checkbox" });
    counts.checked = r.kind === "trip";
    // Өвчтэй хүсэлтэд листтэй эсэхийг админ өөрөө сонгоно
    const lst = isSick
      ? el("select", {}, el("option", { value: "" }, "Лист: сонгоно уу"), el("option", { value: "sick_note" }, "Листтэй (цаг хасагдахгүй)"), el("option", { value: "sick" }, "Листгүй (цаг хасагдана)"))
      : el("select", {}, el("option", { value: "" }, "Цалин: сонгоно уу"), el("option", { value: "leave" }, "Цалинтай чөлөө (цаг хасагдахгүй)"), el("option", { value: "leave_unpaid" }, "Цалингүй чөлөө (цаг хасагдана)"));
    const decide = async (ok) => {
      const args = { p_id: r.id, p_approve: ok, p_counts: counts.checked };
      if (ok && needPick) {
        if (!lst.value) { setMsg("msg-global", isSick ? "Өвчтэй хүсэлтийг зөвшөөрөхийн өмнө листтэй эсэхийг сонгоно уу." : "Чөлөөний хүсэлтийг зөвшөөрөхийн өмнө цалинтай эсэхийг сонгоно уу.", "error"); return; }
        args.p_kind = lst.value;
      }
      const { error: e2 } = await sb.rpc("att_request_decide", args);
      if (e2) { setMsg("msg-global", translateError(e2), "error"); return; }
      await loadRequestsAdmin(); await loadStatusList();
    };
    box.append(el("div", { class: "doc-item", style: "display:block" }, el("div", {}, info),
      ...(needPick ? [lst] : []),
      el("label", { class: "check" }, counts, el("span", {}, "Ажилласанд тооцох")),
      el("div", { class: "row" },
        el("button", { type: "button", onclick: () => decide(true) }, "Зөвшөөрөх"),
        el("button", { type: "button", class: "secondary", onclick: () => decide(false) }, "Татгалзах"))));
  }
}

// ---------- Өдрийн төлөв ----------
function buildStatusPeople() {
  const box = $("ds-people");
  if (!box) return;
  box.replaceChildren();
  for (const p of staffCache) {
    box.append(el("label", { class: "check" }, el("input", { type: "checkbox", value: p.id }), el("span", {}, p.full_name)));
  }
  loadStatusList();
  loadRequestsAdmin();
}

async function saveStatus() {
  const users = [...$("ds-people").querySelectorAll("input:checked")].map((c) => c.value);
  const from = $("ds-from").value, to = $("ds-to").value || from;
  if (!users.length || !from) { setMsg("msg-global", "Ажилтан болон огноогоо сонгоно уу.", "error"); return; }
  const { data, error } = await sb.rpc("att_status_set", {
    p_users: users, p_from: from, p_to: to, p_kind: $("ds-kind").value, p_counts: $("ds-counts").checked, p_note: $("ds-note").value
  });
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  setMsg("msg-global", `Тэмдэглэгдлээ (${data} өдөр).`);
  $("ds-note").value = "";
  await loadStatusList();
}

async function loadStatusList() {
  const box = $("ds-list");
  if (!box) return;
  const { data, error } = await sb.from("att_day_status").select("*").eq("school_id", me.school_id).eq("voided", false).order("day", { ascending: false }).limit(40);
  if (error) { setMsg("msg-global", translateError(error), "error"); return; }
  const nm = new Map(staffCache.map((p) => [p.id, p.full_name]));
  box.replaceChildren();
  if (!data.length) box.append(el("p", { class: "muted" }, "Тэмдэглэсэн өдөр алга."));
  for (const r of data) {
    box.append(el("div", { class: "doc-item" },
      el("span", {}, `${r.day} · ${nm.get(r.user_id) || "?"} · ${STATUS_KINDS[r.kind][0]}${r.counts ? " (ажилласанд тооцсон)" : ""}${r.note ? " · " + r.note : ""}`),
      el("button", { type: "button", class: "secondary", style: "color:#b00020", onclick: async () => {
        const { error: e2 } = await sb.rpc("att_status_void", { p_id: r.id });
        if (e2) { setMsg("msg-global", translateError(e2), "error"); return; }
        await loadStatusList();
      } }, "Хүчингүй болгох")));
  }
}

// ---------- Сарын тайлан ----------
let monthData = null;

async function showMonth() {
  const ym = $("mr-month").value || todayUB().slice(0, 7);
  const [Y, M] = ym.split("-").map(Number);
  const N = new Date(Date.UTC(Y, M, 0)).getUTCDate();
  const from = `${ym}-01`, to = `${ym}-${String(N).padStart(2, "0")}`;
  const today = todayUB();
  const hm = holMap();
  const [pr, er, sr] = await Promise.all([
    sb.from("profiles").select("id, full_name, position, role, required_hours, schedule_id").eq("school_id", me.school_id).order("full_name"),
    sb.from("attendance_events").select("*").eq("school_id", me.school_id).eq("voided", false).gte("work_date", from).lte("work_date", to).order("at"),
    sb.from("att_day_status").select("*").eq("school_id", me.school_id).eq("voided", false).gte("day", from).lte("day", to)
  ]);
  const err = pr.error || er.error || sr.error;
  if (err) { setMsg("msg-global", translateError(err), "error"); return; }
  const evMap = new Map();
  for (const e of er.data) { const k = e.user_id + "|" + e.work_date; if (!evMap.has(k)) evMap.set(k, []); evMap.get(k).push(e); }
  const stMap = new Map(sr.data.map((r) => [r.user_id + "|" + r.day, r]));
  const def = attSchedules.find((s) => s.is_default) || { days: [1, 2, 3, 4, 5], start_time: "09:00", grace_min: 5 };
  const schById = new Map(attSchedules.map((s) => [s.id, s]));
  const dows = [];
  for (let d = 1; d <= N; d++) dows.push(new Date(Date.UTC(Y, M - 1, d)).getUTCDay() || 7);

  const rows = [];
  for (const p of pr.data) {
    const sc = schById.get(p.schedule_id) || def;
    const grace = sc.grace_min || 0;
    const reqMin0 = Math.round((p.required_hours || 8) * 60);
    const r = { p, cells: [], otWe: 0, otHol: 0, worked: 0, req: 0, absent: 0, late: 0, lateMin: 0, stDays: 0, anyData: false, monthDays: 0, workedDays: 0, monthReqMin: 0, incomplete: 0, reqMin: reqMin0 };
    for (let d = 1; d <= N; d++) {
      const date = `${ym}-${String(d).padStart(2, "0")}`;
      const isHol = hm.has(date);
      const isWork = !isHol && (sc.days || []).includes(dows[d - 1]);
      const dd = schedDay(sc, dows[d - 1], p.required_hours); // тухайн өдрийн ирэх цаг, цай, ажлын цаг
      const reqMin = dd.reqMin, startMin = dd.startMin;
      const evs = evMap.get(p.id + "|" + date);
      const st = stMap.get(p.id + "|" + date);
      const s = evs ? attSummary(evs, reqMin / 60, dd.lunch) : null;
      const cell = { t: "", cls: "", v: null };
      if (dows[d - 1] <= 5 && !isHol) { r.monthDays++; r.monthReqMin += reqMin; } // сарын ажиллавал зохих өдөр: бүх ажилтанд адил (даваа-баасан, баярыг хассан)
      if (st) { r.stDays++; r.anyData = true; }
      if (s) {
        r.anyData = true;
        r.workedDays++; // ирсэн бүртгэлтэй өдөр бүр (гарах цаг дутуу, бямба, ням, баярын ажил ч) ажилласан өдөрт орно
        if (s.workedMin !== null) { if (isHol) r.otHol += s.workedMin; else if (dows[d - 1] >= 6) r.otWe += s.workedMin; r.worked += s.workedMin; cell.t = String(hrs1(s.workedMin)); cell.v = hrs1(s.workedMin); }
        else { cell.t = "…"; }
        if (isWork && sc.track_late !== false) {
          const f = ubParts(s.first);
          const fm = Number(f.hour) * 60 + Number(f.minute);
          if (fm > startMin + grace) { r.late++; r.lateMin += fm - startMin; cell.cls = "late"; }
        }
        // Гарсан цаг бүртгээгүй өнгөрсөн өдөр = "бүртгэл дутуу" (Д). Өнөөдөр бол ажил үргэлжилж байгаа тул хараахан тооцохгүй.
        const openToday = s.workedMin === null && date === today;
        if (s.workedMin === null && date < today) { cell.t = "Д"; cell.cls = "inc"; r.incomplete++; }
        if (isWork && !(st && !st.counts) && !openToday) r.req += reqMin;
      } else if (st) {
        const paid = PAID_KINDS.includes(st.kind);
        cell.t = STATUS_KINDS[st.kind][1] + (paid || st.counts ? "*" : "");
        cell.cls = "st";
        if (isWork && ABSENT_KINDS.includes(st.kind)) r.absent++; // чөлөө, өвчтэй өдөр "Ирээгүй" тоонд орно
        if (isWork && (paid || st.counts)) { r.worked += reqMin; r.req += reqMin; }
        else if (isWork && UNPAID_KINDS.includes(st.kind) && date <= today) { r.req += reqMin; } // цалингүй, листгүй: дутагдалд орно
      } else if (isWork && date < today) {
        r.absent++; r.req += reqMin; cell.t = "А"; cell.cls = "abs";
      } else if (!isWork) {
        cell.cls = isHol ? "hol" : "off";
        if (isHol) cell.t = "Б";
      }
      r.cells.push(cell);
    }
    r.diff = r.worked - r.req;
    if (p.role === "admin" && !r.anyData) continue;
    rows.push(r);
  }
  monthData = { ym, Y, M, N, dows, rows };

  $("mr-title").textContent = `${Y} оны ${M}-р сарын ирцийн нэгдсэн тайлан`;
  $("mr-summary").textContent = `${school ? school.name + ". " : ""}${rows.length} ажилтан. Цайны цаг хуваарьт заасны дагуу хасагдсан. Тайлан гаргасан: ${todayUB()}.`;
  const head = $("mr-head");
  const th = (t, cls) => el("th", cls ? { class: cls } : {}, t);
  head.replaceChildren(el("tr", {}, th("#"), th("Овог нэр"),
    ...dows.map((w, i) => th(String(i + 1) + " " + DOW_NAMES[w - 1][0], w >= 6 || hm.has(`${ym}-${String(i + 1).padStart(2, "0")}`) ? "we" : "")),
    th("Ажиллавал зохих өдөр"), th("Ажиллавал зохих цаг"), th("Ажилласан өдөр"), th("Ажилласан цаг"), th("Бямба, ням гарагт ажилласан"), th("Ирээгүй"), th("Бүртгэл дутуу"), th("Хоцорсон"), th("Төлөвт өдөр"), th("Нийтээр амрах баярын өдөр ажилласан"), th("Илүү / дутуу")));
  const body = $("mr-body");
  body.replaceChildren();
  rows.forEach((r, i) => {
    body.append(el("tr", {},
      el("td", {}, i + 1), el("td", { class: "nm" }, r.p.full_name),
      ...r.cells.map((c) => el("td", c.cls ? { class: c.cls } : {}, c.t)),
      el("td", {}, r.monthDays), el("td", {}, hrs1(r.monthReqMin)), el("td", {}, r.workedDays), el("td", {}, hrs1(r.worked)), el("td", {}, r.otWe ? hrs1(r.otWe) : ""), el("td", {}, r.absent || ""), el("td", {}, r.incomplete || ""),
      el("td", {}, r.late ? `${r.late} (${fmtMin(r.lateMin)})` : ""), el("td", {}, r.stDays || ""), el("td", {}, r.otHol ? hrs1(r.otHol) : ""),
      el("td", {}, (r.diff > 0 ? "+" : "") + hrs1(r.diff))));
  });
  ["view-att", "view-daily", "view-report", "view-qr", "view-extra"].forEach((id) => show(id, false));
  show("view-month");
  $("view-month").scrollIntoView({ behavior: "smooth" });
}

async function downloadMonthXlsx() {
  if (!monthData) return;
  if (typeof ExcelJS === "undefined") { setMsg("msg-global", "Excel сан ачаалагдсангүй. Интернэтээ шалгаад хуудсаа дахин ачаална уу.", "error"); return; }
  const { Y, M, N, dows, rows } = monthData;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`${Y}-${String(M).padStart(2, "0")}`, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 4 }],
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });
  const nCols = 2 + N + 11;
  ws.mergeCells(1, 1, 1, nCols);
  ws.getCell(1, 1).value = `${school ? school.name : ""} · ${Y} оны ${M}-р сарын ирцийн нэгдсэн тайлан`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, nCols);
  ws.getCell(2, 1).value = `Цайны цаг хуваарийн дагуу хасагдсан. Тэмдэглэгээ: тоо=ажилласан цаг, А=ирээгүй, Ч=цалинтай чөлөө, Ц=цалингүй чөлөө, Ө=өвчтэй, Э=ээлжийн амралт, Т=томилолт, Б=бусад, *=ажилласанд тооцсон (цаг хасагдахгүй), шар=хоцорсон, Д=гарсан цаг бүртгээгүй (бүртгэл дутуу).`;
  ws.getCell(2, 1).font = { italic: true, size: 9 };
  const hdr = ["#", "Овог нэр", ...dows.map((w, i) => `${i + 1}\n${DOW_NAMES[w - 1]}`), "Ажиллавал зохих өдөр", "Ажиллавал зохих цаг", "Ажилласан өдөр", "Ажилласан цаг", "Бямба, ням гарагт ажилласан", "Ирээгүй", "Бүртгэл дутуу", "Хоцорсон", "Төлөвт өдөр", "Нийтээр амрах баярын өдөр ажилласан", "Илүү/дутуу"];
  const hr = ws.getRow(4);
  hdr.forEach((t, i) => { hr.getCell(i + 1).value = t; });
  hr.height = 32;
  const thin = { style: "thin", color: { argb: "FF999999" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  hr.eachCell((c, ci) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = fill(ci > 2 && ci <= 2 + N && dows[ci - 3] >= 6 ? "FF7A7A7A" : "FF1F6F4A");
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    c.border = border;
  });
  const colors = { late: "FFFFF0B3", abs: "FFFFD0D0", inc: "FFFFCC80", st: "FFD6E8FF", off: "FFEEEEEE", hol: "FFFFE0B2" };
  rows.forEach((r, i) => {
    const row = ws.getRow(5 + i);
    row.getCell(1).value = i + 1;
    row.getCell(2).value = r.p.full_name;
    r.cells.forEach((c, j) => {
      const cell = row.getCell(3 + j);
      cell.value = c.v !== null ? c.v : (c.t || null);
      if (c.cls) cell.fill = fill(colors[c.cls]);
      if (c.cls === "abs" || c.cls === "inc") cell.font = { bold: true, color: { argb: "FFB00020" } };
    });
    const b = 3 + N;
    row.getCell(b).value = r.monthDays;
    row.getCell(b + 1).value = hrs1(r.monthReqMin);
    row.getCell(b + 2).value = r.workedDays;
    row.getCell(b + 3).value = hrs1(r.worked);
    row.getCell(b + 4).value = r.otWe ? hrs1(r.otWe) : null;
    row.getCell(b + 5).value = r.absent || null;
    row.getCell(b + 6).value = r.incomplete || null;
    row.getCell(b + 7).value = r.late ? `${r.late} (${fmtMin(r.lateMin)})` : null;
    row.getCell(b + 8).value = r.stDays || null;
    row.getCell(b + 9).value = r.otHol ? hrs1(r.otHol) : null;
    row.getCell(b + 10).value = hrs1(r.diff);
    row.getCell(b + 10).font = { bold: true, color: { argb: r.diff < 0 ? "FFB00020" : "FF1F6F4A" } };
    row.eachCell({ includeEmpty: true }, (c, ci) => {
      if (ci > nCols) return;
      c.border = border;
      c.alignment = { horizontal: ci === 2 ? "left" : "center", vertical: "middle" };
    });
  });
  ws.getColumn(1).width = 4;
  ws.getColumn(2).width = 26;
  for (let d = 0; d < N; d++) ws.getColumn(3 + d).width = 4.6;
  [12, 12, 12, 12, 16, 9, 11, 18, 11, 20, 12].forEach((w, i) => { ws.getColumn(3 + N + i).width = w; });
  const sr = 5 + rows.length + 2;
  ws.getCell(sr, 2).value = "Тайлан гаргасан ХАБЭА ажилтан: ____________________";
  ws.getCell(sr + 1, 2).value = "Захирал: ____________________";
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `habea-sariin-irts-${monthData.ym}.xlsx` });
  document.body.append(a); a.click(); a.remove();
}

function printMonth() {
  const st = document.createElement("style");
  st.textContent = "@page{size:A4 landscape;margin:8mm} table.mt{font-size:8px} table.mt th,table.mt td{padding:1px 2px}";
  document.head.append(st);
  const done = () => { st.remove(); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}

// ---------- Холбох ----------
$("btn-sch-add").addEventListener("click", addSchedule);
$("btn-hol-add").addEventListener("click", addHoliday);
$("btn-al-add").addEventListener("click", addLocation);
$("btn-al-me").addEventListener("click", useMyLocForAtt);
$("ds-all").addEventListener("click", () => {
  const cs = [...$("ds-people").querySelectorAll("input")];
  const all = cs.every((c) => c.checked);
  cs.forEach((c) => { c.checked = !all; });
});
$("ds-kind").addEventListener("change", () => { $("ds-counts").checked = $("ds-kind").value === "trip"; });
$("ds-counts").checked = false;
$("ds-from").value = todayUB();
$("ds-to").value = todayUB();
$("btn-ds").addEventListener("click", saveStatus);
$("mr-month").value = todayUB().slice(0, 7);
$("btn-mr").addEventListener("click", showMonth);
$("btn-mr-xlsx").addEventListener("click", downloadMonthXlsx);
$("btn-mr-print").addEventListener("click", printMonth);
$("btn-mr-close").addEventListener("click", () => show("view-month", false));
