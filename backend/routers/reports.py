import csv
import io
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from psycopg.types.json import Jsonb

from db import get_conn
from ws_manager import ws_manager

router = APIRouter(prefix="/api", tags=["Module 4 - Báo cáo & Giám sát thời gian thực"])


# ---------- Pydantic Schemas ----------

class ReportCreate(BaseModel):
    mau_bao_cao_id: str
    doi_id: str
    nhiem_vu_id: Optional[str] = None
    khu_vuc_id: Optional[str] = None
    so_nguoi_so_cuu: int = Field(0, ge=0)
    so_ca_chuyen_vien: int = Field(0, ge=0)
    noi_dung_chi_tiet: dict = Field(default_factory=dict)
    ghi_chu: Optional[str] = None
    kinh_do: float = Field(..., ge=-180, le=180)
    vi_do: float = Field(..., ge=-90, le=90)


class ReportReviewUpdate(BaseModel):
    trang_thai_xu_ly: Literal["moi_tiep_nhan", "da_xem", "can_lam_ro"]
    phan_hoi_trung_tam: Optional[str] = None
class ReportClarifyReply(BaseModel):
    noi_dung_phan_hoi: str = Field(..., min_length=1)

def _build_report_filters(
    khu_vuc_id: Optional[str],
    mau_bao_cao_id: Optional[str],
    doi_id: Optional[str],
    trang_thai_xu_ly: Optional[str],
    khoang_thoi_gian: Optional[str],
):
    conditions = ["1=1"]
    params = []

    if khu_vuc_id:
        conditions.append("bc.khu_vuc_id = %s")
        params.append(khu_vuc_id)
    if mau_bao_cao_id:
        conditions.append("bc.mau_bao_cao_id = %s")
        params.append(mau_bao_cao_id)
    if doi_id:
        conditions.append("bc.doi_id = %s")
        params.append(doi_id)
    if trang_thai_xu_ly:
        conditions.append("bc.trang_thai_xu_ly = %s")
        params.append(trang_thai_xu_ly)

    now = datetime.now(timezone.utc)
    if khoang_thoi_gian == "today":
        conditions.append("bc.thoi_gian_gui::date = CURRENT_DATE")
    elif khoang_thoi_gian == "24h":
        conditions.append("bc.thoi_gian_gui >= %s")
        params.append(now - timedelta(hours=24))
    elif khoang_thoi_gian == "7d":
        conditions.append("bc.thoi_gian_gui >= %s")
        params.append(now - timedelta(days=7))

    return " AND ".join(conditions), params


# ---------- UC-13: Mẫu báo cáo & Gửi báo cáo ----------

@router.get("/report-templates")
def list_report_templates():
    """UC-13 (MH-16): Lấy 4 mẫu báo cáo tích hợp sẵn (tự bổ sung mẫu Kết thúc nhiệm vụ nếu chưa có)."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO mau_bao_cao (ma_mau, ten_i18n, cau_truc_truong, thu_tu_hien_thi)
                VALUES (
                    'MISSION_COMPLETE',
                    '{"vi": "Báo cáo kết thúc nhiệm vụ", "en": "Mission Completion Report"}'::jsonb,
                    '{"fields": [{"key": "muc_do_tinh_hinh", "type": "select", "options": ["on_dinh", "phuc_tap", "nguy_cap"]}, {"key": "de_xuat_tiep_theo", "type": "text"}]}'::jsonb,
                    4
                )
                ON CONFLICT (ma_mau) DO NOTHING;
                """
            )
            cur.execute(
                """
                SELECT id, ma_mau, ten_i18n, cau_truc_truong, thu_tu_hien_thi
                FROM mau_bao_cao
                WHERE dang_kich_hoat = TRUE
                ORDER BY thu_tu_hien_thi ASC;
                """
            )
            return cur.fetchall()


@router.post("/reports", status_code=201)
async def create_report(payload: ReportCreate):
    """UC-13 (MH-16): Đội cấp cứu nhập liệu nhanh và gửi báo cáo về Trung tâm điều phối."""
    ma_bc = f"BC-{uuid.uuid4().hex[:5].upper()}"
    with get_conn() as conn:
        with conn.cursor() as cur:
            nhiem_vu_id = payload.nhiem_vu_id
            khu_vuc_id = payload.khu_vuc_id

            if not khu_vuc_id and nhiem_vu_id:
                cur.execute(
                    "SELECT khu_vuc_id FROM nhiem_vu_dieu_phoi WHERE id = %s;",
                    (nhiem_vu_id,),
                )
                nv = cur.fetchone()
                if nv:
                    khu_vuc_id = nv["khu_vuc_id"]

            # 1. Tự gắn theo nhiệm vụ gần nhất của đội (ưu tiên nhiệm vụ đang làm)
            if not khu_vuc_id:
                cur.execute(
                    """
                    SELECT id, khu_vuc_id
                    FROM nhiem_vu_dieu_phoi
                    WHERE doi_id = %s
                    ORDER BY
                        CASE WHEN trang_thai NOT IN ('hoan_thanh', 'khong_the_tiep_can') THEN 0 ELSE 1 END ASC,
                        giao_luc DESC
                    LIMIT 1;
                    """,
                    (payload.doi_id,),
                )
                latest_nv = cur.fetchone()
                if latest_nv:
                    nhiem_vu_id = nhiem_vu_id or latest_nv["id"]
                    khu_vuc_id = latest_nv["khu_vuc_id"]

            # 2. Dự phòng PostGIS: nếu đội chưa từng có nhiệm vụ -> tự gắn khu vực thảm họa gần vị trí gửi nhất
            if not khu_vuc_id:
                cur.execute(
                    """
                    SELECT id
                    FROM khu_vuc_tham_hoa
                    WHERE trang_thai = 'dang_hoat_dong'
                    ORDER BY ST_Distance(
                        tam_tham_hoa::geography,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                    ) ASC
                    LIMIT 1;
                    """,
                    (payload.kinh_do, payload.vi_do),
                )
                nearest_kv = cur.fetchone()
                if nearest_kv:
                    khu_vuc_id = nearest_kv["id"]

            cur.execute(
                """
                INSERT INTO bao_cao_cuu_tro (
                    ma_bao_cao, mau_bao_cao_id, doi_id, nhiem_vu_id, khu_vuc_id,
                    so_nguoi_so_cuu, so_ca_chuyen_vien, noi_dung_chi_tiet,
                    ghi_chu, vi_tri_gui
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    %s, %s, %s,
                    %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                )
                RETURNING id, ma_bao_cao, trang_thai_xu_ly, thoi_gian_gui;
                """,
                (
                    ma_bc,
                    payload.mau_bao_cao_id,
                    payload.doi_id,
                    nhiem_vu_id,
                    khu_vuc_id,
                    payload.so_nguoi_so_cuu,
                    payload.so_ca_chuyen_vien,
                    Jsonb(payload.noi_dung_chi_tiet),
                    payload.ghi_chu,
                    payload.kinh_do,
                    payload.vi_do,
                ),
            )
            created = cur.fetchone()
    from routers.ai import embed_report_safe
    await embed_report_safe(str(created["id"]))
    await ws_manager.broadcast(
        
        "report_created",
        {"id": str(created["id"]), "ma_bao_cao": ma_bc, "doi_id": payload.doi_id},
    )
    return created


# ---------- UC-14: Giám sát thời gian thực, Tra cứu & Xuất báo cáo ----------

@router.get("/dashboard")
def get_realtime_dashboard():
    """UC-14 (MH-17): Tổng hợp chỉ số thời gian thực cho Trung tâm điều phối."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM v_dashboard_giam_sat_thoi_gian_thuc;")
            stats = dict(cur.fetchone() or {})

            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE trang_thai = 'dang_hoat_dong' AND muc_do_nghiem_trong >= 4) AS so_khu_vuc_nghiem_trong
                FROM khu_vuc_tham_hoa;
                """
            )
            stats.update(cur.fetchone() or {})

            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE trang_thai = 'dang_trien_khai' AND pham_vi = 'trong_nuoc') AS so_doi_trien_khai_trong_nuoc,
                    COUNT(*) FILTER (WHERE trang_thai = 'dang_trien_khai' AND pham_vi = 'ngoai_nuoc') AS so_doi_trien_khai_ngoai_nuoc
                FROM doi_cap_cuu;
                """
            )
            stats.update(cur.fetchone() or {})

            cur.execute(
                """
                SELECT
                    bc.id, bc.ma_bao_cao, bc.doi_id, d.ma_doi, d.ten_doi,
                    mb.ma_mau, mb.ten_i18n AS mau_ten_i18n,
                    kv.ten_khu_vuc,
                    bc.so_nguoi_so_cuu, bc.so_ca_chuyen_vien,
                    bc.trang_thai_xu_ly, bc.thoi_gian_gui
                FROM bao_cao_cuu_tro bc
                JOIN doi_cap_cuu d ON d.id = bc.doi_id
                JOIN mau_bao_cao mb ON mb.id = bc.mau_bao_cao_id
                LEFT JOIN khu_vuc_tham_hoa kv ON kv.id = bc.khu_vuc_id
                ORDER BY bc.thoi_gian_gui DESC
                LIMIT 10;
                """
            )
            latest_reports = cur.fetchall()

    return {"stats": stats, "latest_reports": latest_reports}


@router.get("/reports")
def list_reports(
    khu_vuc_id: Optional[str] = Query(None),
    mau_bao_cao_id: Optional[str] = Query(None),
    doi_id: Optional[str] = Query(None),
    trang_thai_xu_ly: Optional[str] = Query(None),
    khoang_thoi_gian: Optional[Literal["all", "today", "24h", "7d"]] = Query("all"),
):
    """UC-14 (MH-17): Tra cứu và lọc danh sách báo cáo cứu trợ."""
    where_sql, params = _build_report_filters(
        khu_vuc_id, mau_bao_cao_id, doi_id, trang_thai_xu_ly, khoang_thoi_gian
    )
    sql = f"""
        SELECT
            bc.id, bc.ma_bao_cao,
            bc.mau_bao_cao_id, mb.ma_mau, mb.ten_i18n AS mau_ten_i18n,
            bc.doi_id, d.ma_doi, d.ten_doi,
            bc.nhiem_vu_id, nv.ma_nhiem_vu,
            bc.khu_vuc_id, kv.ten_khu_vuc,
            bc.so_nguoi_so_cuu, bc.so_ca_chuyen_vien,
            bc.noi_dung_chi_tiet, bc.ghi_chu,
            ST_X(bc.vi_tri_gui) AS kinh_do, ST_Y(bc.vi_tri_gui) AS vi_do,
            bc.trang_thai_xu_ly, bc.phan_hoi_trung_tam,
            bc.thoi_gian_gui, bc.cap_nhat_luc
        FROM bao_cao_cuu_tro bc
        JOIN mau_bao_cao mb ON mb.id = bc.mau_bao_cao_id
        JOIN doi_cap_cuu d ON d.id = bc.doi_id
        LEFT JOIN nhiem_vu_dieu_phoi nv ON nv.id = bc.nhiem_vu_id
        LEFT JOIN khu_vuc_tham_hoa kv ON kv.id = bc.khu_vuc_id
        WHERE {where_sql}
        ORDER BY bc.thoi_gian_gui DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.patch("/reports/{report_id}/review")
async def review_report(report_id: str, payload: ReportReviewUpdate):
    """UC-14 A1 (MH-17): Điều phối viên đánh dấu đã xem (chốt báo cáo) hoặc gửi yêu cầu làm rõ về đội."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, ma_bao_cao, doi_id, trang_thai_xu_ly FROM bao_cao_cuu_tro WHERE id = %s FOR UPDATE;",
                (report_id,),
            )
            current = cur.fetchone()
            if not current:
                raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo")

            if current["trang_thai_xu_ly"] == "da_xem":
                raise HTTPException(
                    status_code=400,
                    detail="Báo cáo này đã được xác nhận 'Đã xem' và đóng xử lý.",
                )

            cur.execute(
                """
                UPDATE bao_cao_cuu_tro
                SET trang_thai_xu_ly = %s,
                    phan_hoi_trung_tam = COALESCE(%s, phan_hoi_trung_tam),
                    cap_nhat_luc = NOW()
                WHERE id = %s
                RETURNING id, ma_bao_cao, doi_id, trang_thai_xu_ly, phan_hoi_trung_tam, cap_nhat_luc;
                """,
                (payload.trang_thai_xu_ly, payload.phan_hoi_trung_tam, report_id),
            )
            updated = cur.fetchone()

    await ws_manager.broadcast(
        "report_updated",
        {
            "id": str(report_id),
            "ma_bao_cao": updated["ma_bao_cao"],
            "doi_id": str(updated["doi_id"]),
            "trang_thai_xu_ly": payload.trang_thai_xu_ly,
            "phan_hoi_trung_tam": updated["phan_hoi_trung_tam"],
            "action": "clarify_requested" if payload.trang_thai_xu_ly == "can_lam_ro" else "marked_reviewed",
        },
    )
    return updated


@router.patch("/reports/{report_id}/reply")
async def reply_report_clarification(report_id: str, payload: ReportClarifyReply):
    """Đội cấp cứu gửi phản hồi làm rõ trực tiếp lên báo cáo đang ở trạng thái 'can_lam_ro'."""
    reply_text = payload.noi_dung_phan_hoi.strip()
    if not reply_text:
        raise HTTPException(status_code=400, detail="Vui lòng nhập nội dung phản hồi làm rõ")

    now_iso = datetime.now(timezone.utc).isoformat()
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT bc.id, bc.ma_bao_cao, bc.doi_id, bc.trang_thai_xu_ly, bc.ghi_chu, d.ten_doi
                FROM bao_cao_cuu_tro bc
                JOIN doi_cap_cuu d ON d.id = bc.doi_id
                WHERE bc.id = %s
                FOR UPDATE OF bc;
                """,
                (report_id,),
            )
            current = cur.fetchone()
            if not current:
                raise HTTPException(status_code=404, detail="Không tìm thấy báo cáo")

            if current["trang_thai_xu_ly"] != "can_lam_ro":
                raise HTTPException(
                    status_code=400,
                    detail="Chỉ có thể phản hồi đối với báo cáo đang ở trạng thái 'Cần làm rõ'.",
                )

            old_note = (current["ghi_chu"] or "").strip()
            new_note = f"{old_note}\n[Phản hồi làm rõ]: {reply_text}" if old_note else f"[Phản hồi làm rõ]: {reply_text}"
            reply_meta = {"phan_hoi_doi": reply_text, "phan_hoi_doi_luc": now_iso}

            cur.execute(
                """
                UPDATE bao_cao_cuu_tro
                SET trang_thai_xu_ly = 'moi_tiep_nhan',
                    ghi_chu = %s,
                    noi_dung_chi_tiet = COALESCE(noi_dung_chi_tiet, '{}'::jsonb) || %s::jsonb,
                    cap_nhat_luc = NOW()
                WHERE id = %s
                RETURNING id, ma_bao_cao, doi_id, trang_thai_xu_ly, ghi_chu, noi_dung_chi_tiet, cap_nhat_luc;
                """,
                (new_note, Jsonb(reply_meta), report_id),
            )
            updated = cur.fetchone()

    from routers.ai import embed_report_safe
    await embed_report_safe(str(report_id))

    await ws_manager.broadcast(
        "report_updated",
        {
            "id": str(report_id),
            "ma_bao_cao": updated["ma_bao_cao"],
            "doi_id": str(updated["doi_id"]),
            "ten_doi": current["ten_doi"],
            "trang_thai_xu_ly": "moi_tiep_nhan",
            "noi_dung_phan_hoi": reply_text,
            "action": "team_replied",
        },
    )
    return updated


@router.get("/reports/export")
def export_reports_csv(
    khu_vuc_id: Optional[str] = Query(None),
    mau_bao_cao_id: Optional[str] = Query(None),
    doi_id: Optional[str] = Query(None),
    trang_thai_xu_ly: Optional[str] = Query(None),
    khoang_thoi_gian: Optional[Literal["all", "today", "24h", "7d"]] = Query("all"),
):
    """UC-14 (MH-17): Xuất tệp CSV tổng hợp báo cáo cứu trợ (hỗ trợ UTF-8 Excel)."""
    rows = list_reports(
        khu_vuc_id=khu_vuc_id,
        mau_bao_cao_id=mau_bao_cao_id,
        doi_id=doi_id,
        trang_thai_xu_ly=trang_thai_xu_ly,
        khoang_thoi_gian=khoang_thoi_gian,
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Mã báo cáo",
            "Thời gian gửi",
            "Mã đội",
            "Tên đội",
            "Mẫu báo cáo",
            "Khu vực thảm họa",
            "Số người sơ cứu",
            "Số ca chuyển viện",
            "Trạng thái xử lý",
            "Ghi chú",
            "Phản hồi trung tâm",
        ]
    )
    for r in rows:
        mau_ten = r["mau_ten_i18n"].get("vi", "") if isinstance(r["mau_ten_i18n"], dict) else ""
        writer.writerow(
            [
                r["ma_bao_cao"],
                r["thoi_gian_gui"].isoformat() if r["thoi_gian_gui"] else "",
                r["ma_doi"],
                r["ten_doi"],
                mau_ten,
                r["ten_khu_vuc"] or "",
                r["so_nguoi_so_cuu"],
                r["so_ca_chuyen_vien"],
                r["trang_thai_xu_ly"],
                r["ghi_chu"] or "",
                r["phan_hoi_trung_tam"] or "",
            ]
        )

    csv_bytes = output.getvalue().encode("utf-8-sig")
    return StreamingResponse(
        io.BytesIO(csv_bytes),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="bao_cao_cuu_tro.csv"'},
    )