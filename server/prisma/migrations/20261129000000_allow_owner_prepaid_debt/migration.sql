BEGIN;

ALTER TABLE "SharedPrepaidMember"
  DROP CONSTRAINT "SharedPrepaidMember_cachedBalance_bounds",
  ADD CONSTRAINT "SharedPrepaidMember_cachedBalance_bounds"
    CHECK ("cachedBalance" BETWEEN -999999999999.99 AND 999999999999.99);

ALTER TABLE "SharedPrepaidRecharge"
  DROP CONSTRAINT "SharedPrepaidRecharge_amount_invariants",
  ADD CONSTRAINT "SharedPrepaidRecharge_amount_invariants" CHECK (
    "paidAmount" > 0 AND "paidAmount" <= 999999999999.99
    AND "giftAmount" >= 0 AND "giftAmount" <= 999999999999.99
    AND "totalAmount" > 0 AND "totalAmount" <= 999999999999.99
    AND "totalAmount" = "paidAmount" + "giftAmount"
    AND "remainingAmount" >= -999999999999.99
    AND "remainingAmount" <= "totalAmount"
    AND ("reversedAt" IS NULL OR "remainingAmount" >= 0)
  );

COMMIT;
