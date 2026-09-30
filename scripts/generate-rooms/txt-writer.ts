import { pad } from '../utils';
import type { RoomsInfo } from './types';

// O room_selector de um mod substitui o vanilla em vez de se juntar a ele, então o arquivo gerado é
// o seletor vanilla inteiro com as entradas do mod acrescentadas ao fim do game_setup.
const INDENTACAO = '  ';
const PROFUNDIDADE_GAME_SETUP = 2;
const INDENTACAO_ENTRADAS = INDENTACAO.repeat(PROFUNDIDADE_GAME_SETUP);
const MARCADOR_ENTRADAS_MOD = `${INDENTACAO_ENTRADAS}# Sagittarius Species`;
const INICIO_GAME_SETUP = /(?:^|\s)game_setup\s*=\s*$/;

/** Separa o código do comentário de uma linha, sem confundir `#` dentro de aspas. */
function separarComentario(linha: string): { codigo: string; comentario: string } {
  let emAspas = false;
  for (let i = 0; i < linha.length; i++) {
    if (linha[i] === '"') emAspas = !emAspas;
    else if (linha[i] === '#' && !emAspas) return { codigo: linha.slice(0, i), comentario: linha.slice(i) };
  }
  return { codigo: linha, comentario: '' };
}

/** Trechos de código fora de aspas (índices pares de um split por `"`). */
function trechosForaDeAspas(codigo: string): string[] {
  return codigo.split('"').filter((_, i) => i % 2 === 0);
}

function contarChaves(codigo: string, chave: '{' | '}'): number {
  return trechosForaDeAspas(codigo).join('').split(chave).length - 1;
}

/**
 * Reindenta o seletor vanilla pela profundidade das chaves (2 espaços por nível, como pede o .editorconfig)
 * e reduz a um espaço o alinhamento com tabs e espaços fora de aspas e comentários.
 */
export function normalizarEspacos(seletor: string): string {
  let profundidade = 0;
  return seletor.split('\n').map((linha) => {
    const { codigo, comentario } = separarComentario(linha);
    const codigoCompacto = codigo.split('"')
      .map((parte, i) => (i % 2 === 0 ? parte.replace(/[ \t]+/g, ' ') : parte))
      .join('"').trim();
    const texto = [codigoCompacto, comentario.trimEnd()].filter(Boolean).join(' ');
    if (texto === '') return '';

    const nivel = texto.startsWith('}') ? profundidade - 1 : profundidade;
    profundidade += contarChaves(codigo, '{') - contarChaves(codigo, '}');
    return INDENTACAO.repeat(Math.max(nivel, 0)) + texto;
  }).join('\n');
}

/** Posição da `}` que fecha o `game_setup` de primeiro nível dentro do `room_selector`. */
export function localizarFechamentoGameSetup(seletor: string): number {
  let profundidade = 0;
  let inicioTrecho = 0;
  let profundidadeGameSetup: number | undefined;

  for (let i = 0; i < seletor.length; i++) {
    const caractere = seletor[i];
    if (caractere === '#') {
      const fimLinha = seletor.indexOf('\n', i);
      i = fimLinha === -1 ? seletor.length : fimLinha;
      inicioTrecho = i;
    } else if (caractere === '"') {
      i = seletor.indexOf('"', i + 1);
      if (i === -1) throw new Error('Seletor de rooms vanilla com aspas sem fechamento.');
    } else if (caractere === '{') {
      profundidade++;
      const abreGameSetup = profundidade === PROFUNDIDADE_GAME_SETUP
        && profundidadeGameSetup === undefined
        && INICIO_GAME_SETUP.test(seletor.slice(inicioTrecho, i));
      if (abreGameSetup) profundidadeGameSetup = profundidade;
      inicioTrecho = i + 1;
    } else if (caractere === '}') {
      if (profundidade === 0) throw new Error('Seletor de rooms vanilla com chaves desbalanceadas.');
      if (profundidade === profundidadeGameSetup) return i;
      profundidade--;
      inicioTrecho = i + 1;
    }
  }

  if (profundidadeGameSetup !== undefined) throw new Error('Seletor de rooms vanilla com chaves desbalanceadas.');
  throw new Error('Seletor de rooms vanilla sem bloco game_setup de primeiro nível.');
}

export function gerarConteudoTxt(info: RoomsInfo, seletorVanilla: string): string {
  const seletor = normalizarEspacos(seletorVanilla);
  const fechamento = localizarFechamentoGameSetup(seletor);
  const entradas = info.arquivos.map((_, i) => `${INDENTACAO_ENTRADAS}"${pad(i + 1)}_room" = { always = yes }`);
  const bloco = [MARCADOR_ENTRADAS_MOD, ...entradas].join('\n');

  // Com a `}` sozinha na linha, o bloco entra antes dela; senão, abre uma linha antes da `}`.
  const inicioLinha = seletor.lastIndexOf('\n', fechamento) + 1;
  const chaveSozinha = seletor.slice(inicioLinha, fechamento).trim() === '';
  const insercao = chaveSozinha ? inicioLinha : fechamento;
  const trecho = chaveSozinha ? `${bloco}\n` : `\n${bloco}\n`;

  return seletor.slice(0, insercao) + trecho + seletor.slice(insercao);
}
