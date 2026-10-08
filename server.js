// ============================================================
//  Ritual – Express server for Render.com
//  All Google Drive operations happen here, server-side.
//  Uses YOUR Google Service Account → writes to YOUR Drive.
//  Set environment variables in Render dashboard, not here.
// ============================================================

const express  = require("express");
const fetch    = require("node-fetch");
const path     = require("path");

const app  = express();
app.use(express.json({ limit: "5mb" }));
app.use(express.static(path.join(__dirname, "public")));

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UP  = "https://www.googleapis.com/upload/drive/v3";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FOLDER_NAME = process.env.DRIVE_FOLDER_NAME || "Ritual";

// ── Cache token in memory (valid 1 hour) ────────────────────
let cachedToken = null;
let tokenExpiry = 0;

async function getServiceToken() {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;

  const credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const now  = Math.floor(Date.now() / 1000);
  const claim = {
    iss  : credentials.client_email,
    scope: "https://www.googleapis.com/auth/drive.file",
    aud  : TOKEN_URL,
    exp  : now + 3600,
    iat  : now
  };

  const jwt = await makeJWT(claim, credentials.private_key);

  const res = await fetch(TOKEN_URL, {
    method : "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body   : `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("Token error: " + JSON.stringify(data));

  cachedToken = data.access_token;
  tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  return cachedToken;
}

// ── JWT builder (no external libs needed) ───────────────────
const { createSign } = require("crypto");

async function makeJWT(payload, pemKey) {
  const enc  = obj => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const body = `${enc({ alg:"RS256", typ:"JWT" })}.${enc(payload)}`;
  const sign = createSign("RSA-SHA256");
  sign.update(body);
  const sig = sign.sign(pemKey, "base64url");
  return `${body}.${sig}`;
}

// ── Drive helpers ────────────────────────────────────────────
let cachedFolderId = null;

async function driveReq(path, opts = {}) {
  const token = await getServiceToken();
  const url   = path.startsWith("http") ? path : DRIVE_API + path;
  const res   = await fetch(url, {
    ...opts,
    headers: { "Authorization": "Bearer " + token, ...(opts.headers || {}) }
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "Drive error " + res.status);
  return data;
}

async function ensureFolder() {
  if (cachedFolderId) return cachedFolderId;
  const q    = `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const list = await driveReq(`/files?q=${encodeURIComponent(q)}&fields=files(id)`);
  if (list.files?.length) { cachedFolderId = list.files[0].id; return cachedFolderId; }
  const f = await driveReq("/files", {
    method : "POST",
    headers: { "Content-Type": "application/json" },
    body   : JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" })
  });
  cachedFolderId = f.id;
  return cachedFolderId;
}

async function findFileId(folderId, name) {
  const q    = `name='${name}' and '${folderId}' in parents and trashed=false`;
  const list = await driveReq(`/files?q=${encodeURIComponent(q)}&fields=files(id)`);
  return list.files?.length ? list.files[0].id : null;
}

async function readFile(name) {
  const folderId = await ensureFolder();
  const id       = await findFileId(folderId, name);
  if (!id) return null;
  const token = await getServiceToken();
  const res   = await fetch(`${DRIVE_API}/files/${id}?alt=media`, {
    headers: { "Authorization": "Bearer " + token }
  });
  if (!res.ok) return null;
  try { return await res.json(); } catch(e) { return null; }
}

async function writeFile(name, data) {
  const folderId = await ensureFolder();
  const existing = await findFileId(folderId, name);
  if (existing) await driveReq(`/files/${existing}`, { method: "DELETE" });
  const meta    = JSON.stringify({ name, parents: [folderId] });
  const content = JSON.stringify(data, null, 2);
  const b       = "ritual_bound";
  const body    = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${b}--`;
  const token   = await getServiceToken();
  const res     = await fetch(`${DRIVE_UP}/files?uploadType=multipart&fields=id`, {
    method : "POST",
    headers: { "Authorization": "Bearer " + token, "Content-Type": `multipart/related; boundary=${b}` },
    body
  });
  if (!res.ok) throw new Error("Drive write error " + res.status);
  return res.json();
}

async function deleteFile(name) {
  const folderId = await ensureFolder();
  const id       = await findFileId(folderId, name);
  if (id) await driveReq(`/files/${id}`, { method: "DELETE" });
}

async function listFiles() {
  const folderId = await ensureFolder();
  const q        = `'${folderId}' in parents and trashed=false`;
  const list     = await driveReq(`/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc`);
  return list.files || [];
}

// ── API routes ───────────────────────────────────────────────

// Drive read/write/delete/list — used by frontend & admin
app.post("/api/drive", async (req, res) => {
  try {
    const { action, filename, data } = req.body;

    if (action === "read") {
      const result = await readFile(filename);
      return res.json({ data: result });
    }
    if (action === "write") {
      await writeFile(filename, data);
      return res.json({ ok: true });
    }
    if (action === "delete") {
      await deleteFile(filename);
      return res.json({ ok: true });
    }
    if (action === "list") {
      const files = await listFiles();
      return res.json({ files });
    }

    res.status(400).json({ error: "Unknown action" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Admin auth check
app.post("/api/admin-auth", (req, res) => {
  const { password } = req.body;
  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
  if (!ADMIN_PASSWORD) return res.status(500).json({ error: "Admin password not set" });
  if (password === ADMIN_PASSWORD) return res.json({ ok: true });
  return res.status(401).json({ error: "Incorrect password" });
});

// Serve frontend for all other routes (SPA fallback)
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✓ Ritual running on port ${PORT}`);
});
