import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import "./workspace.css";

export const metadata: Metadata = {
  title: "CareRelay | Shared Recovery",
  description: "One care plan. Every caregiver. Shared understanding.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
