-- Account.accessToken/refreshToken/idToken held Microsoft Entra tokens in plaintext and are never
-- read. Null them for every non-credential row; credential accounts carry no OAuth tokens (their
-- only secret is `password`). Going forward the admin auth client strips these on write.
UPDATE "Account"
SET "accessToken" = NULL,
    "refreshToken" = NULL,
    "idToken" = NULL
WHERE "providerId" <> 'credential'
  AND ("accessToken" IS NOT NULL OR "refreshToken" IS NOT NULL OR "idToken" IS NOT NULL);
