import { createHandler } from './server.mjs'
import { deploymentDefaults } from './deployment.mjs'

const names=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEYS','SUPABASE_SECRET_KEYS','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','OPENROUTER_API_KEY','MIGO_ENABLED','MIGO_TEXT_MODEL','MIGO_VISION_MODEL','MIGO_RESEARCH_MODEL','MIGO_ANALYTICS_ENABLED','MIGO_SUPPORT_ENABLED','MIGO_BILLING_ENABLED']
const env=Object.fromEntries(names.map(name=>[name,Deno.env.get(name)??deploymentDefaults[name]??'']))
Deno.serve(createHandler({env}))
