import json
import uuid
from datetime import datetime
from typing import Literal, Optional
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from psycopg.types.json import Jsonb

from db import get_conn
from ws_manager import ws_manager

router = APIRouter(prefix="/api", tags=["Module 3 - Điều hành, Bản đồ & Phối hợp"])


# ---------- Pydantic Schemas ----------

class DisasterCreate(BaseModel):
    ma_khu_vuc: Optional[str] = None
    ten_khu_vuc: str = Field(..., min_length=1)
    loai_tham_hoa_id: str
    muc_do_nghiem_trong: int = Field(3, ge=1, le=5)
    so_nan_nhan_uoc_tinh: int = Field(0, ge=0)
    mo_ta_tiep_can: Optional[str] = None
    trang_thai: Literal["dang_hoat_dong", "on_dinh", "ket_thuc"] = "dang_hoat_dong"
    kinh_do: float = Field(..., ge=-180, le=180)
    vi_do: float = Field(..., ge=-90, le=90)
    vung_anh_huong_geojson: Optional[dict] = None
    ban_kinh_met: Optional[float] = Field(None, gt=0)


class DisasterUpdate(BaseModel):
    ten_khu_vuc: Optional[str] = None
    loai_tham_hoa_id: Optional[str] = None
    muc_do_nghiem_trong: Optional[int] = Field(None, ge=1, le=5)
    so_nan_nhan_uoc_tinh: Optional[int] = Field(None, ge=0)
    mo_ta_tiep_can: Optional[str] = None
    trang_thai: Optional[Literal["dang_hoat_dong", "on_dinh", "ket_thuc"]] = None
    kinh_do: Optional[float] = Field(None, ge=-180, le=180)
    vi_do: Optional[float] = Field(None, ge=-90, le=90)
    vung_anh_huong_geojson: Optional[dict] = None
    ban_kinh_met: Optional[float] = Field(None, gt=0)


class DeployMissionsCreate(BaseModel):
    khu_vuc_id: str
    doi_ids: list[str] = Field(..., min_length=1)
    chi_thi_nhiem_vu: str = Field(..., min_length=1)
    diem_tiep_can_kinh_do: Optional[float] = Field(None, ge=-180, le=180)
    diem_tiep_can_vi_do: Optional[float] = Field(None, ge=-90, le=90)


class MissionStatusUpdate(BaseModel):
    trang_thai: Literal[
        "da_giao",
        "da_tiep_nhan",
        "dang_di_chuyen",
        "dang_tac_nghiep",
        "hoan_thanh",
        "khong_the_tiep_can",
    ]
    ly_do_tro_ngai: Optional[str] = None


class HospitalCreate(BaseModel):
    ma_co_so: Optional[str] = None
    ten_co_so: str = Field(..., min_length=1)
    loai_co_so: Literal["benh_vien", "tram_y_te", "co_so_y_te_khac"] = "benh_vien"
    dia_chi: Optional[str] = None
    so_dien_thoai: Optional[str] = None
    tong_giuong_cap_cuu: int = Field(20, ge=0)
    giuong_trong: int = Field(10, ge=0)
    chuyen_khoa_tiep_nhan: list[str] = []
    trang_thai_tiep_nhan: Literal[
        "san_sang", "han_che", "qua_tai", "ngung_hoat_dong"
    ] = "san_sang"
    kinh_do: float = Field(..., ge=-180, le=180)
    vi_do: float = Field(..., ge=-90, le=90)


class HospitalUpdate(BaseModel):
    ten_co_so: Optional[str] = None
    loai_co_so: Optional[Literal["benh_vien", "tram_y_te", "co_so_y_te_khac"]] = None
    dia_chi: Optional[str] = None
    so_dien_thoai: Optional[str] = None
    tong_giuong_cap_cuu: Optional[int] = Field(None, ge=0)
    giuong_trong: Optional[int] = Field(None, ge=0)
    chuyen_khoa_tiep_nhan: Optional[list[str]] = None
    trang_thai_tiep_nhan: Optional[
        Literal["san_sang", "han_che", "qua_tai", "ngung_hoat_dong"]
    ] = None
    kinh_do: Optional[float] = Field(None, ge=-180, le=180)
    vi_do: Optional[float] = Field(None, ge=-90, le=90)


class ConnectionCreate(BaseModel):
    nhiem_vu_id: Optional[str] = None
    doi_id: str
    co_so_y_te_id: str
    so_nan_nhan: int = Field(1, gt=0)
    muc_do_khan_cap: Literal["nguy_kich", "khan_cap", "trung_binh", "nhe"] = "khan_cap"
    tinh_trang_so_bo: Optional[str] = None
    yeu_cau_chuan_bi: Optional[str] = None
    eta_phut: Optional[int] = Field(15, ge=1)


class ConnectionStatusUpdate(BaseModel):
    trang_thai_tiep_nhan: Literal[
        "cho_xac_nhan", "san_sang_tiep_nhan", "da_tiep_nhan", "chuyen_huong"
    ]
    ghi_chu_benh_vien: Optional[str] = None


class SupportCoordinationCreate(BaseModel):
    nhiem_vu_id: Optional[str] = None
    khu_vuc_id: str
    doi_yeu_cau_id: Optional[str] = None
    luc_luong_ho_tro_id: str
    noi_dung_yeu_cau: str = Field(..., min_length=1)
    kinh_do: float = Field(..., ge=-180, le=180)
    vi_do: float = Field(..., ge=-90, le=90)


class TrafficIncidentCreate(BaseModel):
    canh_giao_thong_id: int
    khu_vuc_id: Optional[str] = None
    doi_bao_cao_id: Optional[str] = None
    loai_su_co: Literal[
        "han_che_luu_thong", "ngap_lut", "sat_lo", "hu_hong_cau", "bi_chia_cat"
    ]
    he_so_cham: float = Field(2.0, ge=1.0)
    cho_phep_xe_cuu_thuong: bool = False
    mo_ta: Optional[str] = None
    kinh_do: Optional[float] = Field(None, ge=-180, le=180)
    vi_do: Optional[float] = Field(None, ge=-90, le=90)


# ---------- Quy tắc chuyển trạng thái tuần tự cho Nhiệm vụ ----------

MISSION_ALLOWED_TRANSITIONS = {
    "da_giao": {"da_tiep_nhan", "khong_the_tiep_can"},
    "da_tiep_nhan": {"dang_di_chuyen", "khong_the_tiep_can"},
    "dang_di_chuyen": {"dang_tac_nghiep", "khong_the_tiep_can"},
    "dang_tac_nghiep": {"hoan_thanh", "khong_the_tiep_can"},
    "hoan_thanh": set(),
    "khong_the_tiep_can": set(),
}

MISSION_STATUS_LABELS = {
    "da_giao": "Đã giao (chưa tiếp nhận)",
    "da_tiep_nhan": "Đã tiếp nhận",
    "dang_di_chuyen": "Đang đến",
    "dang_tac_nghiep": "Đã đến hiện trường",
    "hoan_thanh": "Hoàn thành",
    "khong_the_tiep_can": "Không thể tiếp cận",
}


# ---------- UC-08 & UC-09: Loại thảm họa, Khu vực thảm họa & Lớp bản đồ ----------

@router.get("/disaster-types")
def list_disaster_types():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, ma_loai, ten_i18n, bieu_tuong
                FROM dm_loai_tham_hoa
                WHERE dang_hoat_dong = TRUE
                ORDER BY ma_loai;
                """
            )
            return cur.fetchall()


@router.get("/disasters")
def list_disasters(trang_thai: Optional[str] = Query(None)):
    conditions = ["1=1"]
    params = []
    if trang_thai:
        conditions.append("kv.trang_thai = %s")
        params.append(trang_thai)

    sql = f"""
        SELECT
            kv.id, kv.ma_khu_vuc, kv.ten_khu_vuc,
            kv.loai_tham_hoa_id, lt.ma_loai, lt.ten_i18n AS loai_ten_i18n, lt.bieu_tuong,
            kv.muc_do_nghiem_trong, kv.so_nan_nhan_uoc_tinh,
            kv.mo_ta_tiep_can, kv.trang_thai,
            ST_X(kv.tam_tham_hoa) AS kinh_do,
            ST_Y(kv.tam_tham_hoa) AS vi_do,
            ST_AsGeoJSON(kv.vung_anh_huong)::jsonb AS vung_anh_huong_geojson,
            kv.phat_sinh_luc, kv.cap_nhat_luc
        FROM khu_vuc_tham_hoa kv
        JOIN dm_loai_tham_hoa lt ON lt.id = kv.loai_tham_hoa_id
        WHERE {' AND '.join(conditions)}
        ORDER BY kv.muc_do_nghiem_trong DESC, kv.phat_sinh_luc DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.post("/disasters", status_code=201)
async def create_disaster(payload: DisasterCreate):
    """UC-08 (MH-09): Khai báo khu vực thảm họa (Point tâm + Polygon hoặc vùng bán kính)."""
    ma_kv = payload.ma_khu_vuc or f"TH-{uuid.uuid4().hex[:5].upper()}"
    with get_conn() as conn:
        with conn.cursor() as cur:
            polygon_sql = "NULL"
            poly_params = []

            if payload.vung_anh_huong_geojson:
                geojson_str = json.dumps(payload.vung_anh_huong_geojson)
                cur.execute(
                    "SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)) AS valid;",
                    (geojson_str,),
                )
                if not cur.fetchone()["valid"]:
                    raise HTTPException(
                        status_code=400,
                        detail="Đa giác vùng ảnh hưởng không hợp lệ (bị tự cắt hoặc lỗi hình học ST_IsValid)",
                    )
                polygon_sql = "ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)"
                poly_params.append(geojson_str)
            elif payload.ban_kinh_met:
                polygon_sql = "ST_SetSRID(ST_Buffer(ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s)::geometry, 4326)"
                poly_params.extend([payload.kinh_do, payload.vi_do, payload.ban_kinh_met])

            cur.execute(
                f"""
                INSERT INTO khu_vuc_tham_hoa (
                    ma_khu_vuc, ten_khu_vuc, loai_tham_hoa_id,
                    muc_do_nghiem_trong, so_nan_nhan_uoc_tinh,
                    mo_ta_tiep_can, trang_thai, tam_tham_hoa, vung_anh_huong
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                    {polygon_sql}
                )
                RETURNING id, ma_khu_vuc, ten_khu_vuc, trang_thai,
                          ST_AsGeoJSON(vung_anh_huong)::jsonb AS vung_anh_huong_geojson;
                """,
                [
                    ma_kv, payload.ten_khu_vuc, payload.loai_tham_hoa_id,
                    payload.muc_do_nghiem_trong, payload.so_nan_nhan_uoc_tinh,
                    payload.mo_ta_tiep_can, payload.trang_thai,
                    payload.kinh_do, payload.vi_do,
                    *poly_params,
                ],
            )
            created = cur.fetchone()

    await ws_manager.broadcast("disaster_created", {"id": str(created["id"])})
    return created


@router.put("/disasters/{disaster_id}")
async def update_disaster(disaster_id: str, payload: DisasterUpdate):
    """UC-08 A1 (MH-09): Cập nhật ranh giới, mức độ hoặc tình trạng khu vực thảm họa."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, ST_X(tam_tham_hoa) AS lon, ST_Y(tam_tham_hoa) AS lat FROM khu_vuc_tham_hoa WHERE id = %s;",
                (disaster_id,),
            )
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Không tìm thấy khu vực thảm họa")

            set_parts = []
            params = []

            for field in (
                "ten_khu_vuc",
                "loai_tham_hoa_id",
                "muc_do_nghiem_trong",
                "so_nan_nhan_uoc_tinh",
                "mo_ta_tiep_can",
                "trang_thai",
            ):
                val = getattr(payload, field)
                if val is not None:
                    set_parts.append(f"{field} = %s")
                    params.append(val)

            lon = payload.kinh_do if payload.kinh_do is not None else existing["lon"]
            lat = payload.vi_do if payload.vi_do is not None else existing["lat"]
            if payload.kinh_do is not None and payload.vi_do is not None:
                set_parts.append("tam_tham_hoa = ST_SetSRID(ST_MakePoint(%s, %s), 4326)")
                params.extend([lon, lat])

            if payload.vung_anh_huong_geojson is not None:
                geojson_str = json.dumps(payload.vung_anh_huong_geojson)
                cur.execute(
                    "SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)) AS valid;",
                    (geojson_str,),
                )
                if not cur.fetchone()["valid"]:
                    raise HTTPException(status_code=400, detail="Đa giác vùng ảnh hưởng không hợp lệ (ST_IsValid)")
                set_parts.append("vung_anh_huong = ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)")
                params.append(geojson_str)
            elif payload.ban_kinh_met is not None:
                set_parts.append(
                    "vung_anh_huong = ST_SetSRID(ST_Buffer(ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s)::geometry, 4326)"
                )
                params.extend([lon, lat, payload.ban_kinh_met])

            if not set_parts:
                raise HTTPException(status_code=400, detail="Không có dữ liệu cần cập nhật")

            params.append(disaster_id)
            cur.execute(
                f"""
                UPDATE khu_vuc_tham_hoa
                SET {', '.join(set_parts)}
                WHERE id = %s
                RETURNING id, ma_khu_vuc, ten_khu_vuc, muc_do_nghiem_trong, trang_thai, cap_nhat_luc;
                """,
                params,
            )
            updated = cur.fetchone()

    await ws_manager.broadcast("disaster_updated", {"id": str(disaster_id)})
    return updated


@router.get("/map/layers")
def get_map_layers(trang_thai: Optional[str] = Query(None)):
    """UC-09 (MH-10): Xuất toàn bộ lớp dữ liệu GeoJSON cho bản đồ OpenStreetMap."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            if trang_thai:
                cur.execute(
                    "SELECT * FROM v_lop_ban_do_tong_hop WHERE trang_thai = %s;",
                    (trang_thai,),
                )
            else:
                cur.execute("SELECT * FROM v_lop_ban_do_tong_hop;")
            core_layers = cur.fetchall()

            cur.execute("SELECT * FROM v_ban_do_su_co_giao_thong;")
            traffic_incidents = cur.fetchall()

            cur.execute(
                """
                SELECT id, ma_kho, ten_kho, dia_chi,
                       ST_AsGeoJSON(vi_tri)::jsonb AS geojson
                FROM kho_tai_nguyen
                WHERE dang_hoat_dong = TRUE;
                """
            )
            warehouses = cur.fetchall()

            cur.execute(
                """
                SELECT id, ma_luc_luong, ten_luc_luong, loai_ho_tro, trang_thai,
                       ST_AsGeoJSON(vi_tri)::jsonb AS geojson
                FROM luc_luong_ho_tro;
                """
            )
            support_forces = cur.fetchall()

    return {
        "layers": core_layers,
        "traffic_incidents": traffic_incidents,
        "warehouses": warehouses,
        "support_forces": support_forces,
    }


@router.get("/map/snapshot")
def get_map_snapshot(thoi_diem: datetime = Query(..., description="ISO timestamp, vd: 2026-12-14T10:00:00+07:00")):
    """Tái hiện trạng thái bản đồ tại một thời điểm quá khứ (Time-Travel Snapshot)."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM fn_ban_do_tai_thoi_diem(%s);", (thoi_diem,))
            return cur.fetchall()


# ---------- UC-10: Tìm đội tối ưu (PostGIS + pgRouting) & Nhiệm vụ điều phối ----------

@router.get("/disasters/{disaster_id}/optimal-teams")
def find_optimal_teams(
    disaster_id: str,
    ban_kinh_km: float = Query(15.0, gt=0),
    ma_ky_nang: Optional[str] = Query(None),
    min_nhan_luc: int = Query(0, ge=0),
    thiet_bi: Optional[str] = Query(None),
):
    """UC-10 (MH-11): Gợi ý đội cấp cứu tối ưu theo PostGIS & pgRouting (có kiểm tra vùng phủ đồ thị + dự phòng thời gian)."""
    ban_kinh_met = ban_kinh_km * 1000.0
    max_snap_met = 1500.0  # Khoảng cách tối đa (m) tới cạnh giao thông gần nhất

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH disaster_info AS (
                    SELECT
                        kv.id,
                        COALESCE(
                            (SELECT MIN(ST_Distance(c.hinh_hoc::geography, kv.tam_tham_hoa::geography))
                             FROM canh_giao_thong c),
                            999999
                        ) AS disaster_snap_met
                    FROM khu_vuc_tham_hoa kv
                    WHERE kv.id = %s
                ),
                pg_teams AS (
                    SELECT * FROM fn_tim_doi_cap_cuu_toi_uu(%s, %s, %s)
                ),
                road_teams AS (
                    SELECT doi_id, thoi_gian_di_chuyen_giay
                    FROM fn_tim_doi_cap_cuu_theo_duong_bo(%s, %s)
                ),
                enriched AS (
                    SELECT
                        p.doi_id, p.ma_doi, p.ten_doi, p.pham_vi,
                        p.tong_nhan_luc, p.khoang_cach_met, p.nam_trong_vung,
                        d.trang_thai,
                        ST_X(d.vi_tri) AS kinh_do,
                        ST_Y(d.vi_tri) AS vi_do,
                        r.thoi_gian_di_chuyen_giay AS road_giay,
                        di.disaster_snap_met,
                        COALESCE(
                            (SELECT MIN(ST_Distance(c.hinh_hoc::geography, d.vi_tri::geography))
                             FROM canh_giao_thong c),
                            999999
                        ) AS team_snap_met
                    FROM pg_teams p
                    CROSS JOIN disaster_info di
                    JOIN doi_cap_cuu d ON d.id = p.doi_id
                    LEFT JOIN road_teams r ON r.doi_id = p.doi_id
                    WHERE p.tong_nhan_luc >= %s
                      AND (
                          %s::text IS NULL
                          OR EXISTS (
                              SELECT 1 FROM thiet_bi_vat_tu_doi tb
                              WHERE tb.doi_id = p.doi_id
                                AND tb.so_luong_kha_dung > 0
                                AND (
                                    tb.ten_i18n->>'vi' ILIKE %s
                                    OR tb.ten_i18n->>'en' ILIKE %s
                                )
                          )
                      )
                ),
                ranked AS (
                    SELECT
                        doi_id, ma_doi, ten_doi, pham_vi,
                        tong_nhan_luc, khoang_cach_met, nam_trong_vung,
                        trang_thai, kinh_do, vi_do,
                        CASE
                            WHEN road_giay IS NOT NULL
                                 AND road_giay > 0
                                 AND disaster_snap_met <= %s
                                 AND team_snap_met <= %s
                                 AND road_giay >= (khoang_cach_met / 20.0)
                            THEN road_giay
                            ELSE GREATEST(60.0, ROUND((khoang_cach_met * 1.3 / 8.333)::numeric, 0)::double precision)
                        END AS thoi_gian_di_chuyen_giay,
                        NOT (
                            road_giay IS NOT NULL
                            AND road_giay > 0
                            AND disaster_snap_met <= %s
                            AND team_snap_met <= %s
                            AND road_giay >= (khoang_cach_met / 20.0)
                        ) AS la_thoi_gian_uoc_luong
                    FROM enriched
                )
                SELECT *
                FROM ranked
                ORDER BY
                    CASE WHEN trang_thai = 'san_sang' THEN 0 ELSE 1 END ASC,
                    thoi_gian_di_chuyen_giay ASC,
                    khoang_cach_met ASC,
                    tong_nhan_luc DESC;
                """,
                (
                    disaster_id,
                    disaster_id, ban_kinh_met, ma_ky_nang or None,
                    disaster_id, ban_kinh_met,
                    min_nhan_luc,
                    thiet_bi or None,
                    f"%{thiet_bi}%" if thiet_bi else None,
                    f"%{thiet_bi}%" if thiet_bi else None,
                    max_snap_met, max_snap_met,
                    max_snap_met, max_snap_met,
                ),
            )
            return cur.fetchall()


@router.get("/missions")
def list_missions(
    doi_id: Optional[str] = Query(None),
    khu_vuc_id: Optional[str] = Query(None),
    trang_thai: Optional[str] = Query(None),
):
    """UC-10 (MH-12): Danh sách nhiệm vụ điều phối."""
    conditions = ["1=1"]
    params = []
    if doi_id:
        conditions.append("nv.doi_id = %s")
        params.append(doi_id)
    if khu_vuc_id:
        conditions.append("nv.khu_vuc_id = %s")
        params.append(khu_vuc_id)
    if trang_thai:
        conditions.append("nv.trang_thai = %s")
        params.append(trang_thai)

    sql = f"""
        SELECT
            nv.id, nv.ma_nhiem_vu, nv.khu_vuc_id, kv.ma_khu_vuc, kv.ten_khu_vuc,
            kv.muc_do_nghiem_trong,
            ST_X(kv.tam_tham_hoa) AS khu_vuc_kinh_do, ST_Y(kv.tam_tham_hoa) AS khu_vuc_vi_do,
            ST_AsGeoJSON(kv.vung_anh_huong)::jsonb AS vung_anh_huong_geojson,
            nv.doi_id, d.ma_doi, d.ten_doi,
            ST_X(d.vi_tri) AS doi_kinh_do, ST_Y(d.vi_tri) AS doi_vi_do,
            nv.chi_thi_nhiem_vu,
            ST_X(nv.diem_tiep_can) AS tiep_can_kinh_do,
            ST_Y(nv.diem_tiep_can) AS tiep_can_vi_do,
            nv.khoang_cach_uoc_tinh_met, nv.trang_thai, nv.ly_do_tro_ngai,
            nv.giao_luc, nv.tiep_nhan_luc, nv.hoan_thanh_luc, nv.cap_nhat_luc
        FROM nhiem_vu_dieu_phoi nv
        JOIN khu_vuc_tham_hoa kv ON kv.id = nv.khu_vuc_id
        JOIN doi_cap_cuu d ON d.id = nv.doi_id
        WHERE {' AND '.join(conditions)}
        ORDER BY nv.giao_luc DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.post("/missions", status_code=201)
async def deploy_missions(payload: DeployMissionsCreate):
    """UC-10 (MH-11): Phát lệnh triển khai 1 hoặc nhiều đội tới khu vực thảm họa."""
    created_missions = []
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, ST_X(tam_tham_hoa) AS lon, ST_Y(tam_tham_hoa) AS lat FROM khu_vuc_tham_hoa WHERE id = %s;",
                (payload.khu_vuc_id,),
            )
            kv = cur.fetchone()
            if not kv:
                raise HTTPException(status_code=404, detail="Không tìm thấy khu vực thảm họa")

            lon = payload.diem_tiep_can_kinh_do if payload.diem_tiep_can_kinh_do is not None else kv["lon"]
            lat = payload.diem_tiep_can_vi_do if payload.diem_tiep_can_vi_do is not None else kv["lat"]

            for doi_id in payload.doi_ids:
                cur.execute(
                    """
                    SELECT id,
                           ROUND(ST_Distance(vi_tri::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)::numeric, 2)::double precision AS dist
                    FROM doi_cap_cuu
                    WHERE id = %s;
                    """,
                    (lon, lat, doi_id),
                )
                team = cur.fetchone()
                if not team:
                    raise HTTPException(status_code=404, detail=f"Không tìm thấy đội {doi_id}")

                ma_nv = f"NV-{uuid.uuid4().hex[:5].upper()}"
                cur.execute(
                    """
                    INSERT INTO nhiem_vu_dieu_phoi (
                        ma_nhiem_vu, khu_vuc_id, doi_id, chi_thi_nhiem_vu,
                        diem_tiep_can, khoang_cach_uoc_tinh_met, trang_thai
                    )
                    VALUES (
                        %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, 'da_giao'
                    )
                    RETURNING id, ma_nhiem_vu, doi_id, trang_thai;
                    """,
                    (ma_nv, payload.khu_vuc_id, doi_id, payload.chi_thi_nhiem_vu, lon, lat, team["dist"]),
                )
                created_missions.append(cur.fetchone())

                cur.execute(
                    "UPDATE doi_cap_cuu SET trang_thai = 'dang_trien_khai' WHERE id = %s;",
                    (doi_id,),
                )

    await ws_manager.broadcast(
        "mission_deployed",
        {"khu_vuc_id": payload.khu_vuc_id, "missions": [str(m["id"]) for m in created_missions]},
    )
    return created_missions


@router.patch("/missions/{mission_id}/status")
async def update_mission_status(mission_id: str, payload: MissionStatusUpdate):
    """UC-10 (MH-12): Đội cấp cứu cập nhật tiến trình nhiệm vụ theo đúng trình tự (chặn nhảy cóc)."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, trang_thai FROM nhiem_vu_dieu_phoi WHERE id = %s FOR UPDATE;",
                (mission_id,),
            )
            current = cur.fetchone()
            if not current:
                raise HTTPException(status_code=404, detail="Không tìm thấy nhiệm vụ")

            cur_status = current["trang_thai"]
            if payload.trang_thai == cur_status:
                raise HTTPException(
                    status_code=400,
                    detail=f"Nhiệm vụ hiện đang ở trạng thái '{MISSION_STATUS_LABELS.get(cur_status, cur_status)}'.",
                )

            allowed_next = MISSION_ALLOWED_TRANSITIONS.get(cur_status, set())
            if payload.trang_thai not in allowed_next:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Không thể chuyển từ '{MISSION_STATUS_LABELS.get(cur_status, cur_status)}' "
                        f"sang '{MISSION_STATUS_LABELS.get(payload.trang_thai, payload.trang_thai)}'. "
                        "Vui lòng thực hiện đúng trình tự: Tiếp nhận → Đang đến → Đã đến → Hoàn thành."
                    ),
                )

            extra_set = []
            if payload.trang_thai == "da_tiep_nhan":
                extra_set.append("tiep_nhan_luc = COALESCE(tiep_nhan_luc, NOW())")
            elif payload.trang_thai == "hoan_thanh":
                extra_set.append("hoan_thanh_luc = NOW()")

            extra_sql = (", " + ", ".join(extra_set)) if extra_set else ""
            cur.execute(
                f"""
                UPDATE nhiem_vu_dieu_phoi
                SET trang_thai = %s,
                    ly_do_tro_ngai = COALESCE(%s, ly_do_tro_ngai)
                    {extra_sql}
                WHERE id = %s
                RETURNING id, ma_nhiem_vu, doi_id, trang_thai, cap_nhat_luc;
                """,
                (payload.trang_thai, payload.ly_do_tro_ngai, mission_id),
            )
            updated = cur.fetchone()

            if payload.trang_thai == "hoan_thanh":
                cur.execute(
                    """
                    SELECT COUNT(*) AS active_cnt
                    FROM nhiem_vu_dieu_phoi
                    WHERE doi_id = %s
                      AND trang_thai NOT IN ('hoan_thanh', 'khong_the_tiep_can');
                    """,
                    (updated["doi_id"],),
                )
                if cur.fetchone()["active_cnt"] == 0:
                    cur.execute(
                        "UPDATE doi_cap_cuu SET trang_thai = 'san_sang' WHERE id = %s;",
                        (updated["doi_id"],),
                    )

    await ws_manager.broadcast(
        "mission_updated",
        {"id": str(mission_id), "trang_thai": payload.trang_thai},
    )
    return updated


# ---------- UC-12 & UC-11: Cơ sở y tế, Kết nối chuyển viện & Lực lượng hỗ trợ ----------

@router.get("/hospitals")
def list_hospitals():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id, ma_co_so, ten_co_so, loai_co_so, dia_chi, so_dien_thoai,
                    tong_giuong_cap_cuu, giuong_trong, chuyen_khoa_tiep_nhan,
                    trang_thai_tiep_nhan,
                    ST_X(vi_tri) AS kinh_do, ST_Y(vi_tri) AS vi_do,
                    cap_nhat_luc
                FROM co_so_y_te
                ORDER BY ten_co_so;
                """
            )
            return cur.fetchall()


@router.get("/hospitals/nearby")
def find_nearby_hospitals(
    kinh_do: float = Query(..., ge=-180, le=180),
    vi_do: float = Query(..., ge=-90, le=90),
    so_nan_nhan: int = Query(1, ge=1),
    ban_kinh_km: float = Query(50.0, gt=0),
    only_available: bool = Query(False),
):
    """UC-11 (MH-13): Liệt kê bệnh viện/trạm y tế gần nhất bằng PostGIS (kèm gợi ý khi quá tải)."""
    ban_kinh_met = ban_kinh_km * 1000.0
    with get_conn() as conn:
        with conn.cursor() as cur:
            if only_available:
                cur.execute(
                    "SELECT * FROM fn_tim_co_so_y_te_gan_nhat(%s, %s, %s, %s);",
                    (kinh_do, vi_do, so_nan_nhan, ban_kinh_met),
                )
                return cur.fetchall()

            cur.execute(
                """
                SELECT
                    c.id AS co_so_id, c.ma_co_so, c.ten_co_so, c.loai_co_so,
                    c.giuong_trong, c.tong_giuong_cap_cuu, c.trang_thai_tiep_nhan,
                    c.chuyen_khoa_tiep_nhan AS chuyen_khoa,
                    ST_X(c.vi_tri) AS kinh_do, ST_Y(c.vi_tri) AS vi_do,
                    ROUND(ST_Distance(c.vi_tri::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography)::numeric, 2)::double precision AS khoang_cach_met,
                    (c.trang_thai_tiep_nhan IN ('san_sang', 'han_che') AND c.giuong_trong >= %s) AS kha_dung
                FROM co_so_y_te c
                WHERE ST_DWithin(c.vi_tri::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s)
                ORDER BY khoang_cach_met ASC;
                """,
                (kinh_do, vi_do, so_nan_nhan, kinh_do, vi_do, ban_kinh_met),
            )
            return cur.fetchall()


@router.post("/hospitals", status_code=201)
async def create_hospital(payload: HospitalCreate):
    """UC-12 (MH-15): Khai báo cơ sở y tế mới."""
    ma_cs = payload.ma_co_so or f"CSYT-{uuid.uuid4().hex[:4].upper()}"
    tong_giuong = max(payload.tong_giuong_cap_cuu, payload.giuong_trong)
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO co_so_y_te (
                    ma_co_so, ten_co_so, loai_co_so, dia_chi, so_dien_thoai,
                    tong_giuong_cap_cuu, giuong_trong, chuyen_khoa_tiep_nhan,
                    trang_thai_tiep_nhan, vi_tri
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s, %s, %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                )
                RETURNING id, ma_co_so, ten_co_so, giuong_trong, trang_thai_tiep_nhan;
                """,
                (
                    ma_cs, payload.ten_co_so, payload.loai_co_so, payload.dia_chi,
                    payload.so_dien_thoai, tong_giuong, payload.giuong_trong,
                    Jsonb(payload.chuyen_khoa_tiep_nhan), payload.trang_thai_tiep_nhan,
                    payload.kinh_do, payload.vi_do,
                ),
            )
            created = cur.fetchone()

    await ws_manager.broadcast("hospital_updated", {"id": str(created["id"])})
    return created


@router.put("/hospitals/{hospital_id}")
async def update_hospital(hospital_id: str, payload: HospitalUpdate):
    """UC-12 (MH-15): Cập nhật vị trí, giường trống, chuyên khoa và trạng thái tiếp nhận."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, tong_giuong_cap_cuu FROM co_so_y_te WHERE id = %s;",
                (hospital_id,),
            )
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Không tìm thấy cơ sở y tế")

            set_parts = []
            params = []
            for field in ("ten_co_so", "loai_co_so", "dia_chi", "so_dien_thoai", "trang_thai_tiep_nhan"):
                val = getattr(payload, field)
                if val is not None:
                    set_parts.append(f"{field} = %s")
                    params.append(val)

            if payload.chuyen_khoa_tiep_nhan is not None:
                set_parts.append("chuyen_khoa_tiep_nhan = %s")
                params.append(Jsonb(payload.chuyen_khoa_tiep_nhan))

            new_tong = payload.tong_giuong_cap_cuu if payload.tong_giuong_cap_cuu is not None else existing["tong_giuong_cap_cuu"]
            if payload.giuong_trong is not None:
                if payload.giuong_trong > new_tong:
                    new_tong = payload.giuong_trong
                set_parts.append("tong_giuong_cap_cuu = %s")
                params.append(new_tong)
                set_parts.append("giuong_trong = %s")
                params.append(payload.giuong_trong)
            elif payload.tong_giuong_cap_cuu is not None:
                set_parts.append("tong_giuong_cap_cuu = %s")
                params.append(new_tong)

            if payload.kinh_do is not None and payload.vi_do is not None:
                set_parts.append("vi_tri = ST_SetSRID(ST_MakePoint(%s, %s), 4326)")
                params.extend([payload.kinh_do, payload.vi_do])

            if not set_parts:
                raise HTTPException(status_code=400, detail="Không có dữ liệu cần cập nhật")

            params.append(hospital_id)
            cur.execute(
                f"""
                UPDATE co_so_y_te
                SET {', '.join(set_parts)}
                WHERE id = %s
                RETURNING id, ma_co_so, ten_co_so, tong_giuong_cap_cuu, giuong_trong,
                          trang_thai_tiep_nhan, ST_X(vi_tri) AS kinh_do, ST_Y(vi_tri) AS vi_do, cap_nhat_luc;
                """,
                params,
            )
            updated = cur.fetchone()

    await ws_manager.broadcast("hospital_updated", {"id": str(hospital_id)})
    return updated


@router.get("/connections")
def list_connections(
    doi_id: Optional[str] = Query(None),
    co_so_y_te_id: Optional[str] = Query(None),
    trang_thai: Optional[str] = Query(None),
):
    """UC-11 (MH-13 & MH-14): Danh sách ca kết nối chuyển viện."""
    conditions = ["1=1"]
    params = []
    if doi_id:
        conditions.append("kn.doi_id = %s")
        params.append(doi_id)
    if co_so_y_te_id:
        conditions.append("kn.co_so_y_te_id = %s")
        params.append(co_so_y_te_id)
    if trang_thai:
        conditions.append("kn.trang_thai_tiep_nhan = %s")
        params.append(trang_thai)

    sql = f"""
        SELECT
            kn.id, kn.ma_ket_noi, kn.nhiem_vu_id,
            kn.doi_id, d.ma_doi, d.ten_doi,
            ST_X(d.vi_tri) AS doi_kinh_do, ST_Y(d.vi_tri) AS doi_vi_do,
            kn.co_so_y_te_id, cs.ten_co_so,
            ST_X(cs.vi_tri) AS csyt_kinh_do, ST_Y(cs.vi_tri) AS csyt_vi_do,
            kn.so_nan_nhan, kn.muc_do_khan_cap, kn.tinh_trang_so_bo,
            kn.yeu_cau_chuan_bi, kn.thoi_gian_du_kien_den,
            kn.trang_thai_tiep_nhan, kn.ghi_chu_benh_vien,
            kn.tao_luc, kn.cap_nhat_luc
        FROM ket_noi_cap_cuu kn
        JOIN doi_cap_cuu d ON d.id = kn.doi_id
        JOIN co_so_y_te cs ON cs.id = kn.co_so_y_te_id
        WHERE {' AND '.join(conditions)}
        ORDER BY kn.tao_luc DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.post("/connections", status_code=201)
async def create_connection(payload: ConnectionCreate):
    """UC-11 (MH-13): Đội cấp cứu gửi yêu cầu kết nối chuyển nạn nhân tới cơ sở y tế."""
    ma_kn = f"KN-{uuid.uuid4().hex[:5].upper()}"
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO ket_noi_cap_cuu (
                    ma_ket_noi, nhiem_vu_id, doi_id, co_so_y_te_id,
                    so_nan_nhan, muc_do_khan_cap, tinh_trang_so_bo,
                    yeu_cau_chuan_bi, thoi_gian_du_kien_den
                )
                VALUES (
                    %s, %s, %s, %s, %s, %s, %s, %s,
                    NOW() + make_interval(mins => %s)
                )
                RETURNING id, ma_ket_noi, trang_thai_tiep_nhan, thoi_gian_du_kien_den, tao_luc;
                """,
                (
                    ma_kn, payload.nhiem_vu_id, payload.doi_id, payload.co_so_y_te_id,
                    payload.so_nan_nhan, payload.muc_do_khan_cap, payload.tinh_trang_so_bo,
                    payload.yeu_cau_chuan_bi, payload.eta_phut or 15,
                ),
            )
            created = cur.fetchone()

    await ws_manager.broadcast(
        "connection_created", {"id": str(created["id"]), "co_so_y_te_id": payload.co_so_y_te_id}
    )
    return created


CONNECTION_ALLOWED_TRANSITIONS = {
    "cho_xac_nhan": {"san_sang_tiep_nhan", "chuyen_huong"},
    "san_sang_tiep_nhan": {"da_tiep_nhan"},
    "da_tiep_nhan": set(),
    "chuyen_huong": set(),
}

CONNECTION_STATUS_LABELS = {
    "cho_xac_nhan": "Chờ xác nhận",
    "san_sang_tiep_nhan": "Sẵn sàng tiếp nhận",
    "da_tiep_nhan": "Đã tiếp nhận",
    "chuyen_huong": "Không thể tiếp nhận / Chuyển hướng",
}


@router.patch("/connections/{conn_id}/status")
async def update_connection_status(conn_id: str, payload: ConnectionStatusUpdate):
    """UC-11 (MH-14): Bệnh viện phản hồi ca chuyển đến theo đúng vòng đời và đẩy thông báo chi tiết về đội."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT kn.id, kn.ma_ket_noi, kn.doi_id, kn.co_so_y_te_id,
                       kn.so_nan_nhan, kn.trang_thai_tiep_nhan, cs.ten_co_so
                FROM ket_noi_cap_cuu kn
                JOIN co_so_y_te cs ON cs.id = kn.co_so_y_te_id
                WHERE kn.id = %s
                FOR UPDATE OF kn;
                """,
                (conn_id,),
            )
            current = cur.fetchone()
            if not current:
                raise HTTPException(status_code=404, detail="Không tìm thấy yêu cầu kết nối")

            cur_status = current["trang_thai_tiep_nhan"]
            if payload.trang_thai_tiep_nhan == cur_status:
                raise HTTPException(
                    status_code=400,
                    detail=f"Ca chuyển viện hiện đã ở trạng thái '{CONNECTION_STATUS_LABELS.get(cur_status, cur_status)}'.",
                )

            allowed_next = CONNECTION_ALLOWED_TRANSITIONS.get(cur_status, set())
            if payload.trang_thai_tiep_nhan not in allowed_next:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Không thể chuyển từ '{CONNECTION_STATUS_LABELS.get(cur_status, cur_status)}' "
                        f"sang '{CONNECTION_STATUS_LABELS.get(payload.trang_thai_tiep_nhan, payload.trang_thai_tiep_nhan)}'."
                    ),
                )

            cur.execute(
                """
                UPDATE ket_noi_cap_cuu
                SET trang_thai_tiep_nhan = %s,
                    ghi_chu_benh_vien = COALESCE(%s, ghi_chu_benh_vien)
                WHERE id = %s
                RETURNING id, ma_ket_noi, doi_id, co_so_y_te_id,
                          trang_thai_tiep_nhan, ghi_chu_benh_vien, cap_nhat_luc;
                """,
                (payload.trang_thai_tiep_nhan, payload.ghi_chu_benh_vien, conn_id),
            )
            updated = cur.fetchone()

    await ws_manager.broadcast(
        "connection_updated",
        {
            "id": str(conn_id),
            "ma_ket_noi": updated["ma_ket_noi"],
            "doi_id": str(updated["doi_id"]),
            "co_so_y_te_id": str(updated["co_so_y_te_id"]),
            "ten_co_so": current["ten_co_so"],
            "so_nan_nhan": current["so_nan_nhan"],
            "trang_thai": payload.trang_thai_tiep_nhan,
            "ghi_chu_benh_vien": updated["ghi_chu_benh_vien"],
        },
    )
    return updated


@router.get("/support-forces")
def list_support_forces():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, ma_luc_luong, ten_luc_luong, loai_ho_tro,
                       thong_tin_lien_he, trang_thai,
                       ST_X(vi_tri) AS kinh_do, ST_Y(vi_tri) AS vi_do
                FROM luc_luong_ho_tro
                ORDER BY ma_luc_luong;
                """
            )
            return cur.fetchall()


@router.get("/support-coordinations")
def list_support_coordinations(khu_vuc_id: Optional[str] = Query(None)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            if khu_vuc_id:
                cur.execute(
                    """
                    SELECT ph.*, ll.ten_luc_luong, ll.loai_ho_tro, kv.ten_khu_vuc,
                           ST_X(ph.vi_tri_phoi_hop) AS kinh_do, ST_Y(ph.vi_tri_phoi_hop) AS vi_do
                    FROM phoi_hop_luc_luong_ho_tro ph
                    JOIN luc_luong_ho_tro ll ON ll.id = ph.luc_luong_ho_tro_id
                    JOIN khu_vuc_tham_hoa kv ON kv.id = ph.khu_vuc_id
                    WHERE ph.khu_vuc_id = %s
                    ORDER BY ph.tao_luc DESC;
                    """,
                    (khu_vuc_id,),
                )
            else:
                cur.execute(
                    """
                    SELECT ph.*, ll.ten_luc_luong, ll.loai_ho_tro, kv.ten_khu_vuc,
                           ST_X(ph.vi_tri_phoi_hop) AS kinh_do, ST_Y(ph.vi_tri_phoi_hop) AS vi_do
                    FROM phoi_hop_luc_luong_ho_tro ph
                    JOIN luc_luong_ho_tro ll ON ll.id = ph.luc_luong_ho_tro_id
                    JOIN khu_vuc_tham_hoa kv ON kv.id = ph.khu_vuc_id
                    ORDER BY ph.tao_luc DESC;
                    """
                )
            return cur.fetchall()


@router.post("/support-coordinations", status_code=201)
async def create_support_coordination(payload: SupportCoordinationCreate):
    """UC-11 A1 (MH-13): Gửi yêu cầu phối hợp lực lượng hỗ trợ gắn vị trí thảm họa."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO phoi_hop_luc_luong_ho_tro (
                    nhiem_vu_id, khu_vuc_id, doi_yeu_cau_id, luc_luong_ho_tro_id,
                    noi_dung_yeu_cau, vi_tri_phoi_hop
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                )
                RETURNING id, trang_thai, tao_luc;
                """,
                (
                    payload.nhiem_vu_id, payload.khu_vuc_id, payload.doi_yeu_cau_id,
                    payload.luc_luong_ho_tro_id, payload.noi_dung_yeu_cau,
                    payload.kinh_do, payload.vi_do,
                ),
            )
            created = cur.fetchone()

    await ws_manager.broadcast("support_coordination_created", {"id": str(created["id"])})
    return created


# ---------- Định tuyến pgRouting, Sự cố giao thông & Lộ trình lịch sử ----------

@router.get("/routing/route")
def find_optimal_route(
    from_lon: float = Query(..., ge=-180, le=180),
    from_lat: float = Query(..., ge=-90, le=90),
    to_lon: float = Query(..., ge=-180, le=180),
    to_lat: float = Query(..., ge=-90, le=90),
):
    """Tìm đường đi ngắn nhất bằng pgRouting; tự chuyển sang tuyến ước lượng nếu điểm nằm ngoài vùng phủ đồ thị."""
    max_snap_met = 1500.0
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    ROUND(ST_Distance(
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                    )::numeric, 2)::double precision AS direct_dist_met,
                    COALESCE(
                        (SELECT MIN(ST_Distance(c.hinh_hoc::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography))
                         FROM canh_giao_thong c),
                        999999
                    ) AS from_snap_met,
                    COALESCE(
                        (SELECT MIN(ST_Distance(c.hinh_hoc::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography))
                         FROM canh_giao_thong c),
                        999999
                    ) AS to_snap_met;
                """,
                (from_lon, from_lat, to_lon, to_lat, from_lon, from_lat, to_lon, to_lat),
            )
            meta = cur.fetchone()
            direct_dist = float(meta["direct_dist_met"] or 0.0)
            in_graph = (
                float(meta["from_snap_met"]) <= max_snap_met
                and float(meta["to_snap_met"]) <= max_snap_met
            )

            if in_graph:
                cur.execute(
                    """
                    SELECT * FROM fn_tim_duong_di_toi_uu(
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326),
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                    );
                    """,
                    (from_lon, from_lat, to_lon, to_lat),
                )
                route = cur.fetchone()
                if (
                    route
                    and route.get("tuyen_duong_geojson")
                    and (route.get("thoi_gian_du_kien_giay") or 0) > 0
                    and (route.get("quang_duong_met") or 0) >= direct_dist * 0.7
                ):
                    res = dict(route)
                    road_dist = float(res["quang_duong_met"])
                    road_sec = float(res["thoi_gian_du_kien_giay"])
                    if road_sec < road_dist / 16.7:
                        res["thoi_gian_du_kien_giay"] = max(60.0, round(road_dist / 8.333))
                    res["la_tuyen_uoc_luong"] = False
                    return res

            # Fallback khi điểm nằm ngoài mạng đường đã nạp hoặc không có đường nối
            est_dist = round(direct_dist * 1.3, 1)
            est_sec = max(60.0, round(est_dist / 8.333))
            return {
                "quang_duong_met": est_dist,
                "thoi_gian_du_kien_giay": est_sec,
                "tuyen_duong_geojson": {
                    "type": "LineString",
                    "coordinates": [[from_lon, from_lat], [to_lon, to_lat]],
                },
                "la_tuyen_uoc_luong": True,
            }


@router.get("/roads")
def list_roads():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, ma_doan_duong, ten_duong, loai_duong, chieu_dai_met,
                       chi_phi_xuoi, chi_phi_nguoc, trang_thai,
                       ST_AsGeoJSON(hinh_hoc)::jsonb AS geojson
                FROM canh_giao_thong
                ORDER BY id;
                """
            )
            return cur.fetchall()


@router.post("/traffic-incidents", status_code=201)
async def create_traffic_incident(payload: TrafficIncidentCreate):
    """Ghi nhận sự cố đường bộ; Trigger tự động cập nhật trọng số đồ thị pgRouting."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            if payload.kinh_do is not None and payload.vi_do is not None:
                pt_sql = "ST_SetSRID(ST_MakePoint(%s, %s), 4326)"
                pt_params = [payload.kinh_do, payload.vi_do]
            else:
                cur.execute(
                    "SELECT ST_X(ST_LineInterpolatePoint(hinh_hoc, 0.5)) AS lon, ST_Y(ST_LineInterpolatePoint(hinh_hoc, 0.5)) AS lat FROM canh_giao_thong WHERE id = %s;",
                    (payload.canh_giao_thong_id,),
                )
                mid = cur.fetchone()
                if not mid:
                    raise HTTPException(status_code=404, detail="Không tìm thấy đoạn đường")
                pt_sql = "ST_SetSRID(ST_MakePoint(%s, %s), 4326)"
                pt_params = [mid["lon"], mid["lat"]]

            cur.execute(
                f"""
                INSERT INTO su_co_giao_thong (
                    canh_giao_thong_id, khu_vuc_id, doi_bao_cao_id,
                    loai_su_co, he_so_cham, cho_phep_xe_cuu_thuong,
                    mo_ta, vi_tri_su_co
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, {pt_sql})
                RETURNING id, canh_giao_thong_id, loai_su_co, dang_hieu_luc;
                """,
                [
                    payload.canh_giao_thong_id, payload.khu_vuc_id, payload.doi_bao_cao_id,
                    payload.loai_su_co, payload.he_so_cham, payload.cho_phep_xe_cuu_thuong,
                    payload.mo_ta, *pt_params,
                ],
            )
            created = cur.fetchone()

    await ws_manager.broadcast("traffic_incident_updated", {"id": str(created["id"])})
    return created


@router.patch("/traffic-incidents/{incident_id}/resolve")
async def resolve_traffic_incident(incident_id: str):
    """Đóng sự cố giao thông; Trigger tự khôi phục trạng thái thông suốt trên đồ thị."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE su_co_giao_thong
                SET dang_hieu_luc = FALSE, ket_thuc_luc = NOW()
                WHERE id = %s
                RETURNING id, canh_giao_thong_id, dang_hieu_luc;
                """,
                (incident_id,),
            )
            updated = cur.fetchone()
            if not updated:
                raise HTTPException(status_code=404, detail="Không tìm thấy sự cố giao thông")

    await ws_manager.broadcast("traffic_incident_updated", {"id": str(incident_id)})
    return updated


@router.get("/teams/{team_id}/trajectory")
def get_team_trajectory(
    team_id: str,
    tu_luc: Optional[datetime] = Query(None),
    den_luc: Optional[datetime] = Query(None),
):
    """Dựng lộ trình di chuyển (LineString GeoJSON) của đội cấp cứu theo thời gian."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            if tu_luc and den_luc:
                cur.execute(
                    "SELECT * FROM fn_lo_trinh_doi_cap_cuu(%s, %s, %s);",
                    (team_id, tu_luc, den_luc),
                )
            else:
                cur.execute("SELECT * FROM fn_lo_trinh_doi_cap_cuu(%s);", (team_id,))
            row = cur.fetchone()
            return row or {"doi_id": team_id, "so_diem_ghi_nhan": 0, "tong_quang_duong_met": 0, "tuyen_duong_geojson": None, "danh_sach_diem": []}