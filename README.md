# Aria — Aura Skincare AI Voice Agent

A browser-based multilingual AI voice customer support agent for **Aura Skincare**, built with React, TypeScript, Tailwind CSS, FastAPI, SQLite, and SQLAlchemy.

## Phase 1 Foundation

- **Backend (`backend/`)**: FastAPI REST API, SQLAlchemy ORM + SQLite persistence, deterministic brand policy engine, order management service, call management service, central voice settings configuration, and a voice-provider adapter interface ready for real-time voice integration.
- **Frontend (`frontend/`)**: Dark charcoal SaaS interface with subtle violet/indigo accents, featuring a clear separation between the **Customer Call Interface** and the **Support Manager Dashboard** (Overview, Call History, Call Details, Live Transcript, Voice Settings, and Orders).

## Quick Start (Windows PowerShell)

### 1. Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.
