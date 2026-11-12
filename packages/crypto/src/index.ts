export {
  AES_KEY_SIZE,
  INFO,
  KEY_SIZE,
  NONCE_SIZE,
  TAG_SIZE,
  derivePublicKey,
  open,
  seal,
  type SealedEnvelope,
} from './auth-dh';

export { REQUIRED_FIELDS, SUPPORTED_AAD_VERSIONS, VALID_DIRECTIONS, canonicalizeAad, type Aad } from './aad';

// AtRestNonceFactory stays internal: fixing the nonce is a test-only escape hatch, not package API.
export { AtRestEncryptionError, AtRestEncryptor } from './at-rest';

export { DEVICE_SECRET_AAD_VERSION, deviceSecretAad, type DeviceSecretAadFields } from './device-secret-aad';

export {
  ZONE_BRIDGE_SETUP_AAD_VERSION,
  zoneBridgeSetupAad,
  type ZoneBridgeSetupAadFields,
  type ZoneBridgeSetupColumn,
} from './zone-bridge-setup-aad';

export { SealKeyUnknownError, SealOpenError, type SealDirection, type SealErrorContext } from './errors';

export { KEK_WRAP_KEY_BYTES, deriveKekWrappingKey, unwrapWithKek, wrapWithKek } from './kek-wrap';
