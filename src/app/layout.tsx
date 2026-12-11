import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GridTwin | Energy intelligence",
  description: "Energy system intelligence for planning, operations and reliability.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        {children}
      </body>
    </html>
  );
}
