let teamsList = [];
let activeTeam = null;
let allSkills = [];
let allCatalog = [];
let allTemplates = [];
let activeTab = "missions";
let activeHeaderKey = "team_title_missions";

// Maps
let missionMap, profMap, profMarker, regMap, regMarker, reqMap, reqMarker;
let reqCoords = { lat: 21.0285, lon: 105.8542 };
let reqUrgency = "khan_cap";
let selectedHospitalId = null;
let activeMissionForConn = null;
let selectedTemplate = null;
let repSituationLevel = "phuc_tap";

function makeMap(elId, lat = 21.0285, lon = 105.8542, zoom = 13) {
  const m = L.map(elId).setView([lat, lon], zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap",
    maxZoom: 19,
  }).addTo(m);
  return m;
}

function pinIcon(label, bg = "#2570b5") {
  return L.divIcon({
    className: "",
    html: `<div style="width:28px;height:28px;border-radius:50%;background:${bg};color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function updateTeamHeader(key = activeHeaderKey) {
  activeHeaderKey = key;
  document.getElementById("team-page-title").textContent = t(key);
}

function fieldLabel(key) {
  const translated = t(`fld_${key}`);
  return translated !== `fld_${key}` ? translated : key;
}

function optionLabel(opt) {
  const translated = t(`opt_${opt}`);
  return translated !== `opt_${opt}` ? translated : opt;
}

// ==================== TAB NAVIGATION ====================

function switchTeamTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".team-tab").forEach((s) => s.classList.add("hidden"));
  document.getElementById(`tab-${tab}`).classList.remove("hidden");
  document.querySelectorAll(".bottom-nav button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  updateTeamHeader(`team_title_${tab}`);

  if (tab === "missions") loadMissionsTab();
  if (tab === "profile") loadProfileTab();
  if (tab === "resources") loadResourcesTab();
  if (tab === "reports") loadReportsTab();
}

// ==================== LOAD ACTIVE TEAM ====================

function renderTeamsSelectOptions(selectId = null) {
  const sel = document.getElementById("active-team-select");
  const curVal = selectId || sel.value || localStorage.getItem("ems_active_team_id");
  sel.innerHTML = teamsList
    .map((tm) => `<option value="${tm.id}">${tm.ma_doi} · ${tm.ten_doi} (${t("st_" + tm.trang_thai)})</option>`)
    .join("");
  if (curVal && teamsList.some((x) => x.id === curVal)) {
    sel.value = curVal;
  }
}

async function refreshTeamsDropdown(selectId = null) {
  teamsList = await apiFetch("/teams");
  renderTeamsSelectOptions(selectId);
  const sel = document.getElementById("active-team-select");
  if (sel.value) {
    localStorage.setItem("ems_active_team_id", sel.value);
    activeTeam = await apiFetch(`/teams/${sel.value}`);
  }
}

// ==================== TAB 1: NHIỆM VỤ & KẾT NỐI ====================

async function loadMissionsTab() {
  document.getElementById("connect-subview").classList.add("hidden");
  document.getElementById("mission-main-box").classList.remove("hidden");
  updateTeamHeader("team_title_missions");
  if (!activeTeam) return;

  const missions = await apiFetch(`/missions?doi_id=${activeTeam.id}`);
  const box = document.getElementById("missions-container");

  if (!missions.length) {
    box.innerHTML = `
      <div class="card">
        <h3 class="card-title">${activeTeam.ma_doi} · ${activeTeam.ten_doi}</h3>
        <div class="mb-12">${statusBadge(activeTeam.trang_thai)}</div>
        <p class="text-muted">${t("no_assigned_missions")}</p>
        <button class="btn btn-outline btn-block mt-12" onclick="openConnectSubview(null)">${t("btn_connect_hosp_supp")}</button>
      </div>`;
    return;
  }

  const m = missions[0];
  const directiveLbl = t("mission_instruction_lbl").replace(" *", "");
  box.innerHTML = `
    <div class="card">
      <div class="flex-between mb-12">
        <h3 class="card-title" style="margin:0;">${m.ma_nhiem_vu} · ${m.ten_khu_vuc}</h3>
        ${statusBadge(m.trang_thai)}
      </div>
      <p style="margin:4px 0;"><strong>${directiveLbl}:</strong> ${m.chi_thi_nhiem_vu}</p>
      <p class="text-muted" style="margin:4px 0 12px;">${t("est_distance")}: ${formatMeters(m.khoang_cach_uoc_tinh_met)}</p>

      <div id="mission-map" class="map-box sm mb-12"></div>

      ${m.trang_thai === "da_giao" ? `<button class="btn btn-success btn-block mb-12" onclick="updateMissionStep('${m.id}', 'da_tiep_nhan')">${t("btn_accept_mission")}</button>` : ""}

      <label style="font-size:13px; font-weight:600; color:var(--muted);">${t("mission_progress_lbl")}</label>
      <div class="grid-3 mt-12 mb-12">
        <button class="btn ${m.trang_thai === "dang_di_chuyen" ? "btn-primary" : "btn-outline"}" onclick="updateMissionStep('${m.id}', 'dang_di_chuyen')">${t("btn_en_route")}</button>
        <button class="btn ${m.trang_thai === "dang_tac_nghiep" ? "btn-primary" : "btn-outline"}" onclick="updateMissionStep('${m.id}', 'dang_tac_nghiep')">${t("btn_on_site")}</button>
        <button class="btn ${m.trang_thai === "hoan_thanh" ? "btn-success" : "btn-outline"}" onclick="updateMissionStep('${m.id}', 'hoan_thanh')">${t("btn_complete")}</button>
      </div>

      <button class="btn btn-primary btn-block" onclick="openConnectSubview('${m.id}')">${t("btn_connect_hosp_supp")}</button>
    </div>
  `;

  if (missionMap) { missionMap.remove(); missionMap = null; }
  missionMap = makeMap("mission-map", m.khu_vuc_vi_do, m.khu_vuc_kinh_do, 12);
  if (m.vung_anh_huong_geojson) {
    L.geoJSON(m.vung_anh_huong_geojson, { style: { color: "#c0392b", fillOpacity: 0.2 } }).addTo(missionMap);
  }
  L.marker([m.khu_vuc_vi_do, m.khu_vuc_kinh_do], { icon: pinIcon(t("pin_dis"), "#c0392b") }).addTo(missionMap);
  L.marker([activeTeam.vi_do, activeTeam.kinh_do], { icon: pinIcon(t("pin_team"), "#2570b5") }).addTo(missionMap);
}

async function updateMissionStep(missionId, trangThai) {
  try {
    await apiFetch(`/missions/${missionId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai: trangThai }),
    });
    showToast(t("ok_mission_progress", { st: t("st_" + trangThai) }), "success");
    await refreshTeamsDropdown(activeTeam.id);
    await loadMissionsTab();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function openConnectSubview(missionId) {
  activeMissionForConn = missionId;
  document.getElementById("mission-main-box").classList.add("hidden");
  document.getElementById("connect-subview").classList.remove("hidden");
  updateTeamHeader("team_title_connect");
  await loadNearbyHospitals();
  await loadTeamConnections();

  const [disasters, forces] = await Promise.all([
    apiFetch("/disasters?trang_thai=dang_hoat_dong"),
    apiFetch("/support-forces"),
  ]);
  const disSel = document.getElementById("supp-disaster");
  const prevDis = disSel.value;
  disSel.innerHTML = disasters
    .map((d) => `<option value="${d.id}">${d.ma_khu_vuc} - ${d.ten_khu_vuc}</option>`)
    .join("");
  if (prevDis) disSel.value = prevDis;

  const fSel = document.getElementById("supp-force");
  const prevF = fSel.value;
  fSel.innerHTML = forces
    .map((f) => `<option value="${f.id}">${f.ten_luc_luong} (${f.loai_ho_tro})</option>`)
    .join("");
  if (prevF) fSel.value = prevF;
}

async function loadNearbyHospitals() {
  if (!activeTeam) return;
  const victims = document.getElementById("conn-victims").value || 1;
  const onlyAvail = document.getElementById("conn-only-avail").checked;
  const list = await apiFetch(
    `/hospitals/nearby?kinh_do=${activeTeam.kinh_do}&vi_do=${activeTeam.vi_do}&so_nan_nhan=${victims}&only_available=${onlyAvail}`
  );

  const container = document.getElementById("nearby-hospitals-list");
  if (!list.length) {
    container.innerHTML = `<p class="text-muted">${t("no_nearby_hospitals")}</p>`;
    return;
  }

  if (!selectedHospitalId || !list.some((x) => x.co_so_id === selectedHospitalId)) {
    const firstAvail = list.find((x) => x.trang_thai_tiep_nhan !== "qua_tai") || list[0];
    selectedHospitalId = firstAvail.co_so_id;
  }

  container.innerHTML = list
    .map((h) => {
      const isSel = h.co_so_id === selectedHospitalId;
      return `
        <div class="card" style="padding:10px 12px; margin-bottom:8px; cursor:pointer; border-color:${isSel ? "var(--primary)" : "var(--border)"}; background:${isSel ? "var(--primary-soft)" : "#fff"};"
             onclick="selectTargetHospital('${h.co_so_id}', '${h.trang_thai_tiep_nhan}')">
          <div class="flex-between">
            <strong>${h.ten_co_so}</strong>
            ${statusBadge(h.trang_thai_tiep_nhan)}
          </div>
          <div class="text-muted">${formatMeters(h.khoang_cach_met)} · ${h.giuong_trong} ${t("beds_available")}</div>
        </div>`;
    })
    .join("");
}

function selectTargetHospital(id, status) {
  selectedHospitalId = id;
  if (status === "qua_tai") {
    showToast(t("warn_hospital_overloaded"), "error");
  }
  loadNearbyHospitals();
}

async function sendHospitalConnection() {
  if (!activeTeam || !selectedHospitalId) return showToast(t("err_pick_hosp"), "error");
  try {
    await apiFetch("/connections", {
      method: "POST",
      body: JSON.stringify({
        nhiem_vu_id: activeMissionForConn,
        doi_id: activeTeam.id,
        co_so_y_te_id: selectedHospitalId,
        so_nan_nhan: Number(document.getElementById("conn-victims").value || 1),
        eta_phut: Number(document.getElementById("conn-eta").value || 15),
        muc_do_khan_cap: document.getElementById("conn-urgency").value,
        tinh_trang_so_bo: document.getElementById("conn-condition").value.trim() || null,
        yeu_cau_chuan_bi: document.getElementById("conn-prep").value.trim() || null,
      }),
    });
    showToast(t("ok_conn_sent"), "success");
    await loadTeamConnections();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function loadTeamConnections() {
  if (!activeTeam) return;
  const rows = await apiFetch(`/connections?doi_id=${activeTeam.id}`);
  const box = document.getElementById("team-connections-history");
  box.innerHTML = rows.length
    ? rows
        .map(
          (c) => `
        <div class="card" style="padding:10px 12px; margin-bottom:8px; background:#f8fbff;">
          <div class="flex-between">
            <strong>${c.ma_ket_noi} · ${c.ten_co_so}</strong>
            ${statusBadge(c.trang_thai_tiep_nhan)}
          </div>
          <div class="text-muted">${t("col_victims")}: ${c.so_nan_nhan} · ${t("sent_at_lbl")} ${formatTime(c.tao_luc)}</div>
          ${c.ghi_chu_benh_vien ? `<div style="margin-top:4px; color:var(--success); font-weight:600;">${t("guide_lbl")}: ${c.ghi_chu_benh_vien}</div>` : ""}
        </div>`
        )
        .join("")
    : `<p class="text-muted">${t("no_connections_yet")}</p>`;
}

async function sendSupportCoordination() {
  if (!activeTeam) return;
  const note = document.getElementById("supp-note").value.trim();
  if (!note) return showToast(t("err_enter_supp_note"), "error");
  try {
    await apiFetch("/support-coordinations", {
      method: "POST",
      body: JSON.stringify({
        nhiem_vu_id: activeMissionForConn,
        khu_vuc_id: document.getElementById("supp-disaster").value,
        doi_yeu_cau_id: activeTeam.id,
        luc_luong_ho_tro_id: document.getElementById("supp-force").value,
        noi_dung_yeu_cau: note,
        kinh_do: activeTeam.kinh_do,
        vi_do: activeTeam.vi_do,
      }),
    });
    showToast(t("ok_supp_sent"), "success");
    document.getElementById("supp-note").value = "";
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== TAB 2: HỒ SƠ ĐỘI & ĐĂNG KÝ ====================

function refreshSkillChipsLabels(containerId) {
  document.querySelectorAll(`#${containerId} .chip`).forEach((btn) => {
    const sk = allSkills.find((s) => s.id === btn.dataset.skillId);
    if (sk) btn.textContent = ti18n(sk.ten_i18n);
  });
}

function refreshDynamicItemRowsLabels(containerId) {
  document.querySelectorAll(`#${containerId} .prof-item-row`).forEach((row) => {
    const nm = row.querySelector(".it-name");
    if (nm) nm.placeholder = t("item_name_ph");
    const sel = row.querySelector(".it-state");
    if (sel) {
      const val = sel.value;
      sel.options[0].textContent = t("cond_tot");
      sel.options[1].textContent = t("cond_need_refill");
      sel.options[2].textContent = t("cond_hong");
      sel.value = val;
    }
  });
}

async function loadProfileTab() {
  document.getElementById("register-team-box").classList.add("hidden");
  document.getElementById("profile-edit-box").classList.remove("hidden");
  updateTeamHeader("team_title_profile");
  if (!activeTeam) return;

  activeTeam = await apiFetch(`/teams/${activeTeam.id}`);
  if (!allSkills.length) allSkills = await apiFetch("/skills");

  document.getElementById("prof-title").textContent = `${activeTeam.ma_doi} · ${activeTeam.ten_doi}`;
  document.getElementById("prof-updated").textContent = `${t("updated_at")} ${formatDateTime(activeTeam.cap_nhat_luc)}`;
  document.getElementById("prof-status-badge").innerHTML = statusBadge(activeTeam.trang_thai);
  document.getElementById("prof-staff").value = activeTeam.tong_nhan_luc;
  document.getElementById("prof-lat").value = activeTeam.vi_do;
  document.getElementById("prof-lon").value = activeTeam.kinh_do;

  const noteBox = document.getElementById("prof-coordinator-note");
  if (activeTeam.ghi_chu_trang_thai) {
    noteBox.textContent = t("coord_note_prefix", { note: activeTeam.ghi_chu_trang_thai });
    noteBox.classList.remove("hidden");
  } else {
    noteBox.classList.add("hidden");
  }

  const ownedSkillIds = new Set((activeTeam.ky_nang || []).map((k) => k.ky_nang_id));
  document.getElementById("prof-skills-chips").innerHTML = allSkills
    .map(
      (s) => `
      <button type="button" class="chip ${ownedSkillIds.has(s.id) ? "active" : ""}" data-skill-id="${s.id}" onclick="this.classList.toggle('active')">
        ${ti18n(s.ten_i18n)}
      </button>`
    )
    .join("");

  const itemsList = document.getElementById("prof-items-list");
  itemsList.innerHTML = "";
  (activeTeam.thiet_bi_vat_tu || []).forEach((it) => {
    appendItemRow("prof-items-list", ti18n(it.ten_i18n), it.so_luong_tong, it.tinh_trang, it.loai);
  });

  if (profMap) { profMap.remove(); profMap = null; }
  profMap = makeMap("prof-map", activeTeam.vi_do, activeTeam.kinh_do, 13);
  profMarker = L.marker([activeTeam.vi_do, activeTeam.kinh_do], { icon: pinIcon(t("pin_team"), "#2570b5") }).addTo(profMap);
  profMap.on("click", (e) => {
    document.getElementById("prof-lat").value = e.latlng.lat.toFixed(5);
    document.getElementById("prof-lon").value = e.latlng.lng.toFixed(5);
    profMarker.setLatLng(e.latlng);
  });
}

function appendItemRow(containerId, name = "", qty = 1, state = "tot", kind = "trang_thiet_bi") {
  const row = document.createElement("div");
  row.className = "grid-2 mb-12 prof-item-row";
  row.style.gridTemplateColumns = "1fr 75px 125px 34px";
  row.innerHTML = `
    <input class="input it-name" value="${name}" placeholder="${t("item_name_ph")}" />
    <input type="number" class="input it-qty" value="${qty}" min="0" />
    <select class="input it-state">
      <option value="tot" ${state === "tot" ? "selected" : ""}>${t("cond_tot")}</option>
      <option value="can_bao_tri" ${state === "can_bao_tri" ? "selected" : ""}>${t("cond_need_refill")}</option>
      <option value="hong" ${state === "hong" ? "selected" : ""}>${t("cond_hong")}</option>
    </select>
    <button type="button" class="btn btn-ghost btn-sm" onclick="this.parentElement.remove()">×</button>
  `;
  row.dataset.loai = kind;
  document.getElementById(containerId).appendChild(row);
}

async function saveTeamProfile() {
  if (!activeTeam) return;
  const staff = Number(document.getElementById("prof-staff").value);
  if (isNaN(staff) || staff < 0) return showToast(t("err_negative_staff"), "error");

  const skills = Array.from(document.querySelectorAll("#prof-skills-chips .chip.active")).map((c) => ({
    ky_nang_id: c.dataset.skillId,
    cap_do: 4,
    so_nhan_su_co_ky_nang: Math.max(1, Math.floor(staff / 2)),
  }));

  const items = [];
  for (const row of document.querySelectorAll("#prof-items-list .prof-item-row")) {
    const nm = row.querySelector(".it-name").value.trim();
    const qty = Number(row.querySelector(".it-qty").value);
    if (!nm) continue;
    if (isNaN(qty) || qty < 0) return showToast(t("err_negative_item"), "error");
    items.push({
      loai: row.dataset.loai || "trang_thiet_bi",
      ten_i18n: { vi: nm, en: nm },
      so_luong_tong: qty,
      tinh_trang: row.querySelector(".it-state").value,
    });
  }

  try {
    await apiFetch(`/teams/${activeTeam.id}/profile`, {
      method: "PUT",
      body: JSON.stringify({
        tong_nhan_luc: staff,
        vi_do: Number(document.getElementById("prof-lat").value),
        kinh_do: Number(document.getElementById("prof-lon").value),
        ky_nang: skills,
        thiet_bi_vat_tu: items,
      }),
    });
    showToast(t("ok_profile_saved"), "success");
    await refreshTeamsDropdown(activeTeam.id);
    await loadProfileTab();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ---------- Đăng ký đội cấp cứu mới ----------

async function openRegisterTeamForm() {
  switchTeamTab("profile");
  document.getElementById("profile-edit-box").classList.add("hidden");
  document.getElementById("register-team-box").classList.remove("hidden");
  updateTeamHeader("team_title_register");

  if (!allSkills.length) allSkills = await apiFetch("/skills");
  document.getElementById("reg-skills-chips").innerHTML = allSkills
    .map(
      (s) => `
      <button type="button" class="chip" data-skill-id="${s.id}" onclick="this.classList.toggle('active')">
        ${ti18n(s.ten_i18n)}
      </button>`
    )
    .join("");

  const rolesBox = document.getElementById("reg-roles-list");
  if (!rolesBox.children.length) {
    appendRoleRow("Doctor / Bác sĩ", 3);
    appendRoleRow("Nurse / Điều dưỡng", 5);
    appendRoleRow("EMT / KTV cứu hộ", 4);
  }
  const itemsBox = document.getElementById("reg-items-list");
  if (!itemsBox.children.length) {
    appendItemRow("reg-items-list", "Ambulance / Xe cứu thương", 2, "tot", "trang_thiet_bi");
    appendItemRow("reg-items-list", "First-aid kit / Bộ sơ cứu", 20, "tot", "vat_tu");
  }

  if (regMap) { regMap.remove(); regMap = null; }
  regMap = makeMap("reg-map", 21.0285, 105.8542, 12);
  regMarker = L.marker([21.0285, 105.8542], { icon: pinIcon(t("pin_team"), "#2570b5") }).addTo(regMap);
  regMap.on("click", (e) => {
    document.getElementById("reg-lat").value = e.latlng.lat.toFixed(5);
    document.getElementById("reg-lon").value = e.latlng.lng.toFixed(5);
    regMarker.setLatLng(e.latlng);
  });
}

function appendRoleRow(role = "", qty = 1) {
  const row = document.createElement("div");
  row.className = "grid-2 mb-12 reg-role-row";
  row.style.gridTemplateColumns = "1fr 90px 34px";
  row.innerHTML = `
    <input class="input rl-name" value="${role}" placeholder="${t("role_ph")}" />
    <input type="number" class="input rl-qty" value="${qty}" min="1" />
    <button type="button" class="btn btn-ghost btn-sm" onclick="this.parentElement.remove()">×</button>
  `;
  document.getElementById("reg-roles-list").appendChild(row);
}

async function submitRegisterTeam() {
  const nameEl = document.getElementById("reg-name");
  const contactEl = document.getElementById("reg-contact");
  const phoneEl = document.getElementById("reg-phone");
  [nameEl, contactEl, phoneEl].forEach((el) => el.classList.remove("error"));

  if (!nameEl.value.trim() || !contactEl.value.trim() || !phoneEl.value.trim()) {
    if (!nameEl.value.trim()) nameEl.classList.add("error");
    if (!contactEl.value.trim()) contactEl.classList.add("error");
    if (!phoneEl.value.trim()) phoneEl.classList.add("error");
    return showToast(t("err_required_fields"), "error");
  }

  const staff = Number(document.getElementById("reg-staff").value);
  if (!staff || staff <= 0) return showToast(t("err_staff_gt_zero"), "error");

  const nhanLuc = [];
  document.querySelectorAll("#reg-roles-list .reg-role-row").forEach((r) => {
    const v = r.querySelector(".rl-name").value.trim();
    const q = Number(r.querySelector(".rl-qty").value || 0);
    if (v && q > 0) nhanLuc.push({ vai_tro_chuyen_mon: v, so_luong_tong: q });
  });

  const kyNang = Array.from(document.querySelectorAll("#reg-skills-chips .chip.active")).map((c) => ({
    ky_nang_id: c.dataset.skillId,
    cap_do: 4,
    so_nhan_su_co_ky_nang: Math.max(1, Math.floor(staff / 2)),
  }));

  const thietBi = [];
  document.querySelectorAll("#reg-items-list .prof-item-row").forEach((r) => {
    const nm = r.querySelector(".it-name").value.trim();
    const q = Number(r.querySelector(".it-qty").value || 0);
    if (nm && q > 0) {
      thietBi.push({
        loai: r.dataset.loai || "trang_thiet_bi",
        ten_i18n: { vi: nm, en: nm },
        so_luong_tong: q,
        tinh_trang: r.querySelector(".it-state").value,
      });
    }
  });

  try {
    const created = await apiFetch("/teams", {
      method: "POST",
      body: JSON.stringify({
        ten_doi: nameEl.value.trim(),
        pham_vi: document.getElementById("reg-scope").value,
        quoc_gia: document.getElementById("reg-country").value.trim() || "Việt Nam",
        to_chuc_chu_quan: document.getElementById("reg-org").value.trim() || null,
        nguoi_lien_he: contactEl.value.trim(),
        so_dien_thoai: phoneEl.value.trim(),
        tong_nhan_luc: staff,
        vi_do: Number(document.getElementById("reg-lat").value),
        kinh_do: Number(document.getElementById("reg-lon").value),
        nhan_luc: nhanLuc,
        ky_nang: kyNang,
        thiet_bi_vat_tu: thietBi,
      }),
    });
    showToast(t("ok_team_registered", { code: created.ma_doi }), "success");
    await refreshTeamsDropdown(created.id);
    await loadProfileTab();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== TAB 3: TÀI NGUYÊN ====================

async function loadTeamDistributionsOnly() {
  if (!activeTeam) return;
  const dists = await apiFetch(`/distributions?doi_nhan_id=${activeTeam.id}`);
  const box = document.getElementById("team-distributions-box");
  box.innerHTML = dists.length
    ? dists
        .map((d) => {
          const itemsTxt = (d.chi_tiet || []).map((c) => `${ti18n(c.ten_i18n)} (${c.so_luong})`).join(", ");
          const canConfirm = d.trang_thai === "dang_chuan_bi" || d.trang_thai === "dang_van_chuyen";
          return `
            <div class="card" style="padding:12px; margin-bottom:10px; background:#f8fbff;">
              <div class="flex-between">
                <strong>${t("order_prefix")} ${d.ma_lenh}</strong>
                ${statusBadge(d.trang_thai)}
              </div>
              <div style="margin:6px 0;"><strong>${t("resource_lbl")}:</strong> ${itemsTxt}</div>
              <div class="text-muted mb-12">${t("source_lbl")}: ${d.ten_kho} · ${d.phuong_tien_van_chuyen || ""}</div>
              ${canConfirm ? `<button class="btn btn-success btn-block" onclick="confirmDistributionReceived('${d.id}')">${t("btn_confirm_received")}</button>` : ""}
            </div>`;
        })
        .join("")
    : `<p class="text-muted">${t("no_incoming_dist")}</p>`;
}

async function loadResourcesTab() {
  if (!activeTeam) return;
  if (!allCatalog.length) allCatalog = await apiFetch("/resource-catalog");
  renderResourceCatalogOptions();

  reqCoords = { lat: activeTeam.vi_do, lon: activeTeam.kinh_do };
  if (reqMap) { reqMap.remove(); reqMap = null; }
  reqMap = makeMap("req-map", reqCoords.lat, reqCoords.lon, 13);
  reqMarker = L.marker([reqCoords.lat, reqCoords.lon], { icon: pinIcon(t("pin_dest"), "#c0392b") }).addTo(reqMap);
  reqMap.on("click", (e) => {
    reqCoords = { lat: e.latlng.lat, lon: e.latlng.lng };
    reqMarker.setLatLng(e.latlng);
  });

  await loadTeamDistributionsOnly();
}

function renderResourceCatalogOptions() {
  const grp = document.getElementById("req-group").value;
  const sel = document.getElementById("req-res-id");
  const prev = sel.value;
  const filtered = grp ? allCatalog.filter((c) => c.nhom_tai_nguyen === grp) : allCatalog;
  sel.innerHTML = filtered
    .map((c) => `<option value="${c.id}">${ti18n(c.ten_i18n)} (${c.don_vi_tinh})</option>`)
    .join("");
  if (prev && filtered.some((c) => c.id === prev)) sel.value = prev;
}

async function submitResourceRequest() {
  if (!activeTeam) return;
  const resId = document.getElementById("req-res-id").value;
  const qty = Number(document.getElementById("req-qty").value);
  const reason = document.getElementById("req-reason").value.trim();

  if (!resId || !qty || qty <= 0 || !reason) {
    return showToast(t("err_req_invalid"), "error");
  }

  try {
    const created = await apiFetch("/resource-requests", {
      method: "POST",
      body: JSON.stringify({
        doi_id: activeTeam.id,
        muc_do_khan: reqUrgency,
        ly_do_nhu_cau: reason,
        dia_diem_nhan: activeTeam.dia_chi_mo_ta || activeTeam.ten_doi,
        kinh_do: reqCoords.lon,
        vi_do: reqCoords.lat,
        chi_tiet: [{ tai_nguyen_id: resId, so_luong_yeu_cau: qty }],
      }),
    });
    showToast(t("ok_req_sent", { code: created.ma_yeu_cau }), "success");
    document.getElementById("req-reason").value = "";
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function confirmDistributionReceived(lenhId) {
  try {
    await apiFetch(`/distributions/${lenhId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai: "da_giao_nhan" }),
    });
    showToast(t("ok_received_stock"), "success");
    await loadTeamDistributionsOnly();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== TAB 4: BÁO CÁO NHANH ====================

function stepInput(id, delta) {
  const el = document.getElementById(id);
  el.value = Math.max(0, Number(el.value || 0) + delta);
}

function getDrafts() {
  try {
    return JSON.parse(localStorage.getItem("ems_report_drafts") || "[]");
  } catch (_) {
    return [];
  }
}

function saveDrafts(list) {
  localStorage.setItem("ems_report_drafts", JSON.stringify(list));
}

async function loadReportsTab() {
  document.getElementById("rep-form-box").classList.add("hidden");
  document.getElementById("rep-select-box").classList.remove("hidden");
  updateTeamHeader("team_title_reports");
  if (!activeTeam) return;

  if (!allTemplates.length) allTemplates = await apiFetch("/report-templates");
  document.getElementById("rep-templates-list").innerHTML = allTemplates
    .map(
      (tpl) => `
      <div class="card" style="padding:12px; margin-bottom:8px; cursor:pointer;" onclick="openReportForm('${tpl.id}')">
        <div class="flex-between">
          <strong>${ti18n(tpl.ten_i18n)}</strong>
          <span style="color:var(--primary); font-weight:700;">›</span>
        </div>
      </div>`
    )
    .join("");

  renderDraftsList();

  const sent = await apiFetch(`/reports?doi_id=${activeTeam.id}`);
  document.getElementById("rep-sent-list").innerHTML = sent.length
    ? sent
        .slice(0, 5)
        .map(
          (r) => `
        <div class="card" style="padding:10px 12px; margin-bottom:8px; background:#f8fbff;">
          <div class="flex-between">
            <strong>${r.ma_bao_cao} · ${ti18n(r.mau_ten_i18n)}</strong>
            ${statusBadge(r.trang_thai_xu_ly)}
          </div>
          <div class="text-muted">${formatDateTime(r.thoi_gian_gui)} · ${t("firstaid_short")}: ${r.so_nguoi_so_cuu}, ${t("transfer_short")}: ${r.so_ca_chuyen_vien}</div>
          ${r.phan_hoi_trung_tam ? `<div style="margin-top:4px; color:var(--warning); font-weight:600;">${t("clarify_from_coord")}: ${r.phan_hoi_trung_tam}</div>` : ""}
        </div>`
        )
        .join("")
    : `<p class="text-muted">${t("no_sent_reports")}</p>`;
}

function renderDraftsList() {
  const drafts = getDrafts();
  const box = document.getElementById("rep-drafts-list");
  box.innerHTML = drafts.length
    ? drafts
        .map((d, idx) => {
          const tpl = allTemplates.find((x) => x.id === d.payload?.mau_bao_cao_id);
          const tplTitle = tpl ? ti18n(tpl.ten_i18n) : d.templateName;
          return `
            <div class="card" style="padding:10px 12px; margin-bottom:8px;">
              <div class="flex-between">
                <div>
                  <strong>${tplTitle}</strong>
                  <div class="text-muted">${d.savedAt}</div>
                </div>
                <div class="flex-gap">
                  <span class="badge badge-amber">${t("badge_draft")}</span>
                  <button class="btn btn-primary btn-sm" onclick="sendDraftAt(${idx})">${t("btn_resend")}</button>
                  <button class="btn btn-ghost btn-sm" onclick="deleteDraftAt(${idx})">×</button>
                </div>
              </div>
            </div>`;
        })
        .join("")
    : `<p class="text-muted">${t("no_drafts")}</p>`;
}

function renderReportMeta() {
  if (!selectedTemplate || !activeTeam) return;
  document.getElementById("rep-form-title").textContent = ti18n(selectedTemplate.ten_i18n);
  document.getElementById("rep-auto-meta").innerHTML = `
    <div><strong>${activeTeam.ten_doi}</strong></div>
    <div class="text-muted">${t("auto_time_lbl", { time: formatTime(new Date().toISOString()) })}</div>
    <div class="text-muted">${t("auto_loc_lbl", { lat: activeTeam.vi_do.toFixed(4), lon: activeTeam.kinh_do.toFixed(4) })}</div>
  `;
}

function openReportForm(tplId) {
  selectedTemplate = allTemplates.find((x) => x.id === tplId);
  if (!selectedTemplate || !activeTeam) return;

  document.getElementById("rep-select-box").classList.add("hidden");
  document.getElementById("rep-form-box").classList.remove("hidden");
  renderReportMeta();

  document.getElementById("rep-firstaid").value = 0;
  document.getElementById("rep-transfer").value = 0;
  document.getElementById("rep-note").value = "";

  const fields = (selectedTemplate.cau_truc_truong && selectedTemplate.cau_truc_truong.fields) || [];
  document.getElementById("rep-dynamic-fields").innerHTML = fields
    .map((f) => {
      if (f.type === "select") {
        return `
          <div class="form-group">
            <label data-dyn-label="${f.key}">${fieldLabel(f.key)}</label>
            <select class="input rep-dyn" data-key="${f.key}">
              ${(f.options || []).map((o) => `<option value="${o}" data-dyn-opt="${o}">${optionLabel(o)}</option>`).join("")}
            </select>
          </div>`;
      }
      if (f.type === "boolean") {
        return `
          <div class="form-group">
            <label><input type="checkbox" class="rep-dyn-chk" data-key="${f.key}" /> <span data-dyn-label="${f.key}">${fieldLabel(f.key)}</span></label>
          </div>`;
      }
      return `
        <div class="form-group">
          <label data-dyn-label="${f.key}">${fieldLabel(f.key)}</label>
          <input type="${f.type === "number" ? "number" : "text"}" class="input rep-dyn" data-key="${f.key}" />
        </div>`;
    })
    .join("");
}

function refreshReportFormLabelsOnly() {
  renderReportMeta();
  document.querySelectorAll("#rep-dynamic-fields [data-dyn-label]").forEach((el) => {
    el.textContent = fieldLabel(el.dataset.dynLabel);
  });
  document.querySelectorAll("#rep-dynamic-fields [data-dyn-opt]").forEach((el) => {
    el.textContent = optionLabel(el.dataset.dynOpt);
  });
}

function collectReportPayload() {
  const details = { muc_do_tinh_hinh: repSituationLevel };
  document.querySelectorAll(".rep-dyn").forEach((el) => {
    if (el.value !== "") details[el.dataset.key] = el.type === "number" ? Number(el.value) : el.value;
  });
  document.querySelectorAll(".rep-dyn-chk").forEach((el) => {
    details[el.dataset.key] = el.checked;
  });

  return {
    mau_bao_cao_id: selectedTemplate.id,
    doi_id: activeTeam.id,
    so_nguoi_so_cuu: Number(document.getElementById("rep-firstaid").value || 0),
    so_ca_chuyen_vien: Number(document.getElementById("rep-transfer").value || 0),
    noi_dung_chi_tiet: details,
    ghi_chu: document.getElementById("rep-note").value.trim() || null,
    kinh_do: activeTeam.kinh_do,
    vi_do: activeTeam.vi_do,
  };
}

function saveReportDraft() {
  if (!selectedTemplate || !activeTeam) return;
  const drafts = getDrafts();
  drafts.unshift({
    templateName: ti18n(selectedTemplate.ten_i18n),
    savedAt: formatTime(new Date().toISOString()),
    payload: collectReportPayload(),
  });
  saveDrafts(drafts);
  showToast(t("ok_draft_saved"), "info");
  loadReportsTab();
}

async function sendReportNow() {
  const payload = collectReportPayload();
  try {
    const res = await apiFetch("/reports", { method: "POST", body: JSON.stringify(payload) });
    showToast(t("ok_report_sent", { code: res.ma_bao_cao }), "success");
    await loadReportsTab();
  } catch (e) {
    showToast(t("err_send_report", { err: e.message }), "error");
  }
}

async function sendDraftAt(idx) {
  const drafts = getDrafts();
  const item = drafts[idx];
  if (!item) return;
  try {
    const res = await apiFetch("/reports", { method: "POST", body: JSON.stringify(item.payload) });
    drafts.splice(idx, 1);
    saveDrafts(drafts);
    showToast(t("ok_draft_sent", { code: res.ma_bao_cao }), "success");
    await loadReportsTab();
  } catch (e) {
    showToast(e.message, "error");
  }
}

function deleteDraftAt(idx) {
  const drafts = getDrafts();
  drafts.splice(idx, 1);
  saveDrafts(drafts);
  renderDraftsList();
}

// ==================== INIT ====================

document.addEventListener("DOMContentLoaded", async () => {
  await refreshTeamsDropdown();

  document.getElementById("active-team-select").addEventListener("change", async (e) => {
    localStorage.setItem("ems_active_team_id", e.target.value);
    activeTeam = await apiFetch(`/teams/${e.target.value}`);
    switchTeamTab(activeTab);
  });

  document.querySelectorAll(".bottom-nav button").forEach((btn) => {
    btn.addEventListener("click", () => switchTeamTab(btn.dataset.tab));
  });

  // Kết nối cơ sở y tế / hỗ trợ
  document.getElementById("btn-back-missions").addEventListener("click", loadMissionsTab);
  document.getElementById("conn-mode-hosp").addEventListener("click", () => {
    document.getElementById("conn-mode-hosp").className = "btn btn-primary";
    document.getElementById("conn-mode-supp").className = "btn btn-outline";
    document.getElementById("conn-hosp-panel").classList.remove("hidden");
    document.getElementById("conn-supp-panel").classList.add("hidden");
  });
  document.getElementById("conn-mode-supp").addEventListener("click", () => {
    document.getElementById("conn-mode-supp").className = "btn btn-primary";
    document.getElementById("conn-mode-hosp").className = "btn btn-outline";
    document.getElementById("conn-supp-panel").classList.remove("hidden");
    document.getElementById("conn-hosp-panel").classList.add("hidden");
  });
  document.getElementById("conn-victims").addEventListener("input", loadNearbyHospitals);
  document.getElementById("conn-only-avail").addEventListener("change", loadNearbyHospitals);
  document.getElementById("btn-send-hosp-conn").addEventListener("click", sendHospitalConnection);
  document.getElementById("btn-send-supp-conn").addEventListener("click", sendSupportCoordination);

  // Hồ sơ & Đăng ký
  document.getElementById("btn-prof-add-item").addEventListener("click", () => appendItemRow("prof-items-list"));
  document.getElementById("btn-save-profile").addEventListener("click", saveTeamProfile);
  document.getElementById("btn-open-register").addEventListener("click", openRegisterTeamForm);
  document.getElementById("btn-cancel-register").addEventListener("click", loadProfileTab);
  document.getElementById("btn-reg-add-role").addEventListener("click", () => appendRoleRow());
  document.getElementById("btn-reg-add-item").addEventListener("click", () => appendItemRow("reg-items-list"));
  document.getElementById("btn-submit-register").addEventListener("click", submitRegisterTeam);

  // Tài nguyên
  document.getElementById("req-group").addEventListener("change", renderResourceCatalogOptions);
  document.querySelectorAll("#req-urgency-btns button").forEach((btn) => {
    btn.addEventListener("click", () => {
      reqUrgency = btn.dataset.val;
      document.querySelectorAll("#req-urgency-btns button").forEach((b) => {
        b.className = b === btn ? (reqUrgency === "khan_cap" ? "btn btn-danger" : "btn btn-primary") : "btn btn-outline";
      });
    });
  });
  document.getElementById("btn-submit-req").addEventListener("click", submitResourceRequest);

  // Báo cáo nhanh
  document.getElementById("btn-rep-back").addEventListener("click", loadReportsTab);
  document.querySelectorAll("#rep-level-btns button").forEach((btn) => {
    btn.addEventListener("click", () => {
      repSituationLevel = btn.dataset.val;
      document.querySelectorAll("#rep-level-btns button").forEach((b) => {
        b.className = b === btn ? "btn btn-primary" : "btn btn-outline";
      });
    });
  });
  document.getElementById("btn-save-draft").addEventListener("click", saveReportDraft);
  document.getElementById("btn-send-report").addEventListener("click", sendReportNow);

  // Đổi ngôn ngữ trực tiếp không làm mất dữ liệu đang nhập
  window.addEventListener("langchange", () => {
    updateTeamHeader();
    renderTeamsSelectOptions();

    if (activeTab === "missions") {
      if (document.getElementById("connect-subview").classList.contains("hidden")) {
        loadMissionsTab();
      } else {
        loadNearbyHospitals();
        loadTeamConnections();
      }
    } else if (activeTab === "profile") {
      if (!document.getElementById("register-team-box").classList.contains("hidden")) {
        refreshSkillChipsLabels("reg-skills-chips");
        refreshDynamicItemRowsLabels("reg-items-list");
        document.querySelectorAll("#reg-roles-list .rl-name").forEach((el) => { el.placeholder = t("role_ph"); });
      } else if (activeTeam) {
        document.getElementById("prof-updated").textContent = `${t("updated_at")} ${formatDateTime(activeTeam.cap_nhat_luc)}`;
        document.getElementById("prof-status-badge").innerHTML = statusBadge(activeTeam.trang_thai);
        if (activeTeam.ghi_chu_trang_thai) {
          document.getElementById("prof-coordinator-note").textContent = t("coord_note_prefix", { note: activeTeam.ghi_chu_trang_thai });
        }
        refreshSkillChipsLabels("prof-skills-chips");
        refreshDynamicItemRowsLabels("prof-items-list");
      }
    } else if (activeTab === "resources") {
      renderResourceCatalogOptions();
      loadTeamDistributionsOnly();
    } else if (activeTab === "reports") {
      if (!document.getElementById("rep-form-box").classList.contains("hidden")) {
        refreshReportFormLabelsOnly();
      } else {
        loadReportsTab();
      }
    }
  });

  // WebSocket thời gian thực
  connectWS((msg) => {
    showToast(wsLabel(msg.event), "info");
    if (activeTab === "missions" && document.getElementById("connect-subview").classList.contains("hidden")) {
      loadMissionsTab();
    } else if (activeTab === "missions") {
      loadTeamConnections();
    }
    if (activeTab === "resources") loadTeamDistributionsOnly();
    if (activeTab === "reports" && !document.getElementById("rep-select-box").classList.contains("hidden")) {
      loadReportsTab();
    }
  });

  switchTeamTab("missions");
});