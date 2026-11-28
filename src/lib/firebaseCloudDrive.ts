import { initializeApp, getApps } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

/**
 * All Google Drive & Google Sheets OAuth scopes configured for this applet.
 */
export const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/drive.activity",
  "https://www.googleapis.com/auth/drive.activity.readonly",
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.apps.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.install",
  "https://www.googleapis.com/auth/drive.meet.readonly",
  "https://www.googleapis.com/auth/drive.metadata",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
  "https://www.googleapis.com/auth/drive.photos.readonly",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.scripts",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/spreadsheets.readonly",
] as const;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

// In-memory access token cache (NEVER stored in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Startup connection validation to Firestore.
 */
export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

void testFirestoreConnection();

/**
 * Initializes Firebase Auth listener and manages in-memory OAuth access token lifecycle.
 */
export function initAuth(
  onAuthSuccess?: (user: User, token: string | null) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthSuccess?.(user, null);
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{
  user: User;
  accessToken: string;
} | null> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Nepodařilo se získat Google Drive OAuth token z přihlášení.");
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function getAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export async function logoutGoogle(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

// ----------------------------------------------------------------------------
// DEFENSIVE PAYLOAD SANITIZATION (SYNCHRONIZED WITH firebase-blueprint.json)
// ----------------------------------------------------------------------------

export function sanitizeFirestoreDocId(raw: string): string {
  const clean = raw
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120);
  return clean || `doc_${Date.now()}`;
}

export interface CloudWorkspaceFileRecord {
  id: string;
  ownerId: string;
  path: string;
  content: string;
  driveFileId: string;
}

export async function saveWorkspaceFileToFirestore(params: {
  path: string;
  content: string;
  driveFileId?: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Pro uložení do Firestore se nejprve přihlas přes Google účet.");
  }
  const fileId = sanitizeFirestoreDocId(params.path);
  const docPath = `users/${user.uid}/workspaceFiles/${fileId}`;
  const safePath = params.path.trim().slice(0, 240) || "untitled.txt";
  const safeContent = params.content.slice(0, 200000);
  const safeDriveId = (params.driveFileId ?? "").trim().slice(0, 128);

  try {
    await setDoc(doc(db, "users", user.uid, "workspaceFiles", fileId), {
      ownerId: user.uid,
      path: safePath,
      content: safeContent,
      driveFileId: safeDriveId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fileId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function listWorkspaceFilesFromFirestore(): Promise<CloudWorkspaceFileRecord[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const colPath = `users/${user.uid}/workspaceFiles`;
  try {
    const q = query(
      collection(db, "users", user.uid, "workspaceFiles"),
      where("ownerId", "==", user.uid)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? user.uid),
        path: String(data.path ?? d.id),
        content: String(data.content ?? ""),
        driveFileId: String(data.driveFileId ?? ""),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function deleteWorkspaceFileFromFirestore(fileId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const safeId = sanitizeFirestoreDocId(fileId);
  const docPath = `users/${user.uid}/workspaceFiles/${safeId}`;
  try {
    await deleteDoc(doc(db, "users", user.uid, "workspaceFiles", safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

// ----------------------------------------------------------------------------
// GOOGLE DRIVE v3 REST API INTEGRATION (CLIENT-SIDE BEARER TOKEN)
// ----------------------------------------------------------------------------

export interface GoogleDriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export async function listGoogleDriveFiles(
  searchQuery = ""
): Promise<GoogleDriveFileItem[]> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const qParts = ["trashed = false"];
  if (searchQuery.trim()) {
    const escaped = searchQuery.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("pageSize", "30");
  url.searchParams.set(
    "fields",
    "files(id,name,mimeType,modifiedTime,size,webViewLink)"
  );
  url.searchParams.set("orderBy", "modifiedTime desc");
  url.searchParams.set("q", qParts.join(" and "));

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Chyba Google Drive API (${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as { files?: GoogleDriveFileItem[] };
  return data.files ?? [];
}

export async function readGoogleDriveFileContent(
  file: GoogleDriveFileItem
): Promise<string> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const isGoogleDoc = file.mimeType.startsWith("application/vnd.google-apps.");
  const url = isGoogleDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/plain`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Nelze přečíst soubor z Google Drive (${res.status}): ${errText.slice(0, 160)}`);
  }
  return await res.text();
}

export async function uploadWorkspaceFileToGoogleDrive(params: {
  name: string;
  content: string;
  existingDriveFileId?: string;
}): Promise<GoogleDriveFileItem> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }

  const metadata = {
    name: params.name.split("/").pop() || params.name,
    mimeType: "text/plain",
  };

  const boundary = `vega_drive_boundary_${Date.now()}`;
  const multipartBody = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(metadata),
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "",
    params.content,
    `--${boundary}--`,
  ].join("\r\n");

  const isUpdate = Boolean(params.existingDriveFileId);
  const endpoint = isUpdate
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(params.existingDriveFileId!)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink";

  const res = await fetch(endpoint, {
    method: isUpdate ? "PATCH" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Chyba nahrávání na Google Drive (${res.status}): ${errText.slice(0, 180)}`);
  }

  return (await res.json()) as GoogleDriveFileItem;
}

export async function deleteGoogleDriveFile(fileId: string): Promise<void> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok && res.status !== 204) {
    const errText = await res.text();
    throw new Error(`Nelze smazat soubor z Google Drive (${res.status}): ${errText.slice(0, 160)}`);
  }
}

// ----------------------------------------------------------------------------
// GOOGLE SHEETS v4 REST API INTEGRATION (CLIENT-SIDE BEARER TOKEN)
// ----------------------------------------------------------------------------

export interface GoogleSheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface GoogleSpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl?: string;
  sheets: GoogleSheetTabInfo[];
}

export async function listGoogleSpreadsheets(
  searchQuery = ""
): Promise<GoogleDriveFileItem[]> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const qParts = [
    "trashed = false",
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
  ];
  if (searchQuery.trim()) {
    const escaped = searchQuery.trim().replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("pageSize", "30");
  url.searchParams.set(
    "fields",
    "files(id,name,mimeType,modifiedTime,webViewLink)"
  );
  url.searchParams.set("orderBy", "modifiedTime desc");
  url.searchParams.set("q", qParts.join(" and "));

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Chyba načítání Google Sheets (${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as { files?: GoogleDriveFileItem[] };
  return data.files ?? [];
}

/**
 * Fetches spreadsheet metadata first to identify actual sheet tab names (never hardcodes "Sheet1").
 */
export async function getGoogleSpreadsheetMetadata(
  spreadsheetId: string
): Promise<GoogleSpreadsheetMeta> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (res.status === 401 || res.status === 403) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Chyba metadat Google Sheets (${res.status}): ${errText.slice(0, 180)}`);
  }
  const raw = (await res.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };
  const sheets: GoogleSheetTabInfo[] = (raw.sheets ?? []).map((s, idx) => ({
    sheetId: s.properties?.sheetId ?? idx,
    title: s.properties?.title || `List${idx + 1}`,
    rowCount: s.properties?.gridProperties?.rowCount,
    columnCount: s.properties?.gridProperties?.columnCount,
  }));
  return {
    spreadsheetId: raw.spreadsheetId || spreadsheetId,
    title: raw.properties?.title || "Tabulka",
    spreadsheetUrl: raw.spreadsheetUrl,
    sheets,
  };
}

export async function readGoogleSheetValues(
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = "A1:Z50"
): Promise<string[][]> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const safeTitle = sheetTitle.includes(" ")
    ? `'${sheetTitle.replace(/'/g, "''")}'`
    : sheetTitle;
  const fullRange = cellRange.includes("!") ? cellRange : `${safeTitle}!${cellRange}`;

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(fullRange)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Chyba čtení buněk Google Sheets (${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as { values?: string[][] };
  return data.values ?? [];
}

export async function createGoogleSpreadsheet(params: {
  title: string;
  initialSheetTitle?: string;
  initialRows?: string[][];
}): Promise<GoogleSpreadsheetMeta> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const tabTitle = params.initialSheetTitle?.trim() || "Projekt";
  const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      properties: { title: params.title.trim() || "Vega2 Tabulka" },
      sheets: [{ properties: { title: tabTitle } }],
    }),
  });
  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Nelze vytvořit tabulku Google Sheets (${createRes.status}): ${errText.slice(0, 180)}`);
  }
  const created = (await createRes.json()) as {
    spreadsheetId: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
  };
  const meta = await getGoogleSpreadsheetMetadata(created.spreadsheetId);
  const firstTab = meta.sheets[0]?.title || tabTitle;

  if (params.initialRows && params.initialRows.length > 0) {
    await appendGoogleSheetRow(created.spreadsheetId, firstTab, params.initialRows);
  }
  return meta;
}

export async function appendGoogleSheetRow(
  spreadsheetId: string,
  sheetTitle: string,
  rows: string[][]
): Promise<void> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const safeTitle = sheetTitle.includes(" ")
    ? `'${sheetTitle.replace(/'/g, "''")}'`
    : sheetTitle;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${safeTitle}!A1`)}:append?valueInputOption=USER_ENTERED`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        majorDimension: "ROWS",
        values: rows,
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Nelze přidat řádek do Google Sheets (${res.status}): ${errText.slice(0, 180)}`);
  }
}

export async function updateGoogleSheetRange(
  spreadsheetId: string,
  sheetTitle: string,
  cellRange: string,
  values: string[][]
): Promise<void> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error("NEED_GOOGLE_DRIVE_AUTH");
  }
  const safeTitle = sheetTitle.includes(" ")
    ? `'${sheetTitle.replace(/'/g, "''")}'`
    : sheetTitle;
  const fullRange = cellRange.includes("!") ? cellRange : `${safeTitle}!${cellRange}`;

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(fullRange)}?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        majorDimension: "ROWS",
        values,
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Nelze přepsat oblast v Google Sheets (${res.status}): ${errText.slice(0, 180)}`);
  }
}
