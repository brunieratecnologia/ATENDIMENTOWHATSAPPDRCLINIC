import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  MessageSquareText,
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

export interface MetaPainelStatus {
  provider: string
  graph_api_version: string
  test_number_id: string
  webhook_status: 'ativo' | 'pendente_configuracao'
  auth_status: 'pronto' | 'pendente_configuracao'
  send_status: 'pronto' | 'pendente_configuracao'
  authorized_sender_status: 'cadastrado' | 'pendente_cadastro'
  config: Record<string, boolean>
  stats: { total_received: number; total_answered: number; total_ignored: number }
  last_inbound_at: string
  last_outbound_at: string
  last_error: string
  overall_ok: boolean
}

const PENDING = 'pendente_configuracao'

const STATUS_LABELS: Record<string, string> = {
  ativo: 'Ativo',
  pronto: 'Pronto',
  cadastrado: 'Cadastrado',
  pendente_configuracao: 'Pendente de configuração',
  pendente_cadastro: 'Pendente de cadastro',
}

function StatusBadge({ status }: { status: string }) {
  const ok = status !== PENDING && status !== 'pendente_cadastro'
  return (
    <Badge
      className={cn(
        'font-semibold',
        ok
          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
          : 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
      )}
    >
      {ok ? <CheckCircle2 className="h-3 w-3 mr-1" /> : <AlertTriangle className="h-3 w-3 mr-1" />}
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

/**
 * Painel de integração Meta Cloud API (homologação).
 *
 * Exibe o estado REAL da integração — provedor, número de teste, configuração,
 * webhook, autenticação de envio, contadores, últimas mensagens e erros. Não
 * mostra "conectado" sem validação do backend: o valor vem direto de
 * GET /backend/v1/meta/painel-status, que só retorna "ativo"/"pronto" quando o
 * segredo correspondente existe no servidor.
 */
export default function MetaPainel() {
  const { user } = useAuth()
  const [status, setStatus] = useState<MetaPainelStatus | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = (await pb.send('/backend/v1/meta/painel-status', {
        method: 'GET',
        requestKey: null,
      })) as MetaPainelStatus
      setStatus(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro inesperado ao consultar o status')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user) load()
  }, [user, load])

  const stats = status?.stats ?? { total_received: 0, total_answered: 0, total_ignored: 0 }

  return (
    <div className="min-h-dvh bg-[#193C32] text-[#F5F1E8] px-4 sm:px-8 py-10">
      <div className="mx-auto w-full max-w-3xl flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-[#F5F1E8]/20 text-[#F5F1E8]/80 hover:bg-[#F5F1E8]/10"
            >
              <Link to="/home" aria-label="Voltar para o início">
                <ArrowLeft className="h-4 w-4 mr-1" /> Voltar
              </Link>
            </Button>
            <h1 className="font-serif text-2xl font-bold">Painel de integração WhatsApp</h1>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={load}
            disabled={loading}
            className="border-[#D4B77D]/40 text-[#D4B77D] hover:bg-[#D4B77D]/10"
          >
            <RefreshCcw className={cn('h-4 w-4 mr-1', loading && 'animate-spin')} /> Atualizar
          </Button>
        </div>

        {!user && (
          <Card className="bg-[#12291F]/80 border-[#D4B77D]/25">
            <CardContent className="pt-6 text-sm text-[#F5F1E8]/70">
              Faça login para ver o estado da integração.
            </CardContent>
          </Card>
        )}

        {error && (
          <Card className="bg-red-950/40 border-red-500/40">
            <CardContent className="pt-6 flex items-start gap-3 text-sm text-red-200">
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
            <Card className="bg-[#12291F]/85 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg">Provedor de conexão</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/60">Provedor</span>
                  <span className="font-semibold">{status.provider}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/60">Número de teste (homologação)</span>
                  <span className="font-mono text-xs text-[#F5F1E8]/80">
                    ID {status.test_number_id}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/60">Versão da Graph API</span>
                  <span className="font-mono text-xs text-[#F5F1E8]/80">
                    {status.graph_api_version}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/60">Remetente autorizado (hash)</span>
                  <StatusBadge status={status.authorized_sender_status} />
                </div>
              </CardContent>
            </Card>

            {/* Status da integração */}
            <Card className="bg-[#12291F]/85 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg">Status da integração</CardTitle>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-3 gap-4 text-sm">
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/60 flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" /> Webhook
                  </span>
                  <StatusBadge status={status.webhook_status} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/60 flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5" /> Autenticação de envio
                  </span>
                  <StatusBadge status={status.send_status} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/60 flex items-center gap-1.5">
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

            {/* Contadores */}
            <Card className="bg-[#12291F]/85 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg">Contadores da homologação</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-3 gap-4 text-center">
                <div>
                  <p className="text-2xl font-bold text-[#D4B77D] tabular-nums">
                    {stats.total_received}
                  </p>
                  <p className="text-xs text-[#F5F1E8]/60">Recebidas</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-[#D4B77D] tabular-nums">
                    {stats.total_answered}
                  </p>
                  <p className="text-xs text-[#F5F1E8]/60">Respondidas</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-[#D4B77D] tabular-nums">
                    {stats.total_ignored}
                  </p>
                  <p className="text-xs text-[#F5F1E8]/60">Ignoradas</p>
                </div>
              </CardContent>
            </Card>

            {/* Últimas mensagens e erros */}
            <Card className="bg-[#12291F]/85 border-[#D4B77D]/25">
              <CardHeader>
                <CardTitle className="font-serif text-lg">Últimas mensagens</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/60 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> Última mensagem recebida
                  </span>
                  <span className="font-mono text-xs text-[#F5F1E8]/80">
                    {formatDateTime(status.last_inbound_at)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#F5F1E8]/60 flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5" /> Última resposta enviada
                  </span>
                  <span className="font-mono text-xs text-[#F5F1E8]/80">
                    {formatDateTime(status.last_outbound_at)}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[#F5F1E8]/60 flex items-center gap-1.5">
                    <XCircle className="h-3.5 w-3.5" /> Erros de integração
                  </span>
                  <span
                    className={cn(
                      'text-xs',
                      status.last_error ? 'text-red-300' : 'text-emerald-300',
                    )}
                  >
                    {status.last_error || 'Nenhum erro registrado.'}
                  </span>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
