// Página pública — Termos de Uso, DRCLINIC CONNECT v0.0.16.
// Sem autenticação; identifica a responsável e marca pontos pendentes de aprovação.
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  LegalPageShell,
  Section,
  BulletList,
  PendingItem,
  PendingNote,
  SITE_NAME,
  RESPONSIBLE_NAME,
  RESPONSIBLE_CREDENTIAL,
  CONTACT_EMAIL,
} from '@/components/legal/LegalShared'

export default function TermosDeUso() {
  useEffect(() => {
    document.title = 'Termos de Uso | DRCLINIC CONNECT'
  }, [])

  return (
    <LegalPageShell
      title="Termos de Uso"
      updated={`Última atualização: dezembro de 2026 · ${SITE_NAME}`}
    >
      <PendingNote>
        Antes da publicação oficial, os itens marcados com “Aprovação pendente” dependem de decisão
        da {RESPONSIBLE_NAME} ({RESPONSIBLE_CREDENTIAL}), responsável pelo sistema.
      </PendingNote>

      <Section title="1. O que é o DRCLINIC CONNECT">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O {SITE_NAME} é uma plataforma de atendimento via WhatsApp com inteligência artificial,
          utilizada no consultório da {RESPONSIBLE_NAME} ({RESPONSIBLE_CREDENTIAL}). Ela apoia o
          atendimento administrativo — em especial o agendamento de consultas — e a organização das
          conversas, tarefas e contatos do consultório.
        </p>
      </Section>

      <Section title="2. Natureza do atendimento automatizado">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O atendimento pelo WhatsApp é conduzido por um assistente de inteligência artificial e tem
          caráter <strong>exclusivamente administrativo</strong>.
        </p>
        <BulletList
          items={[
            'O assistente ajuda a agendar, remarcar ou esclarecer dúvidas administrativas sobre consultas.',
            'Ele NÃO substitui consulta médica, não faz diagnóstico, não prescreve tratamento e não presta orientação clínica de qualquer natureza.',
            'Nenhuma informação trocada com o assistente deve ser interpretada como orientação médica.',
            'Em caso de emergência, dor intensa, agravamento de quadro ou risco à vida, procure imediatamente atendimento presencial ou ligue 192 (SAMU).',
          ]}
        />
      </Section>

      <Section title="3. Uso do WhatsApp">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Para falar com o consultório, você utiliza o seu próprio número de WhatsApp. O envio e o
          recebimento das mensagens passam pela API oficial da Meta (WhatsApp Cloud API), sujeita às
          políticas da própria Meta. As mensagens que você envia são usadas para dar continuidade ao
          atendimento e organizar o agendamento, conforme a{' '}
          <Link to="/privacidade" className="underline underline-offset-4">
            Política de Privacidade
          </Link>
          .
        </p>
        <PendingItem>
          Confirmar se o número comercial de WhatsApp atualmente em uso é o número definitivo do
          consultório — decisão pendente da responsável.
        </PendingItem>
      </Section>

      <Section title="4. O que esperamos de você">
        <BulletList
          items={[
            'Informar dados verdadeiros e atualizados (nome e formas de contato).',
            'Não usar o canal para fins ilícitos, ofensivos ou que prejudiquem o atendimento de outros pacientes.',
            'Evitar enviar informações clínicas detalhadas por mensagem — elas são tratadas melhor na consulta.',
            'Manter compromissos de agenda: em caso de impedimento, avise com antecedência pelo mesmo canal.',
          ]}
        />
        <PendingItem>
          Definir política de faltas / remarcações e eventual cobrança por ausência — ainda não
          definida pela responsável. Nenhum procedimento de cobrança está previsto ou implementado.
        </PendingItem>
      </Section>

      <Section title="5. Limitações do serviço">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O atendimento automatizado pode apresentar falhas: mensagens podem demorar, respostas da
          IA podem ser imprecisas e horários propostos dependem da confirmação da equipe. O
          {SITE_NAME} é um instrumento de apoio administrativo e não garante disponibilidade
          ininterrupta. Em caso de dúvida sobre o seu atendimento, a equipe do consultório confirma
          as informações diretamente com você.
        </p>
      </Section>

      <Section title="6. Dados pessoais">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O tratamento de dados pessoais — incluindo mensagens, dados de contato e estado da
          conversa — é descrito na{' '}
          <Link to="/privacidade" className="underline underline-offset-4">
            Política de Privacidade
          </Link>
          , e o modo de solicitar a eliminação deles, na página{' '}
          <Link to="/exclusao-de-dados" className="underline underline-offset-4">
            Exclusão de Dados
          </Link>
          .
        </p>
      </Section>

      <Section title="7. Titularidade e contato">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Estes termos regem o uso do {SITE_NAME} e são mantidos por:
        </p>
        <BulletList
          items={[
            <>
              {RESPONSIBLE_NAME} — {RESPONSIBLE_CREDENTIAL}
            </>,
            <>
              Contato:{' '}
              <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
                {CONTACT_EMAIL}
              </a>
            </>,
          ]}
        />
      </Section>

      <Section title="8. Alterações">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Estes Termos podem ser atualizados para refletir mudanças no serviço ou decisões da
          responsável. A data no topo da página indica a versão vigente.
        </p>
        <PendingItem>
          Revisão final e aprovação formal destes Termos pela responsável antes da publicação
          oficial.
        </PendingItem>
      </Section>
    </LegalPageShell>
  )
}
