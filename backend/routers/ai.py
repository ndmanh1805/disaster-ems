import os
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from psycopg.types.json import Jsonb

from db import get_conn

router = APIRouter(prefix="/api/ai", tags=["Module 5 - Trợ lý AI (pgvector + LLM)"])

EMBED_MODEL_DEFAULT = "gemini-embedding-001"
CHAT_MODEL_DEFAULT = "gemini-3.5-flash-lite"
EMBED_DIM = 1536


# ---------- Pydantic Schemas ----------

class AskRequest(BaseModel):
    question: str = Field(..., min_length=2)
    lang: Literal["vi", "en"] = "vi"
    khu_vuc_id: Optional[str] = None
    ban_kinh_km: Optional[float] = Field(None, gt=0)
    gio_gan_nhat: Optional[int] = Field(None, gt=0)
    top_k: int = Field(6, ge=1, le=20)


# ---------- Gemini Helpers ----------

def _get_api_key() -> str:
    key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not key or key == "dan_api_key_cua_ban_vao_day":
        raise HTTPException(
            status_code=400,
            detail="Chưa cấu hình GEMINI_API_KEY hợp lệ trong file backend/.env",
        )
    return key


def _vector_literal(values: list[float]) -> str:
    return "[" + ",".join(f"{v:.8f}" for v in values) + "]"


async def create_embedding(text: str) -> list[float]:
    api_key = _get_api_key()
    model = os.getenv("GEMINI_EMBED_MODEL", EMBED_MODEL_DEFAULT).strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:embedContent?key={api_key}"
    payload = {
        "model": f"models/{model}",
        "content": {"parts": [{"text": text}]},
        "outputDimensionality": EMBED_DIM,
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        res = await client.post(url, json=payload)
    if res.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"Lỗi gọi Gemini Embedding ({res.status_code}): {res.text[:300]}",
        )
    data = res.json()
    values = data.get("embedding", {}).get("values")
    if not values or len(values) != EMBED_DIM:
        raise HTTPException(
            status_code=502,
            detail=f"Vector trả về không đúng kích thước {EMBED_DIM} chiều",
        )
    return values


async def generate_llm_answer(prompt: str) -> str:
    api_key = _get_api_key()
    model = os.getenv("GEMINI_CHAT_MODEL", CHAT_MODEL_DEFAULT).strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.2},
    }
    async with httpx.AsyncClient(timeout=45.0) as client:
        res = await client.post(url, json=payload)
    if res.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"Lỗi gọi Gemini LLM ({res.status_code}): {res.text[:300]}",
        )
    data = res.json()
    try:
        return data["candidates"][0]["content"]["parts"][0]["text"].strip()
    except (KeyError, IndexError):
        raise HTTPException(status_code=502, detail="Mô hình AI không trả về nội dung hợp lệ")


def _resolve_source_enum(cur, candidates: list[str]) -> str:
    cur.execute(
        """
        SELECT enumlabel
        FROM pg_enum
        WHERE enumtypid = 'loai_nguon_vector_enum'::regtype
        ORDER BY enumsortorder;
        """
    )
    labels = [r["enumlabel"] for r in cur.fetchall()]
    for kw in candidates:
        for lbl in labels:
            if kw in lbl.lower():
                return lbl
    if labels:
        return labels[0]
    raise HTTPException(status_code=500, detail="Không tìm thấy giá trị loai_nguon_vector_enum trong CSDL")


def _upsert_vector_record(
    cur,
    *,
    loai_nguon: str,
    ban_ghi_nguon_ma: str,
    khu_vuc_id: Optional[str],
    ngon_ngu: str,
    tieu_de: str,
    noi_dung_van_ban: str,
    metadata: dict,
    kinh_do: float,
    vi_do: float,
    thoi_gian_su_kien,
    embedding_str: str,
):
    model_name = os.getenv("GEMINI_EMBED_MODEL", EMBED_MODEL_DEFAULT).strip()
    cur.execute(
        """
        DELETE FROM vector_tinh_huong_ai
        WHERE loai_nguon = %s::loai_nguon_vector_enum
          AND ban_ghi_nguon_ma = %s
          AND thu_tu_doan = 1;
        """,
        (loai_nguon, ban_ghi_nguon_ma),
    )
    cur.execute(
        """
        INSERT INTO vector_tinh_huong_ai (
            loai_nguon, ban_ghi_nguon_ma, thu_tu_doan, khu_vuc_id,
            ngon_ngu, tieu_de, noi_dung_van_ban, metadata,
            vi_tri, thoi_gian_su_kien, mo_hinh_embedding, embedding
        )
        VALUES (
            %s::loai_nguon_vector_enum, %s, 1, %s,
            %s, %s, %s, %s,
            ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, %s, %s::vector
        );
        """,
        (
            loai_nguon,
            ban_ghi_nguon_ma,
            khu_vuc_id,
            ngon_ngu,
            tieu_de[:200],
            noi_dung_van_ban,
            Jsonb(metadata),
            kinh_do,
            vi_do,
            thoi_gian_su_kien,
            model_name,
            embedding_str,
        ),
    )


def _format_disaster_text(d: dict) -> str:
    loai = d["loai_ten_i18n"].get("vi", "") if isinstance(d["loai_ten_i18n"], dict) else ""
    loai_en = d["loai_ten_i18n"].get("en", "") if isinstance(d["loai_ten_i18n"], dict) else ""
    return (
        f"Khu vực thảm họa {d['ma_khu_vuc']}: {d['ten_khu_vuc']}. "
        f"Loại sự cố: {loai} ({loai_en}). "
        f"Mức độ nghiêm trọng: {d['muc_do_nghiem_trong']}/5. "
        f"Số nạn nhân ước tính: {d['so_nan_nhan_uoc_tinh']}. "
        f"Trạng thái: {d['trang_thai']}. "
        f"Ghi chú tiếp cận: {d['mo_ta_tiep_can'] or 'Không có'}."
    )


def _format_report_text(r: dict) -> str:
    mau = r["mau_ten_i18n"].get("vi", "") if isinstance(r["mau_ten_i18n"], dict) else ""
    mau_en = r["mau_ten_i18n"].get("en", "") if isinstance(r["mau_ten_i18n"], dict) else ""
    chi_tiet = r["noi_dung_chi_tiet"] or {}
    chi_tiet_str = ", ".join(f"{k}: {v}" for k, v in chi_tiet.items()) if isinstance(chi_tiet, dict) else ""
    return (
        f"Báo cáo cứu trợ {r['ma_bao_cao']} từ đội {r['ten_doi']} ({r['ma_doi']}). "
        f"Mẫu báo cáo: {mau} ({mau_en}). "
        f"Khu vực: {r['ten_khu_vuc'] or 'Chưa gắn khu vực'}. "
        f"Số người đã sơ cứu: {r['so_nguoi_so_cuu']}, chuyển viện: {r['so_ca_chuyen_vien']}. "
        f"Chi tiết: {chi_tiet_str or 'Không có'}. "
        f"Ghi chú thực tế: {r['ghi_chu'] or 'Không có'}."
    )


async def embed_report_safe(report_id: str) -> list[dict]:
    """Tự động tạo vector cho 1 báo cáo mới và kiểm tra trùng lặp (không làm lỗi luồng gửi báo cáo)."""
    try:
        if not (os.getenv("GEMINI_API_KEY") or "").strip():
            return []
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT bc.id, bc.ma_bao_cao, bc.khu_vuc_id, bc.so_nguoi_so_cuu,
                           bc.so_ca_chuyen_vien, bc.noi_dung_chi_tiet, bc.ghi_chu,
                           bc.thoi_gian_gui, ST_X(bc.vi_tri_gui) AS kinh_do, ST_Y(bc.vi_tri_gui) AS vi_do,
                           d.ma_doi, d.ten_doi, mb.ten_i18n AS mau_ten_i18n, kv.ten_khu_vuc
                    FROM bao_cao_cuu_tro bc
                    JOIN doi_cap_cuu d ON d.id = bc.doi_id
                    JOIN mau_bao_cao mb ON mb.id = bc.mau_bao_cao_id
                    LEFT JOIN khu_vuc_tham_hoa kv ON kv.id = bc.khu_vuc_id
                    WHERE bc.id = %s;
                    """,
                    (report_id,),
                )
                r = cur.fetchone()
                if not r:
                    return []

        text = _format_report_text(r)
        vec = await create_embedding(text)
        vec_str = _vector_literal(vec)

        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE bao_cao_cuu_tro SET embedding = %s::vector WHERE id = %s;",
                    (vec_str, report_id),
                )
                enum_val = _resolve_source_enum(cur, ["bao_cao", "report"])
                _upsert_vector_record(
                    cur,
                    loai_nguon=enum_val,
                    ban_ghi_nguon_ma=r["ma_bao_cao"],
                    khu_vuc_id=str(r["khu_vuc_id"]) if r["khu_vuc_id"] else None,
                    ngon_ngu="vi",
                    tieu_de=f"{r['ma_bao_cao']} - {r['ten_doi']}",
                    noi_dung_van_ban=text,
                    metadata={"report_id": str(r["id"]), "ma_doi": r["ma_doi"], "ten_doi": r["ten_doi"]},
                    kinh_do=r["kinh_do"],
                    vi_do=r["vi_do"],
                    thoi_gian_su_kien=r["thoi_gian_gui"],
                    embedding_str=vec_str,
                )
                cur.execute(
                    "SELECT * FROM fn_phat_hien_bao_cao_trung_lap(%s, 0.82, 2000, 120);",
                    (report_id,),
                )
                return cur.fetchall()
    except Exception:
        return []


# ---------- API Endpoints ----------

@router.get("/status")
def ai_status():
    key = (os.getenv("GEMINI_API_KEY") or "").strip()
    configured = bool(key and key != "dan_api_key_cua_ban_vao_day")
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS cnt FROM vector_tinh_huong_ai;")
            vec_cnt = cur.fetchone()["cnt"]
            cur.execute("SELECT COUNT(*) AS cnt FROM khu_vuc_tham_hoa WHERE embedding IS NOT NULL;")
            dis_cnt = cur.fetchone()["cnt"]
            cur.execute("SELECT COUNT(*) AS cnt FROM bao_cao_cuu_tro WHERE embedding IS NOT NULL;")
            rep_cnt = cur.fetchone()["cnt"]
    return {
        "configured": configured,
        "chat_model": os.getenv("GEMINI_CHAT_MODEL", CHAT_MODEL_DEFAULT),
        "embed_model": os.getenv("GEMINI_EMBED_MODEL", EMBED_MODEL_DEFAULT),
        "indexed_vectors": vec_cnt,
        "indexed_disasters": dis_cnt,
        "indexed_reports": rep_cnt,
    }


@router.post("/sync")
async def sync_ai_knowledge():
    """Đồng bộ toàn bộ Khu vực thảm họa & Báo cáo cứu trợ vào kho vector pgvector."""
    _get_api_key()
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT kv.id, kv.ma_khu_vuc, kv.ten_khu_vuc, kv.muc_do_nghiem_trong,
                       kv.so_nan_nhan_uoc_tinh, kv.mo_ta_tiep_can, kv.trang_thai,
                       kv.phat_sinh_luc, ST_X(kv.tam_tham_hoa) AS kinh_do, ST_Y(kv.tam_tham_hoa) AS vi_do,
                       lt.ten_i18n AS loai_ten_i18n
                FROM khu_vuc_tham_hoa kv
                JOIN dm_loai_tham_hoa lt ON lt.id = kv.loai_tham_hoa_id;
                """
            )
            disasters = cur.fetchall()

            cur.execute(
                """
                SELECT bc.id, bc.ma_bao_cao, bc.khu_vuc_id, bc.so_nguoi_so_cuu,
                       bc.so_ca_chuyen_vien, bc.noi_dung_chi_tiet, bc.ghi_chu,
                       bc.thoi_gian_gui, ST_X(bc.vi_tri_gui) AS kinh_do, ST_Y(bc.vi_tri_gui) AS vi_do,
                       d.ma_doi, d.ten_doi, mb.ten_i18n AS mau_ten_i18n, kv.ten_khu_vuc
                FROM bao_cao_cuu_tro bc
                JOIN doi_cap_cuu d ON d.id = bc.doi_id
                JOIN mau_bao_cao mb ON mb.id = bc.mau_bao_cao_id
                LEFT JOIN khu_vuc_tham_hoa kv ON kv.id = bc.khu_vuc_id;
                """
            )
            reports = cur.fetchall()

            dis_enum = _resolve_source_enum(cur, ["tham_hoa", "khu_vuc", "disaster"])
            rep_enum = _resolve_source_enum(cur, ["bao_cao", "report"])

    synced_disasters = 0
    for d in disasters:
        text = _format_disaster_text(d)
        vec_str = _vector_literal(await create_embedding(text))
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE khu_vuc_tham_hoa SET embedding = %s::vector WHERE id = %s;",
                    (vec_str, d["id"]),
                )
                _upsert_vector_record(
                    cur,
                    loai_nguon=dis_enum,
                    ban_ghi_nguon_ma=d["ma_khu_vuc"],
                    khu_vuc_id=str(d["id"]),
                    ngon_ngu="vi",
                    tieu_de=f"{d['ma_khu_vuc']} - {d['ten_khu_vuc']}",
                    noi_dung_van_ban=text,
                    metadata={"disaster_id": str(d["id"]), "muc_do": d["muc_do_nghiem_trong"], "trang_thai": d["trang_thai"]},
                    kinh_do=d["kinh_do"],
                    vi_do=d["vi_do"],
                    thoi_gian_su_kien=d["phat_sinh_luc"],
                    embedding_str=vec_str,
                )
        synced_disasters += 1

    synced_reports = 0
    for r in reports:
        text = _format_report_text(r)
        vec_str = _vector_literal(await create_embedding(text))
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE bao_cao_cuu_tro SET embedding = %s::vector WHERE id = %s;",
                    (vec_str, r["id"]),
                )
                _upsert_vector_record(
                    cur,
                    loai_nguon=rep_enum,
                    ban_ghi_nguon_ma=r["ma_bao_cao"],
                    khu_vuc_id=str(r["khu_vuc_id"]) if r["khu_vuc_id"] else None,
                    ngon_ngu="vi",
                    tieu_de=f"{r['ma_bao_cao']} - {r['ten_doi']}",
                    noi_dung_van_ban=text,
                    metadata={"report_id": str(r["id"]), "ma_doi": r["ma_doi"], "ten_doi": r["ten_doi"]},
                    kinh_do=r["kinh_do"],
                    vi_do=r["vi_do"],
                    thoi_gian_su_kien=r["thoi_gian_gui"],
                    embedding_str=vec_str,
                )
        synced_reports += 1

    return {
        "synced_disasters": synced_disasters,
        "synced_reports": synced_reports,
        "total": synced_disasters + synced_reports,
    }


@router.post("/ask")
async def ask_ai_assistant(payload: AskRequest):
    """RAG lai 3 chiều (pgvector + PostGIS + thời gian) kết hợp LLM Gemini."""
    q_vec = await create_embedding(payload.question)
    q_vec_str = _vector_literal(q_vec)

    tu_luc = (
        datetime.now(timezone.utc) - timedelta(hours=payload.gio_gan_nhat)
        if payload.gio_gan_nhat
        else None
    )
    ban_kinh_met = payload.ban_kinh_km * 1000.0 if payload.ban_kinh_km else None

    with get_conn() as conn:
        with conn.cursor() as cur:
            tam_lon, tam_lat = None, None
            if payload.khu_vuc_id:
                cur.execute(
                    "SELECT ST_X(tam_tham_hoa) AS lon, ST_Y(tam_tham_hoa) AS lat FROM khu_vuc_tham_hoa WHERE id = %s;",
                    (payload.khu_vuc_id,),
                )
                row = cur.fetchone()
                if row:
                    tam_lon, tam_lat = row["lon"], row["lat"]

            if tam_lon is not None and tam_lat is not None:
                cur.execute(
                    """
                    SELECT * FROM fn_tim_kiem_ngu_nghia_khong_gian(
                        %s::vector,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                        %s, %s, NULL, NULL, %s
                    );
                    """,
                    (q_vec_str, tam_lon, tam_lat, ban_kinh_met or 15000.0, tu_luc, payload.top_k),
                )
            else:
                cur.execute(
                    """
                    SELECT * FROM fn_tim_kiem_ngu_nghia_khong_gian(
                        %s::vector,
                        NULL, NULL, %s, NULL, NULL, %s
                    );
                    """,
                    (q_vec_str, tu_luc, payload.top_k),
                )
            sources = cur.fetchall()

            cur.execute("SELECT * FROM v_dashboard_giam_sat_thoi_gian_thuc;")
            live_stats = cur.fetchone() or {}

    context_lines = []
    for idx, s in enumerate(sources, start=1):
        sim_pct = round(float(s["do_tuong_dong"] or 0) * 100, 1)
        dist_txt = f", cách {round(s['khoang_cach_met'] / 1000, 1)} km" if s["khoang_cach_met"] is not None else ""
        context_lines.append(
            f"[{idx}] ({s['ban_ghi_nguon_ma']} | tương đồng {sim_pct}%{dist_txt}) {s['noi_dung_van_ban']}"
        )

    context_block = "\n".join(context_lines) if context_lines else "(Chưa có bản ghi nào được đồng bộ trong kho tri thức.)"

    if payload.lang == "en":
        prompt = (
            "You are an Emergency Dispatch AI Assistant supporting the Disaster Coordination Center.\n"
            "Answer concisely and clearly in ENGLISH using ONLY the live stats and retrieved records below. "
            "Cite record codes (e.g., TH-2026-01, BC-XXXXX) when referencing facts. Never fabricate data. "
            "If the records do not contain enough information, clearly state that.\n\n"
            f"LIVE SYSTEM STATS: {dict(live_stats)}\n\n"
            f"RETRIEVED SITUATION RECORDS:\n{context_block}\n\n"
            f"COORDINATOR QUESTION: {payload.question}"
        )
    else:
        prompt = (
            "Bạn là Trợ lý AI Điều phối Cấp cứu hỗ trợ Trung tâm điều phối thảm họa.\n"
            "Hãy trả lời ngắn gọn, rõ ràng, dễ hiểu bằng TIẾNG VIỆT, CHỈ dựa trên số liệu trực tiếp và các bản ghi truy xuất dưới đây. "
            "Trích dẫn mã bản ghi (ví dụ TH-2026-01, BC-XXXXX) khi nêu thông tin, tuyệt đối không bịa thêm dữ liệu. "
            "Nếu chưa có đủ dữ liệu trong kho tri thức, hãy nói rõ và gợi ý bấm Đồng bộ dữ liệu AI.\n\n"
            f"SỐ LIỆU TRỰC TIẾP HỆ THỐNG: {dict(live_stats)}\n\n"
            f"CÁC BẢN GHI TÌNH HUỐNG TRUY XUẤT ĐƯỢC:\n{context_block}\n\n"
            f"CÂU HỎI CỦA ĐIỀU PHỐI VIÊN: {payload.question}"
        )

    answer = await generate_llm_answer(prompt)
    return {"answer": answer, "sources": sources, "stats": live_stats}


@router.get("/duplicates")
def scan_duplicate_reports(
    nguong: float = Query(0.80, ge=0.5, le=0.99),
    ban_kinh_met: float = Query(3000.0, gt=0),
    cua_so_phut: int = Query(180, gt=0),
):
    """Quét toàn bộ các báo cáo gần đây để phát hiện cặp báo cáo nghi trùng sự cố."""
    pairs = []
    seen = set()

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT bc.id, bc.ma_bao_cao, bc.ghi_chu, bc.thoi_gian_gui, d.ten_doi
                FROM bao_cao_cuu_tro bc
                JOIN doi_cap_cuu d ON d.id = bc.doi_id
                WHERE bc.embedding IS NOT NULL
                ORDER BY bc.thoi_gian_gui DESC
                LIMIT 30;
                """
            )
            recent = cur.fetchall()

            for rep in recent:
                cur.execute(
                    """
                    SELECT dup.*, b2.ghi_chu AS ghi_chu_2, d2.ten_doi AS ten_doi_2
                    FROM fn_phat_hien_bao_cao_trung_lap(%s, %s, %s, %s) dup
                    JOIN bao_cao_cuu_tro b2 ON b2.id = dup.bao_cao_tuong_dong_id
                    JOIN doi_cap_cuu d2 ON d2.id = dup.doi_id;
                    """,
                    (rep["id"], nguong, ban_kinh_met, cua_so_phut),
                )
                for m in cur.fetchall():
                    key = tuple(sorted([str(rep["id"]), str(m["bao_cao_tuong_dong_id"])]))
                    if key in seen:
                        continue
                    seen.add(key)
                    pairs.append(
                        {
                            "bao_cao_1_id": rep["id"],
                            "ma_bao_cao_1": rep["ma_bao_cao"],
                            "ten_doi_1": rep["ten_doi"],
                            "ghi_chu_1": rep["ghi_chu"],
                            "bao_cao_2_id": m["bao_cao_tuong_dong_id"],
                            "ma_bao_cao_2": m["ma_bao_cao"],
                            "ten_doi_2": m["ten_doi_2"],
                            "ghi_chu_2": m["ghi_chu_2"],
                            "do_tuong_dong": round(float(m["do_tuong_dong"]), 4),
                            "khoang_cach_met": round(float(m["khoang_cach_met"]), 1),
                        }
                    )

    pairs.sort(key=lambda x: x["do_tuong_dong"], reverse=True)
    return pairs