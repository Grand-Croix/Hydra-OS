# Organization SSO (OIDC)

Per-organization single sign-on against the organization's own OIDC identity provider, built on better-auth's `@better-auth/sso` plugin (`packages/auth/src/index.ts`). Enabling SSO is a data operation — provider configuration lives in `SsoProvider` database rows, no redeploy. Configuration lives in **Organization settings → SSO**, needs the `organization:configure-sso` permission (held by the Owner and Admin system roles), works with a session or an API key, and every change is audit-logged. The raw better-auth SSO registration endpoints are blocked (`apps/api/src/auth/auth.controller.ts`); the `/organizations/sso-provider` REST API behind the settings card is the only configuration door.

## Provider setup

The SSO card takes these values:

- **Issuer URL** — the IdP's OIDC issuer. Endpoints are resolved via OIDC discovery when you save; an unreachable or non-OIDC issuer is rejected.
- **Email domain** — members whose email matches this domain (exactly or as a subdomain) sign in through this provider once the domain is verified.
- **Client ID / Client secret** — from the app registration at your IdP. The secret is stored server-side and never returned; leave it blank on later edits to keep the stored value.

Register the callback (redirect) URL shown on the SSO card at your IdP: `<hub origin>/api/v1/auth/sso/callback`. This URL is the same for every organization — better-auth resolves the provider from the OAuth `state` parameter rather than the URL, so one app registration at your IdP works regardless of how many organizations configure SSO. Copy the exact value with the card's copy button. Any OIDC-compliant IdP works — Okta, Microsoft Entra, Google, authentik, Dex, and others. The required scopes are always `openid`, `email`, `profile` (`DEFAULT_OIDC_SCOPES`, `packages/sso/src/sso-oidc-compat.ts`) — never `offline_access`, which Google and Cognito both reject at the authorization redirect with `invalid_scope`.

### Provider notes

The callback URL and scopes above are identical across every IdP below; these are the per-provider facts worth knowing when debugging a configuration. The customer-facing walkthrough (`apps/docs/content/organizations/single-sign-on.mdx`) has the full click-by-click steps.

- **Google Workspace** — a Web application OAuth client in Google Cloud Console (APIs & Services → Credentials). Issuer: `https://accounts.google.com`. No known gotchas.
- **AWS Cognito** — needs a Hosted UI domain configured on the User Pool (Branding → Domain) before any OAuth endpoint works at all. The grant type and scope checkboxes live on the created app client's own **Login pages** (Hosted UI) tab, not in the pool/app-client creation wizard. Enable the Authorization code grant and check OpenID + Email + Profile — an unchecked Profile silently drops `name` (and other profile claims) from the ID token.
- **Microsoft Entra ID** — the issuer entered on the card must be tenant-specific (`https://login.microsoftonline.com/<tenant-id>/v2.0`); a multi-tenant `common`/`organizations` issuer is rejected (`isUnsubstitutedEntraMultiTenantIssuer`, `packages/sso/src/sso-oidc-compat.ts`). The app registration must add `email` under Token configuration → Optional claims (ID token) — Entra omits it by default, and the callback then redirects with `missing_user_info` (`packages/auth/src/index.ts`'s `after` hook logs a warning naming the provider).
- **Keycloak** — self-hosted realms behind a reverse proxy must set `KC_HOSTNAME` to the externally reachable URL that matches the issuer entered on the card exactly, or OIDC discovery's issuer won't match and the save is rejected with `issuer_mismatch` (see `describeSsoDiscoveryError`).
- **Auth0** — a Regular Web Application. No known gotchas.
- **Okta** — a standard OIDC web app integration (OIDC, not SAML). The org's sign-on policy (e.g. an MFA requirement) applies to SSO sign-ins the same as any other sign-in to the app.
- **Zitadel** — by default the ID token omits profile/email claims unless "ID Token User Info Assertion" is enabled on the app; sign-in itself needs no action either way, since it falls back to the userinfo endpoint automatically when those claims are missing from the ID token. Zitadel's native roles claim is a nested object, not a plain string/array, and role-claim mapping requires that same "ID Token User Info Assertion" setting regardless of the profile-claims behavior above — see Role sync below.
- **Authentik** — an OAuth2/OpenID provider bound to an application. For `rolesClaimName` mapping (read exclusively from the ID token, see Role sync below), the provider needs **Include claims in id_token** enabled; without it, a custom scope-claim mapping (e.g. a `groups` claim built from `request.user.ak_groups.all()`) only reaches the userinfo response and role mapping silently falls back to the default role. Verified live against a real Authentik instance: with the setting on, the mapped role resolves correctly (`assignedRoleId` + `roleLockedByIdp`) and `test-connection`'s `roleMapping` diagnostic reports `configured-and-verified`.

### Setup snippets

Ready-to-run CLI/API setup for each IdP: the app registration/client, the redirect URI, enough role/group configuration to get a claim onto the **ID token** specifically (not just userinfo — see Role sync below for why that distinction matters), and a test group + test user assigned to it. Each snippet is self-contained — edit only the variables block at the top, then run the rest as-is. These stand up a working test configuration, not a production-hardening guide.

#### AWS Cognito

```bash
# --- variables ---
AWS_REGION="us-east-2"
USER_POOL_ID="us-east-2_xxxxxxxxx"              # existing Cognito User Pool
POOL_DOMAIN="your-boss-pool"                    # Hosted UI domain prefix, must be globally unique
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
CLIENT_NAME="boss-sso"
TEST_GROUP="boss-admins"
TEST_EMAIL="sso-admin@yourcompany.com"          # this pool's UsernameAttributes must include email
TEST_PASSWORD="ChangeMe!2026Xq"

export AWS_DEFAULT_REGION="$AWS_REGION"

# Hosted UI domain must exist before any OAuth endpoint works at all (fine to skip if already set)
aws cognito-idp create-user-pool-domain --user-pool-id "$USER_POOL_ID" --domain "$POOL_DOMAIN" || true

# authorization_code grant + openid/email/profile scopes only — never offline_access, Cognito rejects it
# at the authorization redirect. An unchecked "Profile" scope silently drops `name` from the ID token.
CLIENT_JSON=$(aws cognito-idp create-user-pool-client \
  --user-pool-id "$USER_POOL_ID" \
  --client-name "$CLIENT_NAME" \
  --generate-secret \
  --allowed-o-auth-flows code \
  --allowed-o-auth-flows-user-pool-client \
  --allowed-o-auth-scopes openid email profile \
  --callback-urls "$CALLBACK_URL" \
  --supported-identity-providers COGNITO)
CLIENT_ID=$(echo "$CLIENT_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['UserPoolClient']['ClientId'])")
CLIENT_SECRET=$(echo "$CLIENT_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['UserPoolClient']['ClientSecret'])")
echo "client id: $CLIENT_ID"
echo "client secret: $CLIENT_SECRET"   # not retrievable again later

# cognito:groups is a native, ID-token-only claim (never on /oauth2/userInfo) — no Lambda needed.
aws cognito-idp create-group --user-pool-id "$USER_POOL_ID" --group-name "$TEST_GROUP" --description "boss SSO test admins"

aws cognito-idp admin-create-user --user-pool-id "$USER_POOL_ID" --username "$TEST_EMAIL" \
  --user-attributes Name=email,Value="$TEST_EMAIL" Name=email_verified,Value=true \
  --message-action SUPPRESS

aws cognito-idp admin-set-user-password --user-pool-id "$USER_POOL_ID" --username "$TEST_EMAIL" \
  --password "$TEST_PASSWORD" --permanent

aws cognito-idp admin-add-user-to-group --user-pool-id "$USER_POOL_ID" --username "$TEST_EMAIL" --group-name "$TEST_GROUP"

echo "issuer: https://cognito-idp.${AWS_REGION}.amazonaws.com/${USER_POOL_ID}"
echo "rolesClaimName: cognito:groups"
```

Verified live against a real Cognito user pool: every command above, end to end, including the group assignment confirmed via `admin-list-groups-for-user`.

#### Microsoft Entra ID

```bash
# --- variables ---
TENANT_ID="00000000-0000-0000-0000-000000000000"
APP_DISPLAY_NAME="boss-sso"
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
ROLE_VALUE="admin"
GROUP_NAME="boss-admins"
TEST_USER_UPN="sso-admin@yourtenant.onmicrosoft.com"
TEST_USER_PASSWORD="ChangeMe!2026Xq"

az login --tenant "$TENANT_ID"

# App Roles manifest (az ad app create/update take this directly — no az rest needed for the role itself)
cat > /tmp/boss-app-roles.json <<EOF
[{
  "allowedMemberTypes": ["User"],
  "description": "boss SSO admin role",
  "displayName": "Admin",
  "isEnabled": true,
  "value": "$ROLE_VALUE"
}]
EOF

# Entra omits 'email' from the ID token by default — the callback rejects the sign-in with
# missing_user_info unless this optional claim is added.
cat > /tmp/boss-optional-claims.json <<EOF
{"idToken": [{"name": "email", "essential": false}]}
EOF

APP_JSON=$(az ad app create --display-name "$APP_DISPLAY_NAME" \
  --sign-in-audience AzureADMyOrg \
  --web-redirect-uris "$CALLBACK_URL" \
  --app-roles @/tmp/boss-app-roles.json \
  --optional-claims @/tmp/boss-optional-claims.json)
APP_ID=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['appId'])")
APP_ROLE_ID=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['appRoles'][0]['id'])")

# a service principal is required for sign-in and role assignment — app registrations alone can't sign in
SP_OBJECT_ID=$(az ad sp create --id "$APP_ID" --query id -o tsv)
CLIENT_SECRET=$(az ad app credential reset --id "$APP_ID" --display-name boss-sso --years 1 --query password -o tsv)
echo "client id: $APP_ID"
echo "client secret: $CLIENT_SECRET"

# test group + test user, then assign the group to the app role — this still asserts the role through the
# regular 'roles' ID-token claim (group assignment needs Entra ID P1+; individual-user assignment doesn't)
GROUP_ID=$(az ad group create --display-name "$GROUP_NAME" --mail-nickname "$GROUP_NAME" --query id -o tsv)
USER_ID=$(az ad user create --display-name "Sso Admin" --user-principal-name "$TEST_USER_UPN" \
  --password "$TEST_USER_PASSWORD" --force-change-password-next-sign-in false --query id -o tsv)
az ad group member add --group "$GROUP_ID" --member-id "$USER_ID"

az rest --method POST --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$SP_OBJECT_ID/appRoleAssignedTo" \
  --body "{\"principalId\": \"$GROUP_ID\", \"resourceId\": \"$SP_OBJECT_ID\", \"appRoleId\": \"$APP_ROLE_ID\"}"

echo "issuer: https://login.microsoftonline.com/$TENANT_ID/v2.0"
echo "rolesClaimName: roles"
```

Verified against current `az ad app`/`az ad sp`/`az ad group`/`az ad user` CLI reference and the Microsoft Graph `appRoleAssignedTo` API docs (not run live — this account's service principal isn't scoped for `Application.ReadWrite.All` in this environment).

#### Keycloak

```bash
# --- variables ---
KC_SERVER="https://keycloak.yourcompany.com"
KC_ADMIN_USER="admin"
KC_ADMIN_PASSWORD="changeme"
REALM="boss"
CLIENT_ID="boss-sso"
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
ROLE_NAME="boss-admin"
TEST_GROUP="boss-admins"
TEST_USERNAME="sso-admin"
TEST_PASSWORD="ChangeMe!2026Xq"

kcadm.sh config credentials --server "$KC_SERVER" --realm master --user "$KC_ADMIN_USER" --password "$KC_ADMIN_PASSWORD"

CLIENT_UUID=$(kcadm.sh create clients -r "$REALM" -s clientId="$CLIENT_ID" -s protocol=openid-connect \
  -s publicClient=false -s standardFlowEnabled=true -s "redirectUris=[\"$CALLBACK_URL\"]" -i)
CLIENT_SECRET=$(kcadm.sh get clients/"$CLIENT_UUID"/client-secret -r "$REALM" --fields value --format csv --noquotes)
echo "client secret: $CLIENT_SECRET"

kcadm.sh create roles -r "$REALM" -s name="$ROLE_NAME"

# id.token.claim is the part that's easy to miss: Keycloak's "Add Builtin" mapper defaults only cover
# access-token/userinfo, not the ID token, which is what boss reads the role claim from exclusively.
kcadm.sh create clients/"$CLIENT_UUID"/protocol-mappers/models -r "$REALM" \
  -s name=boss-roles \
  -s protocol=openid-connect \
  -s protocolMapper=oidc-usermodel-realm-role-mapper \
  -s 'config={"claim.name":"boss_roles","jsonType.label":"String","multivalued":"true","id.token.claim":"true","access.token.claim":"false","userinfo.token.claim":"false"}'

kcadm.sh create groups -r "$REALM" -s name="$TEST_GROUP"
GROUP_ID=$(kcadm.sh get groups -r "$REALM" -q search="$TEST_GROUP" --fields id --format csv --noquotes | tail -1)

kcadm.sh create users -r "$REALM" -s username="$TEST_USERNAME" -s enabled=true
USER_ID=$(kcadm.sh get users -r "$REALM" -q username="$TEST_USERNAME" --fields id --format csv --noquotes | tail -1)
kcadm.sh set-password -r "$REALM" --userid "$USER_ID" --new-password "$TEST_PASSWORD"

kcadm.sh add-roles -r "$REALM" --uusername "$TEST_USERNAME" --rolename "$ROLE_NAME"
kcadm.sh update users/"$USER_ID"/groups/"$GROUP_ID" -r "$REALM" -s realm="$REALM" -s userId="$USER_ID" -s groupId="$GROUP_ID" -n

echo "issuer: ${KC_SERVER}/realms/${REALM}"
echo "rolesClaimName: boss_roles"
```

Verified against the Keycloak Admin REST API reference (the surface `kcadm.sh` wraps) and this session's earlier live confirmation that the mapper's "Add to ID token" switch is what controls this.

#### Auth0

```bash
# --- variables ---
AUTH0_DOMAIN="your-tenant.us.auth0.com"
AUTH0_MGMT_CLIENT_ID="..."                      # an M2M application authorized for the Management API
AUTH0_MGMT_CLIENT_SECRET="..."
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
APP_NAME="boss-sso"
ROLE_NAME="boss-admin"
TEST_EMAIL="sso-admin@yourcompany.com"
TEST_PASSWORD="ChangeMe!2026Xq"

auth0 login --domain "$AUTH0_DOMAIN" --client-id "$AUTH0_MGMT_CLIENT_ID" --client-secret "$AUTH0_MGMT_CLIENT_SECRET"

# the CLI's `apps create` flags don't cover callback URLs — --data takes the full Management API payload
APP_JSON=$(auth0 apps create --json --data "{\"name\":\"$APP_NAME\",\"app_type\":\"regular_web\",\"callbacks\":[\"$CALLBACK_URL\"],\"token_endpoint_auth_method\":\"client_secret_post\"}")
CLIENT_ID=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['client_id'])")
CLIENT_SECRET=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['client_secret'])")
echo "client id: $CLIENT_ID"
echo "client secret: $CLIENT_SECRET"

ROLE_ID=$(auth0 roles create --name "$ROLE_NAME" --description "boss SSO test admins" --json | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
USER_ID=$(auth0 users create --email "$TEST_EMAIL" --password "$TEST_PASSWORD" --connection-name "Username-Password-Authentication" --json | python3 -c "import json,sys;print(json.load(sys.stdin)['user_id'])")
auth0 users roles assign "$USER_ID" --roles "$ROLE_ID"

# the CLI has no `actions` command — api.idToken.setCustomClaim is only reachable via the Management API
TOKEN=$(curl -s -X POST "https://${AUTH0_DOMAIN}/oauth/token" -H "content-type: application/json" -d "{\"client_id\":\"$AUTH0_MGMT_CLIENT_ID\",\"client_secret\":\"$AUTH0_MGMT_CLIENT_SECRET\",\"audience\":\"https://${AUTH0_DOMAIN}/api/v2/\",\"grant_type\":\"client_credentials\"}" | python3 -c "import json,sys;print(json.load(sys.stdin)['access_token'])")

ACTION_ID=$(curl -s -X POST "https://${AUTH0_DOMAIN}/api/v2/actions/actions" \
  -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" -d '{
  "name": "boss-sso-role-claim",
  "supported_triggers": [{"id": "post-login", "version": "v3"}],
  "runtime": "node22",
  "deploy": true,
  "code": "exports.onExecutePostLogin = async (event, api) => {\n  const roles = (event.authorization || {}).roles || [];\n  if (roles.length > 0) {\n    api.idToken.setCustomClaim(\"boss_roles\", roles);\n  }\n};"
}' | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")

sleep 5   # give the action a few seconds to finish building before binding it

curl -s -X PATCH "https://${AUTH0_DOMAIN}/api/v2/actions/triggers/post-login/bindings" \
  -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d "{\"bindings\":[{\"ref\":{\"type\":\"action_id\",\"value\":\"$ACTION_ID\"},\"display_name\":\"boss-sso-role-claim\"}]}"

echo "issuer: https://${AUTH0_DOMAIN}/"
echo "rolesClaimName: boss_roles"
```

Verified live end to end against a real Auth0 tenant: role and user creation, role assignment, Action creation, build, and trigger binding (all cleaned up after).

#### Okta

```bash
# --- variables ---
OKTA_ORG_DOMAIN="yourorg.okta.com"
OKTA_API_TOKEN="00xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
AUTH_SERVER_ID="default"                        # the org's default Authorization Server
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
APP_LABEL="boss-sso"
TEST_GROUP="boss-admins"
TEST_EMAIL="sso-admin@yourcompany.com"
TEST_PASSWORD="ChangeMe!2026Xq"

BASE="https://${OKTA_ORG_DOMAIN}"
AUTH="Authorization: SSWS ${OKTA_API_TOKEN}"

APP_JSON=$(curl -s -X POST "$BASE/api/v1/apps" -H "$AUTH" -H "content-type: application/json" -d "{
  \"name\": \"oidc_client\",
  \"label\": \"$APP_LABEL\",
  \"signOnMode\": \"OPENID_CONNECT\",
  \"credentials\": {\"oauthClient\": {\"token_endpoint_auth_method\": \"client_secret_basic\"}},
  \"settings\": {\"oauthClient\": {
    \"redirect_uris\": [\"$CALLBACK_URL\"],
    \"response_types\": [\"code\"],
    \"grant_types\": [\"authorization_code\"],
    \"application_type\": \"web\",
    \"consent_method\": \"TRUSTED\"
  }}
}")
APP_ID=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
CLIENT_ID=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['credentials']['oauthClient']['client_id'])")
CLIENT_SECRET=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['credentials']['oauthClient']['client_secret'])")
echo "client id: $CLIENT_ID"
echo "client secret: $CLIENT_SECRET"

GROUP_ID=$(curl -s -X POST "$BASE/api/v1/groups" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"profile\": {\"name\": \"$TEST_GROUP\", \"description\": \"boss SSO test admins\"}}" | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
curl -s -X POST "$BASE/api/v1/apps/$APP_ID/groups/$GROUP_ID" -H "$AUTH"

# claimType IDENTITY puts this on the ID token; RESOURCE would put it on the access token instead
curl -s -X POST "$BASE/api/v1/authorizationServers/${AUTH_SERVER_ID}/claims" -H "$AUTH" -H "content-type: application/json" -d "{
  \"name\": \"groups\",
  \"status\": \"ACTIVE\",
  \"claimType\": \"IDENTITY\",
  \"valueType\": \"GROUPS\",
  \"group_filter_type\": \"EQUALS\",
  \"value\": \"$TEST_GROUP\",
  \"conditions\": {\"scopes\": []}
}"

USER_ID=$(curl -s -X POST "$BASE/api/v1/users?activate=true" -H "$AUTH" -H "content-type: application/json" -d "{
  \"profile\": {\"firstName\": \"Sso\", \"lastName\": \"Admin\", \"email\": \"$TEST_EMAIL\", \"login\": \"$TEST_EMAIL\"},
  \"credentials\": {\"password\": {\"value\": \"$TEST_PASSWORD\"}}
}" | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
curl -s -X PUT "$BASE/api/v1/groups/$GROUP_ID/users/$USER_ID" -H "$AUTH"

echo "issuer: https://${OKTA_ORG_DOMAIN}/oauth2/${AUTH_SERVER_ID}"
echo "rolesClaimName: groups"
```

Verified live end to end against a real Okta org: app, authorization-server claim (an identical `groups`/`IDENTITY` claim from this session's earlier testing was already present), group, user, and group assignment (all cleaned up after). Note: Cognito-style usernames with hyphens work fine, but a repeat create against an email already in use surfaces as the confusing `InvalidParameterException: Username should be an email` rather than a duplicate error — if you hit that, the email is already taken, not malformed.

#### Zitadel

```bash
# --- variables ---
ZITADEL_DOMAIN="https://your-zitadel-instance.example.com"
ZITADEL_PAT="<personal access token with a role that can manage projects>"
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
PROJECT_NAME="boss-sso"
APP_NAME="boss-sso-web"
ROLE_KEY="admin"
FLAT_CLAIM="boss_roles"
TEST_USERNAME="sso-admin"
TEST_EMAIL="sso-admin@yourcompany.com"
TEST_PASSWORD="ChangeMe12026xq!"

AUTH="authorization: Bearer ${ZITADEL_PAT}"

PROJECT_ID=$(curl -s -X POST "$ZITADEL_DOMAIN/management/v1/projects" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"name\": \"$PROJECT_NAME\"}" | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")

# projectRoleAssertion is required for roles to appear on tokens at all
curl -s -X PUT "$ZITADEL_DOMAIN/management/v1/projects/$PROJECT_ID" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"name\": \"$PROJECT_NAME\", \"projectRoleAssertion\": true}"

curl -s -X POST "$ZITADEL_DOMAIN/management/v1/projects/$PROJECT_ID/roles" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"roleKey\": \"$ROLE_KEY\", \"displayName\": \"Admin\"}"

# idTokenUserinfoAssertion is what matters for role mapping: it puts the Action's flattened claim (below)
# on the ID token itself, not only userinfo/introspection. idTokenRoleAssertion is NOT needed — it only
# asserts Zitadel's native nested roles claim, which boss can't parse anyway (see Role sync below).
APP_JSON=$(curl -s -X POST "$ZITADEL_DOMAIN/management/v1/projects/$PROJECT_ID/apps/oidc" -H "$AUTH" -H "content-type: application/json" -d "{
  \"name\": \"$APP_NAME\",
  \"redirectUris\": [\"$CALLBACK_URL\"],
  \"responseTypes\": [\"OIDC_RESPONSE_TYPE_CODE\"],
  \"grantTypes\": [\"OIDC_GRANT_TYPE_AUTHORIZATION_CODE\"],
  \"appType\": \"OIDC_APP_TYPE_WEB\",
  \"authMethodType\": \"OIDC_AUTH_METHOD_TYPE_POST\",
  \"accessTokenType\": \"OIDC_TOKEN_TYPE_BEARER\",
  \"idTokenUserinfoAssertion\": true
}")
CLIENT_ID=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['clientId'])")
CLIENT_SECRET=$(echo "$APP_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['clientSecret'])")
echo "client id: $CLIENT_ID"
echo "client secret: $CLIENT_SECRET"

# flatten Zitadel's nested project-roles claim into a plain array via a Complement Token / Pre Userinfo
# creation Action — combined with idTokenUserinfoAssertion above, this reaches the ID token
ACTION_ID=$(curl -s -X POST "$ZITADEL_DOMAIN/management/v1/actions" -H "$AUTH" -H "content-type: application/json" -d "{
  \"name\": \"flattenBossRoles\",
  \"script\": \"function flattenBossRoles(ctx, api) {\\n  if (ctx.v1.user.grants == undefined || ctx.v1.user.grants.count == 0) { return; }\\n  let roles = [];\\n  ctx.v1.user.grants.grants.forEach(grant => { grant.roles.forEach(role => { roles.push(role); }); });\\n  api.v1.claims.setClaim('$FLAT_CLAIM', roles);\\n}\",
  \"timeout\": \"10s\",
  \"allowedToFail\": true
}" | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")

# flowType 2 = Complement Token, triggerType 4 = Pre Userinfo creation
curl -s -X POST "$ZITADEL_DOMAIN/management/v1/flows/2/trigger/4" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"actionIds\": [\"$ACTION_ID\"]}"

USER_ID=$(curl -s -X POST "$ZITADEL_DOMAIN/v2/users/human" -H "$AUTH" -H "content-type: application/json" -d "{
  \"username\": \"$TEST_USERNAME\",
  \"profile\": {\"givenName\": \"Sso\", \"familyName\": \"Admin\"},
  \"email\": {\"email\": \"$TEST_EMAIL\", \"isVerified\": true},
  \"password\": {\"password\": \"$TEST_PASSWORD\", \"changeRequired\": false}
}" | python3 -c "import json,sys;print(json.load(sys.stdin)['userId'])")

curl -s -X POST "$ZITADEL_DOMAIN/management/v1/users/$USER_ID/grants" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"projectId\": \"$PROJECT_ID\", \"roleKeys\": [\"$ROLE_KEY\"]}"

echo "issuer: $ZITADEL_DOMAIN"
echo "rolesClaimName: $FLAT_CLAIM"
```

This exact project/app/Action shape was built and live-verified against a real Zitadel instance this session (`projectRoleAssertion`, `idTokenUserinfoAssertion`, and the Pre Userinfo creation Action together — see Role sync below for how that was confirmed end to end).

#### Authentik

```bash
# --- variables ---
AUTHENTIK_URL="https://authentik.yourcompany.com"
AUTHENTIK_TOKEN="<API token for a user with admin access>"
CALLBACK_URL="https://your-hub.example.com/api/v1/auth/sso/callback"
PROVIDER_NAME="boss-sso"
APP_SLUG="boss-sso"
TEST_GROUP="boss-admins"
TEST_USERNAME="sso-admin"
TEST_EMAIL="sso-admin@yourcompany.com"
TEST_PASSWORD="ChangeMe!2026Xq"

AK="$AUTHENTIK_URL/api/v3"
AUTH="authorization: Bearer $AUTHENTIK_TOKEN"

# reuse the default flows + signing key every authentik install ships with
AUTH_FLOW=$(curl -s "$AK/flows/instances/?slug=default-provider-authorization-implicit-consent" -H "$AUTH" | python3 -c "import json,sys;print(json.load(sys.stdin)['results'][0]['pk'])")
INVAL_FLOW=$(curl -s "$AK/flows/instances/?slug=default-provider-invalidation-flow" -H "$AUTH" | python3 -c "import json,sys;print(json.load(sys.stdin)['results'][0]['pk'])")
SIGN_KEY=$(curl -s "$AK/crypto/certificatekeypairs/?name=authentik+Self-signed+Certificate" -H "$AUTH" | python3 -c "import json,sys;print(json.load(sys.stdin)['results'][0]['pk'])")
SCOPE_OPENID=$(curl -s "$AK/propertymappings/provider/scope/?managed=goauthentik.io/providers/oauth2/scope-openid" -H "$AUTH" | python3 -c "import json,sys;print(json.load(sys.stdin)['results'][0]['pk'])")
SCOPE_EMAIL=$(curl -s "$AK/propertymappings/provider/scope/?managed=goauthentik.io/providers/oauth2/scope-email" -H "$AUTH" | python3 -c "import json,sys;print(json.load(sys.stdin)['results'][0]['pk'])")
SCOPE_PROFILE=$(curl -s "$AK/propertymappings/provider/scope/?managed=goauthentik.io/providers/oauth2/scope-profile" -H "$AUTH" | python3 -c "import json,sys;print(json.load(sys.stdin)['results'][0]['pk'])")

# custom scope mapping: group membership as a 'groups' claim
GROUPS_MAPPING=$(curl -s -X POST "$AK/propertymappings/provider/scope/" -H "$AUTH" -H "content-type: application/json" -d '{
  "name": "boss-groups",
  "scope_name": "groups",
  "expression": "return {\"groups\": [g.name for g in request.user.ak_groups.all()]}"
}' | python3 -c "import json,sys;print(json.load(sys.stdin)['pk'])")

# include_claims_in_id_token is what puts the groups claim on the ID token itself, not only userinfo
PROVIDER_JSON=$(curl -s -X POST "$AK/providers/oauth2/" -H "$AUTH" -H "content-type: application/json" -d "{
  \"name\": \"$PROVIDER_NAME\",
  \"authorization_flow\": \"$AUTH_FLOW\",
  \"invalidation_flow\": \"$INVAL_FLOW\",
  \"client_type\": \"confidential\",
  \"grant_types\": [\"authorization_code\", \"refresh_token\"],
  \"redirect_uris\": [{\"matching_mode\": \"strict\", \"url\": \"$CALLBACK_URL\"}],
  \"property_mappings\": [\"$SCOPE_OPENID\", \"$SCOPE_EMAIL\", \"$SCOPE_PROFILE\", \"$GROUPS_MAPPING\"],
  \"signing_key\": \"$SIGN_KEY\",
  \"include_claims_in_id_token\": true
}")
CLIENT_ID=$(echo "$PROVIDER_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['client_id'])")
CLIENT_SECRET=$(echo "$PROVIDER_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['client_secret'])")
PROVIDER_PK=$(echo "$PROVIDER_JSON" | python3 -c "import json,sys;print(json.load(sys.stdin)['pk'])")
echo "client id: $CLIENT_ID"
echo "client secret: $CLIENT_SECRET"

curl -s -X POST "$AK/core/applications/" -H "$AUTH" -H "content-type: application/json" \
  -d "{\"name\": \"boss SSO\", \"slug\": \"$APP_SLUG\", \"provider\": $PROVIDER_PK}"

GROUP_PK=$(curl -s -X POST "$AK/core/groups/" -H "$AUTH" -H "content-type: application/json" -d "{\"name\": \"$TEST_GROUP\"}" | python3 -c "import json,sys;print(json.load(sys.stdin)['pk'])")

USER_PK=$(curl -s -X POST "$AK/core/users/" -H "$AUTH" -H "content-type: application/json" -d "{
  \"username\": \"$TEST_USERNAME\", \"email\": \"$TEST_EMAIL\", \"name\": \"Sso Admin\", \"is_active\": true
}" | python3 -c "import json,sys;print(json.load(sys.stdin)['pk'])")
curl -s -X POST "$AK/core/users/$USER_PK/set_password/" -H "$AUTH" -H "content-type: application/json" -d "{\"password\": \"$TEST_PASSWORD\"}"
curl -s -X PATCH "$AK/core/groups/$GROUP_PK/" -H "$AUTH" -H "content-type: application/json" -d "{\"users\": [$USER_PK]}"

echo "issuer: $AUTHENTIK_URL/application/o/$APP_SLUG/"
echo "rolesClaimName: groups"
```

`include_claims_in_id_token` and the `groups` scope-claim mapping shape were both verified live against a real Authentik instance this session — with the setting on, the mapped role resolved correctly end to end (see Role sync below).

Enable and Require unlock once the domain is verified. Unchecking **Enable SSO sign-in** keeps the configuration but blocks SSO sign-ins and callbacks. Changing the issuer unlinks previously linked SSO accounts (members re-link on their next SSO sign-in). Removing the provider deletes the configuration, unlinks accounts, and reverts members to password sign-in.

## Domain verification

A provider cannot sign anyone in until its owner proves control of the email domain. The card shows a TXT record to publish at `_hydraos-sso.<domain>` with the value `hydraos-sso-verification=<token>`. The token is 32 random bytes (hex) generated per provider and stored in `SsoProvider.domainVerificationToken`; it is not a secret. **Verify domain** calls `POST /organizations/sso-provider/verify-domain`, which makes one DNS TXT lookup through the injectable `SSO_DOMAIN_TXT_RESOLVER` port (`apps/api/src/organizations/sso/sso-domain-txt-resolver.ts`: Node's resolver, 3s per query, 5s overall) and answers `verified`, `pending` (with the record to publish) or `failed` (with a reason). Chunked TXT strings are joined before comparison; multiple TXT records at the name are all considered, so several installs can share one email domain by publishing one value each. Set `SSO_VERIFICATION_LABEL` (a single DNS label, default `_hydraos-sso`) to give an install its own record name. The route is rate-limited to 6 requests/min per organization.

- An unverified provider cannot be enabled or required (`400`), is not offered by the domain-check endpoint, and is rejected at sign-in start, at the callback and at account creation. No JIT, no linking.
- Uniqueness applies to verified domains only (partial unique index `SsoProvider_verified_domain_key`). Unverified claims may coexist; they never block another organization. When an organization verifies a domain, every other claim on that exact domain loses its verification, is disabled and not required, and reports `superseded` until its owner verifies again.
- Changing the domain resets verification, rotates the token, turns SSO off and unlinks the provider's accounts. Deleting the provider frees the claim.
- Verification is not re-checked later, and a verified provider keeps working after the record is removed.
- Consumer email domains (gmail.com, outlook.com, etc. — `apps/api/src/organizations/sso/consumer-email-domains.ts`) and bare public suffixes (com, co.uk) are rejected.
- When several providers match an email, sign-in uses the longest verified domain; the sign-in hook pins that provider's id into the request so better-auth cannot pick another claim for the same domain.

## Login UX

The login page has a **Sign in with SSO** option that asks for the work email and redirects to the matching provider. Entering an email and leaving the field also auto-switches the form to SSO when the domain has SSO enabled, via a public domain-check endpoint (rate-limited to 20 requests/min per IP). SSO sign-in initiation is rate-limited to 5 requests/min per IP.

## Required mode

Checking **Require SSO** (SSO must be enabled first) enforces:

- Password sign-in is blocked only for members whose email domain matches the organization's SSO domain.
- Organization Owners are always exempt — password sign-in stays available as the break-glass path.
- Password reset is blocked for the same blocked users.
- JIT-provisioned users get no credential (password) account.
- API-key authentication is never affected.
- The app's own mandatory-2FA-enrollment gate (`apps/web/src/hooks/use-requires-two-factor-setup.ts`) exempts members with no password credential, since there is nothing to confirm on the setup screen; their IdP sign-on policy is what enforces MFA for them instead (see the Okta note above).

## Account linking

An SSO account is created (new user or link to an existing one) only when the provider's domain is verified and the user's email is on that domain or a subdomain of it (`domainMatches`: suffix match; the admin OIDC login uses exact matching). An existing user is linked only when, in addition, the IdP asserts `email_verified`, the local email is verified, and the user is a member of (or invited to) the provider's organization. Otherwise the SSO login is rejected with guidance to sign in with the password and link SSO from account settings. The domain checks are what keep an organization from taking over accounts by inviting an address on a domain it does not control (`packages/auth/src/__test__/sso-domain-claim.test.ts`).

## JIT provisioning

New users signing in through SSO are provisioned by boss's own membership service (`apps/api/src/auth/sso-provisioning.service.ts`). A pending invitation for the email is auto-accepted and grants the invitation's role. Without an invitation, a new user whose email domain matches the verified SSO domain joins with the default Member role; anyone else is rejected as not eligible for SSO sign-up.

## Role sync (IdP role-claim mapping)

A provider can optionally carry a `rolesClaimName` (`SsoProvider.rolesClaimName`, nullable, opt-in) naming an ID-token claim whose value selects an internal organization role. `SsoRoleMapping` rows (`providerId`, `externalValue`, `internalRoleId`, unique per provider+value) map each asserted value to a role; the SSO settings card manages them through `listSsoRoleMappings` / `upsertSsoRoleMapping` / `deleteSsoRoleMapping` (`organization:configure-sso`). `SsoProvisioningService` re-reads the claim and re-applies the mapped role on every SSO sign-in, not only at first login, whenever the claim carries a mapped value — granting or changing a mapped role takes effect at the member's next sign-in. Removing a role or group assignment at the IdP (so the claim no longer resolves to a mapping) does not demote an existing member: `trySyncRoleOnExistingMember` simply returns without writing anything, leaving the member on their previously assigned role indefinitely. Change their role by hand in the members UI if the IdP side was removed deliberately.

A claim value can map to an owner-capable role. Creating such a mapping needs an owner-capable actor (`403` otherwise), and while any mapping targets an owner-capable role only an owner-capable actor can change the issuer, client credentials, domain, or roles claim name, which closes the path where an Admin repoints the IdP and promotes themselves. `SsoProvisioningService` promotes a member to a mapped owner-capable role at sign-in but never re-syncs a member who already holds one, so the IdP cannot demote an Owner.

better-auth's OIDC callback only forwards the fields named in `oidcConfig.mapping.extraFields` to `provisionUser`; it does not pass through the full userinfo response. `OrganizationSsoService.buildOidcConfig` sets `mapping.extraFields` to the configured `rolesClaimName` whenever one is set, so the claim reaches provisioning.

Whenever `oidcConfig.userInfoEndpoint` is set, `@better-auth/sso` extracts every `mapping.extraFields` entry exclusively from that endpoint's response — never from the ID token, even when the ID token actually carries the field. Several IdPs' userinfo endpoints omit a role/group claim that's only present on the ID token (Entra's `/oidc/userinfo` never returns the `roles` App Roles claim; AWS Cognito's `/oauth2/userInfo` never returns `cognito:groups` either), which would silently defeat role-claim mapping for them. `buildOidcConfig` omits `userInfoEndpoint` whenever a `rolesClaimName` is configured, which forces `@better-auth/sso` onto its ID-token decode-and-verify path instead, where `extraFields` reads the verified JWT payload. This applies regardless of IdP once role mapping is enabled for a provider, so a profile field that an IdP only populates via userinfo (not the ID token) — e.g. a profile picture — can go missing once that provider's role mapping is configured.

Entra's own App Roles feature supports assigning an app role to a security group instead of individual users, which still asserts the role through the regular `roles` ID-token claim. Group assignment requires Microsoft Entra ID P1 or higher; individual-user assignment does not. Customer-facing steps: [`apps/docs/content/organizations/single-sign-on.mdx`](../apps/docs/content/organizations/single-sign-on.mdx#sync-a-role-from-a-group-assigned-app-role).

`extractClaimValues` (`packages/sso/src/sso-role-mapping.ts`) only resolves a `rolesClaimName` claim that is a bare string or an array of strings; it does not flatten nested objects. Zitadel's native project-roles claim (`urn:zitadel:iam:org:project:roles`, or its `:<projectId>:roles` variant) is a nested object (`{"<role>": {"<orgId>": "<orgDomain>"}}`) and silently resolves to zero mapped roles if pointed at directly — not an error, just a no-op. Configure a Zitadel Action on the Complement Token flow's "Pre Userinfo creation" trigger that reads the user's project role grants and flattens them into a plain array claim via `api.v1.claims.setClaim(...)` (e.g. `boss_roles: ["admin"]`), and point `rolesClaimName` at that instead.

That action alone is not enough: because `buildOidcConfig` omits `oidcConfig.userInfoEndpoint` whenever `rolesClaimName` is configured (above), the app never calls Zitadel's userinfo endpoint once role mapping is on, so a "Pre Userinfo creation" action's output only reaches the app if it also lands on the ID token. Enable **Include user's profile info in the ID Token** (`idTokenUserinfoAssertion`) on the application's Token Settings — this applies the same trigger's claims to the ID token, not only to the userinfo and introspection responses. Zitadel's separate **User roles inside ID Token** (`idTokenRoleAssertion`) setting is not needed for this: it only asserts the native nested roles claim, which `extractClaimValues` still cannot parse. Verified live against a real Zitadel instance with only `idTokenUserinfoAssertion` enabled (no `idTokenRoleAssertion`): a raw token-endpoint response's decoded ID token carries the flattened `boss_roles` claim directly, with no call to `/oidc/v1/userinfo`; end to end through the app, the mapped role resolves correctly (`assignedRoleId` + `roleLockedByIdp`) and `test-connection`'s `roleMapping` diagnostic reports `configured-and-verified`.

## Local development

`task up` starts a Dex IdP on `:5556` (issuer `http://127.0.0.1:5556/dex`; port declared in `devenv/modules/ports.nix`). The hub bootstrap seed (`apps/api/src/common/bootstrap/seed-sso-provider.ts`) registers SSO providers, already domain-verified, for two seeded organizations: `sso.brokkr.local` (SSO enabled) and `sso-required.brokkr.local` (SSO required). Dex test users, all with password `brokkr`:

- `sso-member@sso.brokkr.local` — existing member, plain SSO sign-in
- `sso-invitee@sso.brokkr.local` — pending invitation, exercises JIT provisioning
- `sso-required-member@sso-required.brokkr.local` — member of the SSO-required organization

## Self-hosting

The callback URL registered at the IdP must use the hub's public origin — set `BASE_URL` (and `BETTER_AUTH_TRUSTED_ORIGINS` for additional origins). See [`deploy/README.md`](../deploy/README.md).

Customer-facing setup guide: [`apps/docs/content/organizations/single-sign-on.mdx`](../apps/docs/content/organizations/single-sign-on.mdx).
