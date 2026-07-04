export type PublicAdminRole = "founder" | "admin";
export type PublicAdminTitle = "太祖" | "始皇" | "諸侯";

export type AdminBadgeProps = {
  role?: PublicAdminRole | null;
  title?: string | null;
  size?: "xs" | "sm" | "md";
  showIcon?: boolean;
};

const sizeClasses = {
  xs: {
    root: "gap-1 px-1.5 py-0.5 text-[10px]",
    seal: "h-4 w-4 text-[10px]",
  },
  sm: {
    root: "gap-1.5 px-2 py-0.5 text-xs",
    seal: "h-5 w-5 text-[11px]",
  },
  md: {
    root: "gap-1.5 px-2.5 py-1 text-sm",
    seal: "h-5 w-5 text-xs",
  },
} as const;

export default function AdminBadge({
  role,
  title,
  size = "sm",
  showIcon = true,
}: AdminBadgeProps) {
  if (role !== "founder" && role !== "admin") {
    return null;
  }

  const isFounder = role === "founder";
  const label = title || (isFounder ? "太祖" : "諸侯");
  const tooltip = isFounder ? "官方創始人" : "官方管理員";
  const seal = isFounder ? "祖" : "侯";
  const classes = sizeClasses[size];

  return (
    <span
      title={tooltip}
      aria-label={`${label}，${tooltip}`}
      className={`inline-flex shrink-0 items-center rounded-full border align-middle font-semibold leading-none shadow-sm ${
        classes.root
      } ${
        isFounder
          ? "border-amber-300/50 bg-amber-500/10 text-amber-100 shadow-amber-500/20"
          : "border-orange-300/35 bg-orange-500/10 text-orange-200 shadow-orange-500/10"
      }`}
    >
      {showIcon && (
        <span
          aria-hidden
          className={`inline-flex items-center justify-center rounded-full border font-black leading-none ${
            classes.seal
          } ${
            isFounder
              ? "border-amber-200/45 bg-amber-100/10 text-amber-100"
              : "border-orange-200/35 bg-orange-100/10 text-orange-200"
          }`}
        >
          {seal}
        </span>
      )}
      <span>{label}</span>
    </span>
  );
}
