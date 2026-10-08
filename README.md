# Ritual – Render.com Deployment Guide

## File structure
```
ritual-render/
  server.js              ← Express server (holds all secrets)
  package.json
  public/
    index.html           ← user app (zero keys)
    admin.html           ← your admin dashboard
```

## Step 1 — Google Service Account (so server writes to YOUR Drive)
1. Go to https://console.cloud.google.com
2. Create a project → Enable "Google Drive API"
3. IAM & Admin → Service Accounts → Create Service Account
4. Keys tab → Add Key → JSON → Download it
5. In YOUR Google Drive, create a folder named "Ritual"
6. Right-click the folder → Share → paste the service account email
   (looks like: ritual@your-project.iam.gserviceaccount.com)
   → give it Editor access

## Step 2 — Deploy to Render
1. Push this folder to a GitHub repo
2. Go to https://render.com → New → Web Service
3. Connect your GitHub repo
4. Settings:
     Build command:  npm install
     Start command:  node server.js
     Environment:    Node

## Step 3 — Set environment variables in Render dashboard
Go to your service → Environment → Add these:

  GOOGLE_SERVICE_ACCOUNT_JSON  →  paste the ENTIRE contents of your JSON key file
  DRIVE_FOLDER_NAME            →  Ritual
  ADMIN_PASSWORD               →  choose a strong password (for /admin.html)

## Step 4 — Deploy
Click "Deploy". Render will build and launch your server.
Your site will be live at https://your-app.onrender.com

## Admin panel
Visit https://your-app.onrender.com/admin.html
Enter your ADMIN_PASSWORD to see:
  - Total users, active today, active this week, new this month
  - Full user table: name, username, join date, goals, days logged, last active
  - Delete any user

## Notes
- Render free tier spins down after 15 min of inactivity (first load may be slow)
- Upgrade to Render Starter ($7/mo) for always-on
- All data lives in YOUR Google Drive → Ritual/ folder
- Users only need username + password, no Google login needed
