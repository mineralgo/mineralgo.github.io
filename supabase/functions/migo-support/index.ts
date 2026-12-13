import {createSupportHandler} from './server.mjs'
const names=['SUPABASE_URL','SUPABASE_SECRET_KEYS','SUPABASE_PUBLISHABLE_KEYS','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ANON_KEY','MIGO_SUPPORT_ENABLED']
Deno.serve(createSupportHandler({env:Object.fromEntries(names.map(n=>[n,Deno.env.get(n)||'']))}))
