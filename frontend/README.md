# DocMind frontend

React, Vite, and Tailwind UI for the DocMind Spring Boot API.

## Local development

1. Start the backend on `http://localhost:8081`.
2. In this directory, run `npm install` and then `npm run dev`.
3. Open `http://localhost:5173`.

The Vite proxy forwards `/api` and `/swagger-ui` requests to the backend, so no browser CORS configuration is needed locally.

## Deploying separately

Copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` to the publicly reachable backend endpoint ending in `/api/v1`. Configure the backend's `APP_CORS_ALLOWED_ORIGINS` with the frontend's exact origin.
