import { useQuery } from "@tanstack/react-query";

export const licenseQueryKey = ["license-status"] as const;
export function useLicenseStatus() {
  return useQuery({
    queryKey: licenseQueryKey,
    queryFn: () => window.gastronomy.getLicenseStatus(),
    networkMode: "always",
    retry: false,
    // Read the local signed state at the cutoff as well as on the usual minute tick.
    // Only the desktop process decides access and contacts the authority.
    refetchInterval: ({ state: { data } }) => {
      const boundary = data?.state === "ACTIVE" ? (data.trial?.endsAt ?? data.paidThrough)
        : data?.state === "GRACE" ? data.graceUntil : null;
      const remaining = Date.parse(boundary ?? "") - Date.now();
      return remaining >= 0 ? Math.min(60_000, remaining + 50) : 60_000;
    },
  });
}
