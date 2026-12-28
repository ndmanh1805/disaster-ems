const HN_CENTER = [21.0245, 105.825];
let currentView = "map";

// Maps & LayerGroups
let opsMap, opsLayers = {};
let dispatchMap, dispatchLayer, dispatchRouteLayer;
let teamDetailMap;
let invMap, invLayer;
let distMap, distLayer;
let drawMap, drawLayer, drawMode = "center", polyPoints = [];
let dashMap, dashLayer;

// Cached data
let cacheTeams = [], cacheHospitals = [], cacheDisasters = [], cacheSkills = [];
let cacheWarehouses = [], cacheCatalog = [], cacheDisasterTypes = [], cacheTemplates = [];
let selectedTeamId = null, selectedRequestId = null, selectedDispatchDisasterId = null;
let selectedOpsObj = null;

function createBaseMap(elId, center = HN_CENTER, zoom = 12) {
  const m = L.map(elId).setView(center, zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap",
    maxZoom: 19,
  }).addTo(m);
  return m;
}

function makeCircleIcon(label, bg) {
  return L.divIcon({
    className: "",
    html: `<div style="width:28px;height:28px;border-radius:50%;background:${bg};color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}
function getDisasterVisual(status) {
  if (status === "ket_thuc") {
    return {
      pinBg: "#64748b",
      pinOpacity: 0.72,
      pulse: false,
      polyStyle: { color: "#64748b", weight: 1.5, dashArray: "5 5", fillColor: "#94a3b8", fillOpacity: 0.12 },
    };
  }
  if (status === "on_dinh") {
    return {
      pinBg: "#d97706",
      pinOpacity: 0.95,
      pulse: false,
      polyStyle: { color: "#d97706", weight: 2, dashArray: "6 4", fillColor: "#f59e0b", fillOpacity: 0.18 },
    };
  }
  return {
    pinBg: "#c0392b",
    pinOpacity: 1,
    pulse: true,
    polyStyle: { color: "#c0392b", weight: 2.5, fillColor: "#e74c3c", fillOpacity: 0.24 },
  };
}

function makeDisasterIcon(label, vis) {
  const pulseCls = vis.pulse ? "disaster-pin-pulse" : "";
  return L.divIcon({
    className: "",
    html: `<div class="${pulseCls}" style="width:28px;height:28px;border-radius:50%;background:${vis.pinBg};opacity:${vis.pinOpacity};color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function updateOpsLegend() {
  const el = document.getElementById("ops-map-legend");
  if (!el) return;
  el.innerHTML = `
    <div><span class="ops-legend-dot" style="background:#c0392b;"></span>${t("st_dang_hoat_dong")}</div>
    <div><span class="ops-legend-dot" style="background:#d97706;"></span>${t("st_on_dinh")}</div>
    <div><span class="ops-legend-dot" style="background:#64748b;"></span>${t("st_ket_thuc")}</div>
  `;
}
// ==================== NAVIGATION ====================

function updateSubtitle() {
  document.getElementById("page-subtitle").textContent = t(`title_${currentView}`);
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll(".view-section").forEach((s) => s.classList.add("hidden"));
  const target = document.getElementById(`view-${view}`);
  if (target) target.classList.remove("hidden");

  document.querySelectorAll(".sidebar .nav-item").forEach((b) => {
    const isAct = b.dataset.view === view || (view === "dispatch" && b.dataset.view === "map");
    b.classList.toggle("active", isAct);
  });
  updateSubtitle();

  if (view === "map") { loadOpsMap(); setTimeout(() => opsMap?.invalidateSize(), 120); }
  if (view === "dispatch") { initDispatchView(); setTimeout(() => dispatchMap?.invalidateSize(), 120); }
  if (view === "teams") { loadTeamsView(); }
  if (view === "inventory") { loadInventoryView(); setTimeout(() => invMap?.invalidateSize(), 120); }
  if (view === "distribution") { loadDistributionView(); setTimeout(() => distMap?.invalidateSize(), 120); }
  if (view === "disasters") { loadDisastersView(); setTimeout(() => drawMap?.invalidateSize(), 120); }
  if (view === "dashboard") { loadDashboardView(); setTimeout(() => dashMap?.invalidateSize(), 120); }
  if (view === "ai") { loadAiView(); }
}

// ==================== BẢN ĐỒ ĐIỀU HÀNH ====================

async function loadOpsMap() {
  if (!opsMap) {
    opsMap = createBaseMap("ops-map");
    opsLayers.teams = L.layerGroup().addTo(opsMap);
    opsLayers.hospitals = L.layerGroup().addTo(opsMap);
    opsLayers.disasters = L.layerGroup().addTo(opsMap);
    const legend = L.control({ position: "bottomleft" });
    legend.onAdd = () => {
      const div = L.DomUtil.create("div", "ops-legend");
      div.id = "ops-map-legend";
      return div;
    };
    legend.addTo(opsMap);
    updateOpsLegend();
  }
  const [teams, hospitals, disasters] = await Promise.all([
    apiFetch("/teams"),
    apiFetch("/hospitals"),
    apiFetch("/disasters"),
  ]);
  cacheTeams = teams;
  cacheHospitals = hospitals;
  cacheDisasters = disasters;
  renderOpsMapLayers();
  if (selectedOpsObj) showOpsDetail(selectedOpsObj.kind, selectedOpsObj.obj);
}

function renderOpsMapLayers() {
  if (!opsMap) return;
  const stFilter = document.getElementById("map-status-filter").value;
  const showTeams = document.getElementById("layer-teams").checked;
  const showHosp = document.getElementById("layer-hospitals").checked;
  const showDis = document.getElementById("layer-disasters").checked;

  opsLayers.teams.clearLayers();
  opsLayers.hospitals.clearLayers();
  opsLayers.disasters.clearLayers();

  if (showTeams) {
    cacheTeams
      .filter((x) => !stFilter || x.trang_thai === stFilter)
      .forEach((tm) => {
        const m = L.marker([tm.vi_do, tm.kinh_do], { icon: makeCircleIcon(t("pin_team"), "#2570b5") });
        m.on("click", () => showOpsDetail("team", tm));
        m.addTo(opsLayers.teams);
      });
  }

  if (showHosp) {
    cacheHospitals
      .filter((x) => !stFilter || x.trang_thai_tiep_nhan === stFilter)
      .forEach((h) => {
        const color = h.trang_thai_tiep_nhan === "qua_tai" ? "#c0392b" : h.trang_thai_tiep_nhan === "han_che" ? "#c87600" : "#2a7b4c";
        const m = L.marker([h.vi_do, h.kinh_do], { icon: makeCircleIcon(t("pin_hosp"), color) });
        m.on("click", () => showOpsDetail("hospital", h));
        m.addTo(opsLayers.hospitals);
      });
  }

  updateOpsLegend();

  if (showDis) {
    cacheDisasters
      .filter((x) => !stFilter || x.trang_thai === stFilter)
      .forEach((d) => {
        const vis = getDisasterVisual(d.trang_thai);
        const tipHtml = `<strong>${d.ma_khu_vuc} · ${d.ten_khu_vuc}</strong><br/>${t("st_" + d.trang_thai)} · ${t("severity_level", { n: d.muc_do_nghiem_trong })}`;
        if (d.vung_anh_huong_geojson) {
          const poly = L.geoJSON(d.vung_anh_huong_geojson, { style: vis.polyStyle });
          poly.bindTooltip(tipHtml, { sticky: true });
          poly.on("click", () => showOpsDetail("disaster", d));
          poly.addTo(opsLayers.disasters);
        }
        const m = L.marker([d.vi_do, d.kinh_do], { icon: makeDisasterIcon(t("pin_dis"), vis) });
        m.bindTooltip(tipHtml, { direction: "top", offset: [0, -14] });
        m.on("click", () => showOpsDetail("disaster", d));
        m.addTo(opsLayers.disasters);
      });
  }
}

function showOpsDetail(kind, obj) {
  selectedOpsObj = { kind, obj };
  const box = document.getElementById("map-detail-card");
  if (kind === "hospital") {
    const specs = Array.isArray(obj.chuyen_khoa_tiep_nhan) ? obj.chuyen_khoa_tiep_nhan.join(", ") : "";
    box.innerHTML = `
      <h3 class="card-title">${obj.ten_co_so}</h3>
      <div class="mb-12">${statusBadge(obj.trang_thai_tiep_nhan)}</div>
      <p><strong>${t("free_beds_lbl")}:</strong> ${obj.giuong_trong} / ${obj.tong_giuong_cap_cuu}</p>
      <p><strong>${t("specialties_lbl")}:</strong> ${specs || "—"}</p>
      <p><strong>${t("contact")}:</strong> ${obj.so_dien_thoai || "—"}</p>
      <p class="text-muted">${t("updated_at")}: ${formatDateTime(obj.cap_nhat_luc)}</p>
    `;
  } else if (kind === "team") {
    const sk = (obj.ky_nang || []).map((k) => ti18n(k.ten_i18n)).join(", ");
    box.innerHTML = `
      <h3 class="card-title">${obj.ma_doi} · ${obj.ten_doi}</h3>
      <div class="mb-12">${statusBadge(obj.trang_thai)}</div>
      <p><strong>${t("scope_lbl")}:</strong> ${obj.pham_vi === "ngoai_nuoc" ? t("international") : t("domestic")} (${obj.quoc_gia})</p>
      <p><strong>${t("staff_lbl")}:</strong> ${obj.tong_nhan_luc}</p>
      <p><strong>${t("skills_lbl")}:</strong> ${sk || "—"}</p>
      <p><strong>${t("contact")}:</strong> ${obj.nguoi_lien_he} (${obj.so_dien_thoai})</p>
      <button class="btn btn-outline btn-block mt-12" onclick="openTeamInManager('${obj.id}')">${t("view_team_profile")}</button>
    `;
  } else if (kind === "disaster") {
    const actionBtn =
      obj.trang_thai === "ket_thuc"
        ? `<div class="mt-12 text-muted" style="padding:8px 10px; border-radius:8px; background:#f1f5f9; font-size:13px;">✓ ${t("st_ket_thuc")}</div>`
        : `<button class="btn btn-danger btn-block mt-12" onclick="openDispatchFor('${obj.id}')">${t("dispatch_forces")}</button>`;

    box.innerHTML = `
      <h3 class="card-title">${obj.ma_khu_vuc} · ${obj.ten_khu_vuc}</h3>
      <div class="mb-12">${statusBadge(obj.trang_thai)} <span class="badge badge-red">${t("severity_level", { n: obj.muc_do_nghiem_trong })}</span></div>
      <p><strong>${t("incident_type")}:</strong> ${ti18n(obj.loai_ten_i18n)}</p>
      <p><strong>${t("est_victims")}:</strong> ${obj.so_nan_nhan_uoc_tinh}</p>
      <p><strong>${t("access_note")}:</strong> ${obj.mo_ta_tiep_can || "—"}</p>
      ${actionBtn}
    `;
  }
}

function searchOnOpsMap() {
  const q = document.getElementById("map-search").value.trim().toLowerCase();
  if (!q) return;
  const d = cacheDisasters.find((x) => x.ten_khu_vuc.toLowerCase().includes(q) || x.ma_khu_vuc.toLowerCase().includes(q));
  if (d) { opsMap.setView([d.vi_do, d.kinh_do], 14); showOpsDetail("disaster", d); return; }
  const tm = cacheTeams.find((x) => x.ten_doi.toLowerCase().includes(q) || x.ma_doi.toLowerCase().includes(q));
  if (tm) { opsMap.setView([tm.vi_do, tm.kinh_do], 14); showOpsDetail("team", tm); return; }
  const h = cacheHospitals.find((x) => x.ten_co_so.toLowerCase().includes(q));
  if (h) { opsMap.setView([h.vi_do, h.kinh_do], 14); showOpsDetail("hospital", h); return; }
  showToast(t("not_found_on_map"), "error");
}

function openTeamInManager(id) {
  selectedTeamId = id;
  switchView("teams");
}

function openDispatchFor(disasterId) {
  selectedDispatchDisasterId = disasterId;
  switchView("dispatch");
}

// ==================== ĐIỀU PHỐI LỰC LƯỢNG ====================

async function initDispatchView() {
  if (!dispatchMap) {
    dispatchMap = createBaseMap("dispatch-map");
    dispatchLayer = L.layerGroup().addTo(dispatchMap);
    dispatchRouteLayer = L.layerGroup().addTo(dispatchMap);
  }
  if (!cacheDisasters.length) cacheDisasters = await apiFetch("/disasters");
  if (!cacheSkills.length) cacheSkills = await apiFetch("/skills");

  const disSel = document.getElementById("disp-disaster");
  const prevDis = selectedDispatchDisasterId || disSel.value;
  disSel.innerHTML = cacheDisasters
    .map((d) => `<option value="${d.id}">${d.ma_khu_vuc} - ${d.ten_khu_vuc}</option>`)
    .join("");
  if (prevDis && cacheDisasters.some((d) => d.id === prevDis)) disSel.value = prevDis;

  const skSel = document.getElementById("disp-skill");
  const prevSk = skSel.value;
  skSel.innerHTML = `<option value="">${t("all_skills")}</option>` +
    cacheSkills.map((s) => `<option value="${s.ma_ky_nang}">${ti18n(s.ten_i18n)}</option>`).join("");
  if (prevSk) skSel.value = prevSk;

  await runFindOptimalTeams();
}

async function runFindOptimalTeams() {
  const disId = document.getElementById("disp-disaster").value;
  if (!disId) return;
  const dis = cacheDisasters.find((x) => x.id === disId);
  document.getElementById("dispatch-title").textContent = `${t("title_dispatch")} – ${dis ? dis.ten_khu_vuc : ""}`;

  const radius = document.getElementById("disp-radius").value || 15;
  const skill = document.getElementById("disp-skill").value;
  const minStaff = document.getElementById("disp-min-staff").value || 0;
  const equip = document.getElementById("disp-equip").value.trim();

  const qs = new URLSearchParams({ ban_kinh_km: radius, min_nhan_luc: minStaff });
  if (skill) qs.set("ma_ky_nang", skill);
  if (equip) qs.set("thiet_bi", equip);

  const list = await apiFetch(`/disasters/${disId}/optimal-teams?${qs.toString()}`);

  dispatchLayer.clearLayers();
  if (dispatchRouteLayer) dispatchRouteLayer.clearLayers();
  if (dis) {
    if (dis.vung_anh_huong_geojson) {
      L.geoJSON(dis.vung_anh_huong_geojson, { style: { color: "#c0392b", fillOpacity: 0.2 } }).addTo(dispatchLayer);
    }
    L.marker([dis.vi_do, dis.kinh_do], { icon: makeCircleIcon(t("pin_dis"), "#c0392b") }).addTo(dispatchLayer);
    dispatchMap.setView([dis.vi_do, dis.kinh_do], 12);
  }

  const tbody = document.getElementById("optimal-teams-body");
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-muted">${t("no_teams_in_radius", { r: radius })}</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((tm, idx) => {
      const roadMin = tm.thoi_gian_di_chuyen_giay
        ? `${tm.la_thoi_gian_uoc_luong ? "~" : ""}${Math.round(tm.thoi_gian_di_chuyen_giay / 60)} ${t("minutes")}`
        : "—";
      const mk = L.marker([tm.vi_do, tm.kinh_do], { icon: makeCircleIcon(String(idx + 1), "#2570b5") })
        .bindPopup(`<strong>${tm.ten_doi}</strong><br/>${formatMeters(tm.khoang_cach_met)}`)
        .addTo(dispatchLayer);
      mk.on("click", () => drawRoutePreview(tm.kinh_do, tm.vi_do, dis.kinh_do, dis.vi_do));

      return `
        <tr>
          <td><input type="checkbox" class="disp-team-chk" value="${tm.doi_id}" ${idx === 0 ? "checked" : ""} /></td>
          <td><strong>#${idx + 1}</strong></td>
          <td>
            <a href="#" onclick="event.preventDefault(); drawRoutePreview(${tm.kinh_do}, ${tm.vi_do}, ${dis.kinh_do}, ${dis.vi_do});">
              ${tm.ten_doi}
            </a>
          </td>
          <td>${formatMeters(tm.khoang_cach_met)}</td>
          <td>${roadMin}</td>
          <td>${tm.tong_nhan_luc}</td>
          <td>${statusBadge(tm.trang_thai)}</td>
        </tr>
      `;
    })
    .join("");
}

async function drawRoutePreview(fromLon, fromLat, toLon, toLat) {
  try {
    const r = await apiFetch(`/routing/route?from_lon=${fromLon}&from_lat=${fromLat}&to_lon=${toLon}&to_lat=${toLat}`);
    if (dispatchRouteLayer) dispatchRouteLayer.clearLayers();
    if (r.tuyen_duong_geojson) {
      const isEst = Boolean(r.la_tuyen_uoc_luong);
      const routeGeo = L.geoJSON(r.tuyen_duong_geojson, {
        style: isEst
          ? { color: "#d97706", weight: 4, dashArray: "8 6" }
          : { color: "#2570b5", weight: 5 },
      }).addTo(dispatchRouteLayer);
      if (routeGeo.getBounds().isValid()) {
        dispatchMap.fitBounds(routeGeo.getBounds(), { padding: [30, 30] });
      }
      showToast(
        t("optimal_route_toast", {
          km: (r.quang_duong_met / 1000).toFixed(1),
          min: Math.round(r.thoi_gian_du_kien_giay / 60),
        }),
        "info"
      );
    }
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function deploySelectedTeams() {
  const disId = document.getElementById("disp-disaster").value;
  const doiIds = Array.from(document.querySelectorAll(".disp-team-chk:checked")).map((c) => c.value);
  const instruction = document.getElementById("disp-instruction").value.trim();

  if (!doiIds.length) return showToast(t("err_pick_one_team"), "error");
  if (!instruction) return showToast(t("err_enter_instruction"), "error");

  try {
    await apiFetch("/missions", {
      method: "POST",
      body: JSON.stringify({ khu_vuc_id: disId, doi_ids: doiIds, chi_thi_nhiem_vu: instruction }),
    });
    showToast(t("ok_deployed_teams", { n: doiIds.length }), "success");
    document.getElementById("disp-instruction").value = "";
    await runFindOptimalTeams();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== QUẢN LÝ ĐỘI CẤP CỨU ====================

async function loadTeamsView() {
  if (!cacheSkills.length) cacheSkills = await apiFetch("/skills");
  const skSel = document.getElementById("flt-team-skill");
  const prevSk = skSel.value;
  skSel.innerHTML = `<option value="">${t("all")}</option>` +
    cacheSkills.map((s) => `<option value="${s.ma_ky_nang}">${ti18n(s.ten_i18n)}</option>`).join("");
  if (prevSk) skSel.value = prevSk;

  const qs = new URLSearchParams();
  const scope = document.getElementById("flt-team-scope").value;
  const skill = skSel.value;
  const status = document.getElementById("flt-team-status").value;
  const staff = document.getElementById("flt-team-staff").value;
  const search = document.getElementById("flt-team-search").value.trim();
  if (scope) qs.set("pham_vi", scope);
  if (skill) qs.set("ma_ky_nang", skill);
  if (status) qs.set("trang_thai", status);
  if (staff && Number(staff) > 0) qs.set("min_nhan_luc", staff);
  if (search) qs.set("search", search);

  const teams = await apiFetch(`/teams?${qs.toString()}`);
  const tbody = document.getElementById("teams-table-body");
  tbody.innerHTML = teams.length
    ? teams
        .map(
          (tm) => `
        <tr class="${tm.id === selectedTeamId ? "selected" : ""}" style="cursor:pointer;" onclick="selectTeamDetail('${tm.id}')">
          <td><strong>${tm.ma_doi}</strong></td>
          <td>${tm.ten_doi}</td>
          <td>${tm.pham_vi === "ngoai_nuoc" ? t("international") : t("domestic")}</td>
          <td>${tm.tong_nhan_luc}</td>
          <td>${statusBadge(tm.trang_thai)}</td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="5" class="text-muted">${t("no_matching_teams")}</td></tr>`;

  if (selectedTeamId && teams.some((tm) => tm.id === selectedTeamId)) {
    await selectTeamDetail(selectedTeamId);
  } else if (teams.length) {
    await selectTeamDetail(teams[0].id);
  }
}

async function selectTeamDetail(teamId) {
  selectedTeamId = teamId;
  const tm = await apiFetch(`/teams/${teamId}`);
  const skillsTxt = (tm.ky_nang || []).map((k) => ti18n(k.ten_i18n)).join(", ") || t("not_declared");
  const tbCount = (tm.thiet_bi_vat_tu || []).filter((x) => x.loai === "trang_thiet_bi").length;
  const vtCount = (tm.thiet_bi_vat_tu || []).filter((x) => x.loai === "vat_tu").length;

  const panel = document.getElementById("team-detail-panel");
  const existingNote = document.getElementById("team-status-note")?.value;
  const noteVal = existingNote !== undefined ? existingNote : (tm.ghi_chu_trang_thai || "");

  panel.innerHTML = `
    <h3 class="card-title">${tm.ma_doi} · ${tm.ten_doi}</h3>
    <div class="mb-12">${statusBadge(tm.trang_thai)}</div>
    <p><strong>${t("staff_lbl")}:</strong> ${tm.tong_nhan_luc} ${t("people")}</p>
    <p><strong>${t("skills_lbl")}:</strong> ${skillsTxt}</p>
    <p><strong>${t("equipment_lbl")}:</strong> ${tbCount} ${t("items_unit")} · <strong>${t("supplies_lbl")}:</strong> ${vtCount} ${t("types_unit")}</p>
    <p><strong>${t("contact")}:</strong> ${tm.nguoi_lien_he} – ${tm.so_dien_thoai}</p>
    <div id="team-mini-map" class="map-box sm mb-12" style="height:170px;"></div>
    <div class="form-group">
      <label>${t("status_note_lbl")}</label>
      <input id="team-status-note" class="input" value="${noteVal.replace(/"/g, "&quot;")}" placeholder="${t("status_note_ph")}" />
    </div>
    <div class="flex-gap">
      <button class="btn btn-success btn-block" onclick="changeTeamStatus('${tm.id}', 'san_sang')">${t("btn_approve_ready")}</button>
      <button class="btn btn-outline btn-block" onclick="changeTeamStatus('${tm.id}', 'can_bo_sung')">${t("btn_request_info")}</button>
      <button class="btn btn-ghost btn-block btn-sm" onclick="changeTeamStatus('${tm.id}', 'tam_nghi')">${t("btn_set_standby")}</button>
    </div>
  `;

  teamDetailMap = createBaseMap("team-mini-map", [tm.vi_do, tm.kinh_do], 13);
  L.marker([tm.vi_do, tm.kinh_do], { icon: makeCircleIcon(t("pin_team"), "#2570b5") }).addTo(teamDetailMap);
}

async function changeTeamStatus(teamId, newStatus) {
  const note = document.getElementById("team-status-note")?.value.trim() || null;
  try {
    await apiFetch(`/teams/${teamId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai: newStatus, ghi_chu_trang_thai: note }),
    });
    showToast(t("ok_team_status_updated"), "success");
    await loadTeamsView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== TỒN KHO TÀI NGUYÊN ====================

let activeInvGroup = "";

async function loadInventoryView() {
  if (!invMap) {
    invMap = createBaseMap("inventory-map");
    invLayer = L.layerGroup().addTo(invMap);
  }
  const [warehouses, catalog, items] = await Promise.all([
    apiFetch("/warehouses"),
    apiFetch("/resource-catalog"),
    apiFetch(activeInvGroup ? `/inventory?nhom_tai_nguyen=${activeInvGroup}` : "/inventory"),
  ]);
  cacheWarehouses = warehouses;
  cacheCatalog = catalog;

  const khoSel = document.getElementById("inv-add-kho");
  const prevKho = khoSel.value;
  khoSel.innerHTML = warehouses.map((w) => `<option value="${w.id}">${w.ma_kho} - ${w.ten_kho}</option>`).join("");
  if (prevKho) khoSel.value = prevKho;

  const resSel = document.getElementById("inv-add-res");
  const prevRes = resSel.value;
  resSel.innerHTML = catalog.map((c) => `<option value="${c.id}">${ti18n(c.ten_i18n)} (${c.don_vi_tinh})</option>`).join("");
  if (prevRes) resSel.value = prevRes;

  const lowCount = items.filter((i) => i.sap_het).length;
  const alertEl = document.getElementById("inv-low-alert");
  if (lowCount > 0) {
    alertEl.textContent = t("low_stock_alert", { n: lowCount });
    alertEl.classList.remove("hidden");
  } else {
    alertEl.classList.add("hidden");
  }

  document.getElementById("inventory-table-body").innerHTML = items.length
    ? items
        .map(
          (i) => `
        <tr>
          <td><strong>${ti18n(i.ten_i18n)}</strong> <span class="text-muted">(${i.don_vi_tinh})</span></td>
          <td>${i.ten_kho}</td>
          <td>${i.so_luong_tong} / ${i.so_luong_dang_giu}</td>
          <td><strong>${i.so_luong_kha_dung}</strong></td>
          <td>${i.nguong_canh_bao}</td>
          <td>${i.sap_het ? `<span class="badge badge-red">${t("badge_low")}</span>` : `<span class="badge badge-green">${t("badge_ok")}</span>`}</td>
          <td>
            <button class="btn btn-outline btn-sm" onclick="quickRestock('${i.id}')">${t("btn_restock")}</button>
          </td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="7" class="text-muted">${t("no_res_in_group")}</td></tr>`;

  invLayer.clearLayers();
  warehouses.forEach((w) => {
    const hasLow = items.some((i) => i.kho_id === w.id && i.sap_het);
    L.marker([w.vi_do, w.kinh_do], { icon: makeCircleIcon(w.ma_kho.slice(-1), hasLow ? "#c0392b" : "#1b365d") })
      .bindPopup(`<strong>${w.ten_kho}</strong><br/>${w.dia_chi || ""}`)
      .addTo(invLayer);
  });
}

async function quickRestock(tonKhoId) {
  const qtyStr = prompt(t("prompt_restock"), "10");
  if (!qtyStr) return;
  const qty = Number(qtyStr);
  if (!Number.isInteger(qty) || qty <= 0) return showToast(t("err_positive_int"), "error");
  try {
    await apiFetch(`/inventory/${tonKhoId}`, {
      method: "PATCH",
      body: JSON.stringify({ so_luong_them: qty }),
    });
    showToast(t("ok_restocked", { n: qty }), "success");
    await loadInventoryView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function saveNewInventory() {
  const payload = {
    kho_id: document.getElementById("inv-add-kho").value,
    tai_nguyen_id: document.getElementById("inv-add-res").value,
    so_luong_them: Number(document.getElementById("inv-add-qty").value),
    trang_thai_thiet_bi: document.getElementById("inv-add-state").value,
  };
  try {
    await apiFetch("/inventory", { method: "POST", body: JSON.stringify(payload) });
    showToast(t("ok_stock_saved"), "success");
    document.getElementById("add-inv-box").classList.add("hidden");
    await loadInventoryView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== PHÂN PHỐI & GIAO NHẬN ====================

async function loadDistributionView() {
  if (!distMap) {
    distMap = createBaseMap("dist-map");
    distLayer = L.layerGroup().addTo(distMap);
  }
  const [reqs, dists] = await Promise.all([
    apiFetch("/resource-requests"),
    apiFetch("/distributions"),
  ]);

  document.getElementById("requests-table-body").innerHTML = reqs.length
    ? reqs
        .map((r) => {
          const summary = (r.chi_tiet || []).map((c) => `${ti18n(c.ten_i18n)} × ${c.so_luong_yeu_cau}`).join(", ");
          return `
            <tr class="${r.id === selectedRequestId ? "selected" : ""}" style="cursor:pointer;" onclick="selectResourceRequest('${r.id}')">
              <td><strong>${r.ma_yeu_cau}</strong></td>
              <td>${r.ten_doi || r.ten_co_so || "—"}</td>
              <td>${summary}</td>
              <td>${statusBadge(r.muc_do_khan)}</td>
              <td>${statusBadge(r.trang_thai)}</td>
            </tr>`;
        })
        .join("")
    : `<tr><td colspan="5" class="text-muted">${t("no_requests")}</td></tr>`;

  document.getElementById("distributions-list").innerHTML = dists.length
    ? dists
        .map((d) => {
          const itemsTxt = (d.chi_tiet || []).map((c) => `${ti18n(c.ten_i18n)} × ${c.so_luong}`).join(", ");
          return `
            <div class="card" style="padding:12px; margin-bottom:10px;">
              <div class="flex-between">
                <strong>${d.ma_lenh}</strong>
                ${statusBadge(d.trang_thai)}
              </div>
              <div class="text-muted">${d.ten_kho} → ${d.ten_doi || d.ten_co_so || ""}</div>
              <div style="margin:6px 0;">${itemsTxt}</div>
              <div class="flex-gap">
                ${d.trang_thai === "dang_chuan_bi" ? `<button class="btn btn-primary btn-sm" onclick="advanceDistribution('${d.id}', 'dang_van_chuyen')">${t("btn_mark_transit")}</button>` : ""}
                ${d.trang_thai === "dang_van_chuyen" ? `<button class="btn btn-success btn-sm" onclick="advanceDistribution('${d.id}', 'da_giao_nhan')">${t("btn_mark_delivered")}</button>` : ""}
              </div>
            </div>`;
        })
        .join("")
    : `<p class="text-muted">${t("no_distributions")}</p>`;

  if (selectedRequestId) {
    await selectResourceRequest(selectedRequestId, reqs);
  } else {
    document.getElementById("dist-selected-title").textContent = t("suggested_wh_title");
    document.getElementById("dist-selected-sub").textContent = t("suggested_wh_hint");
  }
}

async function selectResourceRequest(reqId, reqsList) {
  selectedRequestId = reqId;
  const reqs = reqsList || (await apiFetch("/resource-requests"));
  const req = reqs.find((r) => r.id === reqId);
  if (!req) return;

  const isEn = typeof getLang === "function" && getLang() === "en";
  const isFulfilled = req.trang_thai === "da_phan_bo_du";
  const summary = (req.chi_tiet || []).map((c) => `${ti18n(c.ten_i18n)} × ${c.so_luong_yeu_cau}`).join(", ");
  document.getElementById("dist-selected-title").textContent = `${req.ma_yeu_cau}: ${summary}`;

  const reasonNote = req.ly_do_nhu_cau ? ` · ${req.ly_do_nhu_cau}` : "";
  const doneNote = isFulfilled
    ? (isEn ? " · ✓ Fully approved & allocated" : " · ✓ Đã phê duyệt và phân bổ đủ")
    : "";
  document.getElementById("dist-selected-sub").textContent =
    `${t("dest_lbl")}: ${req.ten_doi || req.ten_co_so} (${req.dia_diem_nhan || t("by_coords")})${reasonNote}${doneNote}`;

  const createBtn = document.getElementById("btn-create-dist");
  if (createBtn) {
    createBtn.disabled = isFulfilled;
    createBtn.style.opacity = isFulfilled ? "0.5" : "1";
    createBtn.style.cursor = isFulfilled ? "not-allowed" : "pointer";
  }

  const whs = await apiFetch(`/resource-requests/${reqId}/suggested-warehouses`);
  const tbody = document.getElementById("suggested-wh-body");
  tbody.innerHTML = whs.length
    ? whs
        .map((w, idx) => {
          const remain = Math.max(0, w.so_luong_yeu_cau - w.so_luong_da_cap);
          const defQty = Math.min(w.so_luong_kha_dung, remain || w.so_luong_yeu_cau);
          return `
            <tr>
              <td><input type="checkbox" class="wh-pick" data-tk="${w.ton_kho_id}" ${!isFulfilled && idx === 0 ? "checked" : ""} ${isFulfilled ? "disabled" : ""} /></td>
              <td>${w.ten_kho}</td>
              <td>${ti18n(w.ten_i18n)}</td>
              <td>${formatMeters(w.khoang_cach_met)}</td>
              <td>${w.so_luong_kha_dung} ${w.don_vi_tinh}</td>
              <td><input type="number" class="input wh-qty" data-tk="${w.ton_kho_id}" value="${defQty}" min="1" max="${w.so_luong_kha_dung}" style="width:90px;" ${isFulfilled ? "disabled" : ""} /></td>
            </tr>`;
        })
        .join("")
    : `<tr><td colspan="6" class="text-muted">${t("no_available_wh")}</td></tr>`;

  distLayer.clearLayers();
  L.marker([req.vi_do, req.kinh_do], { icon: makeCircleIcon(t("pin_dest"), "#c0392b") }).addTo(distLayer);
  whs.forEach((w) => {
    L.marker([w.kho_vi_do, w.kho_kinh_do], { icon: makeCircleIcon(t("pin_wh"), "#1b365d") })
      .bindPopup(`${w.ten_kho} (${formatMeters(w.khoang_cach_met)})`)
      .addTo(distLayer);
  });
  distMap.setView([req.vi_do, req.kinh_do], 12);
}

async function createDistributionOrder() {
  if (!selectedRequestId) return showToast(t("err_pick_req"), "error");
  const lines = [];
  document.querySelectorAll(".wh-pick:checked").forEach((chk) => {
    const tk = chk.dataset.tk;
    const qty = Number(document.querySelector(`.wh-qty[data-tk="${tk}"]`).value);
    if (qty > 0) lines.push({ ton_kho_id: tk, so_luong: qty });
  });
  if (!lines.length) return showToast(t("err_pick_wh"), "error");

  const vehSel = document.getElementById("dist-vehicle");
  const vehText = vehSel.options[vehSel.selectedIndex]?.text || vehSel.value;

  try {
    await apiFetch("/distributions", {
      method: "POST",
      body: JSON.stringify({
        yeu_cau_id: selectedRequestId,
        phuong_tien_van_chuyen: vehText,
        chi_tiet: lines,
      }),
    });
    showToast(t("ok_dist_created"), "success");
    await loadDistributionView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function advanceDistribution(lenhId, trangThai) {
  try {
    await apiFetch(`/distributions/${lenhId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai: trangThai }),
    });
    showToast(t("ok_dist_updated"), "success");
    await loadDistributionView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== KHAI BÁO KHU VỰC THẢM HỌA ====================

async function loadDisastersView() {
  if (!drawMap) {
    drawMap = createBaseMap("disaster-draw-map");
    drawLayer = L.layerGroup().addTo(drawMap);
    drawMap.on("click", handleDrawMapClick);
  }
  const [types, disasters] = await Promise.all([
    apiFetch("/disaster-types"),
    apiFetch("/disasters"),
  ]);
  cacheDisasterTypes = types;
  cacheDisasters = disasters;

  const typeSel = document.getElementById("dis-type");
  const prevType = typeSel.value;
  typeSel.innerHTML = types.map((tp) => `<option value="${tp.id}">${ti18n(tp.ten_i18n)}</option>`).join("");
  if (prevType) typeSel.value = prevType;

  document.getElementById("disasters-table-body").innerHTML = disasters
    .map(
      (d) => `
      <tr>
        <td><strong>${d.ma_khu_vuc}</strong></td>
        <td>${d.ten_khu_vuc}</td>
        <td>${ti18n(d.loai_ten_i18n)}</td>
        <td>${d.muc_do_nghiem_trong}/5</td>
        <td>${d.so_nan_nhan_uoc_tinh}</td>
        <td>${statusBadge(d.trang_thai)}</td>
        <td>
          <button class="btn btn-outline btn-sm" onclick="editDisaster('${d.id}')">${t("edit")}</button>
          <button class="btn btn-danger btn-sm" onclick="openDispatchFor('${d.id}')">${t("btn_dispatch_short")}</button>
        </td>
      </tr>`
    )
    .join("");
  updateDrawHint();
  redrawDisasterPreview();
}

function updateDrawHint() {
  document.getElementById("draw-hint").textContent = t(`hint_${drawMode}`);
}

function setDrawMode(mode) {
  drawMode = mode;
  document.getElementById("mode-center").classList.toggle("active", mode === "center");
  document.getElementById("mode-polygon").classList.toggle("active", mode === "polygon");
  document.getElementById("mode-radius").classList.toggle("active", mode === "radius");
  document.getElementById("dis-radius-group").classList.toggle("hidden", mode !== "radius");
  updateDrawHint();
  redrawDisasterPreview();
}

function handleDrawMapClick(e) {
  const { lat, lng } = e.latlng;
  if (drawMode === "polygon") {
    polyPoints.push([lat, lng]);
    const avgLat = polyPoints.reduce((s, p) => s + p[0], 0) / polyPoints.length;
    const avgLng = polyPoints.reduce((s, p) => s + p[1], 0) / polyPoints.length;
    document.getElementById("dis-lat").value = avgLat.toFixed(5);
    document.getElementById("dis-lon").value = avgLng.toFixed(5);
  } else {
    document.getElementById("dis-lat").value = lat.toFixed(5);
    document.getElementById("dis-lon").value = lng.toFixed(5);
  }
  redrawDisasterPreview();
}

function redrawDisasterPreview() {
  if (!drawLayer) return;
  drawLayer.clearLayers();
  const lat = Number(document.getElementById("dis-lat").value);
  const lon = Number(document.getElementById("dis-lon").value);
  if (!isNaN(lat) && !isNaN(lon)) {
    L.marker([lat, lon], { icon: makeCircleIcon(t("pin_dis"), "#c0392b") }).addTo(drawLayer);
    if (drawMode === "radius") {
      const rad = Number(document.getElementById("dis-radius-m").value) || 1000;
      L.circle([lat, lon], { radius: rad, color: "#c0392b", fillOpacity: 0.2 }).addTo(drawLayer);
    }
  }
  if (polyPoints.length >= 2) {
    L.polygon(polyPoints, { color: "#c0392b", fillOpacity: 0.22 }).addTo(drawLayer);
  }
  polyPoints.forEach((p) => L.circleMarker(p, { radius: 4, color: "#c0392b" }).addTo(drawLayer));
}

function editDisaster(id) {
  const d = cacheDisasters.find((x) => x.id === id);
  if (!d) return;
  document.getElementById("dis-edit-id").value = d.id;
  document.getElementById("dis-form-title").textContent = t("dis_form_edit", { code: d.ma_khu_vuc });
  document.getElementById("dis-name").value = d.ten_khu_vuc;
  document.getElementById("dis-type").value = d.loai_tham_hoa_id;
  document.getElementById("dis-severity").value = d.muc_do_nghiem_trong;
  document.getElementById("dis-victims").value = d.so_nan_nhan_uoc_tinh;
  document.getElementById("dis-lat").value = d.vi_do;
  document.getElementById("dis-lon").value = d.kinh_do;
  document.getElementById("dis-note").value = d.mo_ta_tiep_can || "";
  document.getElementById("dis-status").value = d.trang_thai;
  polyPoints = [];
  drawMap.setView([d.vi_do, d.kinh_do], 13);
  redrawDisasterPreview();
}

function resetDisasterForm() {
  document.getElementById("dis-edit-id").value = "";
  document.getElementById("dis-form-title").textContent = t("dis_form_new");
  document.getElementById("dis-name").value = "";
  document.getElementById("dis-note").value = "";
  polyPoints = [];
  redrawDisasterPreview();
}

async function saveDisaster() {
  const editId = document.getElementById("dis-edit-id").value;
  const payload = {
    ten_khu_vuc: document.getElementById("dis-name").value.trim(),
    loai_tham_hoa_id: document.getElementById("dis-type").value,
    muc_do_nghiem_trong: Number(document.getElementById("dis-severity").value),
    so_nan_nhan_uoc_tinh: Number(document.getElementById("dis-victims").value || 0),
    mo_ta_tiep_can: document.getElementById("dis-note").value.trim() || null,
    trang_thai: document.getElementById("dis-status").value,
    vi_do: Number(document.getElementById("dis-lat").value),
    kinh_do: Number(document.getElementById("dis-lon").value),
  };
  if (!payload.ten_khu_vuc) return showToast(t("err_enter_zone_name"), "error");

  if (drawMode === "polygon" && polyPoints.length >= 3) {
    const ring = polyPoints.map((p) => [p[1], p[0]]);
    ring.push(ring[0]);
    payload.vung_anh_huong_geojson = { type: "Polygon", coordinates: [ring] };
  } else if (drawMode === "radius") {
    payload.ban_kinh_met = Number(document.getElementById("dis-radius-m").value) || 1000;
  }

  try {
    if (editId) {
      await apiFetch(`/disasters/${editId}`, { method: "PUT", body: JSON.stringify(payload) });
      showToast(t("ok_zone_updated"), "success");
    } else {
      await apiFetch("/disasters", { method: "POST", body: JSON.stringify(payload) });
      showToast(t("ok_zone_created"), "success");
    }
    resetDisasterForm();
    await loadDisastersView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== GIÁM SÁT THỜI GIAN THỰC & BÁO CÁO ====================

async function loadDashboardView() {
  if (!dashMap) {
    dashMap = createBaseMap("dash-map");
    dashLayer = L.layerGroup().addTo(dashMap);
  }
  const [dash, templates, disasters, teams] = await Promise.all([
    apiFetch("/dashboard"),
    apiFetch("/report-templates"),
    apiFetch("/disasters"),
    apiFetch("/teams"),
  ]);
  cacheTemplates = templates;
  cacheDisasters = disasters;
  cacheTeams = teams;

  const s = dash.stats || {};
  document.getElementById("kpi-disasters").textContent = s.so_khu_vuc_dang_hoat_dong ?? 0;
  document.getElementById("kpi-disasters-sub").textContent = t("kpi_severe_sub", { n: s.so_khu_vuc_nghiem_trong ?? 0 });
  document.getElementById("kpi-teams").textContent = s.so_doi_dang_trien_khai ?? 0;
  document.getElementById("kpi-teams-sub").textContent = t("kpi_teams_split", {
    d: s.so_doi_trien_khai_trong_nuoc ?? 0,
    i: s.so_doi_trien_khai_ngoai_nuoc ?? 0,
  });
  document.getElementById("kpi-rescued").textContent = `${s.tong_nguoi_duoc_so_cuu ?? s.tong_nguoi_da_so_cuu ?? 0} / ${s.tong_ca_chuyen_vien ?? 0}`;
  document.getElementById("kpi-requests").textContent = s.so_yeu_cau_tai_nguyen_cho ?? 0;

  document.getElementById("latest-reports-feed").innerHTML = (dash.latest_reports || []).length
    ? dash.latest_reports
        .map(
          (r) => `
        <div style="padding:8px 0; border-bottom:1px solid #edf2f7;">
          <div><strong>${formatTime(r.thoi_gian_gui)} · ${r.ten_doi}</strong></div>
          <div class="text-muted">${ti18n(r.mau_ten_i18n)} ${r.ten_khu_vuc ? `– ${r.ten_khu_vuc}` : ""}</div>
        </div>`
        )
        .join("")
    : `<p class="text-muted">${t("no_reports_yet")}</p>`;

  dashLayer.clearLayers();
  disasters.filter((d) => d.trang_thai === "dang_hoat_dong").forEach((d) => {
    if (d.vung_anh_huong_geojson) {
      L.geoJSON(d.vung_anh_huong_geojson, { style: { color: "#c0392b", fillOpacity: 0.2 } }).addTo(dashLayer);
    }
    L.marker([d.vi_do, d.kinh_do], { icon: makeCircleIcon(t("pin_dis"), "#c0392b") }).addTo(dashLayer);
  });
  teams.forEach((tm) => {
    L.marker([tm.vi_do, tm.kinh_do], { icon: makeCircleIcon(t("pin_team"), "#2570b5") }).addTo(dashLayer);
  });

  fillSelectKeepValue("rep-flt-disaster", t("flt_zone_all"), disasters.map((d) => [d.id, d.ten_khu_vuc]));
  fillSelectKeepValue("rep-flt-tpl", t("flt_tpl_all"), templates.map((tp) => [tp.id, ti18n(tp.ten_i18n)]));
  fillSelectKeepValue("rep-flt-team", t("flt_team_all"), teams.map((tm) => [tm.id, tm.ten_doi]));

  await loadReportsTable();
}

function fillSelectKeepValue(elId, allLabel, pairs) {
  const el = document.getElementById(elId);
  const prev = el.value;
  el.innerHTML = `<option value="">${allLabel}</option>` +
    pairs.map(([v, lbl]) => `<option value="${v}">${lbl}</option>`).join("");
  if (prev) el.value = prev;
}

function getReportFilterQuery() {
  const qs = new URLSearchParams();
  const d = document.getElementById("rep-flt-disaster").value;
  const tm = document.getElementById("rep-flt-time").value;
  const tpl = document.getElementById("rep-flt-tpl").value;
  const team = document.getElementById("rep-flt-team").value;
  if (d) qs.set("khu_vuc_id", d);
  if (tm) qs.set("khoang_thoi_gian", tm);
  if (tpl) qs.set("mau_bao_cao_id", tpl);
  if (team) qs.set("doi_id", team);
  return qs.toString();
}

let cacheReports = [];

async function loadReportsTable() {
  const rows = await apiFetch(`/reports?${getReportFilterQuery()}`);
  cacheReports = rows;
  const isEn = typeof getLang === "function" && getLang() === "en";

  document.getElementById("reports-table-body").innerHTML = rows.length
    ? rows
        .map((r) => {
          const st = r.trang_thai_xu_ly;
          const teamReply = r.noi_dung_chi_tiet && r.noi_dung_chi_tiet.phan_hoi_doi;
          const replyBadge =
            teamReply && st === "moi_tiep_nhan"
              ? `<div style="margin-top:4px;"><span class="badge badge-blue">${isEn ? "Clarification replied" : "Đã phản hồi làm rõ"}</span></div>`
              : "";

          let actionBtns = `<button class="btn btn-ghost btn-sm" onclick="viewReportDetail('${r.id}')">${t("view")}</button>`;
          if (st !== "da_xem") {
            actionBtns += ` <button class="btn btn-success btn-sm" onclick="markReportReviewed('${r.id}')">${isEn ? "Reviewed" : "Đã xem"}</button>`;
          }
          if (st === "moi_tiep_nhan") {
            actionBtns += ` <button class="btn btn-outline btn-sm" onclick="clarifyReport('${r.id}')">${t("btn_clarify")}</button>`;
          } else if (st === "da_xem") {
            actionBtns += ` <span style="font-size:12px; color:#15803d; font-weight:600; margin-left:4px;">✓ ${isEn ? "Closed" : "Đã chốt"}</span>`;
          }

          return `
            <tr>
              <td>${formatDateTime(r.thoi_gian_gui)}</td>
              <td><strong>${r.ten_doi}</strong></td>
              <td>${ti18n(r.mau_ten_i18n)}</td>
              <td>${r.ten_khu_vuc || "—"}</td>
              <td>${r.so_nguoi_so_cuu} / ${r.so_ca_chuyen_vien}</td>
              <td>${statusBadge(st)}${replyBadge}</td>
              <td><div class="flex-gap" style="flex-wrap:wrap;">${actionBtns}</div></td>
            </tr>`;
        })
        .join("")
    : `<tr><td colspan="7" class="text-muted">${t("no_reports_yet")}</td></tr>`;
}

function viewReportDetail(reportId) {
  const r = cacheReports.find((x) => x.id === reportId);
  if (!r) return;
  const isEn = typeof getLang === "function" && getLang() === "en";
  const teamReply = r.noi_dung_chi_tiet && r.noi_dung_chi_tiet.phan_hoi_doi;

  const lines = [
    `${isEn ? "Report" : "Mã báo cáo"}: ${r.ma_bao_cao}`,
    `${isEn ? "Team" : "Đội gửi"}: ${r.ten_doi}`,
    `${isEn ? "Zone" : "Khu vực"}: ${r.ten_khu_vuc || "—"}`,
    `${isEn ? "First aid / Transfer" : "Sơ cứu / Chuyển viện"}: ${r.so_nguoi_so_cuu} / ${r.so_ca_chuyen_vien}`,
    `${isEn ? "Note" : "Ghi chú"}: ${r.ghi_chu || t("no_note")}`,
  ];
  if (r.phan_hoi_trung_tam) {
    lines.push(`\n${isEn ? "Coordinator clarification request" : "Trung tâm yêu cầu làm rõ"}: ${r.phan_hoi_trung_tam}`);
  }
  if (teamReply) {
    lines.push(`${isEn ? "Team clarification reply" : "Đội đã phản hồi làm rõ"}: ${teamReply}`);
  }
  alert(lines.join("\n"));
}

async function markReportReviewed(reportId) {
  const isEn = typeof getLang === "function" && getLang() === "en";
  try {
    await apiFetch(`/reports/${reportId}/review`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai_xu_ly: "da_xem" }),
    });
    showToast(isEn ? "Report marked as reviewed." : "Đã xác nhận xem báo cáo.", "success");
    await loadDashboardView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function clarifyReport(reportId) {
  const fb = prompt(t("prompt_clarify"));
  if (!fb) return;
  try {
    await apiFetch(`/reports/${reportId}/review`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai_xu_ly: "can_lam_ro", phan_hoi_trung_tam: fb }),
    });
    showToast(t("ok_clarify_sent"), "success");
    await loadDashboardView();
  } catch (e) {
    showToast(e.message, "error");
  }
}
// ==================== TRỢ LÝ AI ĐIỀU PHỐI ====================

async function loadAiView() {
  const [status, disasters] = await Promise.all([
    apiFetch("/ai/status"),
    apiFetch("/disasters"),
  ]);
  cacheDisasters = disasters;
  document.getElementById("ai-status-text").textContent = t("ai_status_indexed", {
    n: status.indexed_vectors ?? 0,
    d: status.indexed_disasters ?? 0,
    r: status.indexed_reports ?? 0,
  });
  fillSelectKeepValue("ai-zone", t("ai_all_zones"), disasters.map((d) => [d.id, `${d.ma_khu_vuc} - ${d.ten_khu_vuc}`]));
  await scanAiDuplicates();
}

async function syncAiData() {
  const btn = document.getElementById("btn-ai-sync");
  btn.disabled = true;
  btn.textContent = t("ai_syncing");
  try {
    const res = await apiFetch("/ai/sync", { method: "POST" });
    showToast(t("ai_synced_ok", { n: res.total }), "success");
    await loadAiView();
  } catch (e) {
    showToast(e.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = t("ai_sync_btn");
  }
}
function renderSimpleMarkdown(text) {
  const escaped = (text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|\s)\*(?!\s)([^*\n]+?)\*(?=\s|[.,:;!?]|$)/g, "$1<em>$2</em>")
    .replace(/^\s*[\*\-]\s+/gm, "• ");
}
async function askAiQuestion() {
  const q = document.getElementById("ai-question").value.trim();
  if (!q) return showToast(t("ai_err_empty_q"), "error");

  const btn = document.getElementById("btn-ai-ask");
  const box = document.getElementById("ai-answer-box");
  const ansEl = document.getElementById("ai-answer-text");
  const srcEl = document.getElementById("ai-sources-list");

  btn.disabled = true;
  box.classList.remove("hidden");
  ansEl.textContent = t("ai_thinking");
  srcEl.innerHTML = "";

  const zoneId = document.getElementById("ai-zone").value || null;
  const radiusVal = zoneId ? Number(document.getElementById("ai-radius").value || 15) : null;
  const hoursVal = document.getElementById("ai-hours").value ? Number(document.getElementById("ai-hours").value) : null;

  try {
    const res = await apiFetch("/ai/ask", {
      method: "POST",
      body: JSON.stringify({
        question: q,
        lang: getLang(),
        khu_vuc_id: zoneId,
        ban_kinh_km: radiusVal,
        gio_gan_nhat: hoursVal,
        top_k: 6,
      }),
    });
    ansEl.innerHTML = renderSimpleMarkdown(res.answer || "");
    const sources = res.sources || [];
    srcEl.innerHTML = sources.length
      ? sources
          .map((s) => {
            const pct = Math.round(Number(s.do_tuong_dong || 0) * 100);
            const dist = s.khoang_cach_met != null ? ` · ${formatMeters(s.khoang_cach_met)}` : "";
            return `
              <div style="padding:8px 0; border-bottom:1px solid #e2e8f0;">
                <div class="flex-between">
                  <strong>${s.tieu_de || s.ban_ghi_nguon_ma}</strong>
                  <span class="badge badge-blue">${t("ai_match_pct", { p: pct })}${dist}</span>
                </div>
                <div class="text-muted">${s.noi_dung_van_ban}</div>
              </div>`;
          })
          .join("")
      : `<p class="text-muted">${t("ai_no_sources")}</p>`;
  } catch (e) {
    ansEl.textContent = e.message;
    showToast(e.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function scanAiDuplicates() {
  const box = document.getElementById("ai-duplicates-list");
  try {
    const pairs = await apiFetch("/ai/duplicates");
    box.innerHTML = pairs.length
      ? pairs
          .map((p) => {
            const pct = Math.round(Number(p.do_tuong_dong) * 100);
            return `
              <div class="card" style="padding:10px 12px; margin-bottom:8px; border-color:#f3cc8c; background:#fffaf0;">
                <div class="mb-12"><span class="badge badge-amber">${t("ai_dup_pair", { p: pct, m: Math.round(p.khoang_cach_met) })}</span></div>
                <div><strong>${p.ma_bao_cao_1}</strong> (${p.ten_doi_1}): ${p.ghi_chu_1 || t("no_note")}</div>
                <div style="margin-top:4px;"><strong>${p.ma_bao_cao_2}</strong> (${p.ten_doi_2}): ${p.ghi_chu_2 || t("no_note")}</div>
              </div>`;
          })
          .join("")
      : `<p class="text-muted">${t("ai_no_dups")}</p>`;
  } catch (e) {
    box.innerHTML = `<p class="text-muted">${e.message}</p>`;
  }
}
// ==================== INIT & EVENT BINDINGS ====================

document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".sidebar .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // Bản đồ điều hành
  document.getElementById("btn-map-search").addEventListener("click", searchOnOpsMap);
  document.getElementById("map-search").addEventListener("keydown", (e) => { if (e.key === "Enter") searchOnOpsMap(); });
  ["layer-teams", "layer-hospitals", "layer-disasters", "map-status-filter"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderOpsMapLayers);
  });

  // Điều phối lực lượng
  document.getElementById("btn-find-optimal").addEventListener("click", runFindOptimalTeams);
  document.getElementById("disp-disaster").addEventListener("change", runFindOptimalTeams);
  document.getElementById("btn-expand-radius").addEventListener("click", () => {
    const inp = document.getElementById("disp-radius");
    inp.value = Number(inp.value || 15) + 15;
    runFindOptimalTeams();
  });
  document.getElementById("btn-deploy-teams").addEventListener("click", deploySelectedTeams);

  // Đội cấp cứu
  ["flt-team-scope", "flt-team-skill", "flt-team-status", "flt-team-staff", "flt-team-search"].forEach((id) => {
    document.getElementById(id).addEventListener("input", loadTeamsView);
  });

  // Tài nguyên
  document.querySelectorAll("#inv-group-tabs button").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#inv-group-tabs button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeInvGroup = btn.dataset.group;
      loadInventoryView();
    });
  });
  document.getElementById("btn-toggle-add-inv").addEventListener("click", () => {
    document.getElementById("add-inv-box").classList.toggle("hidden");
  });
  document.getElementById("btn-save-inv").addEventListener("click", saveNewInventory);

  // Phân phối
  document.getElementById("btn-create-dist").addEventListener("click", createDistributionOrder);

  // Khu vực thảm họa
  document.getElementById("mode-center").addEventListener("click", () => setDrawMode("center"));
  document.getElementById("mode-polygon").addEventListener("click", () => setDrawMode("polygon"));
  document.getElementById("mode-radius").addEventListener("click", () => setDrawMode("radius"));
  document.getElementById("btn-clear-draw").addEventListener("click", () => { polyPoints = []; redrawDisasterPreview(); });
  document.getElementById("dis-radius-m").addEventListener("input", redrawDisasterPreview);
  document.getElementById("btn-save-disaster").addEventListener("click", saveDisaster);
  document.getElementById("btn-reset-disaster").addEventListener("click", resetDisasterForm);

  // Giám sát & báo cáo
  // Trợ lý AI
document.getElementById("btn-ai-sync").addEventListener("click", syncAiData);
document.getElementById("btn-ai-ask").addEventListener("click", askAiQuestion);
document.getElementById("btn-ai-scan-dup").addEventListener("click", scanAiDuplicates);
document.getElementById("btn-ai-sample-1").addEventListener("click", () => {
  document.getElementById("ai-question").value = t("ai_sample_1");
  askAiQuestion();
});
document.getElementById("btn-ai-sample-2").addEventListener("click", () => {
  document.getElementById("ai-question").value = t("ai_sample_2");
  askAiQuestion();
});
  ["rep-flt-disaster", "rep-flt-time", "rep-flt-tpl", "rep-flt-team"].forEach((id) => {
    document.getElementById(id).addEventListener("change", loadReportsTable);
  });
  document.getElementById("btn-export-csv").addEventListener("click", () => {
    window.open(`/api/reports/export?${getReportFilterQuery()}`, "_blank");
  });

  // Đổi ngôn ngữ trực tiếp không làm mất dữ liệu đang gõ
  window.addEventListener("langchange", () => {
    updateSubtitle();
    if (currentView === "map") {
      renderOpsMapLayers();
      if (selectedOpsObj) showOpsDetail(selectedOpsObj.kind, selectedOpsObj.obj);
    }
    if (currentView === "dispatch") initDispatchView();
    if (currentView === "teams") loadTeamsView();
    if (currentView === "inventory") loadInventoryView();
    if (currentView === "distribution") loadDistributionView();
    if (currentView === "disasters") loadDisastersView();
    if (currentView === "dashboard") loadDashboardView();
    if (currentView === "ai") loadAiView();
  });

  // WebSocket thời gian thực
  connectWS((msg) => {
    const isEn = typeof getLang === "function" && getLang() === "en";
    const d = msg.data || msg.payload || msg;

    if (msg.event === "report_updated" && d.action === "team_replied") {
      showToast(
        isEn
          ? `${d.ten_doi || "Team"} replied to clarification for ${d.ma_bao_cao || "report"}`
          : `${d.ten_doi || "Đội cấp cứu"} đã phản hồi làm rõ báo cáo ${d.ma_bao_cao || ""}`,
        "success"
      );
    } else if (msg.event === "resource_request_updated") {
      showToast(
        isEn
          ? `${d.ten_nguoi_gui || "Unit"} edited resource request ${d.ma_yeu_cau || ""}`
          : `${d.ten_nguoi_gui || "Đơn vị"} vừa điều chỉnh phiếu yêu cầu ${d.ma_yeu_cau || ""}`,
        "info"
      );
    } else if (msg.event === "distribution_updated" && d.trang_thai === "da_giao_nhan") {
      showToast(
        isEn
          ? `Order ${d.ma_lenh || ""} has been confirmed received.`
          : `Đơn vị nhận đã xác nhận giao nhận lệnh ${d.ma_lenh || ""}.`,
        "success"
      );
    } else {
      showToast(wsLabel(msg.event), "info");
    }

    if (currentView === "map") loadOpsMap();
    if (currentView === "teams") loadTeamsView();
    if (currentView === "inventory") loadInventoryView();
    if (currentView === "distribution") loadDistributionView();
    if (currentView === "dashboard") loadDashboardView();
    if (currentView === "ai") loadAiView();
  });

  switchView("map");
});