import { describe, expect, test } from 'bun:test';
import {
  LIMITE_DESCRICAO_BYTES,
  LIMITE_ESPECIES_POR_ABA,
  LIMITE_LORE_CARACTERES,
  validarDescricao,
} from './description-limits';

function item(nome: string, lore: string): string {
  return `- 🌍 **${nome}** — 10 portraits (5 male / 5 female)\\\n  ${lore}`;
}

function secao(titulo: string, itens: string[], depois = ''): string {
  return [`## ${titulo}`, '', ...itens, ...(depois ? ['', depois] : []), ''].join('\n');
}

function itens(quantidade: number, lore = 'Curto.'): string[] {
  return Array.from({ length: quantidade }, (_, i) => item(`Espécie ${i + 1}`, lore));
}

describe('validarDescricao — texto de cada item', () => {
  test(`passa com exatamente ${LIMITE_LORE_CARACTERES} caracteres`, () => {
    const md = secao('👤 Humanoids', [item('Elves', 'a'.repeat(LIMITE_LORE_CARACTERES))]);
    expect(() => validarDescricao(md)).not.toThrow();
  });

  test('reprova um acima, apontando aba, espécie e tamanho', () => {
    const md = secao('👤 Humanoids', [item('Elves', 'a'.repeat(LIMITE_LORE_CARACTERES + 1))]);
    expect(() => validarDescricao(md)).toThrow(`👤 Humanoids › Elves: texto com ${LIMITE_LORE_CARACTERES + 1}`);
  });

  test('conta emoji como um caractere', () => {
    const md = secao('👤 Humanoids', [item('Elves', '🖖'.repeat(LIMITE_LORE_CARACTERES))]);
    expect(() => validarDescricao(md)).not.toThrow();
  });

  test('o limite de tamanho vale também na seção Name Lists', () => {
    const md = secao('📜 Name Lists', [item('Altmer', 'a'.repeat(LIMITE_LORE_CARACTERES + 1))]);
    expect(() => validarDescricao(md)).toThrow('📜 Name Lists › Altmer');
  });
});

describe('validarDescricao — espécies por aba', () => {
  test(`passa com ${LIMITE_ESPECIES_POR_ABA} espécies e a nota das excedentes`, () => {
    const nota = '*(and more: ⚔️ Star Knight · 40, 🎯 Mercenaries · 19)*';
    const md = secao('👤 Humanoids', itens(LIMITE_ESPECIES_POR_ABA), nota);
    expect(() => validarDescricao(md)).not.toThrow();
  });

  test('reprova uma acima, apontando a aba', () => {
    const md = secao('👤 Humanoids', itens(LIMITE_ESPECIES_POR_ABA + 1));
    expect(() => validarDescricao(md)).toThrow(`👤 Humanoids: ${LIMITE_ESPECIES_POR_ABA + 1} espécies listadas`);
  });

  test('a seção Name Lists não tem limite de itens', () => {
    const md = secao('📜 Name Lists', itens(LIMITE_ESPECIES_POR_ABA + 1));
    expect(() => validarDescricao(md)).not.toThrow();
  });
});

describe('validarDescricao — tamanho total', () => {
  test(`reprova acima de ${LIMITE_DESCRICAO_BYTES} bytes em BBCode`, () => {
    const md = 'a'.repeat(LIMITE_DESCRICAO_BYTES + 1);
    expect(() => validarDescricao(md)).toThrow(`${LIMITE_DESCRICAO_BYTES + 1} bytes`);
  });

  test('mede em bytes UTF-8: caracteres multibyte pesam mais', () => {
    const md = 'é'.repeat(LIMITE_DESCRICAO_BYTES / 2 + 1);
    expect(() => validarDescricao(md)).toThrow('bytes em BBCode');
  });

  test('passa no limite exato', () => {
    expect(() => validarDescricao('a'.repeat(LIMITE_DESCRICAO_BYTES))).not.toThrow();
  });
});

test('lista todas as violações de uma vez', () => {
  const md = secao('👤 Humanoids', itens(LIMITE_ESPECIES_POR_ABA + 1, 'a'.repeat(LIMITE_LORE_CARACTERES + 1)));
  const erro = (() => {
    try {
      validarDescricao(md);
    } catch (e) {
      return (e as Error).message;
    }
    return '';
  })();
  expect(erro.match(/texto com/g)?.length).toBe(LIMITE_ESPECIES_POR_ABA + 1);
  expect(erro).toContain('espécies listadas');
});
