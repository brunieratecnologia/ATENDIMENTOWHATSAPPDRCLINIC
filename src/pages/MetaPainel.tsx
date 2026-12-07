import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CheckCheck,
  Clock,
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

export interface MetaPainelStatus {
  provider: string
  graph_api_version: string
  test_number_id: string
  webhook_status: 'ativo' | 'pendente_configuracao'
  auth_status: 'validada' | 'presenca_token' | 'pronto' | 'pendente_configuracao'
  auth_send_ok?: boolean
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
  presenca_token: 'Presença de token apenas',
  pendente_configuracao: 'Pendente de configuração',
  pendente_cadastro: 'Pendente de cadastro',
}

function StatusBadge({ status }: { status: string }) {
  const pending = status === PENDING || status === 'pendente_cadastro'
  const proven = status === 'validada'
  return (
    <Badge
      className={cn(
        'font-semibold',
        proven
          ? 'bg-emerald-500/20 text-emerald-100 border border-emerald-400/40'
          : pending
            ? 'bg-amber-500/15 text-amber-200 border border-amber-400/30'
            : 'bg-emerald-500/15 text-emerald-100 border border-emerald-400/30',
      )}
    >
      {pending ? (
        <AlertTriangle className="h-3 w-3 mr-1" />
      ) : (
        <CheckCircle2 className="h-3 w-3 mr-1" />
      )}
      {STATUS_LABELS[status] ?? status}
    </Badge>
  )
}

function formatDateTime(iso: string) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pt-BR')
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
 * Painel de integração Meta Cloud API (homologação) — v0.0.24.
 *
 * Os indicadores vêm SEMPRE de GET /backend/v1/meta/painel-status, que os
 * recalcula direto das coleções reais (meta_webhook_events e meta_cycle_queue)
 * a cada consulta — nada de contadores acumulados. O painel também atualiza
 * sozinho a cada 30 segundos (polling), preservando o botão Atualizar.
 *
 * Autenticação de envio: "Validada" só com evidência de 2xx real da Graph API
 * (envio bem-sucedido); a existência do token aparece como "Presença de token
 * apenas". Erros: o erro ATIVO (item ainda não sent) é destacado; o histórico
 * fica preservado para auditoria, com data/hora e marcação de resolvido.
 */
export default function MetaPainel() {
  const { user } = useAuth()
  const [status, setStatus] = useState<MetaPainelStatus | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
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
  const hasCurrentError = (status?.current_error ?? '') !== ''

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
                    hint="Confirmação de entrega da Meta"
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

            {/* Últimas mensagens */}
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

            {/* Erros: atual × histórico (preservado para auditoria) */}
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
                {/* Erro ATIVO: o mais recente de um item ainda não resolvido. */}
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

                {/* Histórico: preservado para auditoria, com data/hora. */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/80 font-medium">Histórico de erros</span>
                  {(status.error_history ?? []).length === 0 ? (
                    <span className="text-xs text-[#F5F1E8]/70">Nenhum erro registrado.</span>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {(status.error_history ?? []).map((entry, i) => (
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
                  )}
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
