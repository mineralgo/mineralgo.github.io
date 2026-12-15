import {classifyIntent} from './intent.js'
import {localReferenceReply} from './localCommands.js'
import { mockReply } from './mock.js'
import { isDeterministicQuery } from './catalog.js'

// Provider injection keeps the UI independent from a model/vendor. Remote
// providers must go through an authenticated server endpoint, never an API key.
export function createAgentProvider({ mode='mock', remote=null }={}) {
  if (mode==='mock') return {mode,async reply(input){
    if(input.image)return mockReply(input)
    return {...(localReferenceReply(input)||await mockReply(input)),provider:'local',usage:{providerCalls:0,costUsd:0}}
  }}
  if (mode==='remote' && typeof remote?.reply==='function') return {...remote,async reply(input){
    const reference=!input.image?localReferenceReply(input):null
    if(reference)return {...reference,provider:'local',usage:{providerCalls:0,costUsd:0}}
    if(!input.image&&classifyIntent(input.text).allowCatalogTools&&isDeterministicQuery(input.text,input.previous))return {...await mockReply(input),provider:'local',usage:{providerCalls:0,costUsd:0}}
    return remote.reply(input)
  }}
  throw new Error('An authenticated backend provider is required')
}

export function routeTask({ image=false, research=false, deterministic=false }) {
  if (deterministic&&!image) return 'local'
  if (image) return 'vision'
  return research?'research':'text'
}
