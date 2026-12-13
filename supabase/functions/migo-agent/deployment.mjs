// Public deployment defaults only. All private keys remain in Edge Secrets.
// The database remains the authoritative enabled/user/model/quota gate.
export const deploymentDefaults=Object.freeze({
  MIGO_ENABLED:'true',
  MIGO_BILLING_ENABLED:'true',
  MIGO_TEXT_MODEL:'baidu/ernie-5.5-flash-preview:free',
  MIGO_VISION_MODEL:'nvidia/nemotron-3.5-super-vl:free',
  MIGO_RESEARCH_MODEL:'baidu/ernie-5.5-flash-preview:free',
})
