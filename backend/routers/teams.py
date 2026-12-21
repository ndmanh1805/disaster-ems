import uuid
from typing import Literal, Optional, Union
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, model_validator
from psycopg.types.json import Jsonb

from db import get_conn
from ws_manager import ws_manager

router = APIRouter(prefix="/api", tags=["Module 1 - Đội cấp cứu"])


# ---------- Pydantic Schemas ----------

class NhanLucInput(BaseModel):
    ho_ten: Optional[str] = None
    vai_tro_chuyen_mon: str = Field(..., min_length=1)
    chung_chi: Optional[str] = None
    so_luong_tong: int = Field(1, ge=0)
    so_luong_san_sang: Optional[int] = Field(None, ge=0)

    @model_validator(mode="after")
    def check_san_sang(self):
        if self.so_luong_san_sang is None:
            self.so_luong_san_sang = self.so_luong_tong
        if self.so_luong_san_sang > self.so_luong_tong:
            raise ValueError("so_luong_san_sang không được lớn hơn so_luong_tong")
        return self


class KyNangInput(BaseModel):
    ky_nang_id: str
    cap_do: int = Field(3, ge=1, le=5)
    so_nhan_su_co_ky_nang: int = Field(1, ge=0)


class ThietBiVatTuInput(BaseModel):
    loai: Literal["trang_thiet_bi", "vat_tu"] = "trang_thiet_bi"
    ten_i18n: Union[dict, str]
    don_vi_tinh: str = "chiếc"
    so_luong_tong: int = Field(..., ge=0)
    so_luong_kha_dung: Optional[int] = Field(None, ge=0)
    tinh_trang: Literal["tot", "can_bao_tri", "hong"] = "tot"
    ghi_chu: Optional[str] = None

    @model_validator(mode="after")
    def check_kha_dung(self):
        if self.so_luong_kha_dung is None:
            self.so_luong_kha_dung = self.so_luong_tong
        if self.so_luong_kha_dung > self.so_luong_tong:
            raise ValueError("so_luong_kha_dung không được lớn hơn so_luong_tong")
        return self


class TeamCreate(BaseModel):
    ma_doi: Optional[str] = None
    ten_doi: str = Field(..., min_length=1)
    pham_vi: Literal["trong_nuoc", "ngoai_nuoc"] = "trong_nuoc"
    quoc_gia: str = "Việt Nam"
    to_chuc_chu_quan: Optional[str] = None
    nguoi_lien_he: str = Field(..., min_length=1)
    so_dien_thoai: str = Field(..., min_length=1)
    email: Optional[str] = None
    ngon_ngu_uu_tien: str = "vi"
    tong_nhan_luc: int = Field(..., gt=0)
    dia_chi_mo_ta: Optional[str] = None
    kinh_do: float = Field(..., ge=-180, le=180)
    vi_do: float = Field(..., ge=-90, le=90)
    nhan_luc: list[NhanLucInput] = []
    ky_nang: list[KyNangInput] = []
    thiet_bi_vat_tu: list[ThietBiVatTuInput] = []


class TeamStatusUpdate(BaseModel):
    trang_thai: Literal[
        "cho_xac_nhan", "san_sang", "dang_trien_khai", "tam_nghi", "can_bo_sung"
    ]
    ghi_chu_trang_thai: Optional[str] = None


class TeamProfileUpdate(BaseModel):
    tong_nhan_luc: Optional[int] = Field(None, ge=0)
    dia_chi_mo_ta: Optional[str] = None
    kinh_do: Optional[float] = Field(None, ge=-180, le=180)
    vi_do: Optional[float] = Field(None, ge=-90, le=90)
    nhan_luc: Optional[list[NhanLucInput]] = None
    ky_nang: Optional[list[KyNangInput]] = None
    thiet_bi_vat_tu: Optional[list[ThietBiVatTuInput]] = None


def _normalize_i18n(val: Union[dict, str]) -> dict:
    if isinstance(val, dict):
        return val
    return {"vi": val, "en": val}


# ---------- API Endpoints ----------

@router.get("/skills")
def list_skills():
    """Lấy danh mục kỹ năng chuẩn đa ngôn ngữ (dm_ky_nang)."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, ma_ky_nang, ten_i18n, mo_ta_i18n
                FROM dm_ky_nang
                WHERE dang_hoat_dong = TRUE
                ORDER BY ma_ky_nang;
                """
            )
            return cur.fetchall()


@router.get("/teams")
def list_teams(
    pham_vi: Optional[str] = Query(None),
    trang_thai: Optional[str] = Query(None),
    ma_ky_nang: Optional[str] = Query(None),
    min_nhan_luc: Optional[int] = Query(None, ge=0),
    search: Optional[str] = Query(None),
):
    """UC-03 (MH-03): Danh sách đội cấp cứu có bộ lọc đa tiêu chí."""
    conditions = ["1=1"]
    params = []

    if pham_vi:
        conditions.append("d.pham_vi = %s")
        params.append(pham_vi)
    if trang_thai:
        conditions.append("d.trang_thai = %s")
        params.append(trang_thai)
    if min_nhan_luc is not None:
        conditions.append("d.tong_nhan_luc >= %s")
        params.append(min_nhan_luc)
    if search:
        conditions.append("(d.ten_doi ILIKE %s OR d.ma_doi ILIKE %s)")
        like = f"%{search.strip()}%"
        params.extend([like, like])
    if ma_ky_nang:
        conditions.append(
            """
            EXISTS (
                SELECT 1
                FROM doi_ky_nang dkn
                JOIN dm_ky_nang kn ON kn.id = dkn.ky_nang_id
                WHERE dkn.doi_id = d.id AND kn.ma_ky_nang = %s
            )
            """
        )
        params.append(ma_ky_nang)

    sql = f"""
        SELECT
            d.id, d.ma_doi, d.ten_doi, d.pham_vi, d.quoc_gia,
            d.to_chuc_chu_quan, d.nguoi_lien_he, d.so_dien_thoai, d.email,
            d.ngon_ngu_uu_tien, d.tong_nhan_luc, d.trang_thai,
            d.ghi_chu_trang_thai, d.dia_chi_mo_ta,
            ST_X(d.vi_tri) AS kinh_do,
            ST_Y(d.vi_tri) AS vi_do,
            d.tao_luc, d.cap_nhat_luc,
            COALESCE(
                (
                    SELECT JSONB_AGG(
                        JSONB_BUILD_OBJECT(
                            'ky_nang_id', kn.id,
                            'ma_ky_nang', kn.ma_ky_nang,
                            'ten_i18n', kn.ten_i18n,
                            'cap_do', dkn.cap_do,
                            'so_nhan_su', dkn.so_nhan_su_co_ky_nang
                        )
                    )
                    FROM doi_ky_nang dkn
                    JOIN dm_ky_nang kn ON kn.id = dkn.ky_nang_id
                    WHERE dkn.doi_id = d.id
                ),
                '[]'::jsonb
            ) AS ky_nang,
            (SELECT COUNT(*) FROM thiet_bi_vat_tu_doi t WHERE t.doi_id = d.id AND t.loai = 'trang_thiet_bi') AS so_thiet_bi,
            (SELECT COUNT(*) FROM thiet_bi_vat_tu_doi t WHERE t.doi_id = d.id AND t.loai = 'vat_tu') AS so_vat_tu
        FROM doi_cap_cuu d
        WHERE {' AND '.join(conditions)}
        ORDER BY d.tao_luc DESC;
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


@router.get("/teams/{team_id}")
def get_team_detail(team_id: str):
    """UC-03 / UC-04: Chi tiết hồ sơ đội (nhân lực, kỹ năng, thiết bị, vật tư)."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id, ma_doi, ten_doi, pham_vi, quoc_gia, to_chuc_chu_quan,
                    nguoi_lien_he, so_dien_thoai, email, ngon_ngu_uu_tien,
                    tong_nhan_luc, trang_thai, ghi_chu_trang_thai, dia_chi_mo_ta,
                    ST_X(vi_tri) AS kinh_do, ST_Y(vi_tri) AS vi_do,
                    tao_luc, cap_nhat_luc
                FROM doi_cap_cuu
                WHERE id = %s;
                """,
                (team_id,),
            )
            team = cur.fetchone()
            if not team:
                raise HTTPException(status_code=404, detail="Không tìm thấy đội cấp cứu")

            cur.execute(
                """
                SELECT id, ho_ten, vai_tro_chuyen_mon, chung_chi,
                       so_luong_tong, so_luong_san_sang, cap_nhat_luc
                FROM nhan_luc_doi
                WHERE doi_id = %s
                ORDER BY vai_tro_chuyen_mon;
                """,
                (team_id,),
            )
            team["nhan_luc"] = cur.fetchall()

            cur.execute(
                """
                SELECT dkn.ky_nang_id, kn.ma_ky_nang, kn.ten_i18n,
                       dkn.cap_do, dkn.so_nhan_su_co_ky_nang
                FROM doi_ky_nang dkn
                JOIN dm_ky_nang kn ON kn.id = dkn.ky_nang_id
                WHERE dkn.doi_id = %s;
                """,
                (team_id,),
            )
            team["ky_nang"] = cur.fetchall()

            cur.execute(
                """
                SELECT id, loai, ten_i18n, don_vi_tinh,
                       so_luong_tong, so_luong_kha_dung, tinh_trang, ghi_chu, cap_nhat_luc
                FROM thiet_bi_vat_tu_doi
                WHERE doi_id = %s
                ORDER BY loai, cap_nhat_luc DESC;
                """,
                (team_id,),
            )
            team["thiet_bi_vat_tu"] = cur.fetchall()

            return team


@router.post("/teams", status_code=201)
async def register_team(payload: TeamCreate):
    """UC-02 (MH-02): Đăng ký đội cấp cứu mới (trạng thái mặc định: cho_xac_nhan)."""
    prefix = "INT" if payload.pham_vi == "ngoai_nuoc" else "VN"
    ma_doi = payload.ma_doi or f"{prefix}-EMS-{uuid.uuid4().hex[:4].upper()}"

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO doi_cap_cuu (
                    ma_doi, ten_doi, pham_vi, quoc_gia, to_chuc_chu_quan,
                    nguoi_lien_he, so_dien_thoai, email, ngon_ngu_uu_tien,
                    tong_nhan_luc, trang_thai, dia_chi_mo_ta, vi_tri
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, 'cho_xac_nhan', %s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)
                )
                RETURNING id, ma_doi, ten_doi, trang_thai;
                """,
                (
                    ma_doi, payload.ten_doi, payload.pham_vi, payload.quoc_gia,
                    payload.to_chuc_chu_quan, payload.nguoi_lien_he, payload.so_dien_thoai,
                    payload.email, payload.ngon_ngu_uu_tien, payload.tong_nhan_luc,
                    payload.dia_chi_mo_ta, payload.kinh_do, payload.vi_do,
                ),
            )
            created = cur.fetchone()
            doi_id = created["id"]

            for nl in payload.nhan_luc:
                cur.execute(
                    """
                    INSERT INTO nhan_luc_doi (
                        doi_id, ho_ten, vai_tro_chuyen_mon, chung_chi,
                        so_luong_tong, so_luong_san_sang
                    ) VALUES (%s, %s, %s, %s, %s, %s);
                    """,
                    (
                        doi_id, nl.ho_ten, nl.vai_tro_chuyen_mon, nl.chung_chi,
                        nl.so_luong_tong, nl.so_luong_san_sang,
                    ),
                )

            for kn in payload.ky_nang:
                cur.execute(
                    """
                    INSERT INTO doi_ky_nang (doi_id, ky_nang_id, cap_do, so_nhan_su_co_ky_nang)
                    VALUES (%s, %s, %s, %s)
                    ON CONFLICT (doi_id, ky_nang_id) DO UPDATE
                    SET cap_do = EXCLUDED.cap_do,
                        so_nhan_su_co_ky_nang = EXCLUDED.so_nhan_su_co_ky_nang;
                    """,
                    (doi_id, kn.ky_nang_id, kn.cap_do, kn.so_nhan_su_co_ky_nang),
                )

            for tb in payload.thiet_bi_vat_tu:
                cur.execute(
                    """
                    INSERT INTO thiet_bi_vat_tu_doi (
                        doi_id, loai, ten_i18n, don_vi_tinh,
                        so_luong_tong, so_luong_kha_dung, tinh_trang, ghi_chu
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s);
                    """,
                    (
                        doi_id, tb.loai, Jsonb(_normalize_i18n(tb.ten_i18n)),
                        tb.don_vi_tinh, tb.so_luong_tong, tb.so_luong_kha_dung,
                        tb.tinh_trang, tb.ghi_chu,
                    ),
                )

    await ws_manager.broadcast("team_created", {"id": str(doi_id), "ma_doi": ma_doi})
    return created


@router.patch("/teams/{team_id}/status")
async def update_team_status(team_id: str, payload: TeamStatusUpdate):
    """UC-03 (MH-03): Xác nhận sẵn sàng, yêu cầu bổ sung hoặc đổi trạng thái đội."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE doi_cap_cuu
                SET trang_thai = %s,
                    ghi_chu_trang_thai = %s
                WHERE id = %s
                RETURNING id, ma_doi, ten_doi, trang_thai, ghi_chu_trang_thai, cap_nhat_luc;
                """,
                (payload.trang_thai, payload.ghi_chu_trang_thai, team_id),
            )
            updated = cur.fetchone()
            if not updated:
                raise HTTPException(status_code=404, detail="Không tìm thấy đội cấp cứu")

    await ws_manager.broadcast(
        "team_updated", {"id": str(team_id), "trang_thai": payload.trang_thai}
    )
    return updated


@router.put("/teams/{team_id}/profile")
async def update_team_profile(team_id: str, payload: TeamProfileUpdate):
    """UC-04 (MH-04): Đội cấp cứu cập nhật nhân lực, kỹ năng, thiết bị, vật tư và vị trí."""
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM doi_cap_cuu WHERE id = %s;", (team_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Không tìm thấy đội cấp cứu")

            set_parts = []
            params = []
            if payload.tong_nhan_luc is not None:
                set_parts.append("tong_nhan_luc = %s")
                params.append(payload.tong_nhan_luc)
            if payload.dia_chi_mo_ta is not None:
                set_parts.append("dia_chi_mo_ta = %s")
                params.append(payload.dia_chi_mo_ta)
            if payload.kinh_do is not None and payload.vi_do is not None:
                set_parts.append("vi_tri = ST_SetSRID(ST_MakePoint(%s, %s), 4326)")
                params.extend([payload.kinh_do, payload.vi_do])

            if set_parts:
                params.append(team_id)
                cur.execute(
                    f"UPDATE doi_cap_cuu SET {', '.join(set_parts)} WHERE id = %s;",
                    params,
                )

            if payload.nhan_luc is not None:
                cur.execute("DELETE FROM nhan_luc_doi WHERE doi_id = %s;", (team_id,))
                for nl in payload.nhan_luc:
                    cur.execute(
                        """
                        INSERT INTO nhan_luc_doi (
                            doi_id, ho_ten, vai_tro_chuyen_mon, chung_chi,
                            so_luong_tong, so_luong_san_sang
                        ) VALUES (%s, %s, %s, %s, %s, %s);
                        """,
                        (
                            team_id, nl.ho_ten, nl.vai_tro_chuyen_mon, nl.chung_chi,
                            nl.so_luong_tong, nl.so_luong_san_sang,
                        ),
                    )

            if payload.ky_nang is not None:
                cur.execute("DELETE FROM doi_ky_nang WHERE doi_id = %s;", (team_id,))
                for kn in payload.ky_nang:
                    cur.execute(
                        """
                        INSERT INTO doi_ky_nang (doi_id, ky_nang_id, cap_do, so_nhan_su_co_ky_nang)
                        VALUES (%s, %s, %s, %s);
                        """,
                        (team_id, kn.ky_nang_id, kn.cap_do, kn.so_nhan_su_co_ky_nang),
                    )

            if payload.thiet_bi_vat_tu is not None:
                cur.execute("DELETE FROM thiet_bi_vat_tu_doi WHERE doi_id = %s;", (team_id,))
                for tb in payload.thiet_bi_vat_tu:
                    cur.execute(
                        """
                        INSERT INTO thiet_bi_vat_tu_doi (
                            doi_id, loai, ten_i18n, don_vi_tinh,
                            so_luong_tong, so_luong_kha_dung, tinh_trang, ghi_chu
                        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s);
                        """,
                        (
                            team_id, tb.loai, Jsonb(_normalize_i18n(tb.ten_i18n)),
                            tb.don_vi_tinh, tb.so_luong_tong, tb.so_luong_kha_dung,
                            tb.tinh_trang, tb.ghi_chu,
                        ),
                    )

    await ws_manager.broadcast("team_updated", {"id": str(team_id)})
    return get_team_detail(team_id)