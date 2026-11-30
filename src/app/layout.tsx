import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "MARKOS BIO | Discovery OS", description: "Evidence-first therapeutic discovery and research operations.", applicationName: "MARKOS BIO Discovery OS" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }