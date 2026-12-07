// Página pública — Política de Privacidade (LGPD), DRCLINIC CONNECT v0.0.16.
// Sem autenticação; identifica a responsável e marca pontos pendentes de aprovação.
import { useEffect } from 'react'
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

export default function Privacidade() {
  useEffect(() => {
    document.title = 'Política de Privacidade | DRCLINIC CONNECT'
  }, [])

  return (
    <LegalPageShell
      title="Política de Privacidade"
      updated={`Última atualização: dezembro de 2026 · ${SITE_NAME}`}
    >
      <PendingNote>
        Antes da publicação oficial, os itens marcados com “Aprovação pendente” dependem de decisão
        da {RESPONSIBLE_NAME} ({RESPONSIBLE_CREDENTIAL}), responsável pelo sistema.
      </PendingNote>

      <Section title="1. Quem somos e a quem esta política se aplica">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O {SITE_NAME} é uma plataforma de atendimento via WhatsApp com inteligência artificial,
          utilizada no consultório da {RESPONSIBLE_NAME} ({RESPONSIBLE_CREDENTIAL}) para apoio
          administrativo — em especial o agendamento de consultas. Esta política explica, de forma
          simples, quais dados pessoais o sistema trata, para quê e como exercer seus direitos.
        </p>
      </Section>

      <Section title="2. Como o atendimento funciona">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O atendimento administrativo é automatizado: um assistente de inteligência artificial
          conversa pelo WhatsApp para entender o pedido, sugerir horários e organizar o agendamento
          de consultas. A conversa é conduzida por IA, com supervisão da equipe do consultório.
        </p>
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          <strong>Importante:</strong> este atendimento{' '}
          <strong>não substitui uma consulta médica</strong>, não presta orientação clínica,
          diagnóstico ou prescrição. Em emergências, procure atendimento presencial imediatamente.
        </p>
      </Section>

      <Section title="3. Dados que tratamos">
        <BulletList
          items={[
            'Dados de contato: nome e número de WhatsApp informados por você na conversa.',
            'Mensagens trocadas no WhatsApp com o assistente, necessárias para dar continuidade ao atendimento.',
            'Estado da conversa: informações que a IA mantém para lembrar o contexto (por exemplo, especialidade, data ou horário propostos e o nome que você informou).',
            'Dados de agendamento: quando o agendamento é confirmado, os dados necessários são registrados na agenda.',
            'Dados de uso da plataforma, quando você é usuário do consultório (conta de acesso, equipe e configurações).',
          ]}
        />
      </Section>

      <Section title="4. Para que usamos os dados (finalidades)">
        <BulletList
          items={[
            'Responder às mensagens e conduzir o atendimento administrativo.',
            'Propor, confirmar e organizar horários de consulta, inclusive via Google Calendar.',
            'Manter o contexto da conversa para o assistente de IA continuar o atendimento com coerência.',
            'Operar o sistema: hospedagem, banco de dados e integrações (veja a seção 5).',
            'Cumprir obrigações legais aplicáveis.',
          ]}
        />
      </Section>

      <Section title="5. Integrações e serviços que o sistema utiliza">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Para funcionar, o {SITE_NAME} se apoia nos seguintes serviços, que podem ter acesso aos
          dados na medida do necessário para cada função:
        </p>
        <BulletList
          items={[
            'Meta — WhatsApp Cloud API: envio e recebimento das mensagens do WhatsApp.',
            'Maestro — agente de inteligência artificial que interpreta e responde as mensagens.',
            'Skip Cloud — hospedagem da aplicação e banco de dados onde as conversas e o estado do atendimento são guardados.',
            'Google Calendar — registro dos agendamentos de consultas.',
          ]}
        />
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Esses provedores possuem políticas próprias de privacidade e termos de uso, que
          recomendamos consultar. A indicação deles não significa compartilhamento além do
          necessário à operação.
        </p>
      </Section>

      <Section title="6. Base legal do tratamento">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O tratamento dos dados de contato e mensagens se apoia no execução de atendimento
          solicitado por você e no legítimo interesse de organizar a agenda do consultório. Para os
          demais casos, a base legal específica ainda será definida pela responsável.
        </p>
        <PendingItem>
          Definir a base legal para dados de saúde / dados sensíveis (art. 11 da LGPD) — decisão
          pendente da responsável. Este texto será revisado após a definição.
        </PendingItem>
      </Section>

      <Section title="7. Dados pessoais sensíveis (saúde)">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O sistema é voltado ao agendamento administrativo e não solicita informações clínicas
          detalhadas. Ainda assim, em uma conversa sobre saúde, você pode vir a mencionar dados
          sensíveis. Pedimos que evite compartilhar informações clínicas detalhadas pelo WhatsApp;
          elas são mais bem tratadas na consulta, com a médica. Se você mencionar algo sensível,
          esses dados ficam no histórico da conversa e são tratados com a cautela exigida pela LGPD.
        </p>
        <PendingItem>
          Definir orientação específica sobre retenção e tratamento de eventuais dados sensíveis que
          apareçam nas mensagens — decisão pendente da responsável.
        </PendingItem>
      </Section>

      <Section title="8. Retenção e eliminação dos dados">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          As conversas e o estado do atendimento são guardados no banco de dados da plataforma
          enquanto forem necessários para o atendimento e para a organização da agenda. Quando você
          solicita a exclusão, os dados são apagados manualmente pela equipe — o processo está
          descrito na página{' '}
          <a href="/exclusao-de-dados" className="underline underline-offset-4">
            Exclusão de Dados
          </a>
          .
        </p>
        <PendingItem>
          Definir prazo de retenção específico por tipo de dado (conversas, agendamentos, contas de
          equipe) — ainda não definido pela responsável. Até lá, não assumimos prazos automáticos.
        </PendingItem>
      </Section>

      <Section title="9. Segurança">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Adotamos cuidados operacionais razoáveis: acesso à plataforma por conta e senha, acesso
          restrito à equipe do consultório e uso de provedores de infraestrutura consolidados. Não
          declaramos, contudo, certificações ou medidas específicas além dessas — e nenhum sistema é
          completamente imune a incidentes. Se um incidente relevante ocorrer, os afetados serão
          comunicados de forma adequada.
        </p>
      </Section>

      <Section title="10. Responsável pelo tratamento e encarregado (DPO)">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Responsável pelos dados tratados no {SITE_NAME}:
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
        <PendingItem>
          Definir se haverá encarregado(a) de dados (DPO) formalmente designado e quem será —
          decisão pendente da responsável. Até lá, as solicitações de titulares são tratadas pelo
          e-mail de contato acima.
        </PendingItem>
      </Section>

      <Section title="11. Seus direitos como titular">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          A LGPD garante a você, entre outros, os direitos de:
        </p>
        <BulletList
          items={[
            'Confirmar a existência de tratamento e acessar seus dados;',
            'Corrigir dados incompletos, inexatos ou desatualizados;',
            'Solicitar a anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em excesso;',
            'Solicitar a portabilidade dos dados;',
            'Revogar o consentimento, quando houver, e se opor a tratamentos irregulares;',
            'Obter informação sobre com quem os dados foram compartilhados.',
          ]}
        />
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Para exercer qualquer um desses direitos, escreva para{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
            {CONTACT_EMAIL}
          </a>
          . Veja também a página{' '}
          <a href="/exclusao-de-dados" className="underline underline-offset-4">
            Exclusão de Dados
          </a>
          .
        </p>
      </Section>

      <Section title="12. Número de WhatsApp e alterações desta política">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Esta política pode ser atualizada a qualquer momento para refletir mudanças no sistema ou
          decisões da responsável; a data no topo da página indica a versão vigente.
        </p>
        <PendingItem>
          Confirmar se o número comercial de WhatsApp atualmente usado na homologação é o número
          definitivo do consultório — decisão pendente da responsável.
        </PendingItem>
      </Section>
    </LegalPageShell>
  )
}
