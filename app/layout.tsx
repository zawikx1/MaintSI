import {ResponsiveTables} from "@/components/responsive-tables";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MaintSI | AUI Maintenance Assistant",
  description: "Submit and track residence maintenance requests at Al Akhawayn University.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><ResponsiveTables />{children}</body></html>;
}
