/**
 * Aplica os endereços gravados no build (dist/_live.json) antes de o seo-render.mjs ser carregado,
 * porque ele lê process.env ao iniciar. Variável definida no container continua vencendo.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const LIVE_CONFIG_FILE = '_live.json'

export function applyLiveConfig(dist) {
  let baked = {}
  try {
    baked = JSON.parse(readFileSync(join(dist, LIVE_CONFIG_FILE), 'utf8'))
  } catch {
    return // build antigo, sem o arquivo: valem as variáveis e os padrões do seo-render.mjs
  }
  for (const [name, value] of Object.entries(baked)) {
    if (!process.env[name] && typeof value === 'string') process.env[name] = value
  }
}
