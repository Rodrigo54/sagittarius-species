import { describe, expect, test } from 'bun:test';
import { zPortraitConfig } from './schema';

const RAIZ = {
  name: 'fixture',
  species_classes: ['HUM'],
  categories: ['humanoids'],
  counts: { male: 1, female: 1 },
};

function comModelo(modelo: Record<string, unknown> | undefined) {
  return {
    ...RAIZ,
    geracaoArt: {
      base: {},
      ...(modelo === undefined ? {} : { modelo }),
      male: { variantes: { '001': {} } },
    },
  };
}

function mensagens(entrada: unknown): string {
  const resultado = zPortraitConfig.safeParse(entrada);
  return JSON.stringify(resultado.error?.issues ?? []);
}

describe('origem da arte (geracaoArt × legado)', () => {
  test('espécie legada declara legado: true e passa sem geracaoArt', () => {
    expect(zPortraitConfig.safeParse({ ...RAIZ, legado: true }).success).toBe(true);
  });

  test('sem geracaoArt e sem legado reprova, apontando o portrait como legado', () => {
    expect(zPortraitConfig.safeParse(RAIZ).success).toBe(false);
    expect(mensagens(RAIZ)).toContain('portrait legado');
  });

  test('geracaoArt junto com legado reprova por contradição', () => {
    const entrada = { ...comModelo({ familia: 'flux2' }), legado: true };
    expect(zPortraitConfig.safeParse(entrada).success).toBe(false);
    expect(mensagens(entrada)).toContain('contradiz');
  });

  test('legado só aceita true', () => {
    expect(zPortraitConfig.safeParse({ ...RAIZ, legado: false }).success).toBe(false);
  });
});

describe('geracaoArt.modelo', () => {
  test('modelo é obrigatório quando há geracaoArt', () => {
    expect(zPortraitConfig.safeParse(comModelo(undefined)).success).toBe(false);
  });

  test('familia é obrigatória dentro de modelo', () => {
    const entrada = comModelo({ variant: 'distilled' });
    expect(zPortraitConfig.safeParse(entrada).success).toBe(false);
    expect(mensagens(entrada)).toContain('familia');
  });

  test.each([
    [{ familia: 'flux2' }],
    [{ familia: 'flux2', variant: 'base', steps: 20, cfg: 5 }],
    [{ familia: 'flux3' }],
    [{ familia: 'flux3', variant: 'distilled', steps: 12, cfg: 1, aspectRatio: '2:3' }],
  ])('combinação válida %j passa', (modelo) => {
    expect(zPortraitConfig.safeParse(comModelo(modelo)).success).toBe(true);
  });

  test('flux3 com variant base reprova, listando as variantes disponíveis', () => {
    const entrada = comModelo({ familia: 'flux3', variant: 'base' });
    expect(zPortraitConfig.safeParse(entrada).success).toBe(false);
    expect(mensagens(entrada)).toContain('não tem a variante \\"base\\"');
  });

  test.each([[0.5], [1]])('referenceEnd %p passa', (referenceEnd) => {
    expect(zPortraitConfig.safeParse(comModelo({ familia: 'flux2', referenceEnd })).success).toBe(true);
  });

  test.each([[0], [-0.1], [1.5]])('referenceEnd %p fora de (0, 1] reprova', (referenceEnd) => {
    expect(zPortraitConfig.safeParse(comModelo({ familia: 'flux3', referenceEnd })).success).toBe(false);
  });

  test('família desconhecida reprova', () => {
    expect(zPortraitConfig.safeParse(comModelo({ familia: 'flux1' })).success).toBe(false);
  });
});

describe('fenotipos', () => {
  const LEGADO = { ...RAIZ, legado: true, counts: { male: 4, female: 4 } };

  function comFenotipos(fenotipos: unknown, counts: unknown = LEGADO.counts) {
    return { ...LEGADO, counts, fenotipos };
  }

  test('partição completa de 001..N passa', () => {
    const entrada = comFenotipos({ claro: ['001', '003'], escuro: ['002', '004'] });
    expect(zPortraitConfig.safeParse(entrada).success).toBe(true);
  });

  test('espécie sem gênero também aceita fenotipos', () => {
    const entrada = comFenotipos({ unico: ['001', '002'] }, { genderless: 2 });
    expect(zPortraitConfig.safeParse(entrada).success).toBe(true);
  });

  test('a ordem das chaves é preservada', () => {
    const resultado = zPortraitConfig.parse(comFenotipos({ verao: ['001', '002'], inverno: ['003', '004'] }));
    expect(Object.keys(resultado.fenotipos!)).toEqual(['verao', 'inverno']);
  });

  test('gêneros com quantidades diferentes reprovam', () => {
    const entrada = comFenotipos({ unico: ['001', '002'] }, { male: 2, female: 3 });
    expect(zPortraitConfig.safeParse(entrada).success).toBe(false);
    expect(mensagens(entrada)).toContain('quantidades diferentes');
  });

  test('índice repetido reprova', () => {
    const entrada = comFenotipos({ a: ['001', '002'], b: ['002', '003', '004'] });
    expect(mensagens(entrada)).toContain('\\"002\\" aparece mais de uma vez');
  });

  test('índice fora da faixa reprova', () => {
    const entrada = comFenotipos({ a: ['001', '002'], b: ['003', '004', '005'] });
    expect(mensagens(entrada)).toContain('\\"005\\" fora da faixa');
  });

  test('índice sem fenótipo reprova, listando os ausentes', () => {
    const entrada = comFenotipos({ a: ['001', '002'] });
    expect(mensagens(entrada)).toContain('003, 004');
  });

  test.each([['Primavera'], ['1a'], ['com-hifen']])('nome de fenótipo %p reprova', (nome) => {
    const entrada = comFenotipos({ [nome]: ['001', '002', '003', '004'] });
    expect(zPortraitConfig.safeParse(entrada).success).toBe(false);
  });

  test.each([[['1']], [['0001']], [[]]])('lista %j reprova', (indices) => {
    expect(zPortraitConfig.safeParse(comFenotipos({ a: indices })).success).toBe(false);
  });
});
