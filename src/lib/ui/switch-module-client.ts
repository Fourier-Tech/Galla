/**
 * Performs a seamless cross-subdomain Quick Switch between Salon Shop and Academy.
 * Returns false only if switching failed (caller clears loading spinner).
 */
export async function switchWorkspaceModule(
  targetModule: "shop" | "academy",
): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/switch-module", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetModule }),
    });
    const data = await res.json();
    if (data?.redirectUrl) {
      window.location.href = data.redirectUrl;
      return true;
    }
  } catch {
    // ignore transient error
  }
  return false;
}
