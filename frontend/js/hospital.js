let hospitalsList = [];
let activeHospital = null;
let isCreatingHospital = false;
let hospStatusChoice = "san_sang";
let currentHospView = "info";
let selectedConnId = null;
let allCatalog = [];
let hreqUrgency = "khan_cap";

// Maps
let hospEditMap, hospEditMarker;
let incomingMap, incomingLayer;

function createMap(elId, lat = 21.0023, lon = 105.8408, zoom = 14) {
  const m = L.map(elId).setView([lat, lon], zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap",
    maxZoom: 19,
  }).addTo(m);
  return m;
}

function makePin(label, bg = "#2a7b4c") {
  return L.divIcon({
    className: "",
    html: `<div style="width:28px;height:28px;border-radius:50%;background:${bg};color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.3);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

// ==================== NAVIGATION ====================

function updateHospSubtitle() {
  document.getElementById("hosp-page-subtitle").textContent = t(`hosp_title_${currentHospView}`);
}

function switchHospView(view) {
  currentHospView = view;
  document.querySelectorAll(".hosp-view").forEach((s) => s.classList.add("hidden"));
  document.getElementById(`view-${view}`).classList.remove("hidden");
  document.querySelectorAll(".sidebar .nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
  });
  updateHospSubtitle();

  if (view === "info") { renderHospitalInfoView(); setTimeout(() => hospEditMap?.invalidateSize(), 120); }
  if (view === "incoming") { loadIncomingView(); setTimeout(() => incomingMap?.invalidateSize(), 120); }
  if (view === "resources") { loadHospitalResourcesView(); }
}

// ==================== LOAD ACTIVE HOSPITAL ====================

function renderHospitalsSelectOptions(selectId = null) {
  const sel = document.getElementById("active-hospital-select");
  const curVal = selectId || sel.value || localStorage.getItem("ems_active_hospital_id");
  sel.innerHTML = hospitalsList
    .map((h) => `<option value="${h.id}">${h.ma_co_so} · ${h.ten_co_so} (${h.giuong_trong} ${t("beds_available")})</option>`)
    .join("");
  if (curVal && hospitalsList.some((x) => x.id === curVal)) {
    sel.value = curVal;
  }
}

async function refreshHospitalsDropdown(selectId = null) {
  hospitalsList = await apiFetch("/hospitals");
  renderHospitalsSelectOptions(selectId);
  const sel = document.getElementById("active-hospital-select");
  activeHospital = hospitalsList.find((x) => x.id === sel.value) || hospitalsList[0] || null;
  if (activeHospital) {
    localStorage.setItem("ems_active_hospital_id", activeHospital.id);
  }
}

// ==================== THÔNG TIN TIẾP NHẬN CƠ SỞ Y TẾ ====================

function setHospStatusButton(val) {
  hospStatusChoice = val;
  document.querySelectorAll("#hosp-status-btns button").forEach((b) => {
    const isAct = b.dataset.val === val;
    if (!isAct) {
      b.className = "btn btn-outline";
    } else if (val === "san_sang") {
      b.className = "btn btn-success";
    } else if (val === "qua_tai") {
      b.className = "btn btn-danger";
    } else {
      b.className = "btn btn-primary";
    }
  });
}

function updateHospitalInfoHeaderOnly() {
  if (isCreatingHospital || !activeHospital) {
    document.getElementById("hosp-form-title").textContent = t("new_hosp_title");
    document.getElementById("hosp-updated-at").textContent = "";
    document.getElementById("btn-save-hospital").textContent = t("btn_save_new_hosp");
  } else {
    document.getElementById("hosp-form-title").textContent = `${activeHospital.ma_co_so} · ${activeHospital.ten_co_so}`;
    document.getElementById("hosp-updated-at").textContent = `${t("updated_at")} ${formatDateTime(activeHospital.cap_nhat_luc)}`;
    document.getElementById("btn-save-hospital").textContent = t("update");
  }
}

function renderHospitalInfoView() {
  if (!hospEditMap) {
    hospEditMap = createMap("hosp-edit-map", 21.0023, 105.8408, 14);
    hospEditMarker = L.marker([21.0023, 105.8408], {
      icon: makePin(t("pin_hosp"), "#2a7b4c"),
      draggable: true,
    }).addTo(hospEditMap);

    hospEditMarker.on("dragend", () => {
      const pos = hospEditMarker.getLatLng();
      document.getElementById("hosp-lat").value = pos.lat.toFixed(5);
      document.getElementById("hosp-lon").value = pos.lng.toFixed(5);
    });

    hospEditMap.on("click", (e) => {
      document.getElementById("hosp-lat").value = e.latlng.lat.toFixed(5);
      document.getElementById("hosp-lon").value = e.latlng.lng.toFixed(5);
      hospEditMarker.setLatLng(e.latlng);
    });
  }

  updateHospitalInfoHeaderOnly();

  if (isCreatingHospital || !activeHospital) {
    document.getElementById("hosp-name").value = "";
    document.getElementById("hosp-type").value = "benh_vien";
    document.getElementById("hosp-phone").value = "";
    document.getElementById("hosp-address").value = "";
    document.getElementById("hosp-free-beds").value = 15;
    document.getElementById("hosp-total-beds").value = 30;
    document.getElementById("hosp-specs").value = "";
    document.getElementById("btn-cancel-new-hosp").classList.remove("hidden");
    setHospStatusButton("san_sang");
    return;
  }

  document.getElementById("hosp-name").value = activeHospital.ten_co_so;
  document.getElementById("hosp-type").value = activeHospital.loai_co_so;
  document.getElementById("hosp-phone").value = activeHospital.so_dien_thoai || "";
  document.getElementById("hosp-address").value = activeHospital.dia_chi || "";
  document.getElementById("hosp-free-beds").value = activeHospital.giuong_trong;
  document.getElementById("hosp-total-beds").value = activeHospital.tong_giuong_cap_cuu;
  document.getElementById("hosp-specs").value = Array.isArray(activeHospital.chuyen_khoa_tiep_nhan)
    ? activeHospital.chuyen_khoa_tiep_nhan.join(", ")
    : "";
  document.getElementById("hosp-lat").value = activeHospital.vi_do;
  document.getElementById("hosp-lon").value = activeHospital.kinh_do;
  document.getElementById("btn-cancel-new-hosp").classList.add("hidden");
  setHospStatusButton(activeHospital.trang_thai_tiep_nhan);

  hospEditMarker.setLatLng([activeHospital.vi_do, activeHospital.kinh_do]);
  hospEditMap.setView([activeHospital.vi_do, activeHospital.kinh_do], 14);
}

async function saveHospitalInfo() {
  const name = document.getElementById("hosp-name").value.trim();
  const phone = document.getElementById("hosp-phone").value.trim();
  if (!name || !phone) {
    return showToast(t("err_hosp_required"), "error");
  }

  const specs = document.getElementById("hosp-specs").value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const payload = {
    ten_co_so: name,
    loai_co_so: document.getElementById("hosp-type").value,
    so_dien_thoai: phone,
    dia_chi: document.getElementById("hosp-address").value.trim() || null,
    giuong_trong: Number(document.getElementById("hosp-free-beds").value || 0),
    tong_giuong_cap_cuu: Number(document.getElementById("hosp-total-beds").value || 0),
    chuyen_khoa_tiep_nhan: specs,
    trang_thai_tiep_nhan: hospStatusChoice,
    vi_do: Number(document.getElementById("hosp-lat").value),
    kinh_do: Number(document.getElementById("hosp-lon").value),
  };

  try {
    if (isCreatingHospital || !activeHospital) {
      const created = await apiFetch("/hospitals", { method: "POST", body: JSON.stringify(payload) });
      isCreatingHospital = false;
      showToast(t("ok_hosp_created", { code: created.ma_co_so }), "success");
      await refreshHospitalsDropdown(created.id);
    } else {
      await apiFetch(`/hospitals/${activeHospital.id}`, { method: "PUT", body: JSON.stringify(payload) });
      showToast(t("ok_hosp_updated"), "success");
      await refreshHospitalsDropdown(activeHospital.id);
    }
    renderHospitalInfoView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== CA CHUYỂN ĐẾN ====================

async function loadIncomingView() {
  if (!incomingMap) {
    incomingMap = createMap("incoming-map", 21.015, 105.835, 12);
    incomingLayer = L.layerGroup().addTo(incomingMap);
  }
  if (!activeHospital) return;

  const conns = await apiFetch(`/connections?co_so_y_te_id=${activeHospital.id}`);
  const tbody = document.getElementById("incoming-table-body");
  tbody.innerHTML = conns.length
    ? conns
        .map((c) => {
          const etaTxt = c.thoi_gian_du_kien_den ? formatTime(c.thoi_gian_du_kien_den) : `15 ${t("minutes")}`;
          return `
            <tr class="${c.id === selectedConnId ? "selected" : ""}" style="cursor:pointer;" onclick="selectIncomingCase('${c.id}')">
              <td><strong>${c.ma_ket_noi}</strong></td>
              <td>${c.ten_doi}</td>
              <td>${c.so_nan_nhan}</td>
              <td>${c.tinh_trang_so_bo || t("st_" + c.muc_do_khan_cap)}</td>
              <td>${etaTxt}</td>
              <td>${statusBadge(c.trang_thai_tiep_nhan)}</td>
            </tr>`;
        })
        .join("")
    : `<tr><td colspan="6" class="text-muted">${t("no_incoming_cases")}</td></tr>`;

  if (selectedConnId && conns.some((x) => x.id === selectedConnId)) {
    renderIncomingDetail(conns.find((x) => x.id === selectedConnId));
  } else if (conns.length) {
    renderIncomingDetail(conns[0]);
  } else {
    document.getElementById("incoming-detail-card").innerHTML = `
      <h3 class="card-title">${t("incoming_detail_title")}</h3>
      <p class="text-muted">${t("incoming_detail_hint")}</p>
    `;
    incomingLayer.clearLayers();
    L.marker([activeHospital.vi_do, activeHospital.kinh_do], { icon: makePin(t("pin_hosp"), "#2a7b4c") }).addTo(incomingLayer);
    incomingMap.setView([activeHospital.vi_do, activeHospital.kinh_do], 14);
  }
}

async function selectIncomingCase(connId) {
  selectedConnId = connId;
  await loadIncomingView();
}

function renderIncomingDetail(c) {
  selectedConnId = c.id;
  const st = c.trang_thai_tiep_nhan;
  const isEn = typeof getLang === "function" && getLang() === "en";

  const guideInput = document.getElementById("conn-hosp-guide");
  const keepDraft = guideInput && guideInput.dataset.connId === c.id;
  const guideVal = keepDraft ? guideInput.value : (c.ghi_chu_benh_vien || t("hosp_guide_default"));

  let actionSection = "";

  if (st === "cho_xac_nhan") {
    // Mới gửi đến -> chỉ hiện 2 nút quyết định: Sẵn sàng hoặc Không thể tiếp nhận
    actionSection = `
      <div class="form-group mt-12">
        <label>${t("hosp_guide_lbl")}</label>
        <input id="conn-hosp-guide" data-conn-id="${c.id}" class="input" value="${guideVal.replace(/"/g, "&quot;")}" />
      </div>
      <div class="flex-gap">
        <button class="btn btn-success btn-block" onclick="respondConnection('${c.id}', 'san_sang_tiep_nhan', ${c.so_nan_nhan})">${t("btn_ready_receive")}</button>
        <button class="btn btn-danger btn-block" onclick="respondConnection('${c.id}', 'chuyen_huong', 0)">${t("btn_cannot_receive")}</button>
      </div>
    `;
  } else if (st === "san_sang_tiep_nhan") {
    // Đã xác nhận sẵn sàng -> ẩn 2 nút Sẵn sàng / Không thể tiếp nhận, chỉ còn nút Xác nhận đã tiếp nhận nạn nhân
    actionSection = `
      <div class="mt-12 mb-12" style="padding:10px 12px; border-radius:10px; background:#eff6ff; border:1px solid #bfdbfe; color:#1e40af; font-size:13px;">
        ✓ ${isEn
          ? "Confirmed ready to receive. Waiting for the emergency team to arrive with victims."
          : "Đã báo <strong>Sẵn sàng tiếp nhận</strong> về đội cấp cứu. Bấm nút bên dưới khi nạn nhân đã vào viện."}
      </div>
      <div class="form-group">
        <label>${t("hosp_guide_lbl")}</label>
        <input id="conn-hosp-guide" data-conn-id="${c.id}" class="input" value="${guideVal.replace(/"/g, "&quot;")}" />
      </div>
      <button class="btn btn-primary btn-block" onclick="respondConnection('${c.id}', 'da_tiep_nhan', ${c.so_nan_nhan})">${t("btn_confirm_admitted")}</button>
    `;
  } else if (st === "da_tiep_nhan") {
    // Đã tiếp nhận nạn nhân -> đóng toàn bộ nút thao tác, hiển thị số giường cấp cứu trống còn lại
    const freeBeds = activeHospital ? activeHospital.giuong_trong : 0;
    const totalBeds = activeHospital ? activeHospital.tong_giuong_cap_cuu : 0;
    actionSection = `
      <div class="mt-12" style="padding:14px 16px; border-radius:12px; background:#ecfdf5; border:1.5px solid #86efac; color:#166534;">
        <div style="font-weight:700; font-size:15px; margin-bottom:4px;">
          ✓ ${isEn ? `Admitted ${c.so_nan_nhan} victim(s) successfully` : `Đã xác nhận tiếp nhận ${c.so_nan_nhan} nạn nhân`}
        </div>
        <div style="font-size:14px; font-weight:600; margin-bottom:4px;">
          ${isEn
            ? `Remaining available emergency beds: ${freeBeds} / ${totalBeds}`
            : `Số giường cấp cứu trống hiện còn: ${freeBeds} / ${totalBeds} giường`}
        </div>
        ${c.ghi_chu_benh_vien ? `<div style="font-size:13px; color:#15803d;">${t("guide_lbl")}: ${c.ghi_chu_benh_vien}</div>` : ""}
      </div>
    `;
  } else if (st === "chuyen_huong") {
    // Đã từ chối / chuyển hướng -> đóng toàn bộ nút và báo đã gửi thông báo về đội
    actionSection = `
      <div class="mt-12" style="padding:14px 16px; border-radius:12px; background:#fef2f2; border:1.5px solid #fca5a5; color:#991b1b;">
        <div style="font-weight:700; font-size:15px; margin-bottom:4px;">
          ✕ ${isEn ? "Transfer rejected / redirected" : "Đã từ chối tiếp nhận (chuyển hướng)"}
        </div>
        <div style="font-size:13px; margin-bottom:4px;">
          ${isEn
            ? `Notification has been sent back to ${c.ten_doi} to choose another medical facility.`
            : `Đã gửi thông báo về <strong>${c.ten_doi}</strong> để đội chủ động điều chuyển sang cơ sở y tế khác.`}
        </div>
        ${c.ghi_chu_benh_vien ? `<div style="font-size:13px;"><strong>${isEn ? "Reason" : "Lý do"}:</strong> ${c.ghi_chu_benh_vien}</div>` : ""}
      </div>
    `;
  }

  const box = document.getElementById("incoming-detail-card");
  box.innerHTML = `
    <div class="flex-between mb-12">
      <h3 class="card-title" style="margin:0;">${c.ma_ket_noi} · ${t("incoming_detail_title")}</h3>
      ${statusBadge(st)}
    </div>
    <p><strong>${t("col_sender_team")}:</strong> ${c.ten_doi} (${c.ma_doi})</p>
    <p><strong>${t("col_victims")}:</strong> ${c.so_nan_nhan} · <strong>${t("col_priority")}:</strong> ${t("st_" + c.muc_do_khan_cap)}</p>
    <p><strong>${t("preliminary_cond")}:</strong> ${c.tinh_trang_so_bo || "—"}</p>
    <p><strong>${t("prep_req_lbl")}:</strong> ${c.yeu_cau_chuan_bi || "—"}</p>
    ${actionSection}
  `;

  incomingLayer.clearLayers();
  const hPt = [c.csyt_vi_do, c.csyt_kinh_do];
  const dPt = [c.doi_vi_do, c.doi_kinh_do];
  L.marker(hPt, { icon: makePin(t("pin_hosp"), "#2a7b4c") }).bindPopup(c.ten_co_so).addTo(incomingLayer);
  L.marker(dPt, { icon: makePin(t("pin_team"), "#2570b5") }).bindPopup(c.ten_doi).addTo(incomingLayer);
  L.polyline([dPt, hPt], { color: "#2570b5", weight: 3, dashArray: "6 6" }).addTo(incomingLayer);
  incomingMap.fitBounds([dPt, hPt], { padding: [40, 40] });
}

async function respondConnection(connId, status, victimsCount) {
  const isEn = typeof getLang === "function" && getLang() === "en";
  let guide = document.getElementById("conn-hosp-guide")?.value.trim() || "";

  // Nếu từ chối tiếp nhận mà ô nhập vẫn đang giữ câu hướng dẫn mặc định thì hỏi lý do từ chối rõ ràng
  if (status === "chuyen_huong" && (!guide || guide === t("hosp_guide_default"))) {
    const defaultReason = isEn
      ? "Facility is currently overloaded / cannot admit"
      : "Cơ sở hiện quá tải / không đủ điều kiện tiếp nhận";
    const reason = prompt(
      isEn ? "Enter reason for rejection to notify the emergency team:" : "Nhập lý do không thể tiếp nhận để báo ngay về đội cấp cứu:",
      defaultReason
    );
    if (reason === null) return; // Người dùng bấm Hủy
    guide = reason.trim() || defaultReason;
  }

  try {
    await apiFetch(`/connections/${connId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai_tiep_nhan: status, ghi_chu_benh_vien: guide || null }),
    });

    if (status === "da_tiep_nhan" && activeHospital && victimsCount > 0) {
      const remainBeds = Math.max(0, Number(activeHospital.giuong_trong) - Number(victimsCount));
      await apiFetch(`/hospitals/${activeHospital.id}`, {
        method: "PUT",
        body: JSON.stringify({ giuong_trong: remainBeds }),
      });
      await refreshHospitalsDropdown(activeHospital.id);
      showToast(t("ok_admitted_beds", { n: remainBeds }), "success");
    } else {
      showToast(t("ok_hosp_responded", { st: t("st_" + status) }), "success");
    }
    await loadIncomingView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== YÊU CẦU & NHẬN TÀI NGUYÊN ====================

let hospRequestsCache = [];
let editingHospReqId = null;

function escHospAttr(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function loadHospitalResourcesView() {
  if (!activeHospital) return;
  if (!allCatalog.length) allCatalog = await apiFetch("/resource-catalog");
  renderHospCatalogOptions();

  const [dists, reqs] = await Promise.all([
    apiFetch(`/distributions?co_so_y_te_nhan_id=${activeHospital.id}`),
    apiFetch(`/resource-requests?co_so_y_te_id=${activeHospital.id}`),
  ]);

  document.getElementById("hosp-distributions-list").innerHTML = dists.length
    ? dists
        .map((d) => {
          const itemsTxt = (d.chi_tiet || []).map((c) => `${ti18n(c.ten_i18n)} (${c.so_luong})`).join(", ");
          const canConfirm = d.trang_thai === "dang_chuan_bi" || d.trang_thai === "dang_van_chuyen";
          return `
            <div class="card" style="padding:10px 12px; margin-bottom:8px; background:#f8fbff;">
              <div class="flex-between">
                <strong>${t("order_prefix")} ${d.ma_lenh}</strong>
                ${statusBadge(d.trang_thai)}
              </div>
              <div style="margin:4px 0;">${itemsTxt} · ${t("source_lbl")}: ${d.ten_kho}</div>
              ${canConfirm ? `<button class="btn btn-success btn-sm mt-12" onclick="confirmHospDistribution('${d.id}')">${t("btn_confirm_received")}</button>` : ""}
            </div>`;
        })
        .join("")
    : `<p class="text-muted">${t("no_hosp_dist")}</p>`;

  hospRequestsCache = reqs;
  renderHospRequestsList();
}

function renderHospRequestsList() {
  const box = document.getElementById("hosp-requests-list");
  if (!box) return;
  const isEn = typeof getLang === "function" && getLang() === "en";

  if (!hospRequestsCache.length) {
    box.innerHTML = `<p class="text-muted">${t("no_requests")}</p>`;
    return;
  }

  box.innerHTML = hospRequestsCache
    .map((r) => {
      const itemsTxt = (r.chi_tiet || [])
        .map((c) => `${ti18n(c.ten_i18n)} × ${c.so_luong_yeu_cau}${c.so_luong_da_cap > 0 ? ` (${isEn ? "allocated" : "đã cấp"}: ${c.so_luong_da_cap})` : ""}`)
        .join(", ");
      const canEdit = r.trang_thai === "cho_xu_ly";
      const isEditing = canEdit && editingHospReqId === r.id;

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
              <select id="edit-hreq-res-${r.id}" class="input">${catOptions}</select>
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label>${t("qty_req")}</label>
                <input id="edit-hreq-qty-${r.id}" type="number" class="input" min="1" value="${firstItem.so_luong_yeu_cau || 1}" />
              </div>
              <div class="form-group">
                <label>${t("urgency_level_req")}</label>
                <select id="edit-hreq-urg-${r.id}" class="input">
                  <option value="khan_cap" ${r.muc_do_khan === "khan_cap" ? "selected" : ""}>${t("st_khan_cap")}</option>
                  <option value="cao" ${r.muc_do_khan === "cao" ? "selected" : ""}>${t("st_cao")}</option>
                  <option value="binh_thuong" ${r.muc_do_khan === "binh_thuong" ? "selected" : ""}>${t("st_binh_thuong")}</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label>${t("need_desc_req")}</label>
              <input id="edit-hreq-reason-${r.id}" class="input" value="${escHospAttr(r.ly_do_nhu_cau)}" />
            </div>
            <div class="flex-gap">
              <button type="button" class="btn btn-primary btn-sm" onclick="saveHospReqEdit('${r.id}')">${isEn ? "Save changes" : "Lưu thay đổi"}</button>
              <button type="button" class="btn btn-ghost btn-sm" onclick="cancelHospReqEdit()">${t("cancel")}</button>
            </div>
          </div>`;
      }

      const footerHtml = canEdit
        ? `<div class="mt-12"><button type="button" class="btn btn-outline btn-sm" onclick="openHospReqEdit('${r.id}')">${isEn ? "Edit request" : "Sửa yêu cầu"}</button></div>`
        : `<div class="mt-12" style="padding:8px 10px; border-radius:8px; background:#ecfdf5; border:1px solid #86efac; color:#166534; font-size:12.5px;">
             ✓ ${isEn
               ? "Request has been approved and locked. If additional items are needed, please submit a new request."
               : "Yêu cầu tài nguyên đã được phê duyệt (không thể chỉnh sửa). Nếu phát sinh thêm, vui lòng tạo yêu cầu mới."}
           </div>`;

      return `
        <div class="card" style="padding:10px 12px; margin-bottom:8px;">
          <div class="flex-between">
            <strong>${r.ma_yeu_cau}</strong>
            <div class="flex-gap">
              ${statusBadge(r.muc_do_khan)}
              ${statusBadge(r.trang_thai)}
            </div>
          </div>
          <div style="margin:4px 0;"><strong>${itemsTxt}</strong></div>
          <div class="text-muted">${escHospAttr(r.ly_do_nhu_cau)}</div>
          ${footerHtml}
        </div>`;
    })
    .join("");
}

async function openHospReqEdit(reqId) {
  if (!allCatalog.length) allCatalog = await apiFetch("/resource-catalog");
  editingHospReqId = reqId;
  renderHospRequestsList();
}

function cancelHospReqEdit() {
  editingHospReqId = null;
  renderHospRequestsList();
}

async function saveHospReqEdit(reqId) {
  const isEn = typeof getLang === "function" && getLang() === "en";
  const resId = document.getElementById(`edit-hreq-res-${reqId}`)?.value;
  const qty = Number(document.getElementById(`edit-hreq-qty-${reqId}`)?.value);
  const urg = document.getElementById(`edit-hreq-urg-${reqId}`)?.value;
  const reason = document.getElementById(`edit-hreq-reason-${reqId}`)?.value.trim();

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
    editingHospReqId = null;
    showToast(isEn ? "Resource request updated." : "Đã cập nhật phiếu yêu cầu tài nguyên.", "success");
    await loadHospitalResourcesView();
  } catch (e) {
    showToast(e.message, "error");
    editingHospReqId = null;
    await loadHospitalResourcesView();
  }
}

function renderHospCatalogOptions() {
  const grp = document.getElementById("hreq-group").value;
  const sel = document.getElementById("hreq-res-id");
  const prev = sel.value;
  const filtered = grp ? allCatalog.filter((c) => c.nhom_tai_nguyen === grp) : allCatalog;
  sel.innerHTML = filtered
    .map((c) => `<option value="${c.id}">${ti18n(c.ten_i18n)} (${c.don_vi_tinh})</option>`)
    .join("");
  if (prev && filtered.some((c) => c.id === prev)) sel.value = prev;
}

async function submitHospitalResourceRequest() {
  if (!activeHospital) return;
  const resId = document.getElementById("hreq-res-id").value;
  const qty = Number(document.getElementById("hreq-qty").value);
  const reason = document.getElementById("hreq-reason").value.trim();
  if (!resId || !qty || qty <= 0 || !reason) {
    return showToast(t("err_req_invalid"), "error");
  }
  try {
    const created = await apiFetch("/resource-requests", {
      method: "POST",
      body: JSON.stringify({
        co_so_y_te_id: activeHospital.id,
        muc_do_khan: hreqUrgency,
        ly_do_nhu_cau: reason,
        dia_diem_nhan: activeHospital.dia_chi || activeHospital.ten_co_so,
        kinh_do: activeHospital.kinh_do,
        vi_do: activeHospital.vi_do,
        chi_tiet: [{ tai_nguyen_id: resId, so_luong_yeu_cau: qty }],
      }),
    });
    showToast(t("ok_req_sent", { code: created.ma_yeu_cau }), "success");
    document.getElementById("hreq-reason").value = "";
    await loadHospitalResourcesView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

async function confirmHospDistribution(lenhId) {
  try {
    await apiFetch(`/distributions/${lenhId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ trang_thai: "da_giao_nhan" }),
    });
    showToast(t("ok_received_stock"), "success");
    await loadHospitalResourcesView();
  } catch (e) {
    showToast(e.message, "error");
  }
}

// ==================== INIT ====================

document.addEventListener("DOMContentLoaded", async () => {
  await refreshHospitalsDropdown();

  document.getElementById("active-hospital-select").addEventListener("change", (e) => {
    isCreatingHospital = false;
    activeHospital = hospitalsList.find((x) => x.id === e.target.value) || null;
    if (activeHospital) localStorage.setItem("ems_active_hospital_id", activeHospital.id);
    switchHospView(currentHospView);
  });

  document.querySelectorAll(".sidebar .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchHospView(btn.dataset.view));
  });

  // Thông tin tiếp nhận
  document.getElementById("btn-new-hospital").addEventListener("click", () => {
    isCreatingHospital = true;
    switchHospView("info");
  });
  document.getElementById("btn-cancel-new-hosp").addEventListener("click", () => {
    isCreatingHospital = false;
    renderHospitalInfoView();
  });
  document.querySelectorAll("#hosp-status-btns button").forEach((btn) => {
    btn.addEventListener("click", () => setHospStatusButton(btn.dataset.val));
  });
  document.getElementById("btn-save-hospital").addEventListener("click", saveHospitalInfo);

  // Tài nguyên
  document.getElementById("hreq-group").addEventListener("change", renderHospCatalogOptions);
  document.querySelectorAll("#hreq-urgency-btns button").forEach((btn) => {
    btn.addEventListener("click", () => {
      hreqUrgency = btn.dataset.val;
      document.querySelectorAll("#hreq-urgency-btns button").forEach((b) => {
        b.className = b === btn ? (hreqUrgency === "khan_cap" ? "btn btn-danger" : "btn btn-primary") : "btn btn-outline";
      });
    });
  });
  document.getElementById("btn-hreq-submit").addEventListener("click", submitHospitalResourceRequest);

  // Đổi ngôn ngữ trực tiếp không làm mất dữ liệu đang nhập
  window.addEventListener("langchange", () => {
    updateHospSubtitle();
    renderHospitalsSelectOptions();
    if (currentHospView === "info") {
      updateHospitalInfoHeaderOnly();
    } else if (currentHospView === "incoming") {
      loadIncomingView();
    } else if (currentHospView === "resources") {
      renderHospCatalogOptions();
      loadHospitalResourcesView();
    }
  });

  // WebSocket thời gian thực
  connectWS((msg) => {
    const isEn = typeof getLang === "function" && getLang() === "en";
    const d = msg.data || msg.payload || msg;

    if (msg.event === "distribution_created") {
      const isForThisHosp = !d.co_so_y_te_nhan_id || (activeHospital && d.co_so_y_te_nhan_id === activeHospital.id);
      if (isForThisHosp) {
        if (editingHospReqId && d.yeu_cau_id === editingHospReqId) editingHospReqId = null;
        const codeTxt = d.ma_yeu_cau ? ` ${d.ma_yeu_cau}` : "";
        showToast(
          isEn
            ? `✓ Resource request${codeTxt} has been approved & dispatched (locked from editing).`
            : `✓ Yêu cầu tài nguyên${codeTxt} đã được phê duyệt (không thể chỉnh sửa). Nếu cần thêm, hãy tạo yêu cầu mới.`,
          "success"
        );
      }
      if (currentHospView === "resources") loadHospitalResourcesView();
      return;
    }

    showToast(wsLabel(msg.event), "info");
    if (currentHospView === "incoming") loadIncomingView();
    if (currentHospView === "resources") loadHospitalResourcesView();
  });

  switchHospView("info");
});