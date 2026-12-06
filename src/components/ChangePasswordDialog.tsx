import { useEffect, useId, useState } from 'react'
import { z } from 'zod'
import { toast } from 'sonner'
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/use-auth'

const changeSchema = z
  .object({
    oldPassword: z.string().min(1, 'Informe sua senha atual'),
    newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres'),
    confirm: z.string(),
  })
  .refine((data) => data.newPassword === data.confirm, {
    message: 'As senhas não coincidem',
    path: ['confirm'],
  })
  .refine((data) => data.newPassword !== data.oldPassword, {
    message: 'A nova senha deve ser diferente da atual',
    path: ['newPassword'],
  })

type FieldErrors = { oldPassword?: string; newPassword?: string; confirm?: string }

interface ChangePasswordDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function ChangePasswordDialog({ open, onOpenChange }: ChangePasswordDialogProps) {
  const { changePassword } = useAuth()

  const uid = useId()
  const idOld = `${uid}-old`
  const idNew = `${uid}-new`
  const idConfirm = `${uid}-confirm`

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!open) {
      setOldPassword('')
      setNewPassword('')
      setConfirm('')
      setShow(false)
      setErrors({})
    }
  }, [open])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = changeSchema.safeParse({ oldPassword, newPassword, confirm })
    if (!parsed.success) {
      const fieldErrors: FieldErrors = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors
        if (!fieldErrors[key]) fieldErrors[key] = issue.message
      }
      setErrors(fieldErrors)
      return
    }
    setErrors({})
    setIsSaving(true)
    try {
      const { error } = await changePassword(parsed.data.oldPassword, parsed.data.newPassword)
      if (error) {
        const status = (error as { status?: number })?.status
        const respData = (error as { response?: { data?: Record<string, unknown> } })?.response
          ?.data
        if (status === 400 && respData && 'oldPassword' in respData) {
          setErrors({ oldPassword: 'A senha atual está incorreta' })
        } else if (status === 400) {
          const first = Object.values(respData || {})[0] as { message?: string } | undefined
          toast.error('Não foi possível alterar a senha', {
            description: first?.message || 'Verifique os dados e tente novamente.',
          })
        } else {
          toast.error('Não foi possível alterar a senha', {
            description: 'Ocorreu um erro inesperado. Tente novamente em instantes.',
          })
        }
        return
      }
      toast.success('Senha alterada com sucesso!', {
        description: 'Use a nova senha no próximo login. Sua sessão atual foi mantida.',
      })
      onOpenChange(false)
    } finally {
      setIsSaving(false)
    }
  }

  const passwordType = show ? 'text' : 'password'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" aria-hidden="true" />
            Alterar senha
          </DialogTitle>
          <DialogDescription>
            Para sua segurança, informe a senha atual para definir uma nova.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idOld}>Senha atual</Label>
            <Input
              id={idOld}
              name="oldPassword"
              type={passwordType}
              autoComplete="current-password"
              required
              aria-invalid={Boolean(errors.oldPassword) || undefined}
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className={errors.oldPassword ? 'border-destructive' : undefined}
            />
            {errors.oldPassword && <p className="text-sm text-destructive">{errors.oldPassword}</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idNew}>Nova senha</Label>
            <Input
              id={idNew}
              name="newPassword"
              type={passwordType}
              autoComplete="new-password"
              required
              aria-invalid={Boolean(errors.newPassword) || undefined}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={errors.newPassword ? 'border-destructive' : undefined}
            />
            {errors.newPassword ? (
              <p className="text-sm text-destructive">{errors.newPassword}</p>
            ) : (
              <p className="text-xs text-muted-foreground">Mínimo de 8 caracteres.</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={idConfirm}>Confirmar nova senha</Label>
            <Input
              id={idConfirm}
              name="confirm"
              type={passwordType}
              autoComplete="new-password"
              required
              aria-invalid={Boolean(errors.confirm) || undefined}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={errors.confirm ? 'border-destructive' : undefined}
            />
            {errors.confirm && <p className="text-sm text-destructive">{errors.confirm}</p>}
          </div>

          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
            className="flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            {show ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
            {show ? 'Ocultar senhas' : 'Mostrar senhas'}
          </button>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  Salvando…
                </>
              ) : (
                'Salvar nova senha'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
