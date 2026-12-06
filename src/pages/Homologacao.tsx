import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Send, ServerCrash, TestTube2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useAuth } from '@/hooks/use-auth'
import { useRealtime } from '@/hooks/use-realtime'
import {
  listMaestroEvents,
  runMaestroPing,
  sendMaestroMessage,
  type MaestroEvent,
} from '@/services/maestro_service'
import { getErrorMessage } from '@/lib/pocketbase/errors'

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

// Extrai o texto da resposta gravada pelo callback (JSON); cai no bruto se não for JSON.
function parseReply(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { reply?: unknown }
    if (parsed && typeof parsed.reply === 'string' && parsed.reply !== '') return parsed.reply
    return '(resposta sem texto de reply)'
  } catch {
    return raw
  }
}

function formatTimestamp(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
}

export default function Homologacao() {
  const { user } = useAuth()
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [pinging, setPinging] = useState(false)
  const [events, setEvents] = useState<MaestroEvent[]>([])
  const [loading, setLoading] = useState(true)

  const loadEvents = useCallback(async () => {
    try {
      const data = await listMaestroEvents()
      setEvents(data)
    } catch (err) {
      console.error('Erro ao carregar histórico maestro_events')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    loadEvents()
  }, [user, loadEvents])

  // Histórico se atualiza sozinho quando o callback grava a resposta.
  useRealtime<MaestroEvent>(
    'maestro_events',
    () => {
      if (user) loadEvents()
    },
    !!user,
  )

  // Enquanto houver envio sem resposta final, consulta o banco periodicamente:
  // assim a tela sai de "Processando" mesmo se o evento realtime não chegar.
  const hasOpenEvent = useMemo(
    () => events.some((ev) => ev.status === 'pending' || ev.status === 'processing'),
    [events],
  )
  useEffect(() => {
    if (!user || !hasOpenEvent) return
    const timer = window.setInterval(() => {
      loadEvents()
    }, 3000)
    return () => window.clearInterval(timer)
  }, [user, hasOpenEvent, loadEvents])

  const handleSend = async () => {
    const trimmed = message.trim()
    if (!trimmed) {
      toast.error('Digite uma mensagem fictícia antes de enviar')
      return
    }
    setSending(true)
    try {
      const result = await sendMaestroMessage(trimmed)
      toast.success('Mensagem enviada ao Maestro', {
        description: `request_id: ${result.request_id} · HTTP ${result.webhook_http_status}`,
      })
      setMessage('')
      await loadEvents()
    } catch (err) {
      toast.error('Erro ao enviar ao Maestro', { description: getErrorMessage(err) })
    } finally {
      setSending(false)
    }
  }

  const handlePing = async () => {
    setPinging(true)
    try {
      const res = await runMaestroPing()
      if (!res.callback_secret_loaded) {
        toast.error('DRCLINIC_CALLBACK_SECRET não configurado', {
          description: 'Cadastre o segredo no painel para habilitar o teste do callback.',
        })
        return
      }
      const results = res.results || []
      const ok =
        results.some((r) => r.test === 'callback_with_valid_secret' && r.status === 200) &&
        results.some((r) => r.test === 'callback_without_secret' && r.status === 401) &&
        results.some((r) => r.test === 'callback_duplicate' && r.status === 409)
      if (ok) {
        toast.success(
          'Callback validado: segredo correto aceito, ausência recusada, duplicado recusado',
        )
      } else {
        toast.error('Callback com resultado inesperado', {
          description: results.map((r) => `${r.test}: ${r.status || r.err}`).join(' · '),
        })
      }
      await loadEvents()
    } catch (err) {
      toast.error('Erro ao executar teste do callback', { description: getErrorMessage(err) })
    } finally {
      setPinging(false)
    }
  }

  const recent = useMemo(() => events.slice(0, 20), [events])

  return (
    <div className="max-w-4xl mx-auto space-y-6" aria-label="Homologação Maestro">
      <div>
        <h1 className="font-serif text-2xl font-bold text-primary tracking-tight">
          Homologação — Maestro
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Ambiente de testes da integração com o sistema de agendamentos. Use apenas mensagens
          fictícias — nenhum paciente real é envolvido.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nova mensagem fictícia</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="maestro-message">Mensagem fictícia</Label>
            <Textarea
              id="maestro-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex.: Olá, gostaria de agendar uma consulta de rotina."
              rows={4}
              maxLength={2000}
              autoComplete="off"
              disabled={sending}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={handleSend} disabled={sending || !message.trim()}>
              {sending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Send className="w-4 h-4 mr-2" />
              )}
              Enviar ao Maestro
            </Button>
            <Button variant="outline" onClick={handlePing} disabled={pinging}>
              {pinging ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <TestTube2 className="w-4 h-4 mr-2" />
              )}
              Testar callback
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            O botão "Enviar ao Maestro" dispara um POST autenticado para o webhook externo. "Testar
            callback" valida localmente a recepção assíncrona — nada é enviado ao Maestro. Segredos
            não são exibidos nesta tela.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Histórico dos testes</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : recent.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground">
              <ServerCrash className="w-8 h-8 opacity-40" />
              <p className="text-sm">Nenhum teste registrado ainda.</p>
            </div>
          ) : (
            <ScrollArea className="max-h-[480px] pr-3">
              <ul className="space-y-3">
                {recent.map((ev) => (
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
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
