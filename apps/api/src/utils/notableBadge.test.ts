import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canUseRogueMode,
  generateNotableBadgeCode,
  grantInfluencerWelcomePremium,
  hasActiveInfluencerBadge,
  isNotableBadgeCodeExpired,
  shouldRevokeNotableBadgeForProfileChange,
} from "./notableBadge.js";
import type { UserDocument } from "../models/User.js";

function fakeUser(
  overrides: Record<string, unknown> = {}
): UserDocument {
  return {
    premium: false,
    premiumExpiresAt: null,
    premiumPlanId: undefined,
    premiumPeriodMonths: undefined,
    premiumSubscriptionStatus: "none",
    premiumCancelAtPeriodEnd: false,
    premiumNextPaymentAt: null,
    likesRechargeAt: null,
    rogueMode: false,
    notableBadge: { status: "none" },
    ...overrides,
  } as unknown as UserDocument;
}

describe("notableBadge helpers", () => {
  it("generates NOCTA- codes", () => {
    const code = generateNotableBadgeCode();
    assert.match(code, /^NOCTA-[A-Z2-9]{6}$/);
  });

  it("detects expired codes", () => {
    assert.equal(
      isNotableBadgeCodeExpired({
        codeExpiresAt: new Date(Date.now() - 1000),
      }),
      true
    );
    assert.equal(
      isNotableBadgeCodeExpired({
        codeExpiresAt: new Date(Date.now() + 60_000),
      }),
      false
    );
  });

  it("gates rogue mode for influencers without premium", () => {
    const influencer = fakeUser({
      notableBadge: { status: "approved", category: "influencer" },
    });
    assert.equal(hasActiveInfluencerBadge(influencer), true);
    assert.equal(canUseRogueMode(influencer), true);
    assert.equal(canUseRogueMode(fakeUser()), false);
  });

  it("revokes when name changes or all approved photos disappear", () => {
    assert.equal(
      shouldRevokeNotableBadgeForProfileChange({
        approvedName: "Ana",
        approvedPhotos: ["a", "b"],
        nextName: "Ana X",
        nextPhotos: ["a", "b"],
      }),
      true
    );
    assert.equal(
      shouldRevokeNotableBadgeForProfileChange({
        approvedName: "Ana",
        approvedPhotos: ["a", "b"],
        nextName: "Ana",
        nextPhotos: ["c", "d"],
      }),
      true
    );
    assert.equal(
      shouldRevokeNotableBadgeForProfileChange({
        approvedName: "Ana",
        approvedPhotos: ["a", "b"],
        nextName: "Ana",
        nextPhotos: ["b", "c"],
      }),
      false
    );
  });

  it("grants 2 months of 2 AM without downgrade or double grant", () => {
    const free = fakeUser();
    const first = grantInfluencerWelcomePremium(free);
    assert.equal(first.granted, true);
    assert.equal(free.premium, true);
    assert.equal(free.premiumPlanId, "nocta_2am");
    assert.ok(free.premiumExpiresAt);
    const firstExpiry = free.premiumExpiresAt!.getTime();

    const again = grantInfluencerWelcomePremium(free);
    assert.equal(again.granted, false);
    assert.equal(again.skippedReason, "already_granted");
    assert.equal(free.premiumExpiresAt!.getTime(), firstExpiry);

    const higher = fakeUser({
      premium: true,
      premiumPlanId: "nocta_6am",
      premiumExpiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      notableBadge: { status: "approved", category: "influencer" },
    });
    const higherExpiry = higher.premiumExpiresAt!.getTime();
    const skipped = grantInfluencerWelcomePremium(higher);
    assert.equal(skipped.granted, false);
    assert.equal(skipped.skippedReason, "higher_plan");
    assert.equal(higher.premiumPlanId, "nocta_6am");
    assert.equal(higher.premiumExpiresAt!.getTime(), higherExpiry);
    assert.equal(higher.notableBadge?.influencerWelcomeGranted, true);

    const samePlan = fakeUser({
      premium: true,
      premiumPlanId: "nocta_2am",
      premiumExpiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
      notableBadge: { status: "approved", category: "influencer" },
    });
    const before = samePlan.premiumExpiresAt!.getTime();
    const extended = grantInfluencerWelcomePremium(samePlan);
    assert.equal(extended.granted, true);
    assert.ok(samePlan.premiumExpiresAt!.getTime() > before);
    assert.equal(samePlan.premiumPlanId, "nocta_2am");
  });
});
