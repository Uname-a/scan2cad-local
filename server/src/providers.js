// SPDX-License-Identifier: LicenseRef-Scan2CAD-Proprietary
// The LLM providers the service knows. "openai" kind means an
// OpenAI-compatible /chat/completions API with function tools, which covers
// OpenRouter, OpenAI, Gemini's compatibility endpoint, DeepSeek, xAI,
// Mistral, Groq and local servers (Ollama, LM Studio, vLLM). Anthropic goes
// through its own SDK.

export const PROVIDERS = {
  openrouter: { label: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, keyUrl: 'https://openrouter.ai/keys' },
  anthropic: { label: 'Anthropic (Claude)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', needsKey: true, defaultModel: 'claude-opus-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true, keyUrl: 'https://platform.openai.com/api-keys' },
  google: { label: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, keyUrl: 'https://aistudio.google.com/apikey' },
  deepseek: { label: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', needsKey: true },
  xai: { label: 'xAI (Grok)', kind: 'openai', baseUrl: 'https://api.x.ai/v1', needsKey: true },
  mistral: { label: 'Mistral', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', needsKey: true },
  groq: { label: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true },
  // On this computer: the app's own runner first, then runtimes the person may already have.
  local: { label: 'This computer (built in)', kind: 'openai', baseUrl: '', needsKey: false, local: true },
  ollama: { label: 'Ollama (this computer)', kind: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', needsKey: false, local: true },
  lmstudio: { label: 'LM Studio (this computer)', kind: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', needsKey: false, local: true },
  custom: { label: 'Custom OpenAI-compatible', kind: 'openai', baseUrl: '', needsKey: false },
}

export function providerInfo(id) {
  const p = PROVIDERS[id]
  if (!p) throw new Error(`Unknown LLM provider "${id}".`)
  return p
}

/** Whether a base URL stays on this computer — then the scan data never
 *  leaves it, which the UI says. */
export function isLocalUrl(url) {
  try {
    const h = new URL(url).hostname
    return h === '127.0.0.1' || h === 'localhost' || h === '[::1]' || h === '::1'
  } catch {
    return false
  }
}
