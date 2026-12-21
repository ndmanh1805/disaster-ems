const API_BASE = "/api";

async function apiFetch(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      msg = err.detail ? (typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail)) : msg;
    } catch (_) {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

function showToast(message, type = "info") {
  let box = document.getElementById("toast-container");
  if (!box) {
    box = document.createElement("div");
    box.id = "toast-container";
    document.body.appendChild(box);
  }
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function connectWS(onEvent) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = `${proto}://${location.host}/ws`;
  let socket;

  function open() {
    socket = new WebSocket(wsUrl);
    const dot = document.getElementById("ws-dot");
    socket.onopen = () => {
      if (dot) dot.classList.add("online");
    };
    socket.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (onEvent) onEvent(msg);
      } catch (_) {}
    };
    socket.onclose = () => {
      if (dot) dot.classList.remove("online");
      setTimeout(open, 3000);
    };
  }
  open();
}

function statusBadge(code) {
  const green = ["san_sang", "san_sang_tiep_nhan", "da_giao_nhan", "hoan_thanh", "da_phan_bo_du", "on_dinh", "da_xem"];
  const blue = ["dang_trien_khai", "dang_van_chuyen", "da_tiep_nhan", "dang_di_chuyen", "dang_tac_nghiep", "da_phan_bo_mot_phan", "moi_tiep_nhan"];
  const amber = ["cho_xac_nhan", "han_che", "cho_xu_ly", "dang_chuan_bi", "cao", "can_lam_ro", "can_bo_sung", "trung_binh"];
  const red = ["qua_tai", "khan_cap", "nguy_kich", "da_giao", "chuyen_huong", "khong_the_tiep_can", "dang_hoat_dong", "tu_choi", "da_huy"];

  let cls = "badge-gray";
  if (green.includes(code)) cls = "badge-green";
  else if (blue.includes(code)) cls = "badge-blue";
  else if (amber.includes(code)) cls = "badge-amber";
  else if (red.includes(code)) cls = "badge-red";

  return `<span class="badge ${cls}">${t("st_" + code)}</span>`;
}

function formatTime(iso) {
  if (!iso) return "--:--";
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}

function formatMeters(m) {
  if (m === null || m === undefined) return "—";
  return `${(Number(m) / 1000).toFixed(1)} ${t("km")}`;
}