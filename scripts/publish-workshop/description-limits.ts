import { markdownParaBBCode } from './md-to-bbcode';

/** Teto do campo de descrição de um item do Workshop. Medido em bytes UTF-8 do
 * BBCode enviado, que é sempre maior ou igual à contagem de caracteres — o
 * mais conservador dos dois, porque a Steam só responde "Invalid Parameter". */
export const LIMITE_DESCRICAO_BYTES = 8000;

/** Teto editorial do texto de cada item da listagem (espécie ou name list). */
export const LIMITE_LORE_CARACTERES = 200;

/** Quantas espécies uma aba lista por extenso; as demais entram na nota
 * `*(and more: ...)*` logo depois da lista, que não é item. */
export const LIMITE_ESPECIES_POR_ABA = 5;

/** A seção de listas de nomes não é aba do editor de império: o limite de
 * itens não vale para ela, só o de tamanho do texto. */
const TITULO_SECAO_NAME_LISTS = 'Name Lists';

/** Item da listagem: `- <emoji> **Nome** — ...\`, com o texto na linha
 * seguinte, indentada. */
const REGEX_ITEM = /^- .*?\*\*(.+?)\*\*.*\\$/;

interface Item {
  nome: string;
  lore: string;
}

interface Secao {
  titulo: string;
  itens: Item[];
}

function lerSecoes(markdown: string): Secao[] {
  const linhas = markdown.split(/\r?\n/);
  const secoes: Secao[] = [];
  linhas.forEach((linha, i) => {
    if (linha.startsWith('## ')) {
      secoes.push({ titulo: linha.slice(3).trim(), itens: [] });
      return;
    }
    const item = REGEX_ITEM.exec(linha);
    if (item && secoes.length > 0) {
      secoes.at(-1)!.itens.push({ nome: item[1]!, lore: (linhas[i + 1] ?? '').trim() });
    }
  });
  return secoes;
}

function contarCaracteres(texto: string): number {
  return [...texto].length;
}

/** Os problemas da descrição contra os três limites, em texto legível; vazio
 * quando ela passa. */
function listarViolacoesDaDescricao(markdown: string): string[] {
  const violacoes: string[] = [];

  for (const secao of lerSecoes(markdown)) {
    for (const item of secao.itens) {
      const tamanho = contarCaracteres(markdownParaBBCode(item.lore).trim());
      if (tamanho > LIMITE_LORE_CARACTERES) {
        violacoes.push(
          `${secao.titulo} › ${item.nome}: texto com ${tamanho} caracteres (máximo ${LIMITE_LORE_CARACTERES}).`
        );
      }
    }

    const ehAbaDeEspecies = !secao.titulo.includes(TITULO_SECAO_NAME_LISTS);
    if (ehAbaDeEspecies && secao.itens.length > LIMITE_ESPECIES_POR_ABA) {
      violacoes.push(
        `${secao.titulo}: ${secao.itens.length} espécies listadas (máximo ${LIMITE_ESPECIES_POR_ABA}); as excedentes vão para a nota "*(and more: ...)*".`
      );
    }
  }

  const bytes = Buffer.byteLength(markdownParaBBCode(markdown), 'utf-8');
  if (bytes > LIMITE_DESCRICAO_BYTES) {
    violacoes.push(`descrição inteira com ${bytes} bytes em BBCode (máximo ${LIMITE_DESCRICAO_BYTES}).`);
  }

  return violacoes;
}

/** Recusa a descrição que a Steam rejeitaria ou que quebra a regra editorial
 * da listagem, com todas as violações de uma vez. */
export function validarDescricao(markdown: string): void {
  const violacoes = listarViolacoesDaDescricao(markdown);
  if (violacoes.length > 0) {
    throw new Error(
      ['steam-workshop/description.md fora dos limites:', ...violacoes.map((v) => `  - ${v}`)].join('\n')
    );
  }
}
