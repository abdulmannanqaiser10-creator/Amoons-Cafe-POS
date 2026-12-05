const REWARD_TIERS = [
  { points: 20, discountPercent: 10, label: "10% Discount" },
  { points: 40, discountPercent: 20, label: "20% Discount" },
];

/** One-time signup bonus when a rewards account is created. */
const REWARD_SIGNUP_BONUS = 10;

/** Fixed earn rule: one completed + paid order → 10 points. */
const REWARD_POINTS_PER_ORDER = 10;

function findRewardTier(points) {
  const cost = Math.trunc(Number(points));
  return REWARD_TIERS.find((tier) => tier.points === cost) || null;
}

function bestEligibleTier(balance) {
  const points = Math.max(0, Math.trunc(Number(balance) || 0));
  return REWARD_TIERS.filter((tier) => points >= tier.points);
}

module.exports = {
  REWARD_TIERS,
  REWARD_POINTS_PER_ORDER,
  REWARD_SIGNUP_BONUS,
  findRewardTier,
  bestEligibleTier,
};
