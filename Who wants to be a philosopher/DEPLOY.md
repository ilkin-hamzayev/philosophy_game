# Deploy (Render, ~10 min)
1. Push this folder to a new GitHub repo (.env and uploads are git-ignored).
2. Render -> New -> PostgreSQL (free). Copy its *Internal Database URL*.
3. Render -> New -> Web Service -> your repo.
   Build: `npm install`   Start: `npm start`
   Env vars: DATABASE_URL = (the URL), JWT_SECRET = (new long random string)
4. Open the service URL. Tables are created automatically on first boot.
Note: free-tier disk is wiped on redeploy, so uploaded images/audio vanish.
Add a Render Disk mounted at /opt/render/project/src/uploads, or use S3/Cloudinary.

## Running locally
1. Copy `.env.example` to `backend/.env` (it must be inside `backend/`) and fill in DATABASE_URL + JWT_SECRET
   (add `DB_SSL=false` for a local Postgres).
2. `npm install` then `npm start`.
3. Open http://localhost:3000/login.html (host) and http://localhost:3000/guest.html (players).
   Do NOT open the .html files directly or with VS Code Live Server - the API and sockets only exist on the Node server.
