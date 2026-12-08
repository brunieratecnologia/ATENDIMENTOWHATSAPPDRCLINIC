import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppProvider } from '@/stores/useAppStore'
import { AuthProvider, useAuth } from '@/hooks/use-auth'
import { Navigate, Outlet } from 'react-router-dom'

import Layout from './components/Layout'
import Index from './pages/Index'
import Home from './pages/Home'
import CentralAtendimentos from './pages/Conversas'
import CRM from './pages/CRM'
import Agentes from './pages/Agentes'
import Tarefas from './pages/Tarefas'
import Equipe from './pages/Equipe'
import Homologacao from './pages/Homologacao'
import MetaPainel from './pages/MetaPainel'
import RedefinirSenha from './pages/RedefinirSenha'
import Privacidade from './pages/Privacidade'
import TermosDeUso from './pages/TermosDeUso'
import ExclusaoDeDados from './pages/ExclusaoDeDados'
import NotFound from './pages/NotFound'
import { PocketBaseConfirmFallback, RedefinirSenhaFromPath } from './pages/PocketBaseRedirects'

const ProtectedRoute = () => {
  const { user, loading } = useAuth()
  if (loading) return null
  if (!user) return <Navigate to="/" replace />
  return <Outlet />
}

const App = () => (
  <AuthProvider>
    <AppProvider>
      <BrowserRouter>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <Routes>
            {/* Routes without Global Layout */}
            <Route path="/" element={<Index />} />

            {/* Routes with Global Layout */}
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/home" element={<Home />} />
                <Route path="/conversas" element={<CentralAtendimentos />} />
                <Route path="/crm" element={<CRM />} />
                <Route path="/agentes" element={<Agentes />} />
                <Route path="/tarefas" element={<Tarefas />} />
                <Route path="/equipe" element={<Equipe />} />
                <Route path="/homologacao" element={<Homologacao />} />
                <Route path="/meta-painel" element={<MetaPainel />} />
              </Route>
            </Route>

            {/* Redefinição de senha (link do e-mail do PocketBase) */}
            <Route path="/redefinir-senha" element={<RedefinirSenha />} />

            {/* Páginas públicas (LGPD) — sem autenticação */}
            <Route path="/privacidade" element={<Privacidade />} />
            <Route path="/termos-de-uso" element={<TermosDeUso />} />
            <Route path="/exclusao-de-dados" element={<ExclusaoDeDados />} />

            {/* Link nativo do PocketBase (/_/#/auth/confirm-password-reset/{TOKEN})
                ou fallbacks do servidor: leva à página de redefinição quando o
                token vem na URL, à home caso contrário. */}
            <Route path="/_/*" element={<PocketBaseConfirmFallback />} />
            <Route
              path="/auth/confirm-password-reset/:token"
              element={<RedefinirSenhaFromPath />}
            />

            <Route path="*" element={<NotFound />} />
          </Routes>
        </TooltipProvider>
      </BrowserRouter>
    </AppProvider>
  </AuthProvider>
)

export default App
