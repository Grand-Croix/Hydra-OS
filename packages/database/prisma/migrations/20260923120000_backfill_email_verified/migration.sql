-- Grandfather accounts created before email verification was required: mark existing users
-- verified so turning on requireEmailVerification does not lock them out. One-time backfill only;
-- the emailVerified column keeps its default false, so new signups must still verify.
--
-- The NOT EXISTS guard is what keeps a signup that lands between deploy and this migration running
-- from being silently auto-verified: the emailOTP plugin writes a `email-verification-otp-<email>`
-- row (lowercased email) into "Verification" when it sends the code, so any account mid-verification
-- is excluded. Pre-existing accounts predate the OTP flow and have no such row. Idempotent: it only
-- touches still-unverified rows without a pending code.
UPDATE "User" u
SET "emailVerified" = true
WHERE u."emailVerified" = false
  AND NOT EXISTS (
    SELECT 1
    FROM "Verification" v
    WHERE v."identifier" = 'email-verification-otp-' || lower(u."email"::text)
  );
