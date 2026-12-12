
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import AccountAvatar from "@/components/account/AccountAvatar";
import AdminNotificationBell from "@/components/admin/AdminNotificationBell";
import AdminProfileMenu from "@/components/admin/AdminProfileMenu";
import { useAccountProfile } from "@/components/account/accountProfileStore";
import AdminSidebar from "@/components/admin/AdminSidebar";
import { logoutCurrentDevice } from "@/lib/authLogout";
import {
  createAdminBackup,
  downloadAdminBackup,
  listAdminBackups,
  restoreAdminBackup,
  type AdminBackupMetadata,
} from "@/lib/adminApi";
import {
  X,
  UserRound,
  LockKeyhole,
  DatabaseBackup,
  Download,
  Upload,
  RotateCcw,
  Save,
  Monitor,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Clock,
} from "lucide-react";

type Backup = {
  id: string;
  date: string;
  size: string;
  filename: string;
  totalRows: number;
};

function formatBackupDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBackupSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function toBackupItem(meta: AdminBackupMetadata): Backup {
  return {
    id: meta.id,
    date: formatBackupDate(meta.createdAt),
    size: formatBackupSize(meta.sizeBytes),
    filename: meta.filename,
    totalRows: meta.totalRows,
  };
}

export default function Settings() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { userId, account } = useAccountProfile();

  const [isLoggingOut, setIsLoggingOut] = useState(false);
const [logoutError, setLogoutError] = useState<string | null>(null);

  const adminDisplayName =
    account?.displayName?.trim() ||
    account?.username?.trim() ||
    (account?.email ? account.email.split("@")[0] : null) ||
    "Admin";
  const adminEmail = account?.email || "Administrator";

const handleLogout = async () => {
  if (isLoggingOut) return;

  setIsLoggingOut(true);
  setLogoutError(null);

  try {
    await logoutCurrentDevice();

    navigate("/login", { replace: true });
  } catch (error: unknown) {
    setLogoutError(
      error instanceof Error
        ? error.message
        : "Unable to sign out. Please try again.",
    );
  } finally {
    setIsLoggingOut(false);
  }
};
  // Password modal
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");

  // Backup and restore
  const [backups, setBackups] = useState<Backup[]>([]);
  const [lastBackup, setLastBackup] = useState("No backups yet");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedBackupPayload, setUploadedBackupPayload] =
    useState<unknown | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<
    | { kind: "history"; backup: Backup }
    | { kind: "upload"; filename: string; date: string; payload: unknown }
    | null
  >(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [notification, setNotification] = useState("");

  useEffect(() => {
    if (!userId) return;
    let active = true;
    listAdminBackups(userId)
      .then((items) => {
        if (!active) return;
        const mapped = items.map(toBackupItem);
        setBackups(mapped);
        if (mapped.length > 0) {
          setLastBackup(mapped[0].date);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setNotification(
          error instanceof Error
            ? error.message
            : "Unable to load backup history.",
        );
      });
    return () => {
      active = false;
    };
  }, [userId]);

  // Save changes
  const [saved, setSaved] = useState(false);

  async function handleBackup() {
    if (!userId || isBackingUp) return;
    setIsBackingUp(true);
    setNotification("");

    try {
      const { backup } = await createAdminBackup(userId);
      const item = toBackupItem(backup);
      setBackups((current) => [item, ...current]);
      setLastBackup(item.date);
      setNotification(
        `Backup created and downloaded (${item.filename}, ${item.totalRows.toLocaleString()} records).`,
      );
    } catch (error: unknown) {
      setNotification(
        error instanceof Error ? error.message : "Unable to create backup.",
      );
    } finally {
      setIsBackingUp(false);
    }
  }

  async function handleRestore() {
    if (!restoreTarget || !userId || isRestoring) return;
    setIsRestoring(true);
    setNotification("");

    try {
      const summary =
        restoreTarget.kind === "history"
          ? await restoreAdminBackup(userId, {
              backupId: restoreTarget.backup.id,
            })
          : await restoreAdminBackup(userId, {
              backup: restoreTarget.payload,
            });

      setNotification(
        `Database restored successfully (${summary.totalRowsRestored.toLocaleString()} records restored).`,
      );
      if (restoreTarget.kind === "upload") {
        setSelectedFile(null);
        setUploadedBackupPayload(null);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
      setRestoreTarget(null);
    } catch (error: unknown) {
      setNotification(
        error instanceof Error
          ? error.message
          : "Unable to restore backup. The file may be invalid or corrupted.",
      );
      setRestoreTarget(null);
    } finally {
      setIsRestoring(false);
    }
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) return;

    const validExtension =
      file.name.toLowerCase().endsWith(".json") ||
      file.name.toLowerCase().endsWith(".qroute-backup.json");

    if (!validExtension) {
      setNotification(
        "Please select a valid QRoute backup file (.json or .qroute-backup.json).",
      );
      setSelectedFile(null);
      setUploadedBackupPayload(null);
      event.target.value = "";
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        parsed.format !== "qroute-backup" ||
        parsed.version !== 1 ||
        typeof parsed.checksum !== "string" ||
        typeof parsed.tables !== "object" ||
        parsed.tables === null
      ) {
        throw new Error("Invalid QRoute backup file format.");
      }

      setSelectedFile(file);
      setUploadedBackupPayload(parsed);
      setNotification(
        `Validated backup file: ${file.name}. Click "Restore Uploaded Backup" to proceed.`,
      );
    } catch {
      setNotification(
        "The selected file is corrupted or not a valid QRoute backup file.",
      );
      setSelectedFile(null);
      setUploadedBackupPayload(null);
      event.target.value = "";
    }
  }

  function handleUpload() {
    if (!selectedFile || !uploadedBackupPayload) {
      fileInputRef.current?.click();
      return;
    }

    const parsed = uploadedBackupPayload as { createdAt?: unknown };
    const dateLabel =
      typeof parsed.createdAt === "string"
        ? formatBackupDate(parsed.createdAt)
        : selectedFile.name;

    setRestoreTarget({
      kind: "upload",
      filename: selectedFile.name,
      date: dateLabel,
      payload: uploadedBackupPayload,
    });
  }

  function handlePasswordChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordMessage("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordMessage("Please complete all password fields.");
      return;
    }

    if (newPassword.length < 8) {
      setPasswordMessage("New password must be at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordMessage("New passwords do not match.");
      return;
    }

    setPasswordMessage(
      "Password validation successful. Connect authentication backend to update the actual password.",
    );
  }

  function handleSaveChanges() {
    setSaved(true);

    window.setTimeout(() => {
      setSaved(false);
    }, 3000);
  }

  return (
    <div className="min-h-screen bg-[#F4F8FC] text-slate-800">
      {/* Sidebar */}
      <AdminSidebar
        activeLabel="Settings"
        onLogout={() => void handleLogout()}
        isLoggingOut={isLoggingOut}
        logoutError={logoutError}
      />

      {/* Main */}
      <main className="min-h-screen ml-[64px] sm:ml-[72px] lg:ml-[250px]">
        {/* Header */}
        <header className="sticky top-0 z-20 flex min-h-[86px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur sm:px-8 lg:px-10">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-[#102E4D] sm:text-2xl">
                Admin Settings
              </h2>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                System Configuration & Preferences
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5">
            <AdminNotificationBell adminUserId={userId ?? ""} />

            <div className="hidden h-9 w-px bg-slate-200 sm:block" />

            <AdminProfileMenu
              account={account}
              name={adminDisplayName}
              email={adminEmail}
              onLogout={() => void handleLogout()}
              isLoggingOut={isLoggingOut}
              logoutError={logoutError}
            />
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] p-5 sm:p-8 lg:p-10">
          {/* Breadcrumb */}


          {/* Settings content */}
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[1.35fr_0.9fr]">
            {/* Left column */}
            <div className="space-y-6">
              {/* Admin account */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_3px_14px_rgba(15,23,42,0.035)] sm:p-6">
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E4EFFB] text-[#102E4D]">
                    <UserRound size={20} />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900">
                      Admin Account
                    </h4>
                    <p className="mt-1 text-xs text-slate-500">
                      Manage your administrator profile.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-4">
                      <AccountAvatar
                        account={account}
                        className="h-14 w-14 border-2 border-[#102E4D] bg-[#DCE9F7] font-bold text-[#102E4D]"
                        iconSize={30}
                      />

                      <div>
                        <p className="font-semibold text-slate-800">
                          {adminDisplayName}
                        </p>
                        <p className="mt-1 text-xs text-[#5279A3]">
                          {adminEmail}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordMessage("");
                          setCurrentPassword("");
                          setNewPassword("");
                          setConfirmPassword("");
                          setPasswordModalOpen(true);
                        }}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#102E4D] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#19476D]"
                      >
                        <LockKeyhole size={16} />
                        Change Password
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* System information */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_3px_14px_rgba(15,23,42,0.035)] sm:p-6">
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E4EFFB] text-[#102E4D]">
                    <Monitor size={20} />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900">
                      System Information
                    </h4>
                    <p className="mt-1 text-xs text-slate-500">
                      Current QRoute system details.
                    </p>
                  </div>
                </div>

                <div className="space-y-4 rounded-xl bg-[#F4F8FC] p-5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-500">
                      Version
                    </span>
                    <span className="text-sm font-semibold text-[#102E4D]">
                      1.0.0
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-500">
                      Last Updated
                    </span>
                    <span className="text-sm font-semibold text-[#102E4D]">
                      September 15, 2026
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-slate-500">
                      System Status
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-700">
                      <span className="h-2 w-2 rounded-full bg-green-500" />
                      UI Preview
                    </span>
                  </div>
                </div>
              </section>

              {/* Save changes */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handleSaveChanges}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#102E4D] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#19476D]"
                >
                  {saved ? (
                    <CheckCircle2 size={17} />
                  ) : (
                    <Save size={17} />
                  )}
                  {saved ? "Changes Saved" : "Save Changes"}
                </button>

                {saved && (
                  <span className="text-sm font-medium text-green-700">
                    Settings saved in this UI preview.
                  </span>
                )}
              </div>
            </div>

            {/* Right column: Backup and restore */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_3px_14px_rgba(15,23,42,0.035)] sm:p-6">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E4EFFB] text-[#102E4D]">
                  <DatabaseBackup size={20} />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900">
                    Backup and Restore
                  </h4>
                  <p className="mt-1 text-xs text-slate-500">
                    Manage your database backups.
                  </p>
                </div>
              </div>

              {/* Last backup */}
              <div className="rounded-xl bg-[#F4F8FC] p-4">
                <p className="text-sm font-semibold text-slate-800">
                  Last backup:
                </p>
                <p className="mt-1 text-sm font-medium text-[#5279A3]">
                  {lastBackup}
                </p>

                <button
                  type="button"
                  disabled={!userId || isBackingUp}
                  onClick={() => void handleBackup()}
                  className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Download size={16} />
                  {isBackingUp ? "Creating backup..." : "Back up now"}
                </button>
              </div>

              {/* Backup history */}
              <div className="mt-6 border-t border-slate-200 pt-5">
                <div className="mb-3 flex items-center justify-between">
                  <h5 className="text-sm font-semibold text-slate-700">
                    Restore from previous backup
                  </h5>
                  <Clock size={16} className="text-slate-400" />
                </div>

                <div className="divide-y divide-slate-200">
                  {backups.length === 0 ? (
                    <p className="py-4 text-xs text-slate-500">
                      No backups created yet. Click &quot;Back up now&quot; to create one.
                    </p>
                  ) : (
                    backups.map((backup) => (
                      <div
                        key={backup.id}
                        className="flex items-center justify-between gap-3 py-4"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#102E4D]">
                            {backup.date}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {backup.size} · {backup.totalRows.toLocaleString()} records
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              userId &&
                              void downloadAdminBackup(
                                userId,
                                backup.id,
                                backup.filename,
                              )
                            }
                            title="Download backup"
                            className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50"
                          >
                            <Download size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRestoreTarget({ kind: "history", backup })
                            }
                            className="rounded-lg border border-[#102E4D]/50 px-4 py-2 text-xs font-medium text-[#102E4D] transition hover:bg-[#102E4D] hover:text-white"
                          >
                            Restore
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Upload backup */}
              <div className="mt-5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.qroute-backup.json"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[110px] w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-5 text-center transition hover:border-[#102E4D] hover:bg-[#F4F8FC]"
                >
                  <Upload size={23} className="text-slate-400" />
                  <span className="text-xs font-medium text-slate-600">
                    {selectedFile
                      ? selectedFile.name
                      : "Upload backup file"}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    QRoute backup files (.json)
                  </span>
                </button>

                {selectedFile && (
                  <button
                    type="button"
                    onClick={handleUpload}
                    className="mt-3 w-full rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D]"
                  >
                    <Upload size={15} className="mr-2 inline" />
                    Restore Uploaded Backup
                  </button>
                )}
              </div>

              {/* Notification */}
              {notification && (
                <div className="mt-5 flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 p-3">
                  <AlertCircle
                    size={17}
                    className="mt-0.5 shrink-0 text-blue-700"
                  />
                  <p className="text-xs leading-5 text-blue-800">
                    {notification}
                  </p>
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => setNotification("")}
                    className="ml-auto text-blue-500 hover:text-blue-800"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}
            </section>
          </div>

          <footer className="pb-4 pt-8 text-center text-xs text-slate-400">
            QRoute Admin Settings · UI Preview
          </footer>
        </div>
      </main>

      {/* Change password modal */}
      {passwordModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setPasswordModalOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="password-title"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="password-title"
                  className="text-xl font-bold text-[#102E4D]"
                >
                  Change Password
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Update your administrator account password.
                </p>
              </div>

              <button
                type="button"
                aria-label="Close"
                onClick={() => setPasswordModalOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handlePasswordChange} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="current-password"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  Current Password
                </label>
                <input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  placeholder="Enter current password"
                  className="h-11 w-full rounded-lg border border-slate-200 px-4 text-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="new-password"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="Enter new password"
                    className="h-11 w-full rounded-lg border border-slate-200 px-4 pr-11 text-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                  />
                  <button
                    type="button"
                    aria-label="Toggle password visibility"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff size={18} />
                    ) : (
                      <Eye size={18} />
                    )}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-400">
                  Use at least 8 characters.
                </p>
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="mb-2 block text-sm font-medium text-slate-700"
                >
                  Confirm New Password
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Confirm new password"
                  className="h-11 w-full rounded-lg border border-slate-200 px-4 text-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                />
              </div>

              {passwordMessage && (
                <div className="rounded-lg bg-blue-50 p-3 text-xs leading-5 text-blue-800">
                  {passwordMessage}
                </div>
              )}

              <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="rounded-lg bg-[#102E4D] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D]"
                >
                  Update Password
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Restore confirmation modal */}
      {restoreTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => setRestoreTarget(null)}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="restore-title"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <RotateCcw size={23} />
            </div>

            <h3
              id="restore-title"
              className="mt-4 text-xl font-bold text-[#102E4D]"
            >
              Restore Backup?
            </h3>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              Are you sure you want to restore the backup from{" "}
              <strong>
                {restoreTarget.kind === "history"
                  ? restoreTarget.backup.date
                  : restoreTarget.date}
              </strong>
              ? Existing database records may be overwritten.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={isRestoring}
                onClick={() => void handleRestore()}
                className="rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isRestoring ? "Restoring..." : "Confirm Restore"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
