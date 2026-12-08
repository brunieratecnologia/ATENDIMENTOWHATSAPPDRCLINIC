import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ClipboardList,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Stethoscope,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useIsMobile } from '@/hooks/use-mobile'
import { useAuth } from '@/hooks/use-auth'
import pb from '@/lib/pocketbase/client'
import {
  AtendimentoConversation,
  AtendimentoMessage,
  STATUS_LABEL,
  STATUS_STYLE,
  atendimentoStatus,
  fetchAtendimentoCentral,
  formatFullWhen,
  formatListWhen,
  formatMessageTime,
  sendStatusLabel,
} from '@/lib/atendimento'
import { cn } from '@/lib/utils'

function statusDot(status: ReturnType<typeof atendimentoStatus>) {
  switch (status) {
    case 'falha':
      return 'bg-red-500'
    case 'processando':
      return 'bg-amber-500'
    case 'aguardando':
      return 'bg-blue-500'
    default:
      return 'bg-emerald-500'
  }
}

function ListRow({
  conv,
  active,
  onSelect,
}: {
  conv: AtendimentoConversation
  active: boolean
  onSelect: () => void
}) {
  const status = atendimentoStatus(conv)
  return (
    <button
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'w-full text-left p-4 flex gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring relative',
        active ? 'bg-primary/5' : 'hover:bg-black/5',
      )}
    >
      {active && (
        <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium truncate text-sm">
            {conv.patient_name ||
              `Participante ${conv.patient_key || conv.conversation_id.slice(0, 12)}`}
          </span>
          <span className="text-[11px] text-muted-foreground shrink-0">
            {formatListWhen(conv.last_activity_at)}
          </span>
        </div>
        <p className="text-xs text-muted-foreground truncate">
          {conv.last_message_direction === 'out' ? 'Secretária: ' : ''}
          {conv.last_message || '(sem mensagens registradas)'}
        </p>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 text-[11px] border rounded-full px-2 py-0.5',
            STATUS_STYLE[status],
          )}
        >
          <span className={cn('w-1.5 h-1.5 rounded-full', statusDot(status))} aria-hidden="true" />
          {STATUS_LABEL[status]}
        </span>
      </div>
    </button>
  )
}

function MessageBubble({ msg }: { msg: AtendimentoMessage }) {
  const isIn = msg.direction === 'in'
  const send = isIn ? null : sendStatusLabel(msg)
  return (
    <li className={cn('flex', isIn ? 'justify-start' : 'justify-end')}>
      <div className={cn('max-w-[85%] sm:max-w-[70%] space-y-1')}>
        <div
          className={cn(
            'rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap break-words border shadow-sm',
            isIn ? 'bg-white border-border' : 'bg-primary text-primary-foreground border-primary',
          )}
        >
          {msg.text}
        </div>
        <div
          className={cn(
            'flex items-center gap-2 text-[11px] text-muted-foreground px-1',
            isIn ? 'justify-start' : 'justify-end',
          )}
        >
          <span>{formatMessageTime(msg.at)}</span>
          {send && send.label && (
            <span className={cn('font-medium', send.style)}>· {send.label}</span>
          )}
        </div>
        {!isIn && msg.send_error && (
          <p className="text-[11px] text-destructive px-1 flex items-start gap-1 max-w-[260px]">
            <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
            {msg.send_error}
          </p>
        )}
        {!isIn && <p className="sr-only">Mensagem da secretária virtual</p>}
      </div>
    </li>
  )
}

function ConversationPanel({
  conv,
  onBack,
}: {
  conv: AtendimentoConversation
  onBack: () => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const lastId = conv.messages.length > 0 ? conv.messages[conv.messages.length - 1].id : ''
  const prevLastRef = useRef<string | null>(null)

  useEffect(() => {
    if (prevLastRef.current === lastId) return
    prevLastRef.current = lastId
    const el = listRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [lastId])

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-4 border-b border-border bg-background/60 flex items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="md:hidden shrink-0"
          aria-label="Voltar para a lista de conversas"
        >
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="font-medium truncate">
            {conv.patient_name ||
              `Participante ${conv.patient_key || conv.conversation_id.slice(0, 12)}`}
          </h2>
          <p className="text-xs text-muted-foreground truncate">
            {conv.stage ? `Etapa: ${conv.stage} · ` : ''}Última interação:{' '}
            {formatFullWhen(conv.last_activity_at)}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 text-[11px] border rounded-full px-2 py-0.5 shrink-0',
            STATUS_STYLE[atendimentoStatus(conv)],
          )}
        >
          <span
            className={cn('w-1.5 h-1.5 rounded-full', statusDot(atendimentoStatus(conv)))}
            aria-hidden="true"
          />
          {STATUS_LABEL[atendimentoStatus(conv)]}
        </span>
      </div>

      <div
        ref={listRef}
        role="region"
        aria-label="Histórico de mensagens da conversa"
        tabIndex={0}
        className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#efeae2]/40 min-h-0"
      >
        {conv.messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
            Nenhuma mensagem registrada nesta conversa.
          </div>
        ) : (
          <ul className="space-y-4">
            {conv.messages.map((m) => (
              <MessageBubble key={m.id} msg={m} />
            ))}
          </ul>
        )}
      </div>

      <div className="p-3 border-t border-border bg-muted/30 flex items-center gap-2 text-xs text-muted-foreground">
        <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Central de acompanhamento (somente leitura) — o atendimento é conduzido pela secretária
        virtual; não há envio manual nesta versão.
      </div>
    </div>
  )
}

export default function CentralAtendimentos() {
  const { user } = useAuth()
  const isMobile = useIsMobile()
  const [data, setData] = useState<AtendimentoConversation[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const firstLoadDone = useRef(false)

  const load = useCallback(async () => {
    // A rota de leitura filtra pelo usuário autenticado — o id vai no header e
    // nunca na URL; sem sessão, a tela fica vazia (nada é carregado).
    if (!user) {
      setData([])
      setLoading(false)
      firstLoadDone.current = true
      return
    }
    try {
      const res = await fetchAtendimentoCentral()
      setData(res.conversations || [])
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar os atendimentos')
    } finally {
      setLoading(false)
      firstLoadDone.current = true
    }
  }, [user])

  useEffect(() => {
    load()
    const t = window.setInterval(load, 15000)
    return () => window.clearInterval(t)
  }, [load])

  const filtered = useMemo(() => {
    const list = data || []
    const q = search.trim().toLowerCase()
    if (!q) return list
    return list.filter((c) =>
      `${c.patient_name} ${c.patient_key} ${c.last_message}`.toLowerCase().includes(q),
    )
  }, [data, search])

  const selected = useMemo(
    () => filtered.find((c) => c.conversation_id === selectedId) || null,
    [filtered, selectedId],
  )

  const openConv = (id: string) => {
    setSelectedId(id)
    if (isMobile) setMobileOpen(true)
  }

  // Mantém uma conversa aberta quando a lista recarrega (poll de 15s).
  useEffect(() => {
    if (!firstLoadDone.current || !data || selectedId) return
    if (!isMobile && data.length > 0) setSelectedId(data[0].conversation_id)
  }, [data, selectedId, isMobile])

  return (
    <div className="h-[calc(100dvh-4rem)] flex flex-col" aria-label="Central de atendimentos">
      {/* Aviso de ambiente de homologação */}
      <div
        role="status"
        className="flex items-center justify-center gap-2 px-4 py-2 bg-amber-100 text-amber-900 border-b border-amber-300 text-sm font-medium"
      >
        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        Ambiente de HOMOLOGAÇÃO — dados de teste da integração Meta Cloud API + Maestro
      </div>

      <div className="flex-1 min-h-0 flex">
        {/* Coluna esquerda — lista de conversas */}
        <aside
          className={cn(
            'w-full md:w-[380px] shrink-0 border-r border-border flex flex-col bg-white min-h-0',
            isMobile && mobileOpen && 'hidden',
          )}
          aria-label="Lista de conversas"
        >
          <div className="p-3 border-b border-border space-y-2">
            <div className="relative">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar participante ou mensagem…"
                className="pl-9"
                aria-label="Buscar conversa"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{filtered.length} conversa(s) · atualiza a cada 15s</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={load}
                disabled={loading}
                aria-label="Atualizar lista"
              >
                <RefreshCw
                  className={cn('w-3.5 h-3.5', loading && 'animate-spin')}
                  aria-hidden="true"
                />
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/50 min-h-0">
            {loading && !firstLoadDone.current ? (
              <div className="p-4 space-y-3" aria-hidden="true">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : error ? (
              <div className="p-6 text-center space-y-3 text-sm text-destructive">
                <AlertTriangle className="w-8 h-8 mx-auto opacity-60" aria-hidden="true" />
                <p>{error}</p>
                <Button variant="outline" size="sm" onClick={load}>
                  Tentar novamente
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground flex flex-col items-center gap-3">
                <MessageCircle className="w-10 h-10 opacity-20" aria-hidden="true" />
                <p className="text-sm">
                  {search
                    ? 'Nenhuma conversa corresponde à busca.'
                    : 'Nenhum atendimento registrado ainda pela integração.'}
                </p>
              </div>
            ) : (
              filtered.map((c) => (
                <ListRow
                  key={c.conversation_id}
                  conv={c}
                  active={c.conversation_id === selectedId}
                  onSelect={() => openConv(c.conversation_id)}
                />
              ))
            )}
          </div>
        </aside>

        {/* Área direita — conversa aberta */}
        <section
          className={cn(
            'flex-1 min-w-0 min-h-0 flex flex-col bg-[#efeae2]/40',
            isMobile && !mobileOpen && 'hidden',
          )}
          aria-label="Conversa aberta"
        >
          {selected ? (
            <ConversationPanel conv={selected} onBack={() => setMobileOpen(false)} />
          ) : isMobile ? (
            <div className="flex-1" />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-muted-foreground p-8 text-center">
              <ClipboardList className="w-10 h-10 opacity-20" aria-hidden="true" />
              <p className="text-sm">
                Selecione uma conversa à esquerda para acompanhar o histórico do atendimento.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
