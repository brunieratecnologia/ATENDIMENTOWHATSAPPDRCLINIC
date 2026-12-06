// Estado da conversa do Maestro — helpers compartilhados da tela de homologação.

export interface ConversationState {
  stage?: string
  modality?: string
  proposed_date?: string
  proposed_time?: string
  proposed_slot?: unknown
  name?: string
  patient?: { name?: unknown } | null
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

// ── v0.0.14 — campos derivados para o painel de diagnóstico ─────────────────

/** Nome dentro de um estado do Maestro: estado.name ou estado.patient.name. */
function nameFromState(state: ConversationState): string {
  if (typeof state.name === 'string' && state.name.trim() !== '') return state.name.trim()
  const nested = state.patient as { name?: unknown } | null | undefined
  if (nested && typeof nested === 'object' && typeof nested.name === 'string') {
    if (nested.name.trim() !== '') return nested.name.trim()
  }
  return ''
}

/**
 * Data proposta (10/12/2026) e horário proposto (15:00) derivados do estado.
 * Tolerante a variações do Maestro:
 *  - proposed_slot string ISO "2026-12-10T15:00:00-03:00";
 *  - proposed_slot objeto {date,time} / {date_time} / {datetime} / {start};
 *  - proposed_date + proposed_time separados;
 *  - campos alternativos date/time/slot/datetime.
 */
export function deriveProposedWhen(state: ConversationState | null): {
  date: string
  time: string
} {
  const empty = { date: '—', time: '—' }
  if (!state) return empty

  const pad = (n: number) => String(n).padStart(2, '0')
  const fmtDate = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
  const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

  const fromParts = (dateStr?: unknown, timeStr?: unknown): { date: string; time: string } => {
    let date = '—'
    let time = '—'
    if (typeof dateStr === 'string' && dateStr.trim() !== '') {
      const d = new Date(dateStr + (dateStr.length === 10 ? 'T00:00:00' : ''))
      date = Number.isNaN(d.getTime()) ? dateStr.trim() : fmtDate(d)
    }
    if (typeof timeStr === 'string' && timeStr.trim() !== '') {
      const t = timeStr.trim().match(/^(\d{1,2}):(\d{2})/)
      time = t ? `${pad(Number(t[1]))}:${t[2]}` : timeStr.trim()
    }
    return { date, time }
  }

  const pick = (obj: Record<string, unknown>, keys: string[]): unknown => {
    for (const k of keys) {
      const v = obj[k]
      if (typeof v === 'string' && v.trim() !== '') return v
    }
    return undefined
  }

  const candidates: unknown[] = [
    state.proposed_slot,
    state.slot,
    state.datetime,
    state.date_time,
    state.start,
  ]

  // (1) valor único (string ISO ou objeto com data/hora dentro)
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim() !== '') {
      const d = new Date(cand.trim())
      if (!Number.isNaN(d.getTime())) {
        return { date: fmtDate(d), time: fmtTime(d) }
      }
      return fromParts(cand.trim(), undefined)
    }
    if (cand && typeof cand === 'object' && !Array.isArray(cand)) {
      const obj = cand as Record<string, unknown>
      const inner =
        pick(obj, ['date_time', 'datetime', 'start', 'slot', 'date']) ??
        pick(obj, ['proposed_slot', 'proposed_date', 'date'])
      const innerTime = pick(obj, ['time', 'hora', 'hour'])
      if (typeof inner === 'string' && inner.trim() !== '') {
        if (innerTime !== undefined) return fromParts(inner, innerTime)
        const d = new Date(inner.trim())
        if (!Number.isNaN(d.getTime())) return { date: fmtDate(d), time: fmtTime(d) }
        return fromParts(inner, undefined)
      }
      if (typeof innerTime === 'string' && innerTime.trim() !== '') {
        return fromParts(undefined, innerTime)
      }
    }
  }

  // (2) campos separados
  const sep = fromParts(
    pick(state, ['proposed_date', 'date']),
    pick(state, ['proposed_time', 'time', 'hora']),
  )
  if (sep.date !== '—' || sep.time !== '—') return sep

  return empty
}

/**
 * Campos exibidos no painel de diagnóstico, a partir do estado REAL do banco:
 * nome = patient_name persistido na conversa (v0.0.14) com fallback para
 * estado.name / estado.patient.name; data e horário propostos derivados de
 * proposed_slot; atualização = campo updated do registro mais recente.
 */
export function deriveDiagnostics(
  events: {
    patient_name?: string
    conversation_state?: string
    updated?: string
    created?: string
    id?: string
  }[],
): {
  patientName: string
  proposedDate: string
  proposedTime: string
  lastUpdated: string
} {
  const empty = { patientName: '', proposedDate: '—', proposedTime: '—', lastUpdated: '' }
  if (events.length === 0) return empty

  // Última atualização: campo updated do registro mais recente (updated DESC).
  const sorted = events.slice().sort((a, b) => {
    const ta = new Date(a.updated || a.created || 0).getTime()
    const tb = new Date(b.updated || b.created || 0).getTime()
    if (tb !== ta) return tb - ta
    return (b.id || '').localeCompare(a.id || '')
  })
  const lastUpdated = sorted[0]?.updated || sorted[0]?.created || ''

  const state = computeCurrentState(events)
  const proposed = deriveProposedWhen(state)

  // Nome persistido no contexto da conversa (do mais recente para o mais antigo).
  let patientName = ''
  for (const ev of sorted) {
    if (typeof ev.patient_name === 'string' && ev.patient_name.trim() !== '') {
      patientName = ev.patient_name.trim()
      break
    }
  }
  if (patientName === '' && state) {
    patientName = nameFromState(state)
  }

  return { patientName, proposedDate: proposed.date, proposedTime: proposed.time, lastUpdated }
}
