import {createBillingHandler} from './server.mjs'
const names=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEYS','SUPABASE_SECRET_KEYS','SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','OPENROUTER_API_KEY','MIGO_RECONCILIATION_ENABLED']
Deno.serve(createBillingHandler({env:Object.fromEntries(names.map(n=>[n,Deno.env.get(n)||'']))}))
