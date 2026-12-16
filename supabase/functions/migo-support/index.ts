import {createSupportHandler} from './server.mjs'
const names=['SUPABASE_URL','SUPABASE_SECRET_KEYS','SUPABASE_PUBLISHABLE_KEYS','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ANON_KEY','MIGO_SUPPORT_ENABLED','MIGO_ENABLED','OPENROUTER_API_KEY','MIGO_TEXT_MODEL','MIGO_VISION_MODEL','MIGO_RESEARCH_MODEL']
Deno.serve(createSupportHandler({env:Object.fromEntries(names.map(n=>[n,Deno.env.get(n)]))}))
