import { MongoClient, ObjectId } from 'mongodb';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const BANCO = process.env.MONGODB_DB || 'cha_de_fraldas';
const TAMANHOS = ['P', 'M', 'G'];
const MAX_ACOMPANHANTES = 4;
const DEZ_MIN = 10 * 60 * 1000;

const DICAS = {
  'sem-uri': 'Variável MONGODB_URI não encontrada. Crie em Vercel > Settings > Environment Variables e faça Redeploy.',
  'uri-invalida': 'A MONGODB_URI está mal formada: deve começar com mongodb+srv://, sem aspas e sem os sinais < > em volta da senha.',
  autenticacao: 'Usuário ou senha do banco incorretos na MONGODB_URI. Prefira uma senha só com letras e números.',
  permissao: 'O usuário do banco não pode ler/gravar. No Atlas > Database Access, use o papel "Read and write to any database".',
  dns: 'Endereço do cluster inválido na MONGODB_URI. Copie a string de conexão de novo em Atlas > Connect > Drivers.',
  rede: 'O Atlas não aceitou a conexão. Em Atlas > Network Access, adicione 0.0.0.0/0 (o Vercel usa IPs variáveis).',
  desconhecido: 'Veja o detalhe em Vercel > seu projeto > Logs.',
};

// Opcional: PRAZO_CONFIRMACAO=AAAA-MM-DD (vale até 23h59 de Brasília).
const prazo = () => (/^\d{4}-\d{2}-\d{2}$/.test(process.env.PRAZO_CONFIRMACAO || '') ? process.env.PRAZO_CONFIRMACAO : null);
const encerrado = () => !!prazo() && Date.now() > Date.parse(`${prazo()}T23:59:59-03:00`);

// Reaproveita a conexão entre chamadas da mesma instância serverless.
const cache = (globalThis.__rsvp ??= { cliente: null });

function lerUri() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.MONGODB_URL || '';
  return uri.trim().replace(/^["']|["']$/g, '');
}

async function banco() {
  const uri = lerUri();
  if (!uri) throw Object.assign(new Error('MONGODB_URI ausente'), { motivo: 'sem-uri' });
  if (!cache.cliente) {
    cache.cliente = new MongoClient(uri, { serverSelectionTimeoutMS: 7000, maxPoolSize: 3 }).connect();
    cache.cliente.catch(() => { cache.cliente = null; });
  }
  return (await cache.cliente).db(BANCO);
}
const colecao = async () => (await banco()).collection('confirmacoes');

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

function falha(res, e, msg) {
  console.error(`[rsvp] ${motivo(e)}:`, e.message);
  return res.status(503).json({ error: msg });
}

// ---------- segurança ----------
const hashSenha = (s) => createHash('sha256').update(String(s).trim()).digest();
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const iguais = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const ipDe = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'desconhecido';

// Limite de tentativas guardado no banco (vale para todas as instâncias).
async function excedeu(chave, max) {
  const d = await (await banco()).collection('limites').findOne({ _id: chave, expira: { $gt: Date.now() } });
  return !!d && d.n >= max;
}
async function contar(chave, janelaMs) {
  const col = (await banco()).collection('limites');
  const r = await col.updateOne({ _id: chave, expira: { $gt: Date.now() } }, { $inc: { n: 1 } });
  if (!r.matchedCount) await col.updateOne({ _id: chave }, { $set: { n: 1, expira: Date.now() + janelaMs } }, { upsert: true });
}

async function senhaDosPais(req, res) {
  const esperada = process.env.ADMIN_PASSWORD;
  if (!esperada) {
    res.status(500).json({ error: 'A variável ADMIN_PASSWORD não está configurada no Vercel.' });
    return false;
  }
  const chave = `adm:${ipDe(req)}`;
  if (await excedeu(chave, 8)) {
    res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
    return false;
  }
  const enviada = String(req.headers['x-admin-password'] ?? '');
  if (!enviada || !timingSafeEqual(hashSenha(enviada), hashSenha(esperada))) {
    await contar(chave, DEZ_MIN);
    await new Promise((r) => setTimeout(r, 500));
    res.status(401).json({ error: 'Senha incorreta.' });
    return false;
  }
  return true;
}

// ---------- validação (espelha a da página) ----------
const chaveNome = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function validar(b) {
  b = b && typeof b === 'object' ? b : {};
  const nome = String(b.nome ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  const acompanhantes = Number(b.acompanhantes);
  const pacotes = Number(b.pacotes);
  const tamanho = String(b.tamanho ?? '').toUpperCase();
  if (nome.length < 3 || nome.length > 80) return { error: 'Digite seu nome (3 a 80 letras).' };
  if (/[<>]/.test(nome)) return { error: 'O nome não pode ter os caracteres < ou >.' };
  if (!nome.includes(' ')) return { error: 'Coloque seu nome e sobrenome, por exemplo: Maria Silva.' };
  if (!Number.isInteger(acompanhantes) || acompanhantes < 0 || acompanhantes > MAX_ACOMPANHANTES) return { error: 'Número de acompanhantes inválido.' };
  if (!TAMANHOS.includes(tamanho)) return { error: 'Escolha o tamanho da fralda (P, M ou G).' };
  if (pacotes !== 1 && pacotes !== 2) return { error: 'Escolha quantos pacotes (1 ou 2).' };
  return { nome, acompanhantes, tamanho, pacotes };
}

function corpoDe(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  return b || {};
}

// Registros antigos (sem o campo "pacotes") contam como 1 pacote.
const qtd = (d) => (Number(d.pacotes) === 2 ? 2 : 1);

function somarPlacar(docs) {
  const p = { P: 0, M: 0, G: 0 };
  for (const d of docs) if (TAMANHOS.includes(d.tamanho)) p[d.tamanho] += qtd(d);
  return p;
}

// ---------- rotas ----------
async function placar(res) {
  const col = await colecao();
  const docs = await col.find({}, { projection: { tamanho: 1, pacotes: 1 } }).toArray();
  return res.json({ placar: somarPlacar(docs) });
}

async function listaDosPais(req, res) {
  if (!(await senhaDosPais(req, res))) return;
  const docs = await (await colecao()).find().toArray();
  const items = docs
    .map((d) => ({
      _id: String(d._id), nome: d.nome, acompanhantes: d.acompanhantes || 0,
      tamanho: d.tamanho, pacotes: qtd(d), createdAt: d.createdAt || d.criadoEm, updatedAt: d.updatedAt,
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const totalPessoas = docs.reduce((s, d) => s + 1 + (d.acompanhantes || 0), 0);
  return res.json({ items, placar: somarPlacar(docs), totalPessoas });
}

async function confirmar(req, res) {
  if (encerrado()) return res.status(403).json({ error: 'O prazo de confirmação terminou. Fale com os papais.' });
  const chave = `rsvp:${ipDe(req)}`;
  if (await excedeu(chave, 30)) return res.status(429).json({ error: 'Muitas tentativas.' });
  const v = validar(corpoDe(req));
  if (v.error) return res.status(400).json(v);
  await contar(chave, DEZ_MIN);
  const col = await colecao();
  const nomeChave = chaveNome(v.nome);
  if (await col.findOne({ nomeChave }, { projection: { _id: 1 } })) {
    return res.status(409).json({ error: 'Esse nome já está confirmado. Se for outra pessoa, use o sobrenome.' });
  }
  const editToken = randomBytes(16).toString('hex');
  const r = await col.insertOne({ ...v, nomeChave, editTokenHash: sha(editToken), createdAt: new Date() });
  return res.status(201).json({ ok: true, _id: String(r.insertedId), editToken });
}

async function editar(req, res) {
  if (encerrado()) return res.status(403).json({ error: 'O prazo de confirmação terminou. Fale com os papais.' });
  const { id } = req.query;
  const col = await colecao();
  const doc = ObjectId.isValid(id) ? await col.findOne({ _id: new ObjectId(id) }) : null;
  const token = String(req.headers['x-edit-token'] ?? '');
  if (!doc || !doc.editTokenHash || !token || !iguais(doc.editTokenHash, sha(token))) {
    return res.status(403).json({ error: 'Não foi possível editar essa confirmação.' });
  }
  const v = validar(corpoDe(req));
  if (v.error) return res.status(400).json(v);
  const nomeChave = chaveNome(v.nome);
  if (await col.findOne({ nomeChave, _id: { $ne: doc._id } }, { projection: { _id: 1 } })) {
    return res.status(409).json({ error: 'Já existe outra confirmação com esse nome.' });
  }
  await col.updateOne({ _id: doc._id }, { $set: { ...v, nomeChave, updatedAt: new Date() } });
  return res.json({ ok: true });
}

async function remover(req, res) {
  const { id } = req.query;
  if (!ObjectId.isValid(id)) return res.status(400).json({ error: 'Identificador inválido.' });
  const col = await colecao();
  const _id = new ObjectId(id);
  if (req.headers['x-admin-password'] !== undefined) {
    if (!(await senhaDosPais(req, res))) return;
  } else {
    const doc = await col.findOne({ _id });
    const token = String(req.headers['x-edit-token'] ?? '');
    if (!doc || !doc.editTokenHash || !token || !iguais(doc.editTokenHash, sha(token))) {
      return res.status(401).json({ error: 'Não autorizado' });
    }
  }
  await col.deleteOne({ _id });
  return res.json({ ok: true });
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
    if (method === 'GET') return query.admin ? await listaDosPais(req, res) : await placar(res);
    if (method === 'POST') return await confirmar(req, res);
    if (method === 'PUT') return await editar(req, res);
    if (method === 'DELETE') return await remover(req, res);
    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (e) {
    return falha(res, e, 'Erro ao falar com o banco de dados. Tente de novo em instantes.');
  }
}
