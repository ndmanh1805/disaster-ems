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
  const st = m.trang_thai;
  const isEn = typeof getLang === "function" && getLang() === "en";
  const directiveLbl = t("mission_instruction_lbl").replace(" *", "");

  // Xây dựng khu vực nút thao tác theo đúng trình tự trạng thái
  let actionHtml = "";

  if (st === "da_giao") {
    // Bước 1: Chưa tiếp nhận -> chỉ hiện nút Tiếp nhận, ẩn toàn bộ nút phía sau
    actionHtml = `
      <div class="mb-12" style="padding:10px 12px; border-radius:10px; background:#eff6ff; border:1px solid #bfdbfe; color:#1e40af; font-size:13px;">
        ${isEn
          ? "Please accept the mission first to unlock deployment progress actions."
          : "Vui lòng bấm <strong>Tiếp nhận nhiệm vụ</strong> trước khi cập nhật các bước triển khai tiếp theo."}
      </div>
      <button class="btn btn-success btn-block" onclick="updateMissionStep('${m.id}', 'da_tiep_nhan')">${t("btn_accept_mission")}</button>
    `;
  } else if (st === "hoan_thanh") {
    // Bước cuối: Đã hoàn thành -> ẩn hoàn toàn 3 nút tiến trình, hiện thông báo hoàn thành rõ ràng
    const doneTime = m.hoan_thanh_luc ? formatDateTime(m.hoan_thanh_luc) : formatDateTime(m.cap_nhat_luc);
    actionHtml = `
      <div class="mb-12" style="padding:14px 16px; border-radius:12px; background:#ecfdf5; border:1.5px solid #86efac; color:#166534;">
        <div style="font-weight:700; font-size:15px; margin-bottom:4px;">
          ✓ ${isEn ? "Mission Completed" : "Nhiệm vụ đã hoàn thành"}
        </div>
        <div style="font-size:13px;">
          ${isEn
            ? `Completed at ${doneTime}. This team is now ready for new assignments.`
            : `Hoàn tất lúc ${doneTime}. Đội đã chuyển về trạng thái sẵn sàng nhận nhiệm vụ mới.`}
        </div>
      </div>
      <button class="btn btn-outline btn-block" onclick="openConnectSubview('${m.id}')">${t("btn_connect_hosp_supp")}</button>
    `;
  } else if (st === "khong_the_tiep_can") {
    actionHtml = `
      <div class="mb-12" style="padding:14px 16px; border-radius:12px; background:#fef2f2; border:1.5px solid #fca5a5; color:#991b1b;">
        <div style="font-weight:700; font-size:15px; margin-bottom:4px;">
          ${isEn ? "Mission closed: Area inaccessible" : "Nhiệm vụ đã đóng: Không thể tiếp cận hiện trường"}
        </div>
        ${m.ly_do_tro_ngai ? `<div style="font-size:13px;">${m.ly_do_tro_ngai}</div>` : ""}
      </div>
    `;
  } else {
    // Đang triển khai (da_tiep_nhan -> dang_di_chuyen -> dang_tac_nghiep)
    // Chỉ bật đúng 1 nút của bước kế tiếp; bước đã xong có dấu ✓ và bị khóa; bước chưa tới bị làm mờ & khóa
    const stepOrder = { da_tiep_nhan: 1, dang_di_chuyen: 2, dang_tac_nghiep: 3 };
    const curRank = stepOrder[st] || 1;

    const renderStepBtn = (stepNum, targetStatus, label, activeClass) => {
      const isDone = curRank >= stepNum;
      const isNext = curRank + 1 === stepNum;

      if (isDone) {
        return `<button type="button" class="btn btn-outline" disabled style="background:#e8f5ee; color:#1e7244; border-color:#93d9b5; opacity:0.95; cursor:default; font-weight:600;">✓ ${label}</button>`;
      }
      if (isNext) {
        return `<button type="button" class="btn ${activeClass}" onclick="updateMissionStep('${m.id}', '${targetStatus}')">${label}</button>`;
      }
      return `<button type="button" class="btn btn-outline" disabled style="opacity:0.42; cursor:not-allowed;">${label}</button>`;
    };

    actionHtml = `
      <label style="font-size:13px; font-weight:600; color:var(--muted);">${t("mission_progress_lbl")}</label>
      <div class="grid-3 mt-12 mb-12">
        ${renderStepBtn(2, "dang_di_chuyen", t("btn_en_route"), "btn-primary")}
        ${renderStepBtn(3, "dang_tac_nghiep", t("btn_on_site"), "btn-primary")}
        ${renderStepBtn(4, "hoan_thanh", t("btn_complete"), "btn-success")}
      </div>
      <button class="btn btn-primary btn-block" onclick="openConnectSubview('${m.id}')">${t("btn_connect_hosp_supp")}</button>
    `;
  }

  box.innerHTML = `
    <div class="card">
      <div class="flex-between mb-12">
        <h3 class="card-title" style="margin:0;">${m.ma_nhiem_vu} · ${m.ten_khu_vuc}</h3>
        ${statusBadge(m.trang_thai)}
      </div>
      <p style="margin:4px 0;"><strong>${directiveLbl}:</strong> ${m.chi_thi_nhiem_vu}</p>
      <p class="text-muted" style="margin:4px 0 12px;">${t("est_distance")}: ${formatMeters(m.khoang_cach_uoc_tinh_met)}</p>

      <div id="mission-map" class="map-box sm mb-12"></div>

      ${actionHtml}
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
  const isEn = typeof getLang === "function" && getLang() === "en";
  const rows = await apiFetch(`/connections?doi_id=${activeTeam.id}`);
  const box = document.getElementById("team-connections-history");
  box.innerHTML = rows.length
    ? rows
        .map((c) => {
          const isRejected = c.trang_thai_tiep_nhan === "chuyen_huong";
          const cardStyle = isRejected
            ? "padding:12px; margin-bottom:10px; border:1.5px solid #fca5a5; background:#fef2f2;"
            : "padding:10px 12px; margin-bottom:8px; background:#f8fbff;";

          let noteHtml = "";
          if (isRejected) {
            noteHtml = `
              <div style="margin-top:6px; color:#b91c1c; font-weight:600; font-size:13px;">
                ⚠ ${isEn
                  ? "Hospital cannot receive this case — Please choose another facility!"
                  : "Bệnh viện không thể tiếp nhận — Vui lòng chọn cơ sở y tế khác để chuyển nạn nhân!"}
              </div>
              ${c.ghi_chu_benh_vien ? `<div style="margin-top:3px; color:#991b1b; font-size:13px;"><strong>${isEn ? "Reason" : "Lý do"}:</strong> ${c.ghi_chu_benh_vien}</div>` : ""}
              <button type="button" class="btn btn-danger btn-sm mt-12" onclick="retryOtherHospital('${c.co_so_y_te_id}', ${c.so_nan_nhan})">
                ${isEn ? "Choose another hospital" : "Chọn bệnh viện khác ngay"}
              </button>
            `;
          } else if (c.ghi_chu_benh_vien) {
            noteHtml = `<div style="margin-top:4px; color:var(--success); font-weight:600;">${t("guide_lbl")}: ${c.ghi_chu_benh_vien}</div>`;
          }

          return `
            <div class="card" style="${cardStyle}">
              <div class="flex-between">
                <strong>${c.ma_ket_noi} · ${c.ten_co_so}</strong>
                ${statusBadge(c.trang_thai_tiep_nhan)}
              </div>
              <div class="text-muted">${t("col_victims")}: ${c.so_nan_nhan} · ${t("sent_at_lbl")} ${formatTime(c.tao_luc)}</div>
              ${noteHtml}
            </div>`;
        })
        .join("")
    : `<p class="text-muted">${t("no_connections_yet")}</p>`;
}

async function retryOtherHospital(rejectedHospId, victims) {
  if (!activeTeam) return;
  const isEn = typeof getLang === "function" && getLang() === "en";
  document.getElementById("conn-victims").value = victims || 1;
  document.getElementById("conn-only-avail").checked = true;

  const list = await apiFetch(
    `/hospitals/nearby?kinh_do=${activeTeam.kinh_do}&vi_do=${activeTeam.vi_do}&so_nan_nhan=${victims || 1}&only_available=true`
  );
  const alt = list.find((h) => h.co_so_id !== rejectedHospId);
  selectedHospitalId = alt ? alt.co_so_id : null;

  await loadNearbyHospitals();
  document.getElementById("nearby-hospitals-list")?.scrollIntoView({ behavior: "smooth", block: "center" });
  showToast(
    isEn
      ? "Switched to another available hospital. Review and click Send Connection."
      : "Đã chọn gợi ý bệnh viện khả dụng khác. Kiểm tra lại và bấm Gửi kết nối.",
    "info"
  );
}

function showTeamConnectionAlert(d) {
  const isEn = typeof getLang === "function" && getLang() === "en";
  let banner = document.getElementById("team-ws-reject-banner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "team-ws-reject-banner";
    banner.style.cssText =
      "position:fixed; top:64px; left:50%; transform:translateX(-50%); z-index:2000; width:min(560px, 94vw); " +
      "background:#fef2f2; border:2px solid #dc2626; color:#991b1b; border-radius:12px; padding:14px 16px; " +
      "box-shadow:0 12px 28px rgba(185,28,28,0.22);";
    document.body.appendChild(banner);
  }
  const hospName = d.ten_co_so || (isEn ? "Medical facility" : "Cơ sở y tế");
  const code = d.ma_ket_noi ? ` (${d.ma_ket_noi})` : "";
  const reason = d.ghi_chu_benh_vien
    ? `<div style="font-size:13px; margin-top:4px;"><strong>${isEn ? "Reason" : "Lý do"}:</strong> ${d.ghi_chu_benh_vien}</div>`
    : "";

  banner.innerHTML = `
    <div class="flex-between" style="align-items:flex-start; gap:10px;">
      <div>
        <div style="font-weight:700; font-size:14px;">
          ⚠ ${isEn
            ? `${hospName} REJECTED transfer${code}`
            : `${hospName} KHÔNG THỂ TIẾP NHẬN ca chuyển viện${code}`}
        </div>
        ${reason}
        <div style="margin-top:8px; display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-danger btn-sm" id="btn-ws-banner-choose">
            ${isEn ? "Choose another hospital now" : "Chọn bệnh viện khác ngay"}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-ws-banner-close">
            ${isEn ? "Dismiss" : "Đóng"}
          </button>
        </div>
      </div>
    </div>
  `;

  document.getElementById("btn-ws-banner-close").onclick = () => banner.remove();
  document.getElementById("btn-ws-banner-choose").onclick = async () => {
    banner.remove();
    switchTeamTab("missions");
    await openConnectSubview(activeMissionForConn);
    await retryOtherHospital(d.co_so_y_te_id, d.so_nan_nhan || 1);
  };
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

let teamRequestsCache = [];
let editingTeamReqId = null;

function escAttr(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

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

async function loadTeamRequestsOnly() {
  if (!activeTeam) return;
  const isEn = typeof getLang === "function" && getLang() === "en";
  const titleEl = document.getElementById("team-sent-req-title");
  if (titleEl) titleEl.textContent = isEn ? "Submitted Resource Requests" : "Phiếu yêu cầu đã gửi";

  teamRequestsCache = await apiFetch(`/resource-requests?doi_id=${activeTeam.id}`);
  renderTeamRequestsList();
}

function renderTeamRequestsList() {
  const box = document.getElementById("team-requests-box");
  if (!box) return;
  const isEn = typeof getLang === "function" && getLang() === "en";

  if (!teamRequestsCache.length) {
    box.innerHTML = `<p class="text-muted">${t("no_requests")}</p>`;
    return;
  }

  box.innerHTML = teamRequestsCache
    .map((r) => {
      const itemsTxt = (r.chi_tiet || [])
        .map((c) => `${ti18n(c.ten_i18n)} × ${c.so_luong_yeu_cau}${c.so_luong_da_cap > 0 ? ` (${isEn ? "allocated" : "đã cấp"}: ${c.so_luong_da_cap})` : ""}`)
        .join(", ");
      const canEdit = r.trang_thai === "cho_xu_ly";
      const isEditing = canEdit && editingTeamReqId === r.id;

      if (isEditing) {
        const firstItem = (r.chi_tiet && r.chi_tiet[0]) || {};
        const catOptions = allCatalog
          .map(
            (c) =>
              `<option value="${c.id}" ${c.id === firstItem.tai_nguyen_id ? "selected" : ""}>${ti18n(c.ten_i18n)} (${c.don_vi_tinh})</option>`
          )
          .join("");

        return `
          <div class="card" style="padding:12px; margin-bottom:10px; border:1.5px solid var(--primary); background:#f8fbff;">
            <div class="flex-between mb-12">
              <strong>${isEn ? "Edit request" : "Chỉnh sửa phiếu"} ${r.ma_yeu_cau}</strong>
              ${statusBadge(r.trang_thai)}
            </div>
            <div class="form-group">
              <label>${t("res_name_req")}</label>
              <select id="edit-treq-res-${r.id}" class="input">${catOptions}</select>
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label>${t("qty_req")}</label>
                <input id="edit-treq-qty-${r.id}" type="number" class="input" min="1" value="${firstItem.so_luong_yeu_cau || 1}" />
              </div>
              <div class="form-group">
                <label>${t("urgency_level_req")}</label>
                <select id="edit-treq-urg-${r.id}" class="input">
                  <option value="khan_cap" ${r.muc_do_khan === "khan_cap" ? "selected" : ""}>${t("st_khan_cap")}</option>
                  <option value="cao" ${r.muc_do_khan === "cao" ? "selected" : ""}>${t("st_cao")}</option>
                  <option value="binh_thuong" ${r.muc_do_khan === "binh_thuong" ? "selected" : ""}>${t("st_binh_thuong")}</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label>${t("need_desc_req")}</label>
              <input id="edit-treq-reason-${r.id}" class="input" value="${escAttr(r.ly_do_nhu_cau)}" />
            </div>
            <div class="flex-gap">
              <button type="button" class="btn btn-primary btn-sm" onclick="saveTeamReqEdit('${r.id}')">${isEn ? "Save changes" : "Lưu thay đổi"}</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick="cancelTeamReqEdit()">${t("cancel")}</button>
            </div>
          </div>`;
      }

      const footerHtml = canEdit
        ? `<div class="mt-12"><button type="button" class="btn btn-outline btn-sm" onclick="openTeamReqEdit('${r.id}')">${isEn ? "Edit request" : "Sửa yêu cầu"}</button></div>`
        : `<div class="mt-12" style="padding:8px 10px; border-radius:8px; background:#ecfdf5; border:1px solid #86efac; color:#166534; font-size:12.5px;">
             ✓ ${isEn
               ? "Request has been approved and locked. If additional items are needed, please submit a new request."
               : "Yêu cầu tài nguyên đã được phê duyệt (không thể chỉnh sửa). Nếu phát sinh thêm, vui lòng tạo yêu cầu mới."}
           </div>`;

      return `
        <div class="card" style="padding:12px; margin-bottom:10px;">
          <div class="flex-between">
            <strong>${r.ma_yeu_cau}</strong>
            <div class="flex-gap">
              ${statusBadge(r.muc_do_khan)}
              ${statusBadge(r.trang_thai)}
            </div>
          </div>
          <div style="margin:6px 0;"><strong>${itemsTxt}</strong></div>
          <div class="text-muted">${escAttr(r.ly_do_nhu_cau)} · ${formatTime(r.tao_luc)}</div>
          ${footerHtml}
        </div>`;
    })
    .join("");
}

async function openTeamReqEdit(reqId) {
  if (!allCatalog.length) allCatalog = await apiFetch("/resource-catalog");
  editingTeamReqId = reqId;
  renderTeamRequestsList();
}

function cancelTeamReqEdit() {
  editingTeamReqId = null;
  renderTeamRequestsList();
}

async function saveTeamReqEdit(reqId) {
  const isEn = typeof getLang === "function" && getLang() === "en";
  const resId = document.getElementById(`edit-treq-res-${reqId}`)?.value;
  const qty = Number(document.getElementById(`edit-treq-qty-${reqId}`)?.value);
  const urg = document.getElementById(`edit-treq-urg-${reqId}`)?.value;
  const reason = document.getElementById(`edit-treq-reason-${reqId}`)?.value.trim();

  if (!resId || !qty || qty <= 0 || !reason) {
    return showToast(t("err_req_invalid"), "error");
  }

  try {
    await apiFetch(`/resource-requests/${reqId}`, {
      method: "PUT",
      body: JSON.stringify({
        muc_do_khan: urg,
        ly_do_nhu_cau: reason,
        chi_tiet: [{ tai_nguyen_id: resId, so_luong_yeu_cau: qty }],
      }),
    });
    editingTeamReqId = null;
    showToast(isEn ? "Resource request updated." : "Đã cập nhật phiếu yêu cầu tài nguyên.", "success");
    await loadTeamRequestsOnly();
  } catch (e) {
    showToast(e.message, "error");
    editingTeamReqId = null;
    await loadTeamRequestsOnly();
  }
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

  await Promise.all([loadTeamDistributionsOnly(), loadTeamRequestsOnly()]);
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
    await loadTeamRequestsOnly();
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
  const isEn = typeof getLang === "function" && getLang() === "en";
  const escHtml = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  document.getElementById("rep-sent-list").innerHTML = sent.length
    ? sent
        .slice(0, 8)
        .map((r) => {
          const st = r.trang_thai_xu_ly;
          const needClarify = st === "can_lam_ro";
          const teamReply = r.noi_dung_chi_tiet && r.noi_dung_chi_tiet.phan_hoi_doi;
          const cardStyle = needClarify
            ? "padding:12px; margin-bottom:10px; border:1.5px solid #f59e0b; background:#fffbeb;"
            : "padding:10px 12px; margin-bottom:8px; background:#f8fbff;";

          return `
            <div class="card" style="${cardStyle}">
              <div class="flex-between">
                <strong>${r.ma_bao_cao} · ${ti18n(r.mau_ten_i18n)}</strong>
                ${statusBadge(st)}
              </div>
              <div class="text-muted">${formatDateTime(r.thoi_gian_gui)} · ${t("firstaid_short")}: ${r.so_nguoi_so_cuu}, ${t("transfer_short")}: ${r.so_ca_chuyen_vien}</div>
              ${r.phan_hoi_trung_tam ? `<div style="margin-top:6px; color:#b45309; font-weight:600; font-size:13px;">${t("clarify_from_coord")}: ${escHtml(r.phan_hoi_trung_tam)}</div>` : ""}
              ${teamReply ? `<div style="margin-top:4px; color:#1d4ed8; font-size:13px;"><strong>${isEn ? "Your reply" : "Phản hồi của đội"}:</strong> ${escHtml(teamReply)}</div>` : ""}
              ${st === "da_xem" ? `<div style="margin-top:4px; color:#15803d; font-size:13px; font-weight:600;">✓ ${isEn ? "Reviewed and confirmed by Coordination Center" : "Trung tâm điều phối đã xem và xác nhận"}</div>` : ""}
              ${needClarify ? `<button type="button" class="btn btn-primary btn-sm mt-12" onclick="replyReportClarification('${r.id}', '${r.ma_bao_cao}')">${isEn ? "Reply to clarification" : "Phản hồi làm rõ"}</button>` : ""}
            </div>`;
        })
        .join("")
    : `<p class="text-muted">${t("no_sent_reports")}</p>`;
}

async function replyReportClarification(reportId, reportCode) {
  const isEn = typeof getLang === "function" && getLang() === "en";
  const reply = prompt(
    isEn
      ? `Enter clarification reply for ${reportCode}:`
      : `Nhập nội dung phản hồi làm rõ cho báo cáo ${reportCode}:`
  );
  if (!reply || !reply.trim()) return;

  try {
    await apiFetch(`/reports/${reportId}/reply`, {
      method: "PATCH",
      body: JSON.stringify({ noi_dung_phan_hoi: reply.trim() }),
    });
    showToast(
      isEn
        ? `Clarification reply sent for ${reportCode}.`
        : `Đã gửi phản hồi làm rõ cho báo cáo ${reportCode}.`,
      "success"
    );
    await loadReportsTab();
  } catch (e) {
    showToast(e.message, "error");
  }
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
      loadTeamRequestsOnly();
    } else if (activeTab === "reports") {
      if (!document.getElementById("rep-form-box").classList.contains("hidden")) {
        refreshReportFormLabelsOnly();
      } else {
        loadReportsTab();
      }
    }
  });

  // WebSocket thời gian thực
  // WebSocket thời gian thực
  connectWS((msg) => {
    const isEn = typeof getLang === "function" && getLang() === "en";
    const d = msg.data || msg.payload || msg;

    if (msg.event === "connection_updated") {
      const isForThisTeam = !d.doi_id || (activeTeam && d.doi_id === activeTeam.id);
      if (isForThisTeam) {
        const hospName = d.ten_co_so || (isEn ? "Hospital" : "Bệnh viện");
        const code = d.ma_ket_noi || "";
        if (d.trang_thai === "chuyen_huong") {
          showToast(
            isEn
              ? `⚠ ${hospName} CANNOT receive ${code}! Please select another hospital.`
              : `⚠ ${hospName} KHÔNG THỂ TIẾP NHẬN ca ${code}! Vui lòng chọn bệnh viện khác.`,
            "error"
          );
          showTeamConnectionAlert(d);
        } else if (d.trang_thai === "san_sang_tiep_nhan") {
          showToast(
            isEn
              ? `✓ ${hospName} is READY to receive ${code}.`
              : `✓ ${hospName} đã SẴN SÀNG tiếp nhận ca ${code}.`,
            "success"
          );
        } else if (d.trang_thai === "da_tiep_nhan") {
          showToast(
            isEn
              ? `✓ ${hospName} confirmed admission for ${code}.`
              : `✓ ${hospName} đã xác nhận tiếp nhận nạn nhân (${code}).`,
            "success"
          );
        } else {
          showToast(wsLabel(msg.event), "info");
        }
      }
      if (activeTab === "missions" && !document.getElementById("connect-subview").classList.contains("hidden")) {
        loadTeamConnections();
        loadNearbyHospitals();
      }
      return;
    }
    if (msg.event === "report_updated") {
      const isForThisTeam = !d.doi_id || (activeTeam && d.doi_id === activeTeam.id);
      if (isForThisTeam && d.action === "clarify_requested") {
        showToast(
          isEn
            ? `⚠ Coordination Center requested clarification on ${d.ma_bao_cao || "your report"}`
            : `⚠ Trung tâm yêu cầu làm rõ báo cáo ${d.ma_bao_cao || ""}: ${d.phan_hoi_trung_tam || ""}`,
          "error"
        );
      } else if (isForThisTeam && d.action === "marked_reviewed") {
        showToast(
          isEn
            ? `✓ Report ${d.ma_bao_cao || ""} has been reviewed.`
            : `✓ Trung tâm đã xem và xác nhận báo cáo ${d.ma_bao_cao || ""}.`,
          "success"
        );
      } else {
        showToast(wsLabel(msg.event), "info");
      }
      if (activeTab === "reports" && !document.getElementById("rep-select-box").classList.contains("hidden")) {
        loadReportsTab();
      }
      return;
    }
    if (msg.event === "distribution_created") {
      const isForThisTeam = !d.doi_nhan_id || (activeTeam && d.doi_nhan_id === activeTeam.id);
      if (isForThisTeam) {
        if (editingTeamReqId && d.yeu_cau_id === editingTeamReqId) editingTeamReqId = null;
        const codeTxt = d.ma_yeu_cau ? ` ${d.ma_yeu_cau}` : "";
        showToast(
          isEn
            ? `✓ Resource request${codeTxt} has been approved & dispatched (locked from editing).`
            : `✓ Yêu cầu tài nguyên${codeTxt} đã được phê duyệt (không thể chỉnh sửa). Nếu cần thêm, hãy tạo yêu cầu mới.`,
          "success"
        );
      }
      if (activeTab === "resources") {
        loadTeamDistributionsOnly();
        loadTeamRequestsOnly();
      }
      return;
    }

    if (msg.event === "resource_request_updated" || msg.event === "distribution_updated") {
      if (activeTab === "resources") {
        loadTeamDistributionsOnly();
        loadTeamRequestsOnly();
      }
      return;
    }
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