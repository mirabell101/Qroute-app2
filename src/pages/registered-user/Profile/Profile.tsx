
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  updateAccountPassword,
  updateAccountUsername,
  uploadAccountPhoto,
} from "@/lib/accountApi";

import { useAccountProfile } from "@/components/account/accountProfileStore";
import AccountAvatar from "@/components/account/AccountAvatar";

import { getLegacyProfilePhotoFile } from "@/lib/legacyAccountPhoto";

interface ProfileProps {
  currentUserId: string;
  isAdmin?: boolean;
  onLogout: () => void;
}

const ACCOUNTS_KEY = "qroute_accounts";

function getLegacyProfilePhoto(userId: string): File | null {
  try {
    const stored = localStorage.getItem(ACCOUNTS_KEY);

    if (!stored) return null;

    const accounts: unknown = JSON.parse(stored);

    if (!Array.isArray(accounts)) return null;

    const account = accounts.find(
      (candidate) =>
        typeof candidate === "object" &&
        candidate !== null &&
        "id" in candidate &&
        candidate.id === userId,
    );

    return getLegacyProfilePhotoFile(account, userId);
  } catch {
    return null;
  }
}

function clearLegacyAccountData(): boolean {
  try {
    localStorage.removeItem(ACCOUNTS_KEY);
    return true;
  } catch {
    return false;
  }
}

function Profile({ currentUserId, onLogout }: ProfileProps) {
  const {
    userId: profileUserId,
    account,
    error: profileError,
    setAccount,
  } = useAccountProfile();

  const currentAccount =
    profileUserId === currentUserId ? account : null;

  const loadError =
    profileUserId === currentUserId ? profileError : null;

  const initializedUserId = useRef<string | null>(null);

  const [editingUsername, setEditingUsername] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const [username, setUsername] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error">(
    "error",
  );

  const [savingUsername, setSavingUsername] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [profileInitializationPending, setProfileInitializationPending] =
    useState(true);

  // ============================================================
  // PROFILE INITIALIZATION AND LEGACY PHOTO MIGRATION
  // ============================================================

  useEffect(() => {
    if (
      profileUserId !== currentUserId ||
      !currentAccount ||
      initializedUserId.current === currentUserId
    ) {
      return;
    }

    initializedUserId.current = currentUserId;

    let cancelled = false;

    void (async () => {
      let loadedAccount = currentAccount;

      const legacyPhoto = getLegacyProfilePhoto(currentUserId);

      let migrationMessage = "";

      if (legacyPhoto && loadedAccount.profilePhotoUrl === null) {
        try {
          loadedAccount = await uploadAccountPhoto(
            currentUserId,
            legacyPhoto,
          );

          if (cancelled) return;

          setAccount(loadedAccount);
        } catch (error) {
          migrationMessage = `Account loaded, but the old profile photo could not be migrated: ${
            error instanceof Error
              ? error.message
              : "Please try again."
          }`;
        }
      }

      if (cancelled) return;

      const legacyDataCleared = clearLegacyAccountData();

      setProfileInitializationPending(false);

      setUsername(loadedAccount.username ?? "");

      setEditingUsername(false);
      setChangingPassword(false);

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      setMessage(
        [
          migrationMessage,
          !legacyDataCleared
            ? "Saved account data could not be removed from this browser."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );

      setMessageType("error");
    })();

    return () => {
      cancelled = true;
    };
  }, [currentAccount, currentUserId, profileUserId, setAccount]);

  // ============================================================
  // MESSAGE HANDLING
  // ============================================================

  const showMessage = (
    text: string,
    type: "success" | "error" = "error",
  ) => {
    setMessage(text);
    setMessageType(type);
  };

  // ============================================================
  // PROFILE PHOTO UPLOAD
  // ============================================================

  const handleProfilePhotoChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];

    if (!file || !currentAccount) return;

    setUploadingPhoto(true);

    try {
      const updatedAccount = await uploadAccountPhoto(
        currentUserId,
        file,
      );

      // Updating the account automatically updates AccountAvatar.
      setAccount(updatedAccount);

      showMessage("Profile photo updated successfully.", "success");
    } catch (error) {
      showMessage(
        error instanceof Error
          ? error.message
          : "Unable to update profile photo.",
      );
    } finally {
      setUploadingPhoto(false);
      event.target.value = "";
    }
  };

  // ============================================================
  // USERNAME UPDATE
  // ============================================================

  const handleUsernameSave = async () => {
    const trimmedUsername = username.trim();

    if (!trimmedUsername) {
      showMessage("Username cannot be empty.");
      return;
    }

    if (trimmedUsername.length > 30) {
      showMessage("Username must be 30 characters or fewer.");
      return;
    }

    setSavingUsername(true);

    try {
      const updatedAccount = await updateAccountUsername(
        currentUserId,
        trimmedUsername,
      );

      setAccount(updatedAccount);
      setUsername(updatedAccount.username ?? "");
      setEditingUsername(false);

      showMessage("Username updated successfully.", "success");
    } catch (error) {
      showMessage(
        error instanceof Error
          ? error.message
          : "Unable to update username.",
      );
    } finally {
      setSavingUsername(false);
    }
  };

  // ============================================================
  // PASSWORD UPDATE
  // ============================================================

  const handlePasswordSave = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      showMessage("Please complete all password fields.");
      return;
    }

    const strongPassword =
      newPassword.length >= 8 &&
      /[A-Z]/.test(newPassword) &&
      /[a-z]/.test(newPassword) &&
      /\d/.test(newPassword) &&
      /[!@#$%^&*(),.?":{}|<>\_-]/.test(newPassword);

    if (!strongPassword) {
      showMessage(
        "New password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.",
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      showMessage("New password and confirmation do not match.");
      return;
    }

    if (newPassword === currentPassword) {
      showMessage(
        "Your new password must differ from your current password.",
      );
      return;
    }

    setSavingPassword(true);

    try {
      await updateAccountPassword(
        currentUserId,
        currentPassword,
        newPassword,
      );

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      setChangingPassword(false);

      showMessage("Password updated successfully.", "success");
    } catch (error) {
      showMessage(
        error instanceof Error
          ? error.message
          : "Unable to update password.",
      );
    } finally {
      setSavingPassword(false);
    }
  };

  // ============================================================
  // LOADING STATE
  // ============================================================

  if (!currentAccount) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4">
        <p
          className="text-sm text-gray-500"
          role={loadError ? "alert" : undefined}
        >
          {loadError || "Loading account..."}
        </p>

        <button
          type="button"
          onClick={onLogout}
          className="text-sm font-medium text-gray-600 transition-colors hover:text-black"
        >
          Log Out
        </button>
      </main>
    );
  }

  // ============================================================
  // PROFILE PAGE
  // ============================================================

  return (
    <main className="min-h-screen bg-[#F5F8FC] px-4 py-6 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-[1050px]">

{/* TOP NAVIGATION (maximized screens only) */}
        <div className="hidden lg:fixed lg:left-[80px] lg:top-[64px] lg:z-20 lg:block">
          <button
            type="button"
            onClick={() => {
              window.location.href = "/home";
            }}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
          >
            <ArrowLeft size={18} />
            Back to Home
          </button>
        </div>

        {/* PAGE INTRODUCTION */}
        <div className="mt-2 mb-7 lg:mt-12">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#6355F5]">
            Account Settings
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#12395A] sm:text-4xl">
            My Profile
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Manage your personal information and account security.
          </p>
        </div>

        {/* PROFILE OVERVIEW */}
        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="h-28 bg-gradient-to-r from-[#12395A] to-[#315D85]" />

          <div className="px-5 pb-6 sm:px-8">
            <div className="-mt-14 flex flex-col items-center gap-4 sm:flex-row sm:items-end">
              <div className="rounded-full border-4 border-white bg-white shadow-md">
                <AccountAvatar
                  account={currentAccount}
                  className="h-28 w-28 border border-gray-200 bg-[#eeeeee]"
                  iconSize={65}
                />
              </div>

              <div className="min-w-0 flex-1 pb-1 text-center sm:text-left">
                <h2 className="break-words text-xl font-bold text-[#12395A]">
                  {currentAccount.displayName ||
                    currentAccount.username ||
                    currentAccount.email}
                </h2>
                <p className="mt-1 break-all text-sm text-gray-500">
                  {currentAccount.email}
                </p>
              </div>

              <div className="pb-1">
                <input
                  id="profile-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleProfilePhotoChange}
                  disabled={profileInitializationPending || uploadingPhoto}
                />

                <label
                  htmlFor="profile-photo"
                  aria-disabled={profileInitializationPending || uploadingPhoto}
                  className={`inline-flex items-center justify-center rounded-lg bg-[#6355F5] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition ${
                    profileInitializationPending || uploadingPhoto
                      ? "cursor-not-allowed opacity-60"
                      : "cursor-pointer hover:bg-[#5547E8]"
                  }`}
                >
                  {profileInitializationPending
                    ? "Preparing Profile..."
                    : uploadingPhoto
                      ? "Uploading Photo..."
                      : "Change Photo"}
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* STATUS MESSAGE */}
        {message && (
          <div
            role="status"
            className={`mt-5 rounded-xl border px-4 py-3 text-sm ${
              messageType === "success"
                ? "border-green-200 bg-green-50 text-green-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {message}
          </div>
        )}

        {/* ACCOUNT INFORMATION */}
        <section className="mt-7 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-6">
            <h2 className="text-lg font-bold text-[#12395A]">
              Account Information
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Your basic account details.
            </p>
          </div>

          {/* EMAIL */}
          <div className="border-b border-gray-100 pb-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
              Email Address
            </p>
            <p className="mt-2 break-all text-sm font-medium text-gray-800">
              {currentAccount.email}
            </p>
            <p className="mt-1 text-xs text-gray-400">
              Your registered email address.
            </p>
          </div>

          {/* USERNAME */}
          <div className="pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                  Username
                </p>
                {!editingUsername && (
                  <p className="mt-2 text-sm font-medium text-gray-800">
                    {currentAccount.username ?? "Not set"}
                  </p>
                )}
              </div>

              {!editingUsername && (
                <button
                  type="button"
                  onClick={() => {
                    setUsername(currentAccount.username ?? "");
                    setEditingUsername(true);
                    setMessage("");
                  }}
                  className="rounded-lg border border-[#6355F5]/30 px-4 py-2 text-sm font-semibold text-[#6355F5] transition hover:bg-[#6355F5]/5"
                >
                  Edit Username
                </button>
              )}
            </div>

            {editingUsername && (
              <div className="mt-4 space-y-3">
                <input
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  maxLength={30}
                  autoComplete="username"
                  className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm text-gray-800 outline-none transition focus:border-[#6355F5] focus:bg-white focus:ring-2 focus:ring-[#6355F5]/10"
                  placeholder="Enter username"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleUsernameSave()}
                    disabled={savingUsername}
                    className="rounded-lg bg-[#6355F5] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#5547E8] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {savingUsername ? "Saving..." : "Save Changes"}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setUsername(currentAccount.username ?? "");
                      setEditingUsername(false);
                      setMessage("");
                    }}
                    className="rounded-lg border border-gray-200 px-5 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ACCOUNT SECURITY */}
        <section className="mt-6 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-[#12395A]">
              Account Security
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              Keep your account secure by updating your password.
            </p>
          </div>

          {!changingPassword ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#F5F8FC] p-4">
              <div>
                <p className="text-sm font-semibold text-gray-800">
                  Password
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  Update your password to protect your account.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setChangingPassword(true);
                  setCurrentPassword("");
                  setNewPassword("");
                  setConfirmPassword("");
                  setMessage("");
                }}
                className="rounded-lg border border-[#6355F5]/30 bg-white px-4 py-2 text-sm font-semibold text-[#6355F5] transition hover:bg-[#6355F5]/5"
              >
                Change Password
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <input
                type="password"
                value={currentPassword}
                onChange={(event) =>
                  setCurrentPassword(event.target.value)
                }
                autoComplete="current-password"
                className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm outline-none transition focus:border-[#6355F5] focus:bg-white focus:ring-2 focus:ring-[#6355F5]/10"
                placeholder="Current password"
              />

              <input
                type="password"
                value={newPassword}
                onChange={(event) =>
                  setNewPassword(event.target.value)
                }
                autoComplete="new-password"
                className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm outline-none transition focus:border-[#6355F5] focus:bg-white focus:ring-2 focus:ring-[#6355F5]/10"
                placeholder="New password"
              />

              <input
                type="password"
                value={confirmPassword}
                onChange={(event) =>
                  setConfirmPassword(event.target.value)
                }
                autoComplete="new-password"
                className="h-11 w-full rounded-lg border border-gray-200 bg-gray-50 px-4 text-sm outline-none transition focus:border-[#6355F5] focus:bg-white focus:ring-2 focus:ring-[#6355F5]/10"
                placeholder="Confirm new password"
              />

              <p className="text-xs leading-relaxed text-gray-500">
                Use at least 8 characters, including uppercase and lowercase
                letters, a number, and a special character.
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handlePasswordSave()}
                  disabled={savingPassword}
                  className="rounded-lg bg-[#6355F5] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#5547E8] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {savingPassword ? "Saving..." : "Save Password"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setChangingPassword(false);
                    setCurrentPassword("");
                    setNewPassword("");
                    setConfirmPassword("");
                    setMessage("");
                  }}
                  className="rounded-lg border border-gray-200 px-5 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>

        {/* FOOTER */}
        <p className="py-8 text-center text-xs text-gray-400">
          QRoute Account Settings
        </p>
{/* BACK TO HOME (below the content, smaller screens only) */}
        <div className="flex justify-center pb-10 lg:hidden">
          <button
            type="button"
            onClick={() => {
              window.location.href = "/home";
            }}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
          >
            <ArrowLeft size={18} />
            Back to Home
          </button>
        </div>
      </div>
    </main>
  );
}

export default Profile;
