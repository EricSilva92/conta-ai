# Conta AI

Aplicação de psicologia financeira criada por Viviane Pereira, psicóloga e economista. O produto busca apoiar pessoas e pequenas empresas na reflexão sobre emoções e hábitos financeiros, com atendimento por IA e possibilidade de acompanhamento humano.

O repositório já contém a interface principal, autenticação Supabase, chat, painel administrativo e integrações de servidor para n8n e Evolution API. **Isso não significa que a operação esteja validada em produção:** os fluxos externos precisam de credenciais, configuração de webhooks e testes ponta a ponta. Consulte o [roadmap](ROADMAP.md) antes de assumir que uma integração está pronta.

## Funcionalidades presentes

- Site público e fluxo de autenticação.
- Área autenticada com conversa e histórico do usuário.
- Painel administrativo em `/painel_administrativo`, com resumo de usuários/leads, visualização de conversas, opção de assumir ou devolver o atendimento à IA e controles de conexão do WhatsApp.
- Integração Supabase para autenticação e persistência.
- Funções de servidor Netlify para chat, comunicação com Evolution e bridge autenticada para o n8n.
- Export de workflow WhatsApp em `n8n/conta-ai-whatsapp-agent.json`.

## Arquitetura resumida

```text
Chat web -> servidor da aplicação -> n8n -> bridge Netlify -> Supabase
WhatsApp -> Evolution API -> n8n -> bridge Netlify -> Supabase
                                              n8n -> Gemini / Evolution API
Painel administrativo -> servidor da aplicação -> Supabase / Evolution / n8n
```

O navegador usa a chave publicável do Supabase. Credenciais privilegiadas, como `SUPABASE_SERVICE_ROLE_KEY`, ficam somente no servidor. O n8n usa a bridge `/.netlify/functions/n8n-bridge` para registrar mensagens, consultar contexto, criar links de cadastro e salvar respostas.

## Desenvolvimento local

Requisitos: Node.js e npm.

```sh
npm install
```

Copie `.env.example` para `.env` e preencha as variáveis necessárias para o recurso que deseja executar. No PowerShell:

```powershell
Copy-Item .env.example .env
```

Comandos principais:

```sh
npm run dev
npm run lint
npm test
npm run build
```

## Variáveis de ambiente

Use `.env.example` como referência. As variáveis com prefixo `VITE_` são incorporadas ao bundle e podem ser lidas no navegador; **nunca coloque chaves secretas nelas**.

| Variável | Uso |
| --- | --- |
| `VITE_SUPABASE_URL` | URL do Supabase usada pelo cliente web. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Chave publicável do Supabase usada pelo cliente web. Não é uma service-role key. |
| `SUPABASE_URL` | URL do Supabase usada no servidor. |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publicável usada em operações de autenticação no servidor. |
| `SUPABASE_SERVICE_ROLE_KEY` | Acesso privilegiado do servidor. Nunca exponha no navegador, n8n ou repositório. |
| `EVOLUTION_API_URL` | URL base da Evolution API. |
| `EVOLUTION_API_KEY` | Chave privada da Evolution API. |
| `EVOLUTION_INSTANCE_NAME` | Instância do WhatsApp; o padrão no código é `conta-ai`. |
| `EVOLUTION_WEBHOOK_URL` | Webhook n8n que recebe eventos da Evolution. |
| `N8N_CHAT_WEBHOOK_URL` | Webhook n8n chamado pelo chat web; recebe `userId`, `channel`, `instructions` e `history`, e deve retornar `{ "reply": "..." }`. |
| `N8N_SEND_MESSAGE_WEBHOOK_URL` | Webhook n8n usado pelo envio de mensagens humanas via WhatsApp. |
| `N8N_WEBHOOK_SECRET` | Segredo compartilhado entre servidor e n8n, enviado no cabeçalho `x-conta-ai-secret` ao chamar a bridge. |
| `APP_PUBLIC_URL` | URL pública usada para gerar links personalizados de cadastro. Configure-a para o domínio público atual. |
| `SUPABASE_DB_MIGRATION_URL` | Conexão de banco usada pelo Drizzle ao executar migrations localmente. Não cadastre na Netlify. |

No deploy Netlify, configure as variáveis de cliente e servidor apropriadas em cada contexto de deploy. `SUPABASE_SERVICE_ROLE_KEY`, `EVOLUTION_API_KEY` e `N8N_WEBHOOK_SECRET` devem permanecer exclusivamente no ambiente servidor.

## Banco de dados

As migrations ficam em `drizzle/migrations`. Configure `SUPABASE_DB_MIGRATION_URL` localmente e execute:

```sh
npx drizzle-kit migrate
```

A migration `0002_whatsapp_leads.sql` adiciona suporte a leads do WhatsApp, deduplicação de mensagens, handoff humano e links de cadastro temporários. Confirme que todas as migrations foram aplicadas ao projeto Supabase correto antes de publicar uma versão que dependa delas.

## n8n, WhatsApp e Netlify

1. Importe `n8n/conta-ai-whatsapp-agent.json` no n8n e vincule as credenciais necessárias no próprio n8n. Revise as URLs dos nós HTTP para apontarem aos domínios de produção atuais; o export não deve conter segredos.
2. Configure os webhooks de chat web, envio humano e recebimento da Evolution. Ative os fluxos somente depois de testar cada caminho.
3. Configure na Netlify as URLs de produção desses webhooks, `N8N_WEBHOOK_SECRET` e `APP_PUBLIC_URL`.
4. Configure a instância Evolution para encaminhar eventos de mensagens recebidas ao webhook n8n ativo.
5. Teste o ciclo completo: mensagem recebida, persistência, resposta da IA, handoff, resposta humana e criação/vínculo de cadastro.

A bridge Netlify recebe ações `ingest`, `context`, `create_signup_link` e `save_reply`. A resposta de `ingest` contém `conversation.inserted` e `conversation.ai_enabled`; o workflow deve parar para eventos duplicados ou quando a IA estiver desativada. Consulte o contexto antes de gerar a resposta e confirme `saved: true` antes de enviar. A ação `save_reply` persiste a mensagem, mas não revalida atomicamente o estado de handoff; esse caso de concorrência precisa ser testado e tratado antes do uso em produção. No primeiro contato elegível, o marcador `[[CONTA_AI_CADASTRO]]` deve ser substituído pelo link gerado antes do envio.

## Publicação na Netlify

`netlify.toml` define o comando `npm run build` e o diretório de publicação `dist`. Configure as variáveis de ambiente da tabela na Netlify, execute o deploy e confirme as migrations no Supabase. Um deploy bem-sucedido não comprova que os webhooks, credenciais externas ou o fluxo de WhatsApp estejam funcionando.

## Roadmap

O documento [ROADMAP.md](ROADMAP.md) registra o que está implementado, o que foi apenas observado/configurado fora do repositório e os próximos passos com critérios de conclusão.
