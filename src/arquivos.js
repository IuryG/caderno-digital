// Guarda os bytes dos arquivos que o aluno traz pro caderno (hoje, PDFs).
//
// IndexedDB e não localStorage: localStorage só aceita string e estoura em
// poucos MB — um PDF de apostila passa disso sozinho.
//
// A nuvem é opcional aqui. O PDF funciona mesmo se o upload falhar; ele só não
// aparece nos outros dispositivos. Vale o mesmo princípio do resto do app: o
// aluno nunca espera a rede.

const BANCO = 'caderno-arquivos';
const LOJA = 'arquivos';
export const BUCKET_MATERIAIS = 'materiais';

function abrir() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BANCO, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(LOJA)) req.result.createObjectStore(LOJA);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function operar(modo, acao) {
  return abrir().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(LOJA, modo);
    const pedido = acao(t.objectStore(LOJA));
    t.oncomplete = () => { db.close(); resolve(pedido ? pedido.result : undefined); };
    t.onerror = () => { db.close(); reject(t.error); };
  }));
}

export const salvarArquivo = (id, blob) => operar('readwrite', (loja) => loja.put(blob, id));
export const lerArquivo = (id) => operar('readonly', (loja) => loja.get(id));
export const apagarArquivo = (id) => operar('readwrite', (loja) => loja.delete(id));

export const novoArquivoId = () => (
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `arq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
);

export const caminhoNaNuvem = (userId, arquivoId) => `${userId}/${arquivoId}.pdf`;

export function formatarTamanho(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Aceita só PDF. Devolve a razão da recusa, ou null se está tudo bem.
export function recusarPdf(file) {
  const ehPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (!ehPdf) return `"${file.name}" não é um PDF.`;
  return null;
}
