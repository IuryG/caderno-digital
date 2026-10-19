import React, { useRef, useLayoutEffect } from 'react';

// Bloco editável que mostra o que foi salvo.
//
// Antes, o texto era salvo a cada tecla mas nunca devolvido à tela: ao reabrir
// o app, todo bloco aparecia vazio, embora os dados estivessem guardados e
// sincronizados. Aqui o conteúdo salvo entra na tela ao montar — e de novo
// sempre que mudar por fora (restaurar do histórico, chegar de outro
// dispositivo). Enquanto o aluno digita, a tela já é a fonte da verdade: só
// reescrevemos quando o valor salvo difere do que está nela, senão o cursor
// voltaria para o começo a cada tecla.
export function Editavel({ as: Tag = 'div', html, texto = false, onChange, ...resto }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const valor = html || '';
    if (texto) {
      if (el.textContent !== valor) el.textContent = valor;
    } else if (el.innerHTML !== valor) {
      el.innerHTML = valor;
    }
  }, [html, texto]);

  return (
    <Tag
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      onInput={(e) => onChange(texto ? e.currentTarget.textContent : e.currentTarget.innerHTML)}
      {...resto}
    />
  );
}
