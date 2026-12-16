import { MongoClient, ObjectId } from 'mongodb';
import { createHash, timingSafeEqual } from 'node:crypto';

const BANCO = process.env.MONGODB_DB || 'cha_de_fraldas';
const TAMANHOS = ['P', 'M', 'G'];
const MAX_ACOMPANHANTES = 6;
// Opcional: PRAZO_CONFIRMACAO=AAAA-MM-DD (vale até 23h59 de Brasília).
const prazo = () => (/^\d{4}-\d{2}-\d{2}$/.test(process.env.PRAZO_CONFIRMACAO || '') ? process.env.PRAZO_CONFIRMACAO : null);
const encerrado = () => !!prazo() && Date.now() > Date.parse(`${prazo()}T23:59:59-03:00`);

const DICAS = {
  'sem-uri': 'Variável MONGODB_URI não encontrada. Crie em Vercel > Settings > Environment Variables e faça Redeploy.',
  'uri-invalida': 'A MONGODB_URI está mal formada: deve começar com mongodb+srv://, sem aspas e sem os sinais < > em volta da senha.',
  autenticacao: 'Usuário ou senha do banco incorretos na MONGODB_URI. Prefira uma senha só com letras e números.',
  permissao: 'O usuário do banco não pode ler/gravar. No Atlas > Database Access, use o papel "Read and write to any database".',
  dns: 'Endereço do cluster inválido na MONGODB_URI. Copie a string de conexão de novo em Atlas > Connect > Drivers.',
  rede: 'O Atlas não aceitou a conexão. Em Atlas > Network Access, adicione 0.0.0.0/0 (o Vercel usa IPs variáveis).',
  desconhecido: 'Veja o detalhe em Vercel > seu projeto > Logs.',
};

// Reaproveita a conexão entre chamadas da mesma instância serverless.
const cache = (globalThis.__rsvp ??= { cliente: null });

function lerUri() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.MONGODB_URL || '';
  return uri.trim().replace(/^["']|["']$/g, '');
}

async function colecao() {
  const uri = lerUri();
  if (!uri) throw Object.assign(new Error('MONGODB_URI ausente'), { motivo: 'sem-uri' });
  if (!cache.cliente) {
    cache.cliente = new MongoClient(uri, { serverSelectionTimeoutMS: 7000, maxPoolSize: 3 }).connect();
    cache.cliente.catch(() => { cache.cliente = null; });
  }
  return (await cache.cliente).db(BANCO).collection('confirmacoes');
}

function motivo(e) {
  if (e.motivo) return e.motivo;
  const m = `${e.name} ${e.message}`;
  if (/ParseError|Invalid scheme|Invalid connection string/i.test(m)) return 'uri-invalida';
  if (/bad auth|authentication failed/i.test(m) || e.code === 18) return 'autenticacao';
  if (e.code === 13 || /not authorized|Unauthorized/i.test(m)) return 'permissao';
  if (/ENOTFOUND|querySrv|EAI_AGAIN/i.test(m)) return 'dns';
  if (/ServerSelection|Network|timed out|ECONNREFUSED|ssl|tls/i.test(m)) return 'rede';
  return 'desconhecido';
}

// Só quem digitou a senha dos pais recebe o motivo técnico (dica = true).
function falha(res, e, msg, dica = false) {
  const m = motivo(e);
  console.error(`[rsvp] ${m}:`, e.message);
  return res.status(503).json({ erro: msg, ...(dica && { motivo: m, dica: DICAS[m] }) });
}

const hash = (s) => createHash('sha256').update(String(s).trim()).digest();

async function autorizado(req, res) {
  const esperada = process.env.ADMIN_PASSWORD;
  if (!esperada) {
    res.status(500).json({ erro: 'A variável ADMIN_PASSWORD não está configurada no Vercel.' });
    return false;
  }
  let enviada = String(req.headers['x-admin-password'] ?? '');
  try { enviada = decodeURIComponent(enviada); } catch { /* mantém como veio */ }
  if (!enviada || !timingSafeEqual(hash(enviada), hash(esperada))) {
    await new Promise((r) => setTimeout(r, 600));
    res.status(401).json({ erro: 'Senha incorreta.' });
    return false;
  }
  return true;
}

async function placar(res) {
  try {
    const col = await colecao();
    const totais = { P: 0, M: 0, G: 0 };
    for (const l of await col.aggregate([{ $group: { _id: '$tamanho', n: { $sum: 1 } } }]).toArray()) {
      if (TAMANHOS.includes(l._id)) totais[l._id] = l.n;
    }
    return res.json({ totais, prazo: prazo() });
  } catch (e) {
    return falha(res, e, 'Não foi possível carregar o placar agora.');
  }
}

async function lista(req, res) {
  if (!(await autorizado(req, res))) return;
  try {
    const docs = await (await colecao()).find().sort({ criadoEm: -1 }).toArray();
    const resumo = { confirmacoes: docs.length, pessoas: 0, P: 0, M: 0, G: 0, capacidade: Number(process.env.CAPACIDADE) || 60 };
    const convidados = docs.map((d) => {
      resumo.pessoas += 1 + (d.acompanhantes || 0);
      if (TAMANHOS.includes(d.tamanho)) resumo[d.tamanho]++;
      return { id: String(d._id), nome: d.nome, acompanhantes: d.acompanhantes || 0, tamanho: d.tamanho, criadoEm: d.criadoEm };
    });
    return res.json({ convidados, resumo });
  } catch (e) {
    return falha(res, e, 'Não foi possível carregar a lista de convidados.', true);
  }
}

async function confirmar(req, res) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  if (b.contato_extra) return res.status(201).json({ ok: true }); // campo isca: só robôs preenchem
  if (encerrado()) return res.status(403).json({ erro: 'O prazo de confirmação terminou. Fale com os papais.' });

  const nome = String(b.nome ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  const acompanhantes = Number(b.acompanhantes);
  const tamanho = String(b.tamanho ?? '').toUpperCase();

  if (nome.length < 5 || !nome.includes(' ')) return res.status(400).json({ erro: 'Digite seu nome e sobrenome.' });
  if (!Number.isInteger(acompanhantes) || acompanhantes < 0 || acompanhantes > MAX_ACOMPANHANTES) {
    return res.status(400).json({ erro: 'Número de acompanhantes inválido.' });
  }
  if (!TAMANHOS.includes(tamanho)) return res.status(400).json({ erro: 'Escolha o tamanho da fralda: P, M ou G.' });

  try {
    const col = await colecao();
    const nomeChave = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (await col.findOne({ nomeChave }, { projection: { _id: 1 } })) {
      return res.status(409).json({ erro: 'Esse nome já está confirmado. Para alterar, fale com os papais.' });
    }
    await col.insertOne({ nome, nomeChave, acompanhantes, tamanho, criadoEm: new Date() });
    return res.status(201).json({ ok: true, confirmacao: { nome, acompanhantes, tamanho } });
  } catch (e) {
    return falha(res, e, 'Não conseguimos salvar agora. Tente de novo em instantes.');
  }
}

async function remover(req, res) {
  if (!(await autorizado(req, res))) return;
  const { id } = req.query;
  if (!ObjectId.isValid(id)) return res.status(400).json({ erro: 'Identificador inválido.' });
  try {
    const r = await (await colecao()).deleteOne({ _id: new ObjectId(id) });
    return res.status(r.deletedCount ? 200 : 404).json({ ok: !!r.deletedCount });
  } catch (e) {
    return falha(res, e, 'Não foi possível remover.', true);
  }
}

// Abra /api/rsvp?health=1 para ver o que está faltando (não mostra segredos).
async function diagnostico(res) {
  const r = { uriConfigurada: !!lerUri(), senhaAdminConfigurada: !!process.env.ADMIN_PASSWORD, banco: BANCO };
  try {
    await (await colecao()).estimatedDocumentCount();
    return res.json({ ...r, conexao: 'ok' });
  } catch (e) {
    const m = motivo(e);
    console.error('[rsvp]', m, e.message);
    return res.status(503).json({ ...r, conexao: 'falhou', motivo: m, dica: DICAS[m] });
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { method, query } = req;
  try {
    if (method === 'GET' && query.health) return await diagnostico(res);
    if (method === 'GET') return query.admin ? await lista(req, res) : await placar(res);
    if (method === 'POST') return await confirmar(req, res);
    if (method === 'DELETE') return await remover(req, res);
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ erro: 'Método não permitido.' });
  } catch (e) {
    return falha(res, e, 'Erro interno. Tente novamente.');
  }
}
