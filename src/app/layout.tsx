import type { Metadata } from "next";
import { AuthProvider } from "@/components/auth-provider";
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
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
