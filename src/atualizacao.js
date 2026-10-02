// Atualização automática do aplicativo.
//
// Só faz alguma coisa dentro do Tauri. No navegador — que é como o app roda em
// desenvolvimento — tudo aqui vira no-op, para o mesmo bundle servir aos dois.
//
// Duas regras que valem mais que a conveniência:
//
// 1. Falhar em silêncio. Se não há rede, ou o servidor de releases está fora,
//    o aluno não tem nada a ver com isso — ele quer abrir o caderno. Nenhum
//    erro de atualização pode aparecer na cara dele nem atrasar a abertura.
// 2. Nunca reiniciar sem perguntar. Reiniciar no meio de uma frase é uma forma
//    de o app tirar o trabalho da mão de quem está usando.

export function estaNoAplicativo() {
  return typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;
}

// Devolve o objeto de atualização, ou null quando não há nada a fazer.
export async function procurarAtualizacao() {
  if (!estaNoAplicativo()) return null;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const atualizacao = await check();
    return atualizacao && atualizacao.available ? atualizacao : null;
  } catch (err) {
    return null;
  }
}

// Baixa e instala, relatando o progresso em 0–100 (ou null quando o servidor
// não informa o tamanho). Só reinicia quando quem chamou já perguntou.
export async function instalarEReiniciar(atualizacao, aoProgresso) {
  let total = 0;
  let baixado = 0;

  await atualizacao.downloadAndInstall((evento) => {
    if (evento.event === 'Started') {
      total = (evento.data && evento.data.contentLength) || 0;
      aoProgresso(0);
    } else if (evento.event === 'Progress') {
      baixado += (evento.data && evento.data.chunkLength) || 0;
      aoProgresso(total ? Math.min(99, Math.round((baixado / total) * 100)) : null);
    } else if (evento.event === 'Finished') {
      aoProgresso(100);
    }
  });

  const { relaunch } = await import('@tauri-apps/plugin-process');
  await relaunch();
}
