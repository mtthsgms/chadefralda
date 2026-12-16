# Chá de Fraldas — Isaque & Manuela

Aplicação web de confirmação de presença (RSVP) com placar de fraldas em tempo real conectado ao MongoDB Atlas e hospedado no Vercel.

## Dados do Evento
- **Data:** 23/01/2027 (Sábado)
- **Horário:** 16h00
- **Local:** Quadra 401, Conjunto 19, Casa 05 — Recanto das Emas-DF
- **Mapa:** https://maps.app.goo.gl/539rTL8sDZu8RPDD6

## Privacidade e Segurança
- **Placar Público (`GET /api/rsvp`):** Retorna apenas os totais de pacotes P, M e G para todos os convidados.
- **Lista Privada (`GET /api/rsvp?admin=1` e `DELETE /api/rsvp`):** Exige o cabeçalho `x-admin-password` validado contra a variável `ADMIN_PASSWORD` no servidor.

## Como Atualizar no GitHub
1. Substitua os arquivos `api/rsvp.js` e `public/index.html` no seu repositório do **GitHub**.
2. No **Vercel**, certifique-se de que a variável `ADMIN_PASSWORD` está preenchida em **Settings -> Environment Variables** (se alterá-la, clique em **Redeploy**).
