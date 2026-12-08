import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CheckCheck,
  ChevronDown,
  Clock,
  Gauge,
  Inbox,
  MessageSquareText,
  PauseCircle,
  RefreshCcw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/hooks/use-auth'
import { cn } from '@/lib/utils'

export interface MetaPainelErrorEntry {
  at: string
  message: string
  resolved: boolean
}

export interface MetaPainelSpeed {
  ultima_resposta_ms: number | null
  media_resposta_ms: number | null
  maestro_ms: number | null
  envio_ms: number | null
  amostras: number
}

export interface MetaPainelStatus {
  provider: string
  graph_api_version: string
  test_number_id: string
  webhook_status: 'ativo' | 'pendente_configuracao'
  auth_status: 'validada' | 'invalida' | 'presenca_token' | 'pronto' | 'pendente_configuracao'
  auth_send_ok?: boolean
  auth_validated_at?: string
  auth_invalid?: boolean
  send_status: 'pronto' | 'pendente_configuracao'
  authorized_sender_status: 'cadastrado' | 'pendente_cadastro'
  config: Record<string, boolean>
  stats: {
    received: number
    answered: number
    delivered: number
    ignored: number
    pending: number
    failed: number
  }
  last_inbound_at: string
  last_outbound_at: string
  speed?: MetaPainelSpeed
  current_error: string
  current_error_at: string
  error_history?: MetaPainelErrorEntry[]
  overall_ok: boolean
}

const PENDING = 'pendente_configuracao'

const STATUS_LABELS: Record<string, string> = {
  ativo: 'Ativo',
  pronto: 'Pronto',
  cadastrado: 'Cadastrado',
  validada: 'Validada (envio 2xx real)',
  invalida: 'Inválida (erro 190/401)',
  presenca_token: 'Presença de token apenas',
  pendente_configuracao: 'Pendente de configuração',
  pendente_cadastro: 'Pendente de cadastro',
}

function StatusBadge({ status }: { status: string }) {
  const pending = status === PENDING || status === 'pendente_cadastro'
  const invalid = status === 'invalida'
  const proven = status === 'validada'
  return (
    <Badge
      className={cn(
        'font-semibold',
        invalid
          ? 'bg-red-500/20 text-red-100 border border-red-400/40'
          : proven
            ? 'bg-emerald-500/20 text-emerald-100 border border-emerald-400/40'
            : pending
              ? 'bg-amber-500/15 text-amber-200 border border-amber-400/30'
              : 'bg-emerald-500/15 text-emerald-100 border border-emerald-400/30',
      )}
    >
      {invalid ? (
        <XCircle className="h-3 w-3 mr-1" />
      ) : pending ? (
        <AlertTriangle className="h-3 w-3 mr-1" />
      ) : (
        <CheckCircle2 className="h-3 w-3 mr-1" />
      )}
      {STATUS_LABELS[status] ?? status}
    </Badge>
  )
}

/**
 * Todas as datas do painel no fuso America/Sao_Paulo (v0.0.29), sem
 * ambiguidade (dia/mês/ano + hora com segundos).
 */
function formatDateTime(iso: string) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatDurationMs(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`
  const min = Math.floor(ms / 60_000)
  const s = Math.round((ms % 60_000) / 1000)
  return `${min} min ${s} s`
}

type Tone = 'green' | 'amber' | 'red'

const TONE_STYLES: Record<Tone, { value: string; label: string; icon: typeof CheckCircle2 }> = {
  green: { value: 'text-emerald-300', label: 'text-emerald-100/90', icon: CheckCircle2 },
  amber: { value: 'text-amber-300', label: 'text-amber-100/90', icon: PauseCircle },
  red: { value: 'text-red-300', label: 'text-red-200', icon: XCircle },
}

/**
 * Indicador numérico do painel. `active` realça o cartão quando o valor é
 * maior que zero (funcionamento verde, pendência amarela, falha vermelha).
 */
function StatCard({
  label,
  value,
  tone,
  hint,
  active,
  icon: Icon,
}: {
  label: string
  value: number
  tone: Tone
  hint?: string
  active?: boolean
  icon: typeof CheckCircle2
}) {
  const styles = TONE_STYLES[tone]
  return (
    <div
      className={cn(
        'rounded-lg border p-3 text-left transition-colors',
        active
          ? tone === 'green'
            ? 'border-emerald-400/50 bg-emerald-500/10'
            : tone === 'amber'
              ? 'border-amber-400/50 bg-amber-500/10'
              : 'border-red-400/50 bg-red-500/10'
          : 'border-[#F5F1E8]/15 bg-[#F5F1E8]/5',
      )}
    >
      <div className="flex items-center gap-1.5">
        <Icon className={cn('h-3.5 w-3.5', styles.value)} aria-hidden />
        <p className={cn('text-xs font-medium', styles.label)}>{label}</p>
      </div>
      <p className={cn('mt-1 text-2xl font-bold tabular-nums', styles.value)}>{value}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-tight text-[#F5F1E8]/65">{hint}</p>}
    </div>
  )
}

/**
 * Cartão de velocidade (v0.0.29): mostra a duração real medida pelo ciclo;
 * quando não há medição suficiente (null), exibe "Sem dados suficientes" —
 * NUNCA um valor inventado.
 */
function SpeedCard({ label, ms, hint }: { label: string; ms: number | null; hint?: string }) {
  const hasData = ms !== null && Number.isFinite(ms)
  return (
    <div className="rounded-lg border border-[#F5F1E8]/15 bg-[#F5F1E8]/5 p-3 text-left">
      <div className="flex items-center gap-1.5">
        <Gauge className="h-3.5 w-3.5 text-[#D4B77D]" aria-hidden />
        <p className="text-xs font-medium text-[#F5F1E8]/90">{label}</p>
      </div>
      <p
        className={cn(
          'mt-1 text-lg font-bold tabular-nums',
          hasData ? 'text-[#D4B77D]' : 'text-[#F5F1E8]/50 font-normal text-sm italic',
        )}
      >
        {hasData ? formatDurationMs(ms) : 'Sem dados suficientes'}
      </p>
      {hint && <p className="mt-0.5 text-[11px] leading-tight text-[#F5F1E8]/65">{hint}</p>}
    </div>
  )
}

/**
 * Painel de integração Meta Cloud API (homologação) — v0.0.29.
 *
 * Os indicadores vêm SEMPRE de GET /backend/v1/meta/painel-status, que os
 * recalcula direto das coleções reais (meta_webhook_events e meta_cycle_queue)
 * a cada consulta — nada de contadores acumulados. O painel também atualiza
 * sozinho a cada 30 segundos (polling), preservando o botão Atualizar.
 *
 * v0.0.29: todas as datas no fuso America/Sao_Paulo (a data do envio vem do
 * sent_at REAL do 2xx); cartões de velocidade com medições reais do ciclo
 * (null → "Sem dados suficientes"); autenticação com data de validação e
 * estado "Inválida" em erro 190/401; histórico de erros RECOLHIDO por padrão
 * (dados completos mantidos, só a apresentação muda).
 */
export default function MetaPainel() {
  const { user } = useAuth()
  const [status, setStatus] = useState<MetaPainelStatus | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(false) // recolhido por padrão
  const mountedRef = useRef(true)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const data = (await pb.send('/backend/v1/meta/painel-status', {
        method: 'GET',
        requestKey: null,
      })) as MetaPainelStatus
      if (mountedRef.current) setStatus(data)
    } catch (e) {
      if (mountedRef.current)
        setError(e instanceof Error ? e.message : 'Erro inesperado ao consultar o status')
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    if (user) load()
    return () => {
      mountedRef.current = false
    }
  }, [user, load])

  // Atualização automática a cada 30 s enquanto o painel estiver aberto —
  // silenciosa (não mostra skeleton nem mexe no botão). O botão Atualizar
  // continua funcionando para forçar uma atualização imediata.
  useEffect(() => {
    if (!user) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load(true)
    }, 30_000)
    return () => clearInterval(id)
  }, [user, load])

  const stats = status?.stats ?? {
    received: 0,
    answered: 0,
    delivered: 0,
    ignored: 0,
    pending: 0,
    failed: 0,
  }
  const speed = status?.speed
  const hasCurrentError = (status?.current_error ?? '') !== ''
  const errorHistory = status?.error_history ?? []

  return (
    <div className="min-h-dvh bg-[#193C32] text-[#F5F1E8] px-4 sm:px-8 py-10">
      <div className="mx-auto w-full max-w-3xl flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-[#F5F1E8]/25 text-[#F5F1E8] hover:bg-[#F5F1E8]/10"
            >
              <Link to="/home" aria-label="Voltar para o início">
                <ArrowLeft className="h-4 w-4 mr-1" /> Voltar
              </Link>
            </Button>
            <h1 className="font-serif text-2xl font-bold text-white">
              Painel de integração WhatsApp
            </h1>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => load()}
            disabled={loading}
            className="border-[#D4B77D]/50 text-[#F5E9C8] hover:bg-[#D4B77D]/15 hover:text-white"
          >
            <RefreshCcw className={cn('h-4 w-4 mr-1', loading && 'animate-spin')} /> Atualizar
          </Button>
        </div>

        {!user && (
          <Card className="bg-[#12291F]/90 border-[#D4B77D]/25">
            <CardContent className="pt-6 text-sm text-[#F5F1E8]/85">
              Faça login para ver o estado da integração.
            </CardContent>
          </Card>
        )}

        {error && (
          <Card className="bg-red-950/50 border-red-400/40">
            <CardContent className="pt-6 flex items-start gap-3 text-sm text-red-100">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              {error}
            </CardContent>
          </Card>
        )}

        {loading && !status && (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-24 w-full bg-[#F5F1E8]/10" />
            <Skeleton className="h-40 w-full bg-[#F5F1E8]/10" />
          </div>
        )}

        {status && (
          <>
            {/* Provedor + número de teste */}
            <Card className="bg-[#12291F]/90 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg text-white">Provedor de conexão</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/80">Provedor</span>
                  <span className="font-semibold text-white">{status.provider}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/80">Número de teste (homologação)</span>
                  <span className="font-mono text-xs text-[#F5F1E8]">
                    ID {status.test_number_id}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/80">Versão da Graph API</span>
                  <span className="font-mono text-xs text-[#F5F1E8]">
                    {status.graph_api_version}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/80">Remetente autorizado (hash)</span>
                  <StatusBadge status={status.authorized_sender_status} />
                </div>
              </CardContent>
            </Card>

            {/* Status da integração */}
            <Card className="bg-[#12291F]/90 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg text-white">
                  Status da integração
                </CardTitle>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-3 gap-4 text-sm">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/80 flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" /> Webhook
                  </span>
                  <StatusBadge status={status.webhook_status} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/80 flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5" /> Autenticação de envio
                  </span>
                  <StatusBadge status={status.auth_status} />
                  <span className="text-[11px] leading-tight text-[#F5F1E8]/65">
                    "Validada" exige envio real aceito pela Graph API (2xx).
                    {(status.auth_validated_at ?? '') !== '' &&
                      ` Última validação: ${formatDateTime(status.auth_validated_at!)}.`}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/80 flex items-center gap-1.5">
                    <MessageSquareText className="h-3.5 w-3.5" /> Atendimento automático
                  </span>
                  <StatusBadge
                    status={
                      status.webhook_status === 'ativo' && status.send_status === 'pronto'
                        ? 'pronto'
                        : PENDING
                    }
                  />
                </div>
              </CardContent>
            </Card>

            {/* Indicadores — recalculados das coleções reais a cada consulta */}
            <Card className="bg-[#12291F]/90 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg text-white">
                  Indicadores da homologação
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <StatCard
                    label="Recebidas"
                    value={stats.received}
                    tone="green"
                    active={stats.received > 0}
                    icon={Inbox}
                    hint="Mensagens reais recebidas"
                  />
                  <StatCard
                    label="Respondidas"
                    value={stats.answered}
                    tone="green"
                    active={stats.answered > 0}
                    icon={CheckCircle2}
                    hint="Aceitas pela Graph API (2xx)"
                  />
                  <StatCard
                    label="Entregues"
                    value={stats.delivered}
                    tone="green"
                    active={stats.delivered > 0}
                    icon={CheckCheck}
                    hint="Entrega confirmada das respostas do app (por wamid)"
                  />
                  <StatCard
                    label="Ignoradas"
                    value={stats.ignored}
                    tone="amber"
                    active={stats.ignored > 0}
                    icon={PauseCircle}
                    hint="Participante não autorizado"
                  />
                  <StatCard
                    label="Pendentes"
                    value={stats.pending}
                    tone="amber"
                    active={stats.pending > 0}
                    icon={Clock}
                    hint="Aguardando processamento"
                  />
                  <StatCard
                    label="Falhas"
                    value={stats.failed}
                    tone="red"
                    active={stats.failed > 0}
                    icon={XCircle}
                    hint="Processamento terminou em erro"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Velocidade — só medições reais do ciclo (null = sem dados) */}
            <Card className="bg-[#12291F]/90 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg text-white">
                  Velocidade do atendimento
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <SpeedCard
                    label="Última resposta"
                    ms={speed?.ultima_resposta_ms ?? null}
                    hint="Recebimento → envio 2xx"
                  />
                  <SpeedCard
                    label="Média de resposta"
                    ms={speed?.media_resposta_ms ?? null}
                    hint="Média dos ciclos completos"
                  />
                  <SpeedCard
                    label="Tempo do Maestro"
                    ms={speed?.maestro_ms ?? null}
                    hint="Recebimento → resposta do Maestro"
                  />
                  <SpeedCard
                    label="Tempo total"
                    ms={speed?.envio_ms ?? null}
                    hint="Resposta gravada → envio 2xx"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Últimas mensagens — datas no fuso America/Sao_Paulo */}
            <Card className="bg-[#12291F]/90 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg text-white">Últimas mensagens</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/80 flex items-center gap-1.5">
                    <Inbox className="h-3.5 w-3.5" /> Última mensagem recebida
                  </span>
                  <span className="font-mono text-xs text-[#F5F1E8]">
                    {formatDateTime(status.last_inbound_at)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/80 flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5" /> Última resposta enviada
                  </span>
                  <span className="font-mono text-xs text-[#F5F1E8]">
                    {formatDateTime(status.last_outbound_at)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Erros: atual × histórico (RECOLHIDO por padrão — v0.0.29) */}
            <Card
              className={cn(
                'bg-[#12291F]/90',
                hasCurrentError ? 'border-red-400/45' : 'border-[#D4B77D]/25',
              )}
            >
              <CardHeader>
                <CardTitle className="font-serif text-lg text-white">Erros de integração</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 text-sm">
                {/* Erro ATIVO: o mais recente posterior ao último envio OK. */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/80 flex items-center gap-1.5 font-medium">
                    <XCircle className="h-3.5 w-3.5 text-red-300" /> Erro atual
                  </span>
                  {hasCurrentError ? (
                    <div className="rounded-lg border border-red-400/45 bg-red-500/10 p-3">
                      <p className="text-xs font-mono text-red-100">
                        {formatDateTime(status.current_error_at)}
                      </p>
                      <p className="mt-1 text-xs text-red-100 break-words">
                        {status.current_error}
                      </p>
                    </div>
                  ) : (
                    <span className="text-xs text-emerald-200 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Nenhum erro ativo — integração
                      operando sem falhas pendentes.
                    </span>
                  )}
                </div>

                {/* Histórico: recolhido por padrão; expandir mantém os dados completos. */}
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    aria-expanded={historyOpen}
                    onClick={() => setHistoryOpen((v) => !v)}
                    className="flex items-center gap-1.5 text-[#F5F1E8]/80 font-medium hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D4B77D] rounded"
                  >
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 transition-transform motion-reduce:transition-none',
                        historyOpen && 'rotate-180',
                      )}
                      aria-hidden
                    />
                    Histórico de erros ({errorHistory.length})
                  </button>
                  {!historyOpen &&
                    errorHistory.length > 0 &&
                    (() => {
                      const lastHist = errorHistory[0]
                      return (
                        <div className="rounded-lg border border-[#F5F1E8]/15 bg-[#F5F1E8]/5 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-mono text-[#F5F1E8]">
                              {formatDateTime(lastHist.at)}
                            </span>
                            <Badge
                              className={cn(
                                'text-[10px]',
                                lastHist.resolved
                                  ? 'bg-emerald-500/15 text-emerald-100 border border-emerald-400/30'
                                  : 'bg-amber-500/15 text-amber-100 border border-amber-400/30',
                              )}
                            >
                              {lastHist.resolved ? 'Resolvido' : 'Ativo'}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-[#F5F1E8]/90 break-words">
                            {lastHist.message}
                          </p>
                        </div>
                      )
                    })()}
                  {historyOpen &&
                    (errorHistory.length === 0 ? (
                      <span className="text-xs text-[#F5F1E8]/70">Nenhum erro registrado.</span>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {errorHistory.map((entry, i) => (
                          <li
                            key={`${entry.at}-${i}`}
                            className={cn(
                              'rounded-lg border p-2.5',
                              entry.resolved
                                ? 'border-[#F5F1E8]/15 bg-[#F5F1E8]/5'
                                : 'border-amber-400/35 bg-amber-500/10',
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-mono text-[#F5F1E8]">
                                {formatDateTime(entry.at)}
                              </span>
                              <Badge
                                className={cn(
                                  'text-[10px]',
                                  entry.resolved
                                    ? 'bg-emerald-500/15 text-emerald-100 border border-emerald-400/30'
                                    : 'bg-amber-500/15 text-amber-100 border border-amber-400/30',
                                )}
                              >
                                {entry.resolved ? 'Resolvido' : 'Ativo'}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-[#F5F1E8]/90 break-words">
                              {entry.message}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ))}
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
