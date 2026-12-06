// Re-export the bundled community license key from the core package's
// dedicated sub-path so that consumers of `gps-plus-slam-app-framework/licensing`
// keep getting it from the same import path. Source of truth lives in
// `gps-plus-slam-js` (see
// the community key resign cross repo issue
// §3.6 Option F).
export { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-js/community-license-key';
