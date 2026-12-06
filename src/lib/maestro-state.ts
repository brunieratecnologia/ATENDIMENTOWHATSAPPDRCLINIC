// Estado da conversa do Maestro — helpers compartilhados da tela de homologação.

export interface ConversationState {
  stage?: string
  modality?: string
  proposed_date?: string
  proposed_time?: string
  proposed_slot?: string
  name?: string
  updated_at?: string
  [key: string]: unknown
}

/** Rótulo amigável do paciente fictício. */
export function patientLabel(key: string | null | undefined): string {
  if (key === 'A' || key === 'B') return `Paciente ${key}`
  return 'Paciente ?'
}

/** Título curto da conversa (id truncado) para o cabeçalho do histórico. */
export function conversationTitle(conversationId: string | null | undefined): string {
  if (!conversationId) return '— conversa nova'
  return `· ${conversationId.slice(0, 20)}…`
}

/** Valor legível de um campo do estado (ou "—" quando ausente). */
export function formatStateValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string' && value.trim() === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * Estado atual da conversa = conversation_state do evento mais recente que o
 * tenha. Como o callback só grava o estado no evento MAIS RECENTE da conversa
 * (proteção atômica), basta ler do fim para o começo e devolver o primeiro
 * estado encontrado; os demais campos vêm do evento com esse estado.
 */
export function computeCurrentState(
  events: { conversation_state?: string; created?: string; id?: string }[],
): ConversationState | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const raw = events[i]?.conversation_state
    if (!raw) continue
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as ConversationState
      }
    } catch {
      // registro corrompido — segue para o anterior
    }
  }
  return null
}

/** Texto da resposta do Maestro a partir de response_body (JSON validado). */
export function parseReply(responseBody?: string): string {
  if (!responseBody) return ''
  try {
    const parsed = JSON.parse(responseBody) as { reply?: unknown }
    if (typeof parsed.reply === 'string') return parsed.reply
    return 'Resposta recebida sem texto'
  } catch {
    return responseBody
  }
}
