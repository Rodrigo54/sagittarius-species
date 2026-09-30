const LARGURA_INDENTACAO = 2;

/** Erros de espaçamento de um `.txt` do mod: tab em qualquer posição ou indentação fora de múltiplos de 2 espaços. */
export function verificarIndentacao(conteudo: string, arquivo: string): string[] {
  const erros: string[] = [];
  conteudo.split('\n').forEach((linha, i) => {
    const local = `${arquivo}:${i + 1}`;
    if (linha.includes('\t')) erros.push(`${local}: usa tab (o .editorconfig pede 2 espaços).`);
    else if ((linha.length - linha.trimStart().length) % LARGURA_INDENTACAO !== 0) {
      erros.push(`${local}: indentação fora de múltiplos de ${LARGURA_INDENTACAO} espaços.`);
    }
  });
  return erros;
}
