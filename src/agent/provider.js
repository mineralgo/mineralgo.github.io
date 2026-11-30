import { mockReply } from './mock.js'

// Provider injection keeps the UI independent from a model/vendor. Remote
// providers must go through an authenticated server endpoint, never an API key.
export function createAgentProvider({ mode='mock', remote=null }={}) {
  if (mode==='mock') return { mode, reply:mockReply }
  if (mode==='remote' && typeof remote?.reply==='function') return remote
  throw new Error('An authenticated backend provider is required')
}

export function routeTask({ image=false, research=false, deterministic=false }) {
  if (deterministic&&!image) return 'local'
  if (image) return 'vision'
  return research?'research':'text'
}
