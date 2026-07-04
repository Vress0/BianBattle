"use client";

import { usePathname } from "next/navigation";
import Footer from "@/components/layout/Footer";

export default function FooterGate() {
  const pathname = usePathname();
  const hideOnMatchRoom = /^\/matches\/[^/]+\/?$/.test(pathname);

  if (hideOnMatchRoom) return null;

  return <Footer />;
}
