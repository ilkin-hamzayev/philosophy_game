# Deploy (Render, ~10 min)
1. Push this folder to a new GitHub repo (.env and uploads are git-ignored).
2. Render -> New -> PostgreSQL (free). Copy its *Internal Database URL*.
3. Render -> New -> Web Service -> your repo.
   Build: `npm install`   Start: `npm start`
   Env vars: DATABASE_URL = (the URL), JWT_SECRET = (new long random string)
4. Open the service URL. Tables are created automatically on first boot.
Note: free-tier disk is wiped on redeploy, so uploaded images/audio vanish.
Add a Render Disk mounted at /opt/render/project/src/uploads, or use S3/Cloudinary.
