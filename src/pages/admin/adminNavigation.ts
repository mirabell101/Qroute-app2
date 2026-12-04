const adminNavigationDestinations: Record<string, string | null> = {
  Dashboard: "/admin/dashboard",
  "Route Management": "/admin/routes",
  "Fare Management": "/admin/fare-management",
  "Post Management": "/admin/post-management",
  Reports: "/admin/reports",
  "User Management": "/admin/users",
  Settings: "/admin/settings",

  // The admin base map view lives at /admin/base.
  "Preview of the System": "/admin/base",
  "Switch to User Mode": "/home",

  Recents: "/recents",
  Saved: "/saved",
  "Your Contribution": "/contribution",
  Community: "/community",
  Profile: "/profile",
  Notifications: "/admin/notifications",
  "Activity & Audit Logs": "/admin/activity",

  "Map filters": null,
};

export function getAdminNavigationDestination(
  label: string,
): string | null {
  return adminNavigationDestinations[label] ?? null;
}

export function navigateToAdminDestination(
  label: string,
  navigate: (destination: string) => void,
): void {
  const destination = getAdminNavigationDestination(label);

  if (destination) {
    navigate(destination);
  }
}