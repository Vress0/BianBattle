import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "amber" | "danger";
  size?: "sm" | "md" | "lg";
}

export default function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonProps) {
  const variantClasses: Record<NonNullable<ButtonProps["variant"]>, string> = {
    primary:
      "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white border-amber-100/15 hover:brightness-110",
    secondary:
      "bg-[#0a1020]/80 text-amber-50 border-amber-100/15 hover:border-amber-100/35 hover:bg-amber-100/[0.04]",
    ghost:
      "bg-transparent text-slate-300 border-amber-100/15 hover:bg-amber-100/[0.04] hover:text-amber-50",
    amber:
      "bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 border-transparent hover:brightness-110",
    danger:
      "bg-red-700 text-white border-transparent hover:bg-red-600",
  };

  const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
    sm: "px-3 py-1.5 text-sm",
    md: "px-5 py-2.5 text-base",
    lg: "px-7 py-3.5 text-lg",
  };

  return (
    <button
      className={`inline-flex items-center justify-center rounded-xl border font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50 ${variantClasses[variant ?? "primary"]} ${sizeClasses[size ?? "md"]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
