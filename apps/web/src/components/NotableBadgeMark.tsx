import type { NotableBadgePublic } from "@nocta/shared";

type Props = {
  badge: NotableBadgePublic;
  className?: string;
};

export function NotableBadgeMark({ badge, className }: Props) {
  return (
    <span
      className={`notable-badge-mark${className ? ` ${className}` : ""}`}
      title={badge.label}
    >
      <i className="bi bi-award-fill" aria-hidden="true" />
      <span className="notable-badge-mark-label">{badge.label}</span>
      <span className="visually-hidden">{badge.label}</span>
    </span>
  );
}
