import type { Metadata } from "next";
import { NeonAuthUIProvider } from "@neondatabase/auth-ui";
import { authClient } from "@/lib/auth/client";
import "@neondatabase/auth-ui/css";
import "./globals.css";

export const metadata: Metadata = {
  title: "GridTwin | Energy intelligence",
  description: "Energy system intelligence for planning, operations and reliability.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <NeonAuthUIProvider authClient={authClient} emailOTP>
          {children}
        </NeonAuthUIProvider>
      </body>
    </html>
  );
}
