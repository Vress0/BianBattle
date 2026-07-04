import type { HTMLAttributes } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "elevated";
}

export default function Card({
  variant = "default",
  className = "",
  children,
  ...props
}: CardProps) {
  const variantClasses: Record<NonNullable<CardProps["variant"]>, string> = {
    default: "bg-[#0a1020]/85 border-amber-100/12",
    elevated: "bg-[#0f172a]/88 border-amber-100/16 shadow-xl shadow-black/20",
  };

  return (
    <div
      className={`rounded-2xl border p-6 ${variantClasses[variant ?? "default"]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
