# Chá de Fraldas — Isaque & Manuela

Aplicação web de confirmação de presença (RSVP) com placar de fraldas em tempo real, conectada ao MongoDB Atlas e hospedada no Vercel.

## Dados do Evento
- **Data:** 23/01/2027 (Sábado)
- **Horário:** 16h00
- **Local:** Quadra 401, Conjunto 19, Casa 05 — Recanto das Emas-DF
- **Mapa:** https://maps.app.goo.gl/539rTL8sDZu8RPDD6

## Privacidade e Segurança
- **Placar Público (`GET /api/rsvp`):** retorna apenas os totais de pacotes P, M e G.
- **Lista Privada (`GET /api/rsvp?admin=1` e `DELETE /api/rsvp?id=...`):** exige o cabeçalho `x-admin-password` validado contra `ADMIN_PASSWORD` no servidor.
- A página tem `noindex`, então o Google não lista o endereço.

## Variáveis de ambiente (Vercel > Settings > Environment Variables)
| Nome | Para quê |
|---|---|
| `MONGODB_URI` | String de conexão do Atlas (Atlas > Connect > Drivers). Troque `<password>` pela senha real, sem os sinais `< >` e sem aspas. |
| `ADMIN_PASSWORD` | Senha da área dos pais. |
| `MONGODB_DB` | Opcional. Nome do banco (padrão: `cha_de_fraldas`; coleção `confirmacoes`). |
| `CAPACIDADE` | Opcional. Total de pessoas esperado, mostrado na área dos pais (padrão: 60). |
| `PRAZO_CONFIRMACAO` | Opcional. Data limite no formato `AAAA-MM-DD`. Aparece "Confirme até dd/mm" e, depois da data, o formulário fecha. |

Depois de criar ou alterar qualquer variável, clique em **Redeploy**: elas só valem em novos deploys.

## Configuração do MongoDB Atlas
1. **Network Access:** adicione o IP `0.0.0.0/0` (permitir de qualquer lugar). O Vercel usa IPs variáveis, e este é o motivo mais comum do erro de conexão.
2. **Database Access:** o usuário precisa do papel *Read and write to any database*. Prefira uma senha só com letras e números.

## Como testar a conexão
Abra `https://SEU-SITE.vercel.app/api/rsvp?health=1`. A resposta mostra se as variáveis existem e, se a conexão falhar, o motivo e a dica de correção. Nenhum segredo é exibido.

## Como atualizar no GitHub
Substitua `api/rsvp.js`, `public/index.html` e este `README.md`. `package.json` e `vercel.json` continuam iguais.
