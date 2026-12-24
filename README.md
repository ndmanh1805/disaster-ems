# Disaster EMS — Hệ thống Điều phối Các Đội Cấp cứu trong Thảm họa

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-ASGI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)
![PostGIS](https://img.shields.io/badge/GIS-PostGIS%20%2B%20pgRouting-2E7D32)
![pgvector](https://img.shields.io/badge/AI-RAG%20%2B%20pgvector%20%2B%20Gemini-8E44AD)

## 1. Giới thiệu dự án

**Disaster EMS** là hệ thống WebGIS điều phối ứng phó khẩn cấp thời gian thực, kết nối đồng bộ giữa **Trung tâm Điều phối**, **Đội Cấp cứu Hiện trường** và **Bệnh viện / Cơ sở Y tế** trong tình huống thiên tai, thảm họa.

Hệ thống tích hợp cơ sở dữ liệu không gian (**PostGIS**), định tuyến giao thông (**pgRouting**), đồng bộ tức thời (**WebSocket**) và **Trợ lý AI theo kiến trúc RAG (`pgvector` + Google Gemini)** nhằm hỗ trợ ra quyết định nhanh, tránh điều phối trùng lặp và bảo toàn tính toàn vẹn dữ liệu trong điều kiện vận hành khẩn cấp.

### Các tính năng chính

| Cổng tác nghiệp | Giao diện | Chức năng cốt lõi |
| :--- | :--- | :--- |
| **1. Trung tâm Điều phối** | `coordinator.html` | Bản đồ điều hành 3 lớp (**Đội `Đ`**, **Bệnh viện `H`**, **Thảm họa `T`**); khoanh vùng thảm họa đa giác/bán kính; xếp hạng đội & vẽ tuyến đường tối ưu (`pgRouting`); xét duyệt hồ sơ đội; quản lý tồn kho & lệnh phân phối; giám sát KPI, xuất báo cáo CSV; **Trợ lý AI (RAG 3 chiều & quét báo cáo trùng lặp)**. |
| **2. Đội Cấp cứu Hiện trường** | `team.html` | Đăng ký đội mới & cập nhật tọa độ tập kết; nhận lệnh điều phối qua WebSocket; báo tiến trình nhiệm vụ (*Tiếp nhận → Đang đến → Đã đến → Hoàn thành*); tìm cơ sở y tế gần nhất còn giường trống để chuyển nạn nhân; gửi yêu cầu tiếp tế vật tư; viết báo cáo theo 4 mẫu có **lưu nháp ngoại tuyến (`LocalStorage`)**. |
| **3. Bệnh viện / Cơ sở Y tế** | `hospital.html` | Cập nhật vị trí ghim bản đồ, trạng thái tiếp nhận và số giường cấp cứu trống; phản hồi ca chuyển nạn nhân đến (*Sẵn sàng / Không thể tiếp nhận*, tự động trừ giường trống khi xác nhận tiếp nhận); gửi yêu cầu bổ sung vật tư y tế về Trung tâm điều phối. |

### Điểm nổi bật về kỹ thuật
- **Đồng bộ thời gian thực (WebSocket `/ws`):** Mọi thay đổi về thảm họa, nhiệm vụ, ca chuyển viện và báo cáo được phát (`broadcast`) tức thời tới các cổng đang mở mà không cần tải lại trang.
- **Toàn vẹn dữ liệu kho (ACID Lock & Trigger):** Sử dụng khóa dòng `SELECT ... FOR UPDATE` chống tranh chấp đồng thời (Race Condition) kết hợp Database Trigger tự động giữ chỗ tồn kho khi lập lệnh và trừ kho chính thức khi đơn vị nhận xác nhận.
- **Song ngữ Việt – Anh không mất dữ liệu:** Chuyển đổi giao diện trực tiếp trên DOM (`i18n.js`) kết hợp lưu danh mục đa ngôn ngữ dạng `JSONB` trong PostgreSQL, bảo toàn nội dung người dùng đang nhập dở.
- **Trợ lý AI RAG & Chống trùng lặp ngữ nghĩa:** Mã hóa văn bản đa ngôn ngữ sang vector  (`gemini-embedding-001`) lưu trong `pgvector` (chỉ mục HNSW), thực hiện tìm kiếm lai 3 chiều *(Ngữ nghĩa + Bán kính PostGIS + Thời gian)*, tổng hợp có trích dẫn (`gemini-3.5-flash-lite`, `temperature = 0.2`) kèm cơ chế chịu lỗi (*fail-safe*).

---

## 2. Cấu trúc thư mục dự án

```text
disaster-ems/
├── backend/
│   ├── routers/
│   │   ├── __init__.py
│   │   ├── ai.py              # API Trợ lý AI (RAG, đồng bộ vector, quét báo cáo trùng)
│   │   ├── operations.py      # API bản đồ điều hành, thảm họa, điều phối & chuyển viện
│   │   ├── reports.py         # API báo cáo hiện trường, KPI giám sát & xuất CSV
│   │   ├── resources.py       # API kho tài nguyên, yêu cầu & phân phối vật tư
│   │   └── teams.py           # API đăng ký, xét duyệt & quản lý đội cấp cứu
│   ├── .env.example           # Mẫu cấu hình biến môi trường
│   ├── db.py                  # Kết nối PostgreSQL & quản lý Transaction (psycopg v3)
│   ├── main.py                # Điểm khởi chạy FastAPI, CORS, WebSocket & phục vụ static files
│   ├── requirements.txt       # Danh sách thư viện Python cần cài đặt
│   └── ws_manager.py          # Trình quản lý kết nối và broadcast WebSocket
├── frontend/
│   ├── css/
│   │   └── style.css          # Giao diện tổng thể cho 3 cổng tác nghiệp
│   ├── js/
│   │   ├── api.js             # Wrapper gọi REST API và kết nối WebSocket
│   │   ├── coordinator.js     # Logic cổng Trung tâm Điều phối & bản đồ Leaflet
│   │   ├── hospital.js        # Logic cổng Bệnh viện / Cơ sở Y tế
│   │   ├── i18n.js            # Bộ chuyển ngữ Việt – Anh trực tiếp trên DOM
│   │   └── team.js            # Logic cổng Đội Cấp cứu & lưu nháp LocalStorage
│   ├── index.html             # Trang chủ chọn vai trò / cổng tác nghiệp
│   ├── coordinator.html       # Giao diện Trung tâm Điều phối
│   ├── team.html              # Giao diện Đội Cấp cứu Hiện trường
│   └── hospital.html          # Giao diện Bệnh viện / Cơ sở Y tế
├── .gitignore
└── README.md
```

---

## 3. Yêu cầu hệ thống & Thư viện cần cài đặt

### 3.1. Phần mềm & Môi trường nền tảng
- **Python:** phiên bản `3.10` trở lên.
- **PostgreSQL:** phiên bản `18` (hoặc `16+` có hỗ trợ các extension tương ứng).
- **PostgreSQL Extensions bắt buộc:**
  - `postgis`: lưu trữ và truy vấn không gian theo hệ tọa độ GPS `SRID 4326`.
  - `pgrouting`: mô hình hóa đồ thị giao thông và tìm đường ngắn nhất (`pgr_dijkstra`).
  - `vector` (`pgvector`): lưu trữ vector 1536 chiều và đánh chỉ mục tìm kiếm ngữ nghĩa `HNSW`.
- **Google Gemini API Key:** lấy tại [Google AI Studio](https://aistudio.google.com/) để kích hoạt phân hệ Trợ lý AI.

### 3.2. Thư viện Backend (Python)
Toàn bộ thư viện Python được khai báo trong `backend/requirements.txt` và cài đặt tự động qua `pip`:

| Thư viện | Vai trò trong dự án |
| :--- | :--- |
| `fastapi` | Framework xây dựng hệ thống RESTful API và WebSocket bất đồng bộ |
| `uvicorn[standard]` | ASGI Web Server chạy ứng dụng FastAPI (kèm hỗ trợ WebSocket & auto-reload) |
| `psycopg[binary]` | Driver kết nối và thực thi giao dịch SQL/PLpgSQL với PostgreSQL |
| `pydantic` | Kiểm duyệt (validation) kiểu dữ liệu đầu vào trước khi truy vấn CSDL |
| `python-dotenv` | Nạp các biến môi trường bảo mật từ file `.env` |
| `httpx` | HTTP Client bất đồng bộ phục vụ gọi Google Gemini API (Embedding & Chat LLM) |

### 3.3. Thư viện Frontend
Frontend sử dụng **HTML5, CSS3, Vanilla JavaScript** và nạp trực tiếp thư viện bản đồ **Leaflet.js** + lớp ảnh nền **OpenStreetMap** qua CDN — không yêu cầu cài đặt Node.js hay `npm`.

---

## 4. Hướng dẫn cài đặt và chạy dự án

### Bước 1: Clone mã nguồn
```bash
git clone [https://github.com/ndmanh1805/disaster-ems.git](https://github.com/ndmanh1805/disaster-ems.git)
cd disaster-ems
```

### Bước 2: Khởi tạo Cơ sở dữ liệu PostgreSQL
1. Đảm bảo dịch vụ **PostgreSQL** đang hoạt động (mặc định cổng `5432`).
2. Tạo cơ sở dữ liệu trống tên `disaster_ems` và kích hoạt các extension cần thiết:
   ```sql
   CREATE DATABASE disaster_ems;
   \c disaster_ems
   CREATE EXTENSION IF NOT EXISTS postgis;
   CREATE EXTENSION IF NOT EXISTS pgrouting;
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
3. Nạp file backup cơ sở dữ liệu (chứa 31 bảng, Views, Triggers, dữ liệu mẫu và các hàm PL/pgSQL):
   ```bash
   psql -U postgres -h localhost -p 5432 -d disaster_ems -f disaster_ems_backup.sql
   ```
   *(Hoặc sử dụng chức năng **Restore** trong pgAdmin 4 nếu nạp từ file `.backup`.)*

### Bước 3: Thiết lập môi trường ảo Python & Cài đặt thư viện
Di chuyển vào thư mục `backend`, tạo môi trường ảo và cài đặt các gói phụ thuộc:

**Trên Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```
> *Lưu ý: Nếu PowerShell chặn chạy script kích hoạt `.venv`, chạy trước lệnh `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` rồi kích hoạt lại.*

**Trên Linux / macOS:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### Bước 4: Cấu hình biến môi trường (`.env`)
Sao chép file mẫu `backend/.env.example` thành `backend/.env` và điền thông tin kết nối thực tế:

```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=disaster_ems
DB_USER=postgres
DB_PASSWORD=your_postgres_password
GEMINI_API_KEY=your_gemini_api_key
GEMINI_CHAT_MODEL=gemini-3.5-flash-lite
```

### Bước 5: Khởi chạy máy chủ Backend
Tại thư mục `backend` (khi đã kích hoạt `(.venv)`), chạy lệnh:

```bash
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

Khi Terminal hiển thị `Application startup complete.` và `Uvicorn running on http://127.0.0.1:8000`, hệ thống đã sẵn sàng hoạt động.

---

## 5. Đường dẫn truy cập các cổng

| Thành phần | URL truy cập |
| :--- | :--- |
| **Trang chủ (Chọn cổng vai trò)** | `http://127.0.0.1:8000/` |
| **Cổng 1 — Trung tâm Điều phối** | `http://127.0.0.1:8000/coordinator.html` |
| **Cổng 2 — Đội Cấp cứu Hiện trường** | `http://127.0.0.1:8000/team.html` |
| **Cổng 3 — Bệnh viện / Cơ sở Y tế** | `http://127.0.0.1:8000/hospital.html` |
| **Tài liệu API tương tác (Swagger UI)** | `http://127.0.0.1:8000/docs` |

---

## 6. Ghi chú vận hành & Khắc phục sự cố thường gặp

- **Kiểm tra đồng bộ thời gian thực:** Mở song song `coordinator.html` và `team.html` (hoặc `hospital.html`) trên 2 tab trình duyệt khác nhau để quan sát cập nhật WebSocket tức thời.
- **Kích hoạt tìm kiếm AI lần đầu:** Truy cập mục **Trợ lý AI** trong Cổng Điều phối và nhấn **Đồng bộ dữ liệu** để tạo vector embedding cho các bản ghi thảm họa và báo cáo hiện có trong CSDL.
- **Lỗi xung đột cổng `8000` (`Address already in use`):** Đóng tiến trình cũ đang chiếm cổng hoặc đổi tham số `--port 8001` khi chạy `uvicorn`.
- **Bảo mật:** Không commit file `backend/.env` và thư mục `backend/.venv/` lên Git (đã được cấu hình loại trừ trong `.gitignore`).
