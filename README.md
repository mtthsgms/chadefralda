# Chá de Fraldas — Isaque & Manuela

Aplicação web de confirmação de presença (RSVP) com placar de fraldas em tempo real conectado ao MongoDB Atlas e hospedado no Vercel.

## Dados do Evento
- **Data:** 23/01/2027 (Sábado)
- **Horário:** 16h00
- **Local:** Quadra 401, Conjunto 19, Casa 05 — Recanto das Emas-DF
- **Mapa:** https://maps.app.goo.gl/539rTL8sDZu8RPDD6

## Estrutura do Projeto
- `public/index.html` — Interface Savana (Isaque & Manuela) conectada à API.
- `api/rsvp.js` — Função Serverless do Vercel (`GET`, `POST`, `DELETE`) conectada ao MongoDB.
- `package.json` — Dependência do driver `mongodb`.
- `vercel.json` — Configuração de rotas do Vercel.

## Como Publicar
1. Suba esta pasta para um repositório no **GitHub**.
2. Importe o repositório no **Vercel**.
3. Nas configurações do projeto no Vercel (**Settings -> Environment Variables**), adicione:
   - `MONGODB_URI`: sua string de conexão do MongoDB Atlas.
   - `ADMIN_PASSWORD` *(opcional)*: senha para proteger a exclusão de convidados na Área dos Pais.
4. Clique em **Deploy**.
