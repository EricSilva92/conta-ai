# Conta AI — status e roadmap

Este documento separa o que existe no código do que ainda depende de configuração ou validação externa. Use-o como contexto inicial para continuar o trabalho com outra IA. Não considere um item integrado só porque existe um arquivo, tela ou workflow.

**Estado observado em 17/11/2026.** Configurações externas podem mudar; confira Netlify, Supabase, n8n e Evolution antes de executar os próximos passos.

## Estado atual

### Implementado no repositório

- Site público e rotas de autenticação com Supabase.
- Área autenticada com chat e histórico de mensagens.
- Painel `/painel_administrativo` com indicadores, usuários/leads, conversas e modal de informações do usuário.
- Ações de handoff para assumir uma conversa e devolver o atendimento à IA.
- Componentes administrativos para exibir estado/QR do WhatsApp e enviar mensagens humanas.
- Funções de servidor para chat web, chamadas à Evolution e bridge Netlify para o n8n.
- Prompt do agente com orientação empática e consultiva sobre psicologia financeira, sem aconselhamento de investimentos.
- Migration `drizzle/migrations/0002_whatsapp_leads.sql` para leads, metadados de mensagens, deduplicação, handoff e links de cadastro de uso único.
- Workflow exportável em `n8n/conta-ai-whatsapp-agent.json`. O arquivo não inclui credenciais; sua validação local não substitui teste no n8n nem teste com mensagens reais.
- Configuração Netlify em `netlify.toml`, com build `npm run build` e publicação de `dist`.

### Configurado ou observado fora do repositório

- A usuária informou que executou a migration. Ainda é necessário confirmar no Supabase correto que todas as migrations e políticas esperadas estão aplicadas.
- No painel Netlify consultado, aparecem variáveis Supabase, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE_NAME` e `N8N_WEBHOOK_SECRET`. Não registrar valores de segredo neste documento.
- Nesse mesmo painel não foram encontradas `EVOLUTION_WEBHOOK_URL`, `N8N_CHAT_WEBHOOK_URL` e `N8N_SEND_MESSAGE_WEBHOOK_URL`. `APP_PUBLIC_URL` também não apareceu; o código possui um fallback, mas em produção deve ser configurada explicitamente.
- O Manager da Evolution mostrou a instância `conta-ai` conectada, mas sem contatos, conversas ou mensagens no momento da consulta.
- O n8n mostrou um workflow chamado `Conta AI - Agente WhatsApp` inativo. Isso não comprova que suas credenciais estejam vinculadas nem que os outros workflows de chat e envio continuem disponíveis.
- Não há confirmação de teste ponta a ponta entre Netlify, Supabase, n8n, Gemini e Evolution.

## Próximos passos prioritários

### P0 — tornar as integrações executáveis

1. **Confirmar o banco**
   - Conferir no Supabase de produção as migrations, tabelas, índices, funções, triggers e políticas de acesso esperadas.
   - Critério de conclusão: login, leitura/escrita de mensagens, handoff e associação de lead a usuário funcionam com contas autorizadas; usuários comuns não conseguem acessar dados de terceiros.

2. **Completar as variáveis da Netlify**
   - Configurar `N8N_CHAT_WEBHOOK_URL`, `N8N_SEND_MESSAGE_WEBHOOK_URL` e `EVOLUTION_WEBHOOK_URL` com URLs reais de produção.
   - Configurar `APP_PUBLIC_URL` com a URL pública atual.
   - Verificar se `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` e `N8N_WEBHOOK_SECRET` estão disponíveis no contexto de deploy correto.
   - Fazer novo deploy após salvar as variáveis.
   - Critério de conclusão: funções server-side iniciam sem erro de configuração e o painel não apresenta falha de conexão por variável ausente.

3. **Revisar e configurar os workflows n8n**
   - Confirmar se os workflows de chat web e envio humano ainda existem e anotar as URLs de produção de cada webhook.
   - Comparar o workflow de WhatsApp importado com `n8n/conta-ai-whatsapp-agent.json`; revisar as URLs de bridge e Evolution definidas nos nós HTTP e salvar a versão correta.
   - Vincular credenciais do provedor de IA e da Evolution como credenciais protegidas do n8n; não inserir chaves em nós, exports, mensagens ou no repositório.
   - Configurar o segredo compartilhado para que o n8n envie `x-conta-ai-secret` ao chamar a bridge.
   - Testar webhooks em modo de teste antes de ativar os endpoints de produção.
   - Critério de conclusão: os três caminhos têm webhook acessível, credenciais válidas, resposta no formato esperado e logs úteis para falhas.

4. **Configurar a instância existente na Evolution**
   - Apontar o webhook de eventos da instância `conta-ai` para o webhook n8n de produção e habilitar os eventos de mensagem/conexão necessários.
   - Como a instância já existe, confirmar explicitamente no Manager/API da Evolution que o webhook foi aplicado; apenas adicionar `EVOLUTION_WEBHOOK_URL` à Netlify não garante que uma instância existente atualize sua configuração.
   - Critério de conclusão: uma mensagem de teste recebida no WhatsApp aparece no n8n e é persistida no Supabase uma única vez.

### P1 — validar os fluxos reais

5. **Testar chat web**
   - Enviar mensagem como usuário autenticado.
   - Confirmar que o n8n recebe o histórico/contexto, devolve `{ "reply": "..." }` e a conversa fica persistida.
   - Desativar a IA pelo painel e confirmar que nenhuma resposta automática é enviada durante o handoff.

6. **Testar WhatsApp e cadastro**
   - Enviar mensagem de um número novo; confirmar criação de lead, resposta inicial e link personalizado de cadastro.
   - Concluir o cadastro e confirmar o vínculo entre lead, telefone, usuário e histórico.
   - Reenviar o mesmo evento e confirmar deduplicação.
   - Testar também mensagem de contato existente, mensagem inválida/não textual e eventos próprios/grupo, com comportamento explícito e sem resposta indevida.

7. **Testar atendimento humano e reconexão**
   - Assumir uma conversa pelo painel e confirmar que o agente não responde enquanto o handoff estiver ativo.
   - Enviar mensagem humana, confirmar entrega pela Evolution e persistência no histórico.
   - Devolver a conversa à IA e confirmar retomada.
   - Testar geração/uso do QR code e atualização do estado de conexão.
   - Testar a corrida em que o admin assume a conversa enquanto a IA está gerando uma resposta. `save_reply` atualmente persiste a mensagem, mas não revalida atomicamente `ai_enabled`; corrigir essa condição antes de confiar no handoff em produção.
   - Critério de conclusão: cada transição é visível no painel e não há respostas duplicadas ou concorrentes após o handoff.

8. **Observabilidade e segurança operacional**
   - Revisar mensagens de erro, logs e alertas de falhas de webhooks, Supabase, IA e Evolution.
   - Definir limites de tentativas, tratamento de indisponibilidade, rate limits e procedimento de rotação de segredos.
   - Confirmar que segredos não aparecem em bundle, logs ou exports n8n e que service-role é usada somente no servidor.
   - Definir retenção, exclusão/exportação de dados e avisos de privacidade compatíveis com LGPD.

## Evolução do produto

O projeto tem a base de conversa e acompanhamento, mas não há confirmação de módulos funcionais para orçamento, lançamentos, metas, análise de gastos ou acompanhamento financeiro estruturado. Se forem parte da experiência prometida, priorizar:

- Escolher o primeiro fluxo financeiro que entrega valor (por exemplo, registrar uma compra e refletir sobre o impulso).
- Definir modelo de dados, consentimento e edição/exclusão dos registros.
- Criar visão de progresso simples para o usuário sem transformar a IA em consultora de investimentos.
- Validar acessibilidade, uso em celular, estados vazios e recuperação de erros.

Cada novo recurso deve ter requisitos de produto, política de privacidade e critérios de aceite antes de ser implementado.

## Limpeza técnica

- Auditar referências e dependências do scaffold/plataforma anterior em autenticação, preview, telemetria, build e segredos de cron. Remover apenas após identificar substitutos necessários e testar login, build e deploy.
- Revisar `.env.example` contra as variáveis realmente lidas pelo código e manter credenciais de migration local fora da Netlify.
- Expandir testes automatizados para autorização admin/usuário, bridge, deduplicação, handoff, expiração de links e contratos dos webhooks.

## Ordem recomendada para a próxima IA

1. Confirmar no Supabase e n8n o estado real, sem alterar integrações até mapear URLs e credenciais existentes.
2. Completar variáveis e webhooks pendentes; aplicar a configuração na instância Evolution existente.
3. Executar os testes ponta a ponta de P0/P1 e corrigir bloqueios, sem expor chaves.
4. Fazer revisão de segurança e privacidade antes de ativar os fluxos para usuários reais.
5. Só então decidir e implementar a próxima funcionalidade financeira do produto.
