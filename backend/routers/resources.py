import uuid
from datetime import date
from typing import Literal, Optional, Union
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, model_validator
from psycopg.types.json import Jsonb

from db import get_conn
from ws_manager import ws_manager

router = APIRouter(prefix="/api", tags=["Module 2 - Tài nguyên & Phân phối"])


# ---------- Pydantic Schemas ----------

class CatalogCreate(BaseModel):
    ma_tai_nguyen: Optional[str] = None
    nhom_tai_nguyen: Literal[
        "xe_cuu_thuong", "thuoc_men", "thiet_bi_y_te", "vat_tu_tieu_hao"
    ]
    ten_i18n: Union[dict, str]
    don_vi_tinh: str = Field(..., min_length=1)
    nguong_canh_bao: int = Field(5, ge=0)
    mo_ta: Optional[str] = None


class InventoryAdd(BaseModel):
    kho_id: str
    tai_nguyen_id: str
    so_luong_them: int = Field(..., gt=0)
    han_su_dung: Optional[date] = None
    trang_thai_thiet_bi: Literal["tot", "can_bao_tri", "hong"] = "tot"


class InventoryUpdate(BaseModel):
    so_luong_them: Optional[int] = Field(None, gt=0)
    so_luong_tong: Optional[int] = Field(None, ge=0)
    han_su_dung: Optional[date] = None
    trang_thai_thiet_bi: Optional[Literal["tot", "can_bao_tri", "hong"]] = None


class RequestItemInput(BaseModel):
    tai_nguyen_id: str
    so_luong_yeu_cau: int = Field(..., gt=0)


class ResourceRequestCreate(BaseModel):
    doi_id: Optional[str] = None
    co_so_y_te_id: Optional[str] = None
    khu_vuc_id: Optional[str] = None
    muc_do_khan: Literal["khan_cap", "cao", "binh_thuong"] = "cao"
    ly_do_nhu_cau: str = Field(..., min_length=1)
    dia_diem_nhan: Optional[str] = None
    kinh_do: float = Field(..., ge=-180, le=180)
    vi_do: float = Field(..., ge=-90, le=90)
    chi_tiet: list[RequestItemInput] = Field(..., min_length=1)

    @model_validator(mode="after")
    def check_requester(self):
        if not self.doi_id and not self.co_so_y_te_id:
            raise ValueError("Phải chỉ định doi_id hoặc co_so_y_te_id")
        return self


class ResourceRequestUpdate(BaseModel):
    muc_do_khan: Optional[Literal["khan_cap", "cao", "binh_thuong"]] = None
    ly_do_nhu_cau: Optional[str] = Field(None, min_length=1)
    chi_tiet: Optional[list[RequestItemInput]] = Field(None, min_length=1)


class DistributionLineInput(BaseModel):
    ton_kho_id: str
    so_luong: int = Field(..., gt=0)


class DistributionCreate(BaseModel):
    yeu_cau_id: Optional[str] = None
    doi_nhan_id: Optional[str] = None
    co_so_y_te_nhan_id: Optional[str] = None
    kinh_do_giao: Optional[float] = Field(None, ge=-180, le=180)
    vi_do_giao: Optional[float] = Field(None, ge=-90, le=90)
    phuong_tien_van_chuyen: Optional[str] = "Xe tải y tế"
    ghi_chu: Optional[str] = None
    chi_tiet: list[DistributionLineInput] = Field(..., min_length=1)


class DistributionStatusUpdate(BaseModel):
    trang_thai: Literal["dang_chuan_bi", "dang_van_chuyen", "da_giao_nhan", "da_huy"]
    ghi_chu: Optional[str] = None


DISTRIBUTION_ALLOWED_TRANSITIONS = {
    "dang_chuan_bi": {"dang_van_chuyen", "da_giao_nhan", "da_huy"},
    "dang_van_chuyen": {"da_giao_nhan", "da_huy"},
    "da_giao_nhan": set(),
    "da_huy": set(),
}

DISTRIBUTION_STATUS_LABELS = {
    "dang_chuan_bi": "Đang chuẩn bị",
    "dang_van_chuyen": "Đang vận chuyển",
    "da_giao_nhan": "Đã giao nhận",
    "da_huy": "Đã hủy",
}


def _normalize_i18n(val: Union[dict, str]) -> dict:
    if isinstance(val, dict):
        return val
    return {"vi": val, "en": val}


# ---------- UC-05: Kho, Danh mục & Tồn kho ----------

@router.get("/warehouses")
def list_warehouses():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, ma_kho, ten_kho, don_vi_quan_ly, dia_chi,
                       dien_thoai_lien_he, dang_hoat_dong,
                       ST_X(vi_tri) AS kinh_do, ST_Y(vi_tri) AS vi_do
                FROM kho_tai_nguyen
                WHERE dang_hoat_dong = TRUE
                ORDER BY ma_kho;
                """
            )
            return cur.fetchall()


@router.get("/resource-catalog")
def list_resource_catalog(nhom_tai_nguyen: Optional[str] = Query(None)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            if nhom_tai_nguyen:
                cur.execute(
                    """
                    SELECT id, ma_tai_nguyen, nhom_tai_nguyen, ten_i18n,
                           don_vi_tinh, nguong_canh_bao, mo_ta
                    FROM danh_muc_tai_nguyen
                    WHERE nhom_tai_nguyen = %s
                    ORDER BY ma_tai_nguyen;
                    """,
                    (nhom_tai_nguyen,),
                )
            else:
                cur.execute(
                    """
                    SELECT id, ma_tai_nguyen, nhom_tai_nguyen, ten_i18n,
                           don_vi_tinh, nguong_canh_bao, mo_ta
                    FROM danh_muc_tai_nguyen
                    ORDER BY nhom_tai_nguyen, ma_tai_nguyen;
                    """
                )
            return cur.fetchall()


@router.post("/resource-catalog", status_code=201)
def create_resource_catalog(payload: CatalogCreate):
    ma = payload.ma_tai_nguyen or f"RES-{uuid.uuid4().hex[:5].upper()}"
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO danh_muc_tai_nguyen (
                    ma_tai_nguyen, nhom_tai_nguyen, ten_i18n,
                    don_vi_tinh, nguong_canh_bao, mo_ta
                )
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING *;
                """,
                (
                    ma,
                    payload.nhom_tai_nguyen,
                    Jsonb(_normalize_i18n(payload.ten_i18n)),
                    payload.don_vi_tinh,
                    payload.nguong_canh_bao,
                    payload.mo_ta,
                ),
            )
            return cur.fetchone()


@router.get("/inventory")
def list_inventory(
    nhom_tai_nguyen: Optional[str] = Query(None),
    kho_id: Optional[str] = Query(None),
):
    """UC-05 (MH-05): Tồn kho theo 4 nhóm kèm cờ cảnh báo sắp hết."""
    conditions = ["1=1"]
    params = []
    if nhom_tai_nguyen:
        conditions.append("dm.nhom_tai_nguyen = %s")
        params.append(nhom_tai_nguyen)
    if kho_id:
        conditions.append("tk.kho_id = %s")
        params.append(kho_id)

    sql = f"""
        SELECT
            tk.id, tk.kho_id, k.ma_kho, k.ten_kho,
            ST_X(k.vi_tri) AS kho_kinh_do, ST_Y(k.vi_tri) AS kho_vi_do,
            tk.tai_nguyen_id, dm.ma_tai_nguyen, dm.nhom_tai_nguyen,
            dm.ten_i18n, dm.don_vi_tinh, dm.nguong_canh_bao,
            tk.so_luong_tong, tk.so_luong_dang_giu, tk.so_luong_kha_dung,
            tk.han_su_dung, tk.trang_thai_thiet_bi, tk.cap_nhat_luc,
            (tk.so_luong_kha_dung <= dm.nguong_canh_bao) AS sap_het
        FROM ton_kho_tai_nguyen tk
        JOIN kho_tai_nguyen k ON k.id = tk.kho_id
        JOIN danh_muc_tai_nguyen dm ON dm.id = tk.tai_nguyen_id
        WHERE {' AND '.join(conditions)}
        ORDER BY sap_het DESC, dm.nhom_tai_nguyen, k.ma_kho;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.post("/inventory", status_code=201)
async def add_inventory(payload: InventoryAdd):
    """UC-05 (MH-05): Nhập mới hoặc cộng dồn số lượng vào kho."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id FROM ton_kho_tai_nguyen
                WHERE kho_id = %s AND tai_nguyen_id = %s
                  AND han_su_dung IS NOT DISTINCT FROM %s;
                """,
                (payload.kho_id, payload.tai_nguyen_id, payload.han_su_dung),
            )
            existing = cur.fetchone()
            if existing:
                cur.execute(
                    """
                    UPDATE ton_kho_tai_nguyen
                    SET so_luong_tong = so_luong_tong + %s,
                        trang_thai_thiet_bi = %s
                    WHERE id = %s
                    RETURNING *;
                    """,
                    (payload.so_luong_them, payload.trang_thai_thiet_bi, existing["id"]),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO ton_kho_tai_nguyen (
                        kho_id, tai_nguyen_id, so_luong_tong,
                        han_su_dung, trang_thai_thiet_bi
                    )
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING *;
                    """,
                    (
                        payload.kho_id,
                        payload.tai_nguyen_id,
                        payload.so_luong_them,
                        payload.han_su_dung,
                        payload.trang_thai_thiet_bi,
                    ),
                )
            result = cur.fetchone()

    await ws_manager.broadcast("inventory_updated", {"id": str(result["id"])})
    return result


@router.patch("/inventory/{ton_kho_id}")
async def update_inventory(ton_kho_id: str, payload: InventoryUpdate):
    """UC-05 (MH-05): Nhập thêm hoặc cập nhật số lượng / tình trạng thiết bị."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, so_luong_dang_giu FROM ton_kho_tai_nguyen WHERE id = %s;",
                (ton_kho_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Không tìm thấy bản ghi tồn kho")

            set_parts = []
            params = []
            if payload.so_luong_them is not None:
                set_parts.append("so_luong_tong = so_luong_tong + %s")
                params.append(payload.so_luong_them)
            elif payload.so_luong_tong is not None:
                if payload.so_luong_tong < row["so_luong_dang_giu"]:
                    raise HTTPException(
                        status_code=400,
                        detail="Số lượng tổng không được nhỏ hơn số lượng đang giữ cho lệnh phân phối",
                    )
                set_parts.append("so_luong_tong = %s")
                params.append(payload.so_luong_tong)

            if payload.han_su_dung is not None:
                set_parts.append("han_su_dung = %s")
                params.append(payload.han_su_dung)
            if payload.trang_thai_thiet_bi is not None:
                set_parts.append("trang_thai_thiet_bi = %s")
                params.append(payload.trang_thai_thiet_bi)

            if not set_parts:
                raise HTTPException(status_code=400, detail="Không có trường nào để cập nhật")

            params.append(ton_kho_id)
            cur.execute(
                f"UPDATE ton_kho_tai_nguyen SET {', '.join(set_parts)} WHERE id = %s RETURNING *;",
                params,
            )
            updated = cur.fetchone()

    await ws_manager.broadcast("inventory_updated", {"id": str(ton_kho_id)})
    return updated


# ---------- UC-06: Yêu cầu tài nguyên ----------

@router.get("/resource-requests")
def list_resource_requests(
    trang_thai: Optional[str] = Query(None),
    doi_id: Optional[str] = Query(None),
    co_so_y_te_id: Optional[str] = Query(None),
):
    conditions = ["1=1"]
    params = []
    if trang_thai:
        conditions.append("yc.trang_thai = %s")
        params.append(trang_thai)
    if doi_id:
        conditions.append("yc.doi_id = %s")
        params.append(doi_id)
    if co_so_y_te_id:
        conditions.append("yc.co_so_y_te_id = %s")
        params.append(co_so_y_te_id)

    sql = f"""
        SELECT
            yc.id, yc.ma_yeu_cau, yc.doi_id, d.ten_doi,
            yc.co_so_y_te_id, cs.ten_co_so,
            yc.khu_vuc_id, kv.ten_khu_vuc,
            yc.muc_do_khan, yc.ly_do_nhu_cau, yc.dia_diem_nhan,
            ST_X(yc.vi_tri_nhan) AS kinh_do, ST_Y(yc.vi_tri_nhan) AS vi_do,
            yc.trang_thai, yc.ghi_chu_xu_ly, yc.tao_luc, yc.cap_nhat_luc,
            COALESCE(
                (
                    SELECT JSONB_AGG(
                        JSONB_BUILD_OBJECT(
                            'id', ct.id,
                            'tai_nguyen_id', ct.tai_nguyen_id,
                            'ma_tai_nguyen', dm.ma_tai_nguyen,
                            'nhom_tai_nguyen', dm.nhom_tai_nguyen,
                            'ten_i18n', dm.ten_i18n,
                            'don_vi_tinh', dm.don_vi_tinh,
                            'so_luong_yeu_cau', ct.so_luong_yeu_cau,
                            'so_luong_da_cap', ct.so_luong_da_cap
                        )
                    )
                    FROM chi_tiet_yeu_cau_tai_nguyen ct
                    JOIN danh_muc_tai_nguyen dm ON dm.id = ct.tai_nguyen_id
                    WHERE ct.yeu_cau_id = yc.id
                ),
                '[]'::jsonb
            ) AS chi_tiet
        FROM yeu_cau_tai_nguyen yc
        LEFT JOIN doi_cap_cuu d ON d.id = yc.doi_id
        LEFT JOIN co_so_y_te cs ON cs.id = yc.co_so_y_te_id
        LEFT JOIN khu_vuc_tham_hoa kv ON kv.id = yc.khu_vuc_id
        WHERE {' AND '.join(conditions)}
        ORDER BY
            CASE yc.muc_do_khan WHEN 'khan_cap' THEN 0 WHEN 'cao' THEN 1 ELSE 2 END,
            yc.tao_luc DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.post("/resource-requests", status_code=201)
async def create_resource_request(payload: ResourceRequestCreate):
    """UC-06 (MH-06): Đội cấp cứu hoặc Bệnh viện gửi phiếu yêu cầu tài nguyên."""
    ma_yc = f"YC-{uuid.uuid4().hex[:5].upper()}"
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO yeu_cau_tai_nguyen (
                    ma_yeu_cau, doi_id, co_so_y_te_id, khu_vuc_id,
                    muc_do_khan, ly_do_nhu_cau, dia_diem_nhan, vi_tri_nhan
                )
                VALUES (
                    %s, %s, %s, %s,
                    %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                )
                RETURNING id, ma_yeu_cau, trang_thai, tao_luc;
                """,
                (
                    ma_yc, payload.doi_id, payload.co_so_y_te_id, payload.khu_vuc_id,
                    payload.muc_do_khan, payload.ly_do_nhu_cau, payload.dia_diem_nhan,
                    payload.kinh_do, payload.vi_do,
                ),
            )
            created = cur.fetchone()
            for item in payload.chi_tiet:
                cur.execute(
                    """
                    INSERT INTO chi_tiet_yeu_cau_tai_nguyen (
                        yeu_cau_id, tai_nguyen_id, so_luong_yeu_cau
                    )
                    VALUES (%s, %s, %s)
                    ON CONFLICT (yeu_cau_id, tai_nguyen_id) DO UPDATE
                    SET so_luong_yeu_cau = chi_tiet_yeu_cau_tai_nguyen.so_luong_yeu_cau + EXCLUDED.so_luong_yeu_cau;
                    """,
                    (created["id"], item.tai_nguyen_id, item.so_luong_yeu_cau),
                )

    await ws_manager.broadcast(
        "resource_request_created",
        {
            "id": str(created["id"]),
            "ma_yeu_cau": ma_yc,
            "doi_id": payload.doi_id,
            "co_so_y_te_id": payload.co_so_y_te_id,
        },
    )
    return created


@router.put("/resource-requests/{request_id}")
async def update_resource_request(request_id: str, payload: ResourceRequestUpdate):
    """UC-06: Cho phép Đội/Bệnh viện sửa yêu cầu khi CHƯA được phê duyệt; khóa cứng ngay sau khi đã duyệt."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT yc.id, yc.ma_yeu_cau, yc.doi_id, yc.co_so_y_te_id, yc.trang_thai,
                       d.ten_doi, cs.ten_co_so
                FROM yeu_cau_tai_nguyen yc
                LEFT JOIN doi_cap_cuu d ON d.id = yc.doi_id
                LEFT JOIN co_so_y_te cs ON cs.id = yc.co_so_y_te_id
                WHERE yc.id = %s
                FOR UPDATE OF yc;
                """,
                (request_id,),
            )
            current = cur.fetchone()
            if not current:
                raise HTTPException(status_code=404, detail="Không tìm thấy phiếu yêu cầu tài nguyên")

            cur.execute(
                "SELECT COALESCE(SUM(so_luong_da_cap), 0) AS da_cap FROM chi_tiet_yeu_cau_tai_nguyen WHERE yeu_cau_id = %s;",
                (request_id,),
            )
            da_cap = int(cur.fetchone()["da_cap"] or 0)

            if current["trang_thai"] != "cho_xu_ly" or da_cap > 0:
                raise HTTPException(
                    status_code=400,
                    detail="Yêu cầu tài nguyên đã được phê duyệt nên không thể chỉnh sửa. Nếu phát sinh thêm, vui lòng tạo yêu cầu mới.",
                )

            set_parts = ["cap_nhat_luc = NOW()"]
            params = []
            if payload.muc_do_khan is not None:
                set_parts.append("muc_do_khan = %s")
                params.append(payload.muc_do_khan)
            if payload.ly_do_nhu_cau is not None:
                clean_reason = payload.ly_do_nhu_cau.strip()
                if not clean_reason:
                    raise HTTPException(status_code=400, detail="Mô tả nhu cầu không được để trống")
                set_parts.append("ly_do_nhu_cau = %s")
                params.append(clean_reason)

            params.append(request_id)
            cur.execute(
                f"""
                UPDATE yeu_cau_tai_nguyen
                SET {', '.join(set_parts)}
                WHERE id = %s
                RETURNING id, ma_yeu_cau, doi_id, co_so_y_te_id, muc_do_khan, ly_do_nhu_cau, trang_thai, cap_nhat_luc;
                """,
                params,
            )
            updated = cur.fetchone()

            if payload.chi_tiet is not None:
                cur.execute(
                    "DELETE FROM chi_tiet_yeu_cau_tai_nguyen WHERE yeu_cau_id = %s;",
                    (request_id,),
                )
                for item in payload.chi_tiet:
                    cur.execute(
                        """
                        INSERT INTO chi_tiet_yeu_cau_tai_nguyen (
                            yeu_cau_id, tai_nguyen_id, so_luong_yeu_cau
                        )
                        VALUES (%s, %s, %s)
                        ON CONFLICT (yeu_cau_id, tai_nguyen_id) DO UPDATE
                        SET so_luong_yeu_cau = chi_tiet_yeu_cau_tai_nguyen.so_luong_yeu_cau + EXCLUDED.so_luong_yeu_cau;
                        """,
                        (request_id, item.tai_nguyen_id, item.so_luong_yeu_cau),
                    )

            sender_name = current["ten_doi"] or current["ten_co_so"] or ""

    await ws_manager.broadcast(
        "resource_request_updated",
        {
            "id": str(request_id),
            "ma_yeu_cau": updated["ma_yeu_cau"],
            "doi_id": str(updated["doi_id"]) if updated["doi_id"] else None,
            "co_so_y_te_id": str(updated["co_so_y_te_id"]) if updated["co_so_y_te_id"] else None,
            "ten_nguoi_gui": sender_name,
        },
    )
    return updated


# ---------- UC-07: Gợi ý kho gần nhất & Lệnh phân phối ----------

@router.get("/resource-requests/{request_id}/suggested-warehouses")
def suggest_warehouses_for_request(request_id: str):
    """UC-07 (MH-07): Gợi ý các lô tồn kho khả dụng gần vị trí nhận nhất bằng PostGIS."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    tk.id AS ton_kho_id,
                    k.id AS kho_id, k.ma_kho, k.ten_kho,
                    ST_X(k.vi_tri) AS kho_kinh_do, ST_Y(k.vi_tri) AS kho_vi_do,
                    tk.tai_nguyen_id, dm.ten_i18n, dm.don_vi_tinh,
                    tk.so_luong_kha_dung, tk.han_su_dung,
                    ct.so_luong_yeu_cau, ct.so_luong_da_cap,
                    ROUND(ST_Distance(k.vi_tri::geography, yc.vi_tri_nhan::geography)::numeric, 2)::double precision AS khoang_cach_met
                FROM yeu_cau_tai_nguyen yc
                JOIN chi_tiet_yeu_cau_tai_nguyen ct ON ct.yeu_cau_id = yc.id
                JOIN ton_kho_tai_nguyen tk ON tk.tai_nguyen_id = ct.tai_nguyen_id
                JOIN kho_tai_nguyen k ON k.id = tk.kho_id AND k.dang_hoat_dong = TRUE
                JOIN danh_muc_tai_nguyen dm ON dm.id = tk.tai_nguyen_id
                WHERE yc.id = %s
                  AND tk.so_luong_kha_dung > 0
                  AND tk.trang_thai_thiet_bi = 'tot'
                ORDER BY khoang_cach_met ASC, tk.so_luong_kha_dung DESC;
                """,
                (request_id,),
            )
            return cur.fetchall()


@router.get("/distributions")
def list_distributions(
    trang_thai: Optional[str] = Query(None),
    doi_nhan_id: Optional[str] = Query(None),
    co_so_y_te_nhan_id: Optional[str] = Query(None),
):
    """UC-07 (MH-07 & MH-08): Danh sách lệnh phân phối và trạng thái giao nhận."""
    conditions = ["1=1"]
    params = []
    if trang_thai:
        conditions.append("lp.trang_thai = %s")
        params.append(trang_thai)
    if doi_nhan_id:
        conditions.append("lp.doi_nhan_id = %s")
        params.append(doi_nhan_id)
    if co_so_y_te_nhan_id:
        conditions.append("lp.co_so_y_te_nhan_id = %s")
        params.append(co_so_y_te_nhan_id)

    sql = f"""
        SELECT
            lp.id, lp.ma_lenh, lp.yeu_cau_id, yc.ma_yeu_cau,
            lp.kho_xuat_id, k.ten_kho,
            ST_X(k.vi_tri) AS kho_kinh_do, ST_Y(k.vi_tri) AS kho_vi_do,
            lp.doi_nhan_id, d.ten_doi,
            lp.co_so_y_te_nhan_id, cs.ten_co_so,
            ST_X(lp.vi_tri_giao) AS giao_kinh_do, ST_Y(lp.vi_tri_giao) AS giao_vi_do,
            lp.phuong_tien_van_chuyen, lp.trang_thai,
            lp.thoi_gian_xuat, lp.thoi_gian_nhan, lp.ghi_chu,
            COALESCE(
                (
                    SELECT JSONB_AGG(
                        JSONB_BUILD_OBJECT(
                            'ton_kho_id', ct.ton_kho_id,
                            'tai_nguyen_id', ct.tai_nguyen_id,
                            'ten_i18n', dm.ten_i18n,
                            'don_vi_tinh', dm.don_vi_tinh,
                            'so_luong', ct.so_luong
                        )
                    )
                    FROM chi_tiet_phan_phoi ct
                    JOIN danh_muc_tai_nguyen dm ON dm.id = ct.tai_nguyen_id
                    WHERE ct.lenh_id = lp.id
                ),
                '[]'::jsonb
            ) AS chi_tiet
        FROM lenh_phan_phoi lp
        JOIN kho_tai_nguyen k ON k.id = lp.kho_xuat_id
        LEFT JOIN yeu_cau_tai_nguyen yc ON yc.id = lp.yeu_cau_id
        LEFT JOIN doi_cap_cuu d ON d.id = lp.doi_nhan_id
        LEFT JOIN co_so_y_te cs ON cs.id = lp.co_so_y_te_nhan_id
        WHERE {' AND '.join(conditions)}
        ORDER BY lp.thoi_gian_xuat DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.post("/distributions", status_code=201)
async def create_distributions(payload: DistributionCreate):
    """UC-07 (MH-07): Tạo lệnh phân phối (hỗ trợ gộp nhiều kho); khóa phiếu yêu cầu và giữ chỗ tồn kho."""
    created_orders = []
    req_ma = None
    new_req_status = None

    with get_conn() as conn:
        with conn.cursor() as cur:
            doi_nhan_id = payload.doi_nhan_id
            csyt_nhan_id = payload.co_so_y_te_nhan_id
            lon = payload.kinh_do_giao
            lat = payload.vi_do_giao

            if payload.yeu_cau_id:
                cur.execute(
                    """
                    SELECT id, ma_yeu_cau, doi_id, co_so_y_te_id, trang_thai,
                           ST_X(vi_tri_nhan) AS lon, ST_Y(vi_tri_nhan) AS lat
                    FROM yeu_cau_tai_nguyen
                    WHERE id = %s
                    FOR UPDATE;
                    """,
                    (payload.yeu_cau_id,),
                )
                req = cur.fetchone()
                if not req:
                    raise HTTPException(status_code=404, detail="Không tìm thấy phiếu yêu cầu")
                if req["trang_thai"] == "da_phan_bo_du":
                    raise HTTPException(
                        status_code=400,
                        detail=f"Phiếu yêu cầu {req['ma_yeu_cau']} đã được phê duyệt và phân bổ đủ.",
                    )
                req_ma = req["ma_yeu_cau"]
                doi_nhan_id = doi_nhan_id or req["doi_id"]
                csyt_nhan_id = csyt_nhan_id or req["co_so_y_te_id"]
                lon = lon if lon is not None else req["lon"]
                lat = lat if lat is not None else req["lat"]

            if not doi_nhan_id and not csyt_nhan_id:
                raise HTTPException(status_code=400, detail="Thiếu đơn vị nhận (đội hoặc cơ sở y tế)")
            if lon is None or lat is None:
                raise HTTPException(status_code=400, detail="Thiếu tọa độ giao hàng")

            # Gom các dòng xuất theo từng kho nguồn
            by_warehouse: dict[str, list[dict]] = {}
            for line in payload.chi_tiet:
                cur.execute(
                    """
                    SELECT id, kho_id, tai_nguyen_id, so_luong_kha_dung
                    FROM ton_kho_tai_nguyen
                    WHERE id = %s
                    FOR UPDATE;
                    """,
                    (line.ton_kho_id,),
                )
                stock = cur.fetchone()
                if not stock:
                    raise HTTPException(status_code=404, detail=f"Không tìm thấy tồn kho {line.ton_kho_id}")
                if line.so_luong > stock["so_luong_kha_dung"]:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Tồn khả dụng chỉ còn {stock['so_luong_kha_dung']}, không đủ xuất {line.so_luong}",
                    )
                by_warehouse.setdefault(str(stock["kho_id"]), []).append(
                    {
                        "ton_kho_id": stock["id"],
                        "tai_nguyen_id": stock["tai_nguyen_id"],
                        "so_luong": line.so_luong,
                    }
                )

            for kho_id, items in by_warehouse.items():
                ma_lenh = f"PP-{uuid.uuid4().hex[:5].upper()}"
                cur.execute(
                    """
                    INSERT INTO lenh_phan_phoi (
                        ma_lenh, yeu_cau_id, kho_xuat_id,
                        doi_nhan_id, co_so_y_te_nhan_id,
                        vi_tri_giao, phuong_tien_van_chuyen, trang_thai, ghi_chu
                    )
                    VALUES (
                        %s, %s, %s, %s, %s,
                        ST_SetSRID(ST_MakePoint(%s, %s), 4326), %s, 'dang_chuan_bi', %s
                    )
                    RETURNING id, ma_lenh, kho_xuat_id, trang_thai;
                    """,
                    (
                        ma_lenh, payload.yeu_cau_id, kho_id,
                        doi_nhan_id, csyt_nhan_id,
                        lon, lat, payload.phuong_tien_van_chuyen, payload.ghi_chu,
                    ),
                )
                order = cur.fetchone()
                created_orders.append(order)

                for it in items:
                    cur.execute(
                        """
                        INSERT INTO chi_tiet_phan_phoi (lenh_id, ton_kho_id, tai_nguyen_id, so_luong)
                        VALUES (%s, %s, %s, %s);
                        """,
                        (order["id"], it["ton_kho_id"], it["tai_nguyen_id"], it["so_luong"]),
                    )
                    if payload.yeu_cau_id:
                        cur.execute(
                            """
                            UPDATE chi_tiet_yeu_cau_tai_nguyen
                            SET so_luong_da_cap = so_luong_da_cap + %s
                            WHERE yeu_cau_id = %s AND tai_nguyen_id = %s;
                            """,
                            (it["so_luong"], payload.yeu_cau_id, it["tai_nguyen_id"]),
                        )

            if payload.yeu_cau_id:
                cur.execute(
                    """
                    SELECT
                        BOOL_AND(so_luong_da_cap >= so_luong_yeu_cau) AS du_het,
                        BOOL_OR(so_luong_da_cap > 0) AS co_cap
                    FROM chi_tiet_yeu_cau_tai_nguyen
                    WHERE yeu_cau_id = %s;
                    """,
                    (payload.yeu_cau_id,),
                )
                st = cur.fetchone()
                new_req_status = (
                    "da_phan_bo_du"
                    if st["du_het"]
                    else ("da_phan_bo_mot_phan" if st["co_cap"] else "cho_xu_ly")
                )
                cur.execute(
                    "UPDATE yeu_cau_tai_nguyen SET trang_thai = %s, cap_nhat_luc = NOW() WHERE id = %s;",
                    (new_req_status, payload.yeu_cau_id),
                )

    await ws_manager.broadcast(
        "distribution_created",
        {
            "orders": [str(o["id"]) for o in created_orders],
            "ma_lenhs": [o["ma_lenh"] for o in created_orders],
            "yeu_cau_id": str(payload.yeu_cau_id) if payload.yeu_cau_id else None,
            "ma_yeu_cau": req_ma,
            "doi_nhan_id": str(doi_nhan_id) if doi_nhan_id else None,
            "co_so_y_te_nhan_id": str(csyt_nhan_id) if csyt_nhan_id else None,
            "new_req_status": new_req_status,
        },
    )
    return created_orders


@router.patch("/distributions/{lenh_id}/status")
async def update_distribution_status(lenh_id: str, payload: DistributionStatusUpdate):
    """UC-07 (MH-07 & MH-08): Cập nhật giao nhận theo đúng vòng đời; chặn chốt đúp hoặc quay ngược trạng thái."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, ma_lenh, trang_thai, doi_nhan_id, co_so_y_te_nhan_id
                FROM lenh_phan_phoi
                WHERE id = %s
                FOR UPDATE;
                """,
                (lenh_id,),
            )
            current = cur.fetchone()
            if not current:
                raise HTTPException(status_code=404, detail="Không tìm thấy lệnh phân phối")

            cur_status = current["trang_thai"]
            if payload.trang_thai == cur_status:
                raise HTTPException(
                    status_code=400,
                    detail=f"Lệnh phân phối {current['ma_lenh']} hiện đang ở trạng thái '{DISTRIBUTION_STATUS_LABELS.get(cur_status, cur_status)}'.",
                )

            allowed_next = DISTRIBUTION_ALLOWED_TRANSITIONS.get(cur_status, set())
            if payload.trang_thai not in allowed_next:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Không thể chuyển lệnh {current['ma_lenh']} từ "
                        f"'{DISTRIBUTION_STATUS_LABELS.get(cur_status, cur_status)}' sang "
                        f"'{DISTRIBUTION_STATUS_LABELS.get(payload.trang_thai, payload.trang_thai)}'."
                    ),
                )

            cur.execute(
                """
                UPDATE lenh_phan_phoi
                SET trang_thai = %s,
                    ghi_chu = COALESCE(%s, ghi_chu)
                WHERE id = %s
                RETURNING id, ma_lenh, trang_thai, thoi_gian_nhan, cap_nhat_luc;
                """,
                (payload.trang_thai, payload.ghi_chu, lenh_id),
            )
            updated = cur.fetchone()

    await ws_manager.broadcast(
        "distribution_updated",
        {
            "id": str(lenh_id),
            "ma_lenh": updated["ma_lenh"],
            "trang_thai": payload.trang_thai,
            "doi_nhan_id": str(current["doi_nhan_id"]) if current["doi_nhan_id"] else None,
            "co_so_y_te_nhan_id": str(current["co_so_y_te_nhan_id"]) if current["co_so_y_te_nhan_id"] else None,
        },
    )
    return updated