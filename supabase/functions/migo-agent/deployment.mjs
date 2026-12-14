// Public deployment defaults only. All private keys remain in Edge Secrets.
// The database remains the authoritative enabled/user/model/quota gate.
export const deploymentDefaults=Object.freeze({
  MIGO_ENABLED:'true',
  MIGO_BILLING_ENABLED:'true',
  MIGO_TEXT_MODEL:'nvidia/nemotron-3.5-super-vl:free',
  MIGO_VISION_MODEL:'nvidia/nemotron-3.5-super-vl:free',
  MIGO_RESEARCH_MODEL:'nvidia/nemotron-3.5-super-vl:free',
})

// Explicit reviewed migration of the legacy text configuration absent in the reviewed catalog.
// No generic fallback: an unavailable selected model still fails closed.
export function configuredModel(name,value){
 if(['MIGO_TEXT_MODEL','MIGO_RESEARCH_MODEL'].includes(name)&&value==='baidu/ernie-5.5-flash-preview:free')return deploymentDefaults[name]
 return value??deploymentDefaults[name]??''
}
