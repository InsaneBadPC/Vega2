import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  Check,
  Cloud,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Table,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  appendGoogleSheetRow,
  createGoogleSpreadsheet,
  deleteGoogleDriveFile,
  deleteWorkspaceFileFromFirestore,
  getAccessToken,
  getGoogleSpreadsheetMetadata,
  googleSignIn,
  initAuth,
  listGoogleDriveFiles,
  listGoogleSpreadsheets,
  listWorkspaceFilesFromFirestore,
  logoutGoogle,
  readGoogleDriveFileContent,
  readGoogleSheetValues,
  saveWorkspaceFileToFirestore,
  updateGoogleSheetRange,
  uploadWorkspaceFileToGoogleDrive,
  type CloudWorkspaceFileRecord,
  type GoogleDriveFileItem,
  type GoogleSpreadsheetMeta,
} from "@/lib/firebaseCloudDrive";
import type { ProjectFile } from "@/lib/workspaceStore";

export function GoogleDriveCloudModal({
  open,
  workspaceFiles,
  onImportFileToWorkspace,
  onClose,
  onNotice,
}: {
  open: boolean;
  workspaceFiles: ProjectFile[];
  onImportFileToWorkspace: (path: string, content: string) => void;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [activeTab, setActiveTab] = useState<"drive" | "sheets" | "firestore">("drive");

  const [driveFiles, setDriveFiles] = useState<GoogleDriveFileItem[]>([]);
  const [driveSearch, setDriveSearch] = useState("");
  const [loadingDrive, setLoadingDrive] = useState(false);

  const [spreadsheets, setSpreadsheets] = useState<GoogleDriveFileItem[]>([]);
  const [selectedSheetId, setSelectedSheetId] = useState<string>("");
  const [sheetMeta, setSheetMeta] = useState<GoogleSpreadsheetMeta | null>(null);
  const [selectedTabTitle, setSelectedTabTitle] = useState<string>("");
  const [sheetRange, setSheetRange] = useState<string>("A1:F20");
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);
  const [newSpreadsheetTitle, setNewSpreadsheetTitle] = useState<string>(
    "Vega2 · Přehled projektu"
  );
  const [newRowValuesInput, setNewRowValuesInput] = useState<string>(
    "Úkol #1, Kilo Code, Hotovo, 100%"
  );
  const [updateRangeTarget, setUpdateRangeTarget] = useState<string>("A1:D1");
  const [updateRangeInput, setUpdateRangeInput] = useState<string>(
    "Úkol, Agent, Stav, Pokrok"
  );

  const [firestoreFiles, setFirestoreFiles] = useState<CloudWorkspaceFileRecord[]>([]);
  const [loadingFirestore, setLoadingFirestore] = useState(false);
  const [selectedLocalPath, setSelectedLocalPath] = useState<string>(
    workspaceFiles[0]?.path || ""
  );
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Mandatory confirmation dialog state for destructive/mutating operations on Google Drive & Firestore
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    const unsub = initAuth(
      (authUser, token) => {
        setUser(authUser);
        setNeedsAuth(!token);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (workspaceFiles.length > 0 && !selectedLocalPath) {
      setSelectedLocalPath(workspaceFiles[0].path);
    }
  }, [workspaceFiles, selectedLocalPath]);

  const refreshDriveAndFirestore = async (search = driveSearch) => {
    setErrorMessage("");
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLoadingDrive(true);
    setLoadingFirestore(true);
    setLoadingSheets(true);
    try {
      const [dFiles, fsFiles, sFiles] = await Promise.all([
        listGoogleDriveFiles(search),
        listWorkspaceFilesFromFirestore(),
        listGoogleSpreadsheets(search),
      ]);
      setDriveFiles(dFiles);
      setFirestoreFiles(fsFiles);
      setSpreadsheets(sFiles);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "NEED_GOOGLE_DRIVE_AUTH") {
        setNeedsAuth(true);
      } else {
        setErrorMessage(msg);
      }
    } finally {
      setLoadingDrive(false);
      setLoadingFirestore(false);
      setLoadingSheets(false);
    }
  };

  useEffect(() => {
    if (open && !needsAuth) {
      void refreshDriveAndFirestore();
    }
  }, [open, needsAuth]);

  if (!open) return null;

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setErrorMessage("");
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setNeedsAuth(false);
        setStatusMessage(`Přihlášen jako ${res.user.email || res.user.displayName}`);
        onNotice?.("Google Drive & Cloud DB připojeny");
        await refreshDriveAndFirestore();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Přihlášení přes Google selhalo.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logoutGoogle();
    setUser(null);
    setNeedsAuth(true);
    setDriveFiles([]);
    setFirestoreFiles([]);
    setStatusMessage("Odhlášeno z Google účtu.");
  };

  const handleImportFromDrive = async (file: GoogleDriveFileItem) => {
    setErrorMessage("");
    setStatusMessage(`Stahuji „${file.name}“ z Google Drive…`);
    try {
      const content = await readGoogleDriveFileContent(file);
      onImportFileToWorkspace(file.name, content);
      await saveWorkspaceFileToFirestore({
        path: file.name,
        content,
        driveFileId: file.id,
      });
      setStatusMessage(`Soubor „${file.name}“ importován do VR kokpitu a uložen do Cloud DB.`);
      onNotice?.(`Importováno z Google Drive: ${file.name}`);
      await refreshDriveAndFirestore();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const performUploadLocalFile = async (
    localFile: ProjectFile,
    existingDriveId?: string
  ) => {
    setErrorMessage("");
    setStatusMessage(`Nahrávám „${localFile.path}“ na Google Drive a do Cloud DB…`);
    try {
      const uploaded = await uploadWorkspaceFileToGoogleDrive({
        name: localFile.path,
        content: localFile.content,
        existingDriveFileId: existingDriveId,
      });
      await saveWorkspaceFileToFirestore({
        path: localFile.path,
        content: localFile.content,
        driveFileId: uploaded.id,
      });
      setStatusMessage(
        `Soubor „${localFile.path}“ byl synchronizován na Google Drive (ID: ${uploaded.id}) i do Cloud DB.`
      );
      onNotice?.(`Nahráno na Google Drive: ${localFile.path}`);
      await refreshDriveAndFirestore();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUploadButton = () => {
    const localFile = workspaceFiles.find((f) => f.path === selectedLocalPath);
    if (!localFile) return;

    const baseName = localFile.path.split("/").pop() || localFile.path;
    const existingOnDrive = driveFiles.find((d) => d.name === baseName);

    if (existingOnDrive) {
      // Mandatory user confirmation before overwriting existing Google Drive file
      setPendingConfirm({
        title: `Přepsat existující soubor „${existingOnDrive.name}“ na Google Drive?`,
        description: `Soubor „${existingOnDrive.name}“ již na tvém Google Drive existuje (ID: ${existingOnDrive.id}). Potvrzením přepíšeš jeho obsah aktuální verzí z VR kokpitu (${localFile.content.length} znaků).`,
        confirmLabel: "Potvrdit přepsání na Google Drive",
        onConfirm: async () => {
          await performUploadLocalFile(localFile, existingOnDrive.id);
        },
      });
      return;
    }

    void performUploadLocalFile(localFile);
  };

  const requestDeleteDriveFile = (file: GoogleDriveFileItem) => {
    setPendingConfirm({
      title: `Smazat soubor „${file.name}“ z Google Drive?`,
      description: `Opravdu chceš trvale odstranit soubor „${file.name}“ (ID: ${file.id}) ze svého Google Drive? Tuto akci nelze vrátit zpět.`,
      confirmLabel: "Smazat z Google Drive",
      onConfirm: async () => {
        await deleteGoogleDriveFile(file.id);
        setStatusMessage(`Soubor „${file.name}“ byl odstraněn z Google Drive.`);
        onNotice?.(`Smazáno z Google Drive: ${file.name}`);
        await refreshDriveAndFirestore();
      },
    });
  };

  const requestDeleteFirestoreFile = (rec: CloudWorkspaceFileRecord) => {
    setPendingConfirm({
      title: `Odstranit záznam „${rec.path}“ z Cloud DB?`,
      description: `Opravdu chceš smazat uložený záznam „${rec.path}“ z databáze Firestore?`,
      confirmLabel: "Smazat z Cloud DB",
      onConfirm: async () => {
        await deleteWorkspaceFileFromFirestore(rec.id);
        setStatusMessage(`Záznam „${rec.path}“ odstraněn z Cloud DB.`);
        await refreshDriveAndFirestore();
      },
    });
  };

  const handleOpenSpreadsheet = async (spreadsheetId: string) => {
    setErrorMessage("");
    setLoadingSheets(true);
    try {
      const meta = await getGoogleSpreadsheetMetadata(spreadsheetId);
      setSelectedSheetId(meta.spreadsheetId);
      setSheetMeta(meta);
      const firstTab = meta.sheets[0]?.title || "List1";
      setSelectedTabTitle(firstTab);
      const rows = await readGoogleSheetValues(meta.spreadsheetId, firstTab, sheetRange);
      setSheetRows(rows);
      setStatusMessage(
        `Načtena tabulka „${meta.title}“ (list „${firstTab}“, ${rows.length} řádků).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSheets(false);
    }
  };

  const handleSelectSheetTab = async (tabTitle: string) => {
    if (!sheetMeta) return;
    setSelectedTabTitle(tabTitle);
    setLoadingSheets(true);
    try {
      const rows = await readGoogleSheetValues(
        sheetMeta.spreadsheetId,
        tabTitle,
        sheetRange
      );
      setSheetRows(rows);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSheets(false);
    }
  };

  const handleCreateNewSpreadsheet = async () => {
    setErrorMessage("");
    setLoadingSheets(true);
    try {
      const created = await createGoogleSpreadsheet({
        title: newSpreadsheetTitle,
        initialSheetTitle: "Soubory_Projektu",
        initialRows: [
          ["Soubor", "Jazyk", "Velikost (znaků)", "Stav"],
          ...workspaceFiles.slice(0, 12).map((f) => [
            f.path,
            f.language,
            String(f.content.length),
            f.content !== f.originalContent ? "Upraveno" : "Synchronizováno",
          ]),
        ],
      });
      setStatusMessage(`Vytvořena nová Google Sheets tabulka „${created.title}“!`);
      onNotice?.(`Vytvořena tabulka Google Sheets: ${created.title}`);
      await refreshDriveAndFirestore();
      await handleOpenSpreadsheet(created.spreadsheetId);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSheets(false);
    }
  };

  const requestAppendSheetRow = () => {
    if (!sheetMeta || !selectedTabTitle) return;
    const cells = newRowValuesInput
      .split(",")
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    if (cells.length === 0) return;

    setPendingConfirm({
      title: `Přidat nový řádek do tabulky „${sheetMeta.title}“ (list „${selectedTabTitle}“)?`,
      description: `Potvrď zápis nového řádku [${cells.join(" | ")}] na konec listu „${selectedTabTitle}“ v Google Sheets.`,
      confirmLabel: "Potvrdit zápis do Google Sheets",
      onConfirm: async () => {
        await appendGoogleSheetRow(sheetMeta.spreadsheetId, selectedTabTitle, [cells]);
        const rows = await readGoogleSheetValues(
          sheetMeta.spreadsheetId,
          selectedTabTitle,
          sheetRange
        );
        setSheetRows(rows);
        setStatusMessage(`Řádek byl přidán do listu „${selectedTabTitle}“.`);
        onNotice?.(`Zapsán řádek do Google Sheets: ${sheetMeta.title}`);
      },
    });
  };

  const requestOverwriteSheetRange = () => {
    if (!sheetMeta || !selectedTabTitle) return;
    const cells = updateRangeInput.split(",").map((c) => c.trim());
    setPendingConfirm({
      title: `Přepsat buňky ${selectedTabTitle}!${updateRangeTarget} v tabulce „${sheetMeta.title}“?`,
      description: `Tato akce přepíše existující data v oblasti „${selectedTabTitle}!${updateRangeTarget}“ hodnotami [${cells.join(" | ")}]. Chceš pokračovat?`,
      confirmLabel: "Potvrdit přepsání buněk",
      onConfirm: async () => {
        await updateGoogleSheetRange(
          sheetMeta.spreadsheetId,
          selectedTabTitle,
          updateRangeTarget,
          [cells]
        );
        const rows = await readGoogleSheetValues(
          sheetMeta.spreadsheetId,
          selectedTabTitle,
          sheetRange
        );
        setSheetRows(rows);
        setStatusMessage(
          `Oblast ${selectedTabTitle}!${updateRangeTarget} byla aktualizována.`
        );
        onNotice?.(`Aktualizovány buňky v Google Sheets: ${updateRangeTarget}`);
      },
    });
  };

  return (
    <div
      className="vr-settings-backdrop"
      onClick={onClose}
      data-testid="google-drive-cloud-modal"
    >
      <section
        className="vr-settings-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(940px, 98vw)",
          maxHeight: "92dvh",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div className="vr-settings-head">
          <div>
            <strong>Google Drive & Cloud Database · Synchronizace souborů a projektů VR kokpitu</strong>
            <span>
              Projekt: <code>gen-lang-client-0848602080</code> · Účet:{" "}
              <code>{user?.email || "Nepřihlášen"}</code> · Stav:{" "}
              <code style={{ color: !needsAuth ? "#6df2b4" : "#fde047" }}>
                {!needsAuth ? "Google Drive OAuth aktivní" : "Vyžaduje přihlášení přes Google"}
              </code>
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            {!needsAuth && (
              <button
                type="button"
                className="select-chip"
                onClick={() => void handleLogout()}
                data-testid="google-drive-logout-btn"
              >
                <LogOut size={12} /> Odhlásit
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label="Zavřít Google Drive"
              data-testid="close-google-drive-modal-btn"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Official Sign in with Google button whenever unauthenticated */}
        {needsAuth ? (
          <div
            style={{
              padding: 20,
              borderRadius: 14,
              border: "1px solid rgba(56, 224, 255, 0.4)",
              background: "rgba(4, 17, 38, 0.9)",
              display: "grid",
              justifyItems: "center",
              gap: 12,
              textAlign: "center",
            }}
          >
            <Cloud size={28} color="#38e0ff" />
            <div>
              <strong style={{ fontSize: 14, color: "#eafbff", display: "block" }}>
                Připojit Google Drive & Cloud databázi
              </strong>
              <span style={{ fontSize: 11.5, color: "#8cb5cf" }}>
                Přihlas se svým Google účtem pro procházení, import a zálohování souborů projektu přímo na Google Drive a do cloudové databáze.
              </span>
            </div>

            <button
              type="button"
              className="gsi-material-button"
              disabled={isLoggingIn}
              onClick={() => void handleLogin()}
              data-testid="google-signin-button"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                padding: "9px 18px",
                borderRadius: 20,
                border: "1px solid #747775",
                background: "#ffffff",
                color: "#1f1f1f",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              <div className="gsi-material-button-state" />
              <div
                className="gsi-material-button-content-wrapper"
                style={{ display: "flex", alignItems: "center", gap: 10 }}
              >
                <div className="gsi-material-button-icon" style={{ width: 18, height: 18 }}>
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: "block", width: 18, height: 18 }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? "Přihlašuji…" : "Sign in with Google"}
                </span>
              </div>
            </button>
          </div>
        ) : (
          <>
            {/* Upload current cockpit file to Google Drive & Cloud DB */}
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid rgba(56, 224, 255, 0.35)",
                background: "rgba(5, 20, 44, 0.88)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, color: "#bde8ff", fontWeight: 600 }}>
                  Nahrát soubor z VR kokpitu na Google Drive & Cloud DB:
                </span>
                <select
                  value={selectedLocalPath}
                  onChange={(e) => setSelectedLocalPath(e.target.value)}
                  style={{
                    padding: "5px 8px",
                    borderRadius: 7,
                    background: "rgba(3, 14, 30, 0.95)",
                    border: "1px solid rgba(64, 202, 255, 0.4)",
                    color: "#eafbff",
                    fontSize: 11,
                  }}
                  data-testid="drive-upload-file-select"
                >
                  {workspaceFiles.map((f) => (
                    <option key={f.path} value={f.path}>
                      {f.path} ({f.content.length} B)
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="select-chip active"
                  onClick={handleUploadButton}
                  data-testid="drive-upload-selected-btn"
                >
                  <Upload size={12} /> Nahrát na Google Drive & Cloud DB
                </button>
                <button
                  type="button"
                  className="select-chip"
                  onClick={() => void refreshDriveAndFirestore()}
                >
                  <RefreshCw size={12} /> Obnovit seznam
                </button>
              </div>
            </div>

            {/* Tabs: Google Drive vs Google Sheets vs Cloud DB */}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`select-chip ${activeTab === "drive" ? "active" : ""}`}
                onClick={() => setActiveTab("drive")}
                data-testid="cloud-tab-drive"
              >
                <FolderOpen size={12} /> Google Drive ({driveFiles.length})
              </button>
              <button
                type="button"
                className={`select-chip ${activeTab === "sheets" ? "active" : ""}`}
                onClick={() => setActiveTab("sheets")}
                data-testid="cloud-tab-sheets"
              >
                <Table size={12} /> Google Sheets ({spreadsheets.length})
              </button>
              <button
                type="button"
                className={`select-chip ${activeTab === "firestore" ? "active" : ""}`}
                onClick={() => setActiveTab("firestore")}
                data-testid="cloud-tab-firestore"
              >
                <Database size={12} /> Synchronizováno v Cloud DB ({firestoreFiles.length})
              </button>
            </div>

            {activeTab === "drive" && (
              <div style={{ display: "grid", gap: 8, overflowY: "auto" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6 }}>
                  <input
                    type="text"
                    value={driveSearch}
                    onChange={(e) => setDriveSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void refreshDriveAndFirestore(driveSearch);
                    }}
                    placeholder="Hledat soubory na Google Drive podle názvu…"
                    style={{
                      padding: "6px 10px",
                      borderRadius: 8,
                      background: "rgba(3, 14, 30, 0.9)",
                      border: "1px solid rgba(64, 202, 255, 0.35)",
                      color: "#e9f8ff",
                      fontSize: 11.5,
                    }}
                    data-testid="google-drive-search-input"
                  />
                  <button
                    type="button"
                    className="select-chip active"
                    onClick={() => void refreshDriveAndFirestore(driveSearch)}
                  >
                    <Search size={12} /> Hledat na Drive
                  </button>
                </div>

                <div
                  style={{
                    maxHeight: 310,
                    overflowY: "auto",
                    display: "grid",
                    gap: 6,
                  }}
                >
                  {loadingDrive ? (
                    <div style={{ padding: 14, fontSize: 11.5, color: "#8cb5cf" }}>
                      Načítám soubory z Google Drive…
                    </div>
                  ) : driveFiles.length === 0 ? (
                    <div style={{ padding: 14, fontSize: 11.5, color: "#8cb5cf" }}>
                      Žádné soubory nenalezeny. Nahraj soubor z kokpitu tlačítkem výše.
                    </div>
                  ) : (
                    driveFiles.map((df) => (
                      <div
                        key={df.id}
                        style={{
                          padding: "8px 10px",
                          borderRadius: 9,
                          border: "1px solid rgba(64, 202, 255, 0.25)",
                          background: "rgba(3, 12, 27, 0.9)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          fontSize: 11,
                        }}
                      >
                        <div>
                          <strong style={{ color: "#eafbff" }}>{df.name}</strong>
                          <span style={{ display: "block", fontSize: 10, color: "#8cb5cf" }}>
                            Typ: <code>{df.mimeType}</code>{" "}
                            {df.modifiedTime
                              ? `· Upraveno: ${new Date(df.modifiedTime).toLocaleString("cs-CZ")}`
                              : ""}
                          </span>
                        </div>
                        <div style={{ display: "flex", gap: 5 }}>
                          <button
                            type="button"
                            className="select-chip active"
                            onClick={() => void handleImportFromDrive(df)}
                            title="Načíst obsah souboru z Google Drive do editoru VR kokpitu"
                          >
                            <Download size={11} /> Importovat do kokpitu
                          </button>
                          {df.webViewLink && (
                            <a
                              href={df.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="select-chip"
                              style={{ textDecoration: "none" }}
                            >
                              <ExternalLink size={11} /> Drive
                            </a>
                          )}
                          <button
                            type="button"
                            className="select-chip danger"
                            onClick={() => requestDeleteDriveFile(df)}
                            title="Smazat soubor z Google Drive (vyžaduje potvrzení)"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {activeTab === "sheets" && (
              <div style={{ display: "grid", gap: 10, overflowY: "auto" }}>
                {/* Create new Google Sheet with project files export */}
                <div
                  style={{
                    padding: "9px 11px",
                    borderRadius: 10,
                    border: "1px solid rgba(109, 242, 180, 0.4)",
                    background: "rgba(5, 24, 38, 0.9)",
                    display: "grid",
                    gridTemplateColumns: "1fr auto",
                    gap: 8,
                    alignItems: "center",
                  }}
                >
                  <input
                    type="text"
                    value={newSpreadsheetTitle}
                    onChange={(e) => setNewSpreadsheetTitle(e.target.value)}
                    placeholder="Název nové tabulky Google Sheets…"
                    data-testid="new-google-sheet-title-input"
                    style={{
                      padding: "6px 9px",
                      borderRadius: 7,
                      background: "rgba(2, 11, 24, 0.95)",
                      border: "1px solid rgba(64, 202, 255, 0.35)",
                      color: "#eafbff",
                      fontSize: 11,
                    }}
                  />
                  <button
                    type="button"
                    className="select-chip active"
                    disabled={loadingSheets}
                    onClick={() => void handleCreateNewSpreadsheet()}
                    data-testid="create-google-sheet-btn"
                  >
                    <Plus size={12} /> + Vytvořit tabulku Google Sheets (s exportem projektu)
                  </button>
                </div>

                {/* List of user's Google Spreadsheets */}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>
                    Tvoje tabulky Google Sheets:
                  </span>
                  {spreadsheets.length === 0 ? (
                    <span style={{ fontSize: 10.5, color: "#94a3b8" }}>
                      Zatím žádné tabulky — vytvoř novou tlačítkem výše.
                    </span>
                  ) : (
                    spreadsheets.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        className={`select-chip ${selectedSheetId === sp.id ? "active" : ""}`}
                        onClick={() => void handleOpenSpreadsheet(sp.id)}
                        data-testid={`open-google-sheet-${sp.id}`}
                      >
                        <Table size={11} /> {sp.name}
                      </button>
                    ))
                  )}
                </div>

                {/* Active Spreadsheet Inspector & Editor */}
                {sheetMeta && (
                  <div
                    data-testid="active-google-sheet-panel"
                    style={{
                      padding: 10,
                      borderRadius: 11,
                      border: "1px solid rgba(56, 224, 255, 0.45)",
                      background: "rgba(3, 13, 29, 0.94)",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 6,
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 12.5, color: "#eafbff" }}>
                          {sheetMeta.title}
                        </strong>
                        <span style={{ fontSize: 10, color: "#8cb5cf", display: "block" }}>
                          ID: <code>{sheetMeta.spreadsheetId}</code> · Aktivní list:{" "}
                          <code style={{ color: "#6df2b4" }}>{selectedTabTitle}</code>
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                        <span style={{ fontSize: 10.5, color: "#8cb5cf" }}>Listy (z metadat):</span>
                        {sheetMeta.sheets.map((tab) => (
                          <button
                            key={tab.sheetId}
                            type="button"
                            className={`select-chip ${
                              selectedTabTitle === tab.title ? "active" : ""
                            }`}
                            onClick={() => void handleSelectSheetTab(tab.title)}
                            data-testid={`sheet-tab-${tab.title}`}
                          >
                            {tab.title}
                          </button>
                        ))}
                        {sheetMeta.spreadsheetUrl && (
                          <a
                            href={sheetMeta.spreadsheetUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="select-chip"
                            style={{ textDecoration: "none" }}
                          >
                            <ExternalLink size={11} /> Otevřít v Google Sheets
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Range reader */}
                    <div style={{ display: "grid", gridTemplateColumns: "150px auto 1fr", gap: 6, alignItems: "center" }}>
                      <input
                        type="text"
                        value={sheetRange}
                        onChange={(e) => setSheetRange(e.target.value)}
                        placeholder="Oblast (např. A1:F20)"
                        style={{
                          padding: "5px 8px",
                          borderRadius: 6,
                          background: "rgba(2, 10, 22, 0.95)",
                          border: "1px solid rgba(64, 202, 255, 0.35)",
                          color: "#6df2b4",
                          fontFamily: "var(--font-mono, monospace)",
                          fontSize: 10.5,
                        }}
                      />
                      <button
                        type="button"
                        className="select-chip active"
                        onClick={() => void handleSelectSheetTab(selectedTabTitle)}
                      >
                        <RefreshCw size={11} /> Načíst buňky ({selectedTabTitle}!{sheetRange})
                      </button>
                      <button
                        type="button"
                        className="select-chip"
                        onClick={() => {
                          const csv = sheetRows.map((r) => r.join(",")).join("\n");
                          onImportFileToWorkspace(
                            `${sheetMeta.title.replace(/\s+/g, "_")}_${selectedTabTitle}.csv`,
                            csv
                          );
                          onNotice?.(`Tabulka ${sheetMeta.title} importována do editoru jako CSV`);
                        }}
                      >
                        <Download size={11} /> Importovat list do kokpitu jako CSV
                      </button>
                    </div>

                    {/* Rendered Sheet Table */}
                    <div
                      style={{
                        maxHeight: 175,
                        overflow: "auto",
                        borderRadius: 8,
                        border: "1px solid rgba(64, 202, 255, 0.22)",
                        background: "rgba(2, 8, 18, 0.95)",
                      }}
                    >
                      {sheetRows.length === 0 ? (
                        <div style={{ padding: 10, fontSize: 11, color: "#8cb5cf" }}>
                          List „{selectedTabTitle}“ zatím neobsahuje žádné buňky v oblasti {sheetRange}.
                        </div>
                      ) : (
                        <table
                          style={{
                            width: "100%",
                            borderCollapse: "collapse",
                            fontSize: 10.5,
                            color: "#eafbff",
                          }}
                        >
                          <tbody>
                            {sheetRows.map((row, rIdx) => (
                              <tr
                                key={rIdx}
                                style={{
                                  background:
                                    rIdx === 0
                                      ? "rgba(18, 52, 92, 0.65)"
                                      : rIdx % 2 === 0
                                        ? "rgba(4, 15, 32, 0.6)"
                                        : "transparent",
                                  fontWeight: rIdx === 0 ? 700 : 400,
                                }}
                              >
                                {row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    style={{
                                      padding: "4px 8px",
                                      borderBottom: "1px solid rgba(64, 202, 255, 0.14)",
                                      borderRight: "1px solid rgba(64, 202, 255, 0.1)",
                                    }}
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>

                    {/* Append Row & Update Range (both gated by Mandatory Confirmation Dialog) */}
                    <div style={{ display: "grid", gap: 6 }}>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6 }}>
                        <input
                          type="text"
                          value={newRowValuesInput}
                          onChange={(e) => setNewRowValuesInput(e.target.value)}
                          placeholder="Hodnoty nového řádku oddělené čárkou (např. Úkol #2, Antigravity, Hotovo, 100%)…"
                          data-testid="sheet-append-row-input"
                          style={{
                            padding: "5px 8px",
                            borderRadius: 6,
                            background: "rgba(2, 10, 22, 0.95)",
                            border: "1px solid rgba(64, 202, 255, 0.35)",
                            color: "#eafbff",
                            fontSize: 10.5,
                          }}
                        />
                        <button
                          type="button"
                          className="select-chip active"
                          onClick={requestAppendSheetRow}
                          data-testid="sheet-append-row-btn"
                        >
                          <Plus size={11} /> Přidat řádek (s potvrzením)
                        </button>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "110px 1fr auto", gap: 6 }}>
                        <input
                          type="text"
                          value={updateRangeTarget}
                          onChange={(e) => setUpdateRangeTarget(e.target.value)}
                          placeholder="A1:D1"
                          style={{
                            padding: "5px 8px",
                            borderRadius: 6,
                            background: "rgba(2, 10, 22, 0.95)",
                            border: "1px solid rgba(64, 202, 255, 0.35)",
                            color: "#fde047",
                            fontFamily: "var(--font-mono, monospace)",
                            fontSize: 10.5,
                          }}
                        />
                        <input
                          type="text"
                          value={updateRangeInput}
                          onChange={(e) => setUpdateRangeInput(e.target.value)}
                          placeholder="Nové hodnoty buněk oddělené čárkou…"
                          style={{
                            padding: "5px 8px",
                            borderRadius: 6,
                            background: "rgba(2, 10, 22, 0.95)",
                            border: "1px solid rgba(64, 202, 255, 0.35)",
                            color: "#eafbff",
                            fontSize: 10.5,
                          }}
                        />
                        <button
                          type="button"
                          className="select-chip"
                          onClick={requestOverwriteSheetRange}
                          data-testid="sheet-overwrite-range-btn"
                        >
                          Přepsat oblast (s potvrzením)
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "firestore" && (
              <div
                style={{
                  maxHeight: 340,
                  overflowY: "auto",
                  display: "grid",
                  gap: 6,
                }}
              >
                {loadingFirestore ? (
                  <div style={{ padding: 14, fontSize: 11.5, color: "#8cb5cf" }}>
                    Načítám dokumenty z Cloud DB…
                  </div>
                ) : firestoreFiles.length === 0 ? (
                  <div style={{ padding: 14, fontSize: 11.5, color: "#8cb5cf" }}>
                    V Cloud DB zatím nejsou uložené žádné soubory.
                  </div>
                ) : (
                  firestoreFiles.map((rec) => (
                    <div
                      key={rec.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 9,
                        border: "1px solid rgba(64, 202, 255, 0.25)",
                        background: "rgba(3, 12, 27, 0.9)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        fontSize: 11,
                      }}
                    >
                      <div>
                        <strong style={{ color: "#eafbff" }}>{rec.path}</strong>
                        <span style={{ display: "block", fontSize: 10, color: "#8cb5cf" }}>
                          Velikost: {rec.content.length} znaků{" "}
                          {rec.driveFileId ? `· Google Drive ID: ${rec.driveFileId}` : ""}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 5 }}>
                        <button
                          type="button"
                          className="select-chip active"
                          onClick={() => {
                            onImportFileToWorkspace(rec.path, rec.content);
                            onNotice?.(`Obnoveno z Cloud DB: ${rec.path}`);
                          }}
                        >
                          <FileCode2 size={11} /> Otevřít v editoru
                        </button>
                        <button
                          type="button"
                          className="select-chip danger"
                          onClick={() => requestDeleteFirestoreFile(rec)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        )}

        {/* Confirmation Dialog for Destructive / Mutating Actions */}
        {pendingConfirm && (
          <div
            data-testid="google-drive-confirm-dialog"
            style={{
              padding: 12,
              borderRadius: 12,
              border: "1px solid rgba(251, 113, 133, 0.85)",
              background: "rgba(56, 12, 26, 0.94)",
              display: "grid",
              gap: 8,
            }}
          >
            <strong style={{ fontSize: 12.5, color: "#ffe4e6", display: "flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={14} color="#fda4af" /> {pendingConfirm.title}
            </strong>
            <span style={{ fontSize: 11, color: "#fecdd3" }}>{pendingConfirm.description}</span>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="select-chip"
                onClick={() => setPendingConfirm(null)}
                data-testid="google-drive-confirm-cancel-btn"
              >
                Zrušit
              </button>
              <button
                type="button"
                className="select-chip danger"
                onClick={async () => {
                  const action = pendingConfirm.onConfirm;
                  setPendingConfirm(null);
                  try {
                    await action();
                  } catch (err) {
                    setErrorMessage(err instanceof Error ? err.message : String(err));
                  }
                }}
                data-testid="google-drive-confirm-proceed-btn"
              >
                <Check size={11} /> {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        )}

        {(statusMessage || errorMessage) && (
          <div
            style={{
              fontSize: 11,
              color: errorMessage ? "#fda4af" : "#6df2b4",
              paddingTop: 2,
            }}
          >
            {errorMessage || statusMessage}
          </div>
        )}
      </section>
    </div>
  );
}
