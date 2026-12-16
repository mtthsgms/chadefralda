import { MongoClient, ObjectId } from "mongodb";

let cachedClient = null;
let cachedDb = null;

async function connectToDatabase() {
  if (cachedDb) return cachedDb;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Variável MONGODB_URI não configurada.");

  const client = cachedClient || new MongoClient(uri);
  if (!cachedClient) {
    await client.connect();
    cachedClient = client;
  }

  const db = client.db("cha_fraldas");
  cachedDb = db;
  return db;
}

function isAdminAuthorized(req) {
  const adminPass = process.env.ADMIN_PASSWORD;
  if (!adminPass) return true;
  return req.headers["x-admin-password"] === adminPass;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-password");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  try {
    const db = await connectToDatabase();
    const collection = db.collection("confirmacoes");

    if (req.method === "GET") {
      const items = await collection.find({}).sort({ createdAt: -1 }).toArray();
      const placar = { P: 0, M: 0, G: 0 };
      let totalPessoas = 0;

      for (const item of items) {
        const tam = ["P", "M", "G"].includes(item.tamanho) ? item.tamanho : "M";
        placar[tam] += 1;
        totalPessoas += 1 + Number(item.acompanhantes || 0);
      }

      // Se ?admin=1 for solicitado, valida a senha antes de devolver a lista de nomes
      if (req.query.admin === "1") {
        if (!isAdminAuthorized(req)) {
          return res.status(401).json({ error: "Senha de administrador incorreta." });
        }
        return res.status(200).json({ items, placar, totalPessoas });
      }

      // Para visitantes comuns, retorna apenas o placar público (lista de nomes privada)
      return res.status(200).json({ placar });
    }

    if (req.method === "POST") {
      const { nome, acompanhantes = 0, tamanho } = req.body || {};
      if (!nome || !["P", "M", "G"].includes(tamanho)) {
        return res.status(400).json({ error: "Nome e tamanho de fralda (P, M ou G) são obrigatórios." });
      }

      const novoRegistro = {
        nome: String(nome).trim().slice(0, 100),
        acompanhantes: Math.min(10, Math.max(0, parseInt(acompanhantes, 10) || 0)),
        tamanho,
        createdAt: new Date().toISOString()
      };

      const result = await collection.insertOne(novoRegistro);
      return res.status(201).json({ ok: true, id: result.insertedId });
    }

    if (req.method === "DELETE") {
      if (!isAdminAuthorized(req)) {
        return res.status(401).json({ error: "Senha de administrador incorreta." });
      }

      const { id } = req.query;
      if (!id || !ObjectId.isValid(id)) {
        return res.status(400).json({ error: "ID inválido." });
      }

      await collection.deleteOne({ _id: new ObjectId(id) });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Método não permitido." });
  } catch (err) {
    console.error("Erro na API RSVP:", err);
    return res.status(500).json({ error: "Erro interno ao conectar ao banco de dados." });
  }
}
