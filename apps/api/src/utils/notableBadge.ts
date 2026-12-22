import { randomBytes } from "node:crypto";
import {
  maxActivePresencesForPlan,
  NOTABLE_BADGE_CATEGORY_LABELS,
  NOTABLE_BADGE_CODE_PREFIX,
  NOTABLE_BADGE_CODE_TTL_HOURS,
  NOTABLE_BADGE_INFLUENCER_WELCOME_MONTHS,
  NOTABLE_BADGE_INFLUENCER_WELCOME_PLAN_ID,
  NOTABLE_BADGE_PLATFORM_LABELS,
  NOTABLE_BADGE_PROOF_METHOD_LABELS,
  notableBadgeSocialUrl,
  premiumPlanRank,
  type NotableBadgeCategory,
  type NotableBadgePlatform,
  type NotableBadgeProofMethod,
  type NotableBadgePublic,
  type NotableBadgeSelf,
  type NotableBadgeStatus,
} from "@nocta/shared";
import type { UserDocument } from "../models/User.js";
import {
  addPremiumMonths,
  isPremiumActive,
} from "./premium.js";
import { keepNewestActivePresences } from "./presence.js";

export type NotableBadgeFields = {
  status?: NotableBadgeStatus | string | null;
  category?: NotableBadgeCategory | string | null;
  platform?: NotableBadgePlatform | string | null;
  handle?: string | null;
  proofMethod?: NotableBadgeProofMethod | string | null;
  verificationCode?: string | null;
  codeExpiresAt?: Date | null;
  codeGeneratedAt?: Date | null;
  submittedAt?: Date | null;
  reviewedAt?: Date | null;
  reviewedById?: unknown;
  rejectionReason?: string | null;
  revokeReason?: string | null;
  revokedAt?: Date | null;
  influencerWelcomeGranted?: boolean | null;
  approvedName?: string | null;
  approvedPhotos?: string[] | null;
};

export function getNotableBadge(
  user: { notableBadge?: NotableBadgeFields | null } | null | undefined
): NotableBadgeFields {
  return (user?.notableBadge as NotableBadgeFields | null | undefined) ?? {};
}

export function isNotableBadgeApproved(
  user: { notableBadge?: NotableBadgeFields | null } | null | undefined
): boolean {
  return getNotableBadge(user).status === "approved";
}

export function hasActiveInfluencerBadge(
  user: { notableBadge?: NotableBadgeFields | null } | null | undefined
): boolean {
  const badge = getNotableBadge(user);
  return badge.status === "approved" && badge.category === "influencer";
}

export function canUseRogueMode(
  user:
    | {
        premium?: boolean | null;
        premiumExpiresAt?: Date | null;
        notableBadge?: NotableBadgeFields | null;
      }
    | null
    | undefined
): boolean {
  if (!user) return false;
  const premiumActive = isPremiumActive({
    premium: Boolean(user.premium),
    premiumExpiresAt: user.premiumExpiresAt ?? null,
  });
  return premiumActive || hasActiveInfluencerBadge(user);
}

export function isNotableBadgeCodeExpired(
  badge: NotableBadgeFields,
  now: Date = new Date()
): boolean {
  if (!badge.codeExpiresAt) return true;
  return badge.codeExpiresAt.getTime() <= now.getTime();
}

export function generateNotableBadgeCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += alphabet[bytes[i]! % alphabet.length];
  }
  return `${NOTABLE_BADGE_CODE_PREFIX}${suffix}`;
}

export function notableBadgeCodeExpiry(
  from: Date = new Date()
): Date {
  return new Date(
    from.getTime() + NOTABLE_BADGE_CODE_TTL_HOURS * 60 * 60 * 1000
  );
}

export function normalizeNotableHandle(handle: string): string {
  return handle.trim().replace(/^@+/, "");
}

export function serializeNotableBadgeSelf(
  user: { notableBadge?: NotableBadgeFields | null } | null | undefined
): NotableBadgeSelf {
  const badge = getNotableBadge(user);
  const status =
    badge.status === "pending" ||
    badge.status === "approved" ||
    badge.status === "rejected" ||
    badge.status === "revoked"
      ? badge.status
      : "none";
  const category =
    typeof badge.category === "string" && badge.category in NOTABLE_BADGE_CATEGORY_LABELS
      ? (badge.category as NotableBadgeCategory)
      : undefined;
  const platform =
    typeof badge.platform === "string" &&
    badge.platform in NOTABLE_BADGE_PLATFORM_LABELS
      ? (badge.platform as NotableBadgePlatform)
      : undefined;
  const proofMethod =
    typeof badge.proofMethod === "string" &&
    badge.proofMethod in NOTABLE_BADGE_PROOF_METHOD_LABELS
      ? (badge.proofMethod as NotableBadgeProofMethod)
      : undefined;
  const handle =
    typeof badge.handle === "string" && badge.handle.trim()
      ? normalizeNotableHandle(badge.handle)
      : undefined;
  const codeExpired =
    status === "pending" ? isNotableBadgeCodeExpired(badge) : undefined;
  const result: NotableBadgeSelf = {
    status,
  };
  if (category) {
    result.category = category;
    result.label = NOTABLE_BADGE_CATEGORY_LABELS[category];
  }
  if (platform) result.platform = platform;
  if (handle) result.handle = handle;
  if (proofMethod) result.proofMethod = proofMethod;
  if (status === "pending" && badge.verificationCode) {
    result.verificationCode = String(badge.verificationCode);
  }
  if (status === "pending" && badge.codeExpiresAt) {
    result.codeExpiresAt = badge.codeExpiresAt.toISOString();
  }
  if (codeExpired !== undefined) result.codeExpired = codeExpired;
  if (status === "rejected" && badge.rejectionReason) {
    result.rejectionReason = String(badge.rejectionReason);
  }
  if (status === "revoked" && badge.revokeReason) {
    result.revokeReason = String(badge.revokeReason);
  }
  if (badge.submittedAt) {
    result.submittedAt = badge.submittedAt.toISOString();
  }
  if (badge.reviewedAt) {
    result.reviewedAt = badge.reviewedAt.toISOString();
  }
  if (platform && handle) {
    result.socialUrl = notableBadgeSocialUrl(platform, handle);
  }
  if (badge.influencerWelcomeGranted) {
    result.influencerWelcomeGranted = true;
  }
  return result;
}

export function serializeNotableBadgePublic(
  user: { notableBadge?: NotableBadgeFields | null } | null | undefined
): NotableBadgePublic | undefined {
  const badge = getNotableBadge(user);
  if (badge.status !== "approved") return undefined;
  const category =
    typeof badge.category === "string" && badge.category in NOTABLE_BADGE_CATEGORY_LABELS
      ? (badge.category as NotableBadgeCategory)
      : undefined;
  if (!category) return undefined;
  return {
    category,
    label: NOTABLE_BADGE_CATEGORY_LABELS[category],
  };
}

export function shouldRevokeNotableBadgeForProfileChange(opts: {
  approvedName?: string | null;
  approvedPhotos?: string[] | null;
  nextName: string;
  nextPhotos: string[];
}): boolean {
  const approvedName = (opts.approvedName ?? "").trim();
  const nextName = opts.nextName.trim();
  if (approvedName && approvedName !== nextName) {
    return true;
  }
  const approvedPhotos = (opts.approvedPhotos ?? []).filter(Boolean);
  if (approvedPhotos.length === 0) {
    return false;
  }
  const nextSet = new Set(opts.nextPhotos.filter(Boolean));
  const stillHasAny = approvedPhotos.some((photo) => nextSet.has(photo));
  return !stillHasAny;
}

export function applyNotableBadgeRevocation(
  user: UserDocument,
  reason: string,
  now: Date = new Date()
) {
  const badge = getNotableBadge(user);
  const wasInfluencer =
    badge.status === "approved" && badge.category === "influencer";
  user.notableBadge = {
    ...badge,
    status: "revoked",
    reviewedAt: now,
    revokedAt: now,
    revokeReason: reason,
    verificationCode: undefined,
    codeExpiresAt: undefined,
    codeGeneratedAt: undefined,
    rejectionReason: undefined,
  } as typeof user.notableBadge;
  if (wasInfluencer && !isPremiumActive(user)) {
    user.rogueMode = false;
  }
}

export function grantInfluencerWelcomePremium(user: UserDocument): {
  granted: boolean;
  skippedReason?: "already_granted" | "higher_plan";
} {
  const badge = getNotableBadge(user);
  if (badge.influencerWelcomeGranted) {
    return { granted: false, skippedReason: "already_granted" };
  }

  const planId = NOTABLE_BADGE_INFLUENCER_WELCOME_PLAN_ID;
  const months = NOTABLE_BADGE_INFLUENCER_WELCOME_MONTHS;
  const now = new Date();
  const active = isPremiumActive(user);
  const currentRank = premiumPlanRank(
    active ? String(user.premiumPlanId ?? "") : null
  );
  const welcomeRank = premiumPlanRank(planId);

  user.notableBadge = {
    ...badge,
    influencerWelcomeGranted: true,
  } as typeof user.notableBadge;

  if (active && currentRank > welcomeRank) {
    return { granted: false, skippedReason: "higher_plan" };
  }

  const base =
    active &&
    user.premiumExpiresAt &&
    user.premiumExpiresAt.getTime() > now.getTime()
      ? user.premiumExpiresAt
      : now;
  const endsAt = addPremiumMonths(base, months);

  if (
    user.premiumExpiresAt &&
    user.premiumExpiresAt.getTime() > endsAt.getTime()
  ) {
    return { granted: false, skippedReason: "higher_plan" };
  }

  user.premium = true;
  if (!active || currentRank < welcomeRank || !user.premiumPlanId) {
    user.premiumPlanId = planId;
  }
  user.premiumExpiresAt = endsAt;
  if (!user.premiumPeriodMonths) {
    user.premiumPeriodMonths = 1;
  }
  if (
    !user.premiumSubscriptionStatus ||
    user.premiumSubscriptionStatus === "none"
  ) {
    user.premiumSubscriptionStatus = "authorized";
  }
  user.premiumCancelAtPeriodEnd = false;
  if (
    !user.premiumNextPaymentAt ||
    user.premiumNextPaymentAt.getTime() < endsAt.getTime()
  ) {
    user.premiumNextPaymentAt = endsAt;
  }
  user.likesRechargeAt = null;

  return { granted: true };
}

export async function finalizeInfluencerWelcome(
  user: UserDocument
): Promise<UserDocument> {
  const result = grantInfluencerWelcomePremium(user);
  await user.save();
  if (result.granted && user.premiumPlanId) {
    await keepNewestActivePresences(
      user._id.toString(),
      maxActivePresencesForPlan(String(user.premiumPlanId))
    );
  }
  return user;
}

export function snapshotApprovedProfile(user: UserDocument) {
  const name = String(user.profile?.name ?? "").trim();
  const photos = [...(user.profile?.photos ?? [])].filter(Boolean);
  return { approvedName: name, approvedPhotos: photos };
}

export function enforceNotableBadgeProfileIntegrity(
  user: UserDocument
): boolean {
  if (!isNotableBadgeApproved(user)) {
    return false;
  }
  const badge = getNotableBadge(user);
  const nextName = String(user.profile?.name ?? "");
  const nextPhotos = [...(user.profile?.photos ?? [])].map(String);
  const shouldRevoke = shouldRevokeNotableBadgeForProfileChange({
    approvedName: badge.approvedName,
    approvedPhotos: badge.approvedPhotos ?? [],
    nextName,
    nextPhotos,
  });
  if (!shouldRevoke) {
    return false;
  }
  applyNotableBadgeRevocation(
    user,
    "Se revocó el badge porque cambió el nombre o todas las fotos del perfil"
  );
  return true;
}
