import pb from '@/lib/pocketbase/client'

/**
 * v0.0.30 — Central de atendimentos (menu Conversas), leitura de dados já
 * persistidos pela integração Maestro + Meta Cloud API. Nada aqui envia
 * mensagens: a tela é uma central de acompanhamento (somente visualização).
 */

export interface AtendimentoMessage {
  id: string
  direction: 'in' | 'out'
  text: string
  /** ISO da mensagem recebida ou do momento do envio processado. */
  at: string
  /** Fila Meta: queued | processing | forwarded | sent | error. */
  send_status: string
  /** Confirmação da Meta pelo wamid de saída: sent | delivered | read. */
  delivery_status: string
  send_error: string
}

export interface AtendimentoConversation {
  conversation_id: string
  patient_name: string
  patient_key: string
  /** Última etapa conhecida do state do Maestro (ex.: awaiting_slot_confirm). */
  stage: string
  last_message: string
  last_message_direction: 'in' | 'out'
  last_activity_at: string
  has_send_error: boolean
  last_send_error: string
  messages: AtendimentoMessage[]
}

export interface AtendimentoCentral {
  conversations: AtendimentoConversation[]
  generated_at: string
}

export async function fetchAtendimentoCentral(): Promise<AtendimentoCentral> {
  return pb.send<AtendimentoCentral>('/backend/v1/conversas/central', {
    method: 'GET',
    requestKey: null,
  })
}

const RANK: Record<string, number> = { queued: 1, processing: 2, forwarded: 3, sent: 4 }

/**
 * Status do ATENDIMENTO (não do envio): derivado da etapa do Maestro —
 * encerrado (agendado/recusado/informativo), aguardando o participante,
 * aguardando o Maestro (processando) ou com falha de envio.
 */
export type AtendimentoStatus = 'encerrado' | 'aguardando' | 'processando' | 'falha'

const CLOSED_STAGES = [
  'scheduled',
  'slot_confirmed',
  'declined',
  'refused',
  'cancelled',
  'completed',
  'informed',
  'answered',
  'closed',
  'finished',
]

export function atendimentoStatus(conv: AtendimentoConversation): AtendimentoStatus {
  if (conv.has_send_error) return 'falha'
  const s = (conv.stage || '').toLowerCase()
  if (CLOSED_STAGES.some((c) => s.includes(c))) return 'encerrado'
  if (s.startsWith('awaiting') || s.includes('aguardando') || s.includes('waiting'))
    return 'aguardando'
  if (s === '' && conv.messages.length === 0) return 'encerrado'
  return 'processando'
}

export const STATUS_LABEL: Record<AtendimentoStatus, string> = {
  encerrado: 'Encerrado',
  aguardando: 'Aguardando participante',
  processando: 'Em andamento',
  falha: 'Falha no envio',
}

export const STATUS_STYLE: Record<AtendimentoStatus, string> = {
  encerrado: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  aguardando: 'bg-blue-50 text-blue-700 border-blue-200',
  processando: 'bg-amber-50 text-amber-700 border-amber-200',
  falha: 'bg-red-50 text-red-700 border-red-200',
}

export const SEND_STATUS_META: Record<string, { label: string; style: string; rank: number }> = {
  queued: { label: 'Na fila', style: 'text-muted-foreground', rank: 1 },
  processing: { label: 'Processando', style: 'text-muted-foreground', rank: 2 },
  forwarded: { label: 'Encaminhado', style: 'text-blue-600', rank: 3 },
  sent: { label: 'Enviado', style: 'text-blue-600', rank: 4 },
  error: { label: 'Falhou', style: 'text-destructive', rank: 0 },
}

/** Rótulo final do envio: etapa da fila + confirmação da Meta (a mais alta vence). */
export function sendStatusLabel(msg: AtendimentoMessage): { label: string; style: string } {
  if (msg.delivery_status === 'read') return { label: 'Lida', style: 'text-emerald-600' }
  if (msg.delivery_status === 'delivered') return { label: 'Entregue', style: 'text-emerald-600' }
  if (msg.delivery_status === 'sent')
    return { label: 'Enviada (confirmada)', style: 'text-emerald-600' }
  if (msg.send_status === 'error') return { label: 'Falhou', style: 'text-destructive' }
  const s = SEND_STATUS_META[msg.send_status]
  return s ? { label: s.label, style: s.style } : { label: '', style: '' }
}

/** Ordem de andamento do envio (usada pelo maior status da conversa, se preciso). */
export function sendStatusRank(status: string): number {
  return SEND_STATUS_META[status]?.rank ?? RANK[status] ?? 0
}

/** "Hoje 14:32" ou "05/02 14:32" — interações registradas (fuso local, pt-BR). */
export function formatListWhen(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return `Hoje ${hm}`
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hm}`
}

/** "14:32" para bolhas e "05/02/2026 14:32" no título da conversa. */
export function formatMessageTime(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export function formatFullWhen(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}
