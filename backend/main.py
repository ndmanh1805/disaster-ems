from pathlib import Path
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from db import get_conn
from ws_manager import ws_manager
from routers import teams, resources, operations, reports, ai

app = FastAPI(title="Disaster EMS Coordination API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(teams.router)
app.include_router(resources.router)
app.include_router(operations.router)
app.include_router(reports.router)
app.include_router(ai.router)


@app.get("/api/health")
def health_check():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM v_dashboard_giam_sat_thoi_gian_thuc;")
            stats = cur.fetchone()
    return {"status": "ok", "database": "disaster_ems", "dashboard": stats}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")