// Gravar as anotações dentro do PDF salvo.
//
// As anotações moram em fração da página (0 a 1, ver pdf-anotacoes.js). Para
// gravá-las, cada ponto vira coordenada do PDF — e quem faz essa conversão é o
// próprio pdf.js (viewport.convertToPdfPoint), que já sabe lidar com página
// girada e com margem de corte. Aqui só recebemos a função pronta.
//
// O que vira o quê no arquivo salvo:
//   destaque, sublinhado, desenho -> desenhados na página: aparecem em qualquer leitor
//   comentário                    -> nota de comentário do PDF (o ícone que abre o texto)

export const OPACIDADE = { destaque: 0.32, sublinhado: 0.85 };
export const ESPESSURA_TRACO = 1.6;   // em pontos do PDF (1/72 de polegada)

export function corParaRgb(hex) {
  const h = String(hex || '').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  if (Number.isNaN(n)) return { r: 0.85, g: 0.65, b: 0.36 };
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export function nomeAnotado(nome) {
  const base = String(nome || 'documento.pdf').replace(/\.pdf$/i, '');
  return `${base} (anotado).pdf`;
}

// paraPdf(pagina, fx, fy) -> [x, y] em coordenadas do PDF.
export function operacoesDeDesenho(anotacoes, paraPdf) {
  const ops = [];
  for (const a of anotacoes || []) {
    if (!a || !a.pagina) continue;
    const cor = corParaRgb(a.cor);

    if ((a.tipo === 'destaque' || a.tipo === 'sublinhado') && a.rect) {
      const [x1, y1] = paraPdf(a.pagina, a.rect.x, a.rect.y);
      const [x2, y2] = paraPdf(a.pagina, a.rect.x + a.rect.w, a.rect.y + a.rect.h);
      ops.push({
        tipo: 'retangulo', pagina: a.pagina, cor,
        x: Math.min(x1, x2), y: Math.min(y1, y2),
        largura: Math.abs(x2 - x1), altura: Math.abs(y2 - y1),
        opacidade: OPACIDADE[a.tipo],
      });
    } else if (a.tipo === 'desenho' && Array.isArray(a.traco) && a.traco.length > 1) {
      ops.push({
        tipo: 'traco', pagina: a.pagina, cor, espessura: ESPESSURA_TRACO,
        pontos: a.traco.map((p) => paraPdf(a.pagina, p.x, p.y)),
      });
    } else if (a.tipo === 'comentario' && typeof a.x === 'number') {
      const [x, y] = paraPdf(a.pagina, a.x, a.y);
      ops.push({ tipo: 'nota', pagina: a.pagina, cor, x, y, texto: String(a.texto || '').trim() });
    }
  }
  return ops;
}

// Escreve as operações no PDF. `PDFLib` é o módulo da pdf-lib (carregado pelo
// app sob demanda; nos testes, vem do npm).
export async function gravarAnotacoes(bytes, ops, PDFLib) {
  const { PDFDocument, rgb, BlendMode, LineCapStyle, PDFName, PDFString, PDFHexString } = PDFLib;

  let doc;
  try {
    doc = await PDFDocument.load(bytes);
  } catch (err) {
    if (/encrypt/i.test(String(err && err.message))) {
      throw new Error('Este PDF é protegido contra edição; não dá para gravar as anotações nele. Salve o original.');
    }
    throw new Error('Não deu para ler este PDF para gravar as anotações.');
  }
  const paginas = doc.getPages();

  for (const op of ops) {
    const pagina = paginas[op.pagina - 1];
    if (!pagina) continue;
    const cor = rgb(op.cor.r, op.cor.g, op.cor.b);

    if (op.tipo === 'retangulo') {
      pagina.drawRectangle({
        x: op.x, y: op.y, width: op.largura, height: op.altura,
        color: cor, opacity: op.opacidade, blendMode: BlendMode.Multiply,
      });
    } else if (op.tipo === 'traco') {
      for (let i = 1; i < op.pontos.length; i++) {
        const [x1, y1] = op.pontos[i - 1];
        const [x2, y2] = op.pontos[i];
        pagina.drawLine({
          start: { x: x1, y: y1 }, end: { x: x2, y: y2 },
          thickness: op.espessura, color: cor, lineCap: LineCapStyle.Round,
        });
      }
    } else if (op.tipo === 'nota') {
      // Nota de comentário de verdade (/Subtype /Text): os leitores de PDF
      // mostram um ícone que abre o texto, em vez de imprimir o texto na página.
      const anotacao = doc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [op.x - 10, op.y - 10, op.x + 10, op.y + 10],
        Contents: PDFHexString.fromText(op.texto || '(comentário vazio)'),
        T: PDFHexString.fromText('Caderno Digital'),
        C: [op.cor.r, op.cor.g, op.cor.b],
        Name: PDFName.of('Comment'),
        Open: false,
        F: 4,   // imprimível
        M: PDFString.fromDate(new Date()),
      });
      pagina.node.addAnnot(doc.context.register(anotacao));
    }
  }

  return doc.save();
}

// No app: a pdf-lib fica ao lado do index.html e só é carregada aqui.
let promessaPdfLib = null;
export function carregarPdfLib() {
  if (!promessaPdfLib) {
    promessaPdfLib = import(new URL('./pdf-lib.esm.min.js', location.href).href);
  }
  return promessaPdfLib;
}
