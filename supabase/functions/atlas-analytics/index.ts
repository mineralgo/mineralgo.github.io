import {createAnalyticsHandler} from './server.mjs'
const names=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY','SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY','ANALYTICS_HASH_SECRET','ANALYTICS_ENABLED']
const env=Object.fromEntries(names.map(name=>[name,Deno.env.get(name)||'']))
Deno.serve(createAnalyticsHandler({env}))
