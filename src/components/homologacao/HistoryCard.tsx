import { useEffect, useRef } from 'react'
import { Loader2, ServerCrash } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import type { MaestroEvent } from '@/services/maestro_service'
import { parseReply } from '@/lib/maestro-state'

const STATUS_META: Record<
  MaestroEvent['status'],
  { label: string; variant: 'secondary' | 'outline' | 'default' | 'destructive' }
> = {
  pending: { label: 'Pendente', variant: 'secondary' },
  processing: { label: 'Processando', variant: 'outline' },
  completed: { label: 'Concluída', variant: 'default' },
  error: { label: 'Erro', variant: 'destructive' },
}

function StatusBadge({ status }: { status: MaestroEvent['status'] }) {
  const meta = STATUS_META[status] || { label: status, variant: 'outline' as const }
  return <Badge variant={meta.variant}>{meta.label}</Badge>
}

export function formatTimestamp(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
}

interface HistoryCardProps {
  events: MaestroEvent[]
  patient: string
  loading: boolean
  total: number
}

/**
 * Histórico da conversa (v0.0.15): do MAIS RECENTE para o mais antigo, área com
 * altura máxima (500px desktop, menor no celular) e rolagem vertical
 * independente. A cada novo evento a lista volta ao topo — a mensagem mais
 * recente e a resposta do Maestro ficam sempre visíveis. O total de mensagens
 * da conversa é anunciado por região viva.
 */
export function HistoryCard({ events, patient, loading, total }: HistoryCardProps) {
  // v0.0.15 — após cada envio (nova mensagem no topo) a lista rola de volta ao
  // início, com respeito a prefers-reduced-motion.
  const listRef = useRef<HTMLDivElement>(null)
  const prevTopIdRef = useRef<string | null>(null)
  const topEvent = events[0]
  const topId = topEvent ? `${topEvent.id}:${topEvent.status}` : null

  useEffect(() => {
    if (topId === null || prevTopIdRef.current === topId) return
    prevTopIdRef.current = topId
    const el = listRef.current
    if (!el) return
    el.scrollTo({ top: 0, behavior: 'smooth' })
  }, [topId])

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  }

  if (events.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground">
        <ServerCrash className="w-8 h-8 opacity-40" />
        <p className="text-sm">Nenhuma mensagem do paciente {patient} ainda.</p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {total} mensagem(ns) nesta conversa
      </p>
      <div
        ref={listRef}
        className="max-h-[500px] max-md:max-h-[320px] overflow-y-auto pr-2 -mr-2 scroll-smooth"
        tabIndex={0}
        role="region"
        aria-label={`Histórico de mensagens do paciente ${patient}`}
      >
        <ul className="space-y-3">
          {events.map((ev) => (
            <li key={ev.id}>
              <div className="border border-border rounded-xl p-4 space-y-2 bg-white/60">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium text-primary break-words">
                      {ev.message || '(sem mensagem)'}
                    </p>
                    <p className="text-xs text-muted-foreground font-mono break-all">
                      request_id: {ev.request_id}
                    </p>
                  </div>
                  <StatusBadge status={ev.status} />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{formatTimestamp(ev.created)}</span>
                  {typeof ev.response_status === 'number' && ev.response_status > 0 && (
                    <span>HTTP {ev.response_status}</span>
                  )}
                </div>
                {ev.status === 'processing' && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    Aguardando a resposta do Maestro…
                  </p>
                )}
                {ev.status === 'completed' && ev.response_body && (
                  <div className="rounded-lg bg-muted/60 p-3 text-xs whitespace-pre-wrap break-words">
                    {parseReply(ev.response_body)}
                  </div>
                )}
                {ev.status === 'error' && ev.error && (
                  <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive whitespace-pre-wrap break-all">
                    {ev.error}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
