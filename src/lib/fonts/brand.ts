import { Cinzel } from "next/font/google";

// Brand wordmark only (BianBattle logo): classical Roman capitals; Cinzel
// renders lowercase as small caps. Applied via className so the logo does not
// depend on any global stylesheet rule.
export const brandSerif = Cinzel({
  subsets: ["latin"],
  weight: ["700"],
  display: "swap",
});
