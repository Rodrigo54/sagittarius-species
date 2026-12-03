import { describe, expect, test } from 'bun:test';
import { gerarConteudoTxt } from './txt-writer';
import type { SpeciesInfo } from '../shared/species';

function infoBase(rig?: SpeciesInfo['config']['rig']): SpeciesInfo {
  return {
    slug: 'ssm_teste',
    pastaAssets: '',
    config: {
      name: 'teste',
      rig,
      species_classes: ['HUM'],
      categories: ['humanoids'],
      counts: { genderless: 1 },
    },
    arquivos: { genderless: ['assets/portraits/ssm_teste/genderless/001.png'] },
  };
}

describe('gerarConteudoTxt — seleção de entity por rig', () => {
  test('rig ausente usa a entity legada (sl_humanoid_01_entity)', () => {
    const txt = gerarConteudoTxt('ssm_teste', infoBase(undefined));
    expect(txt).toContain('entity = "sl_humanoid_01_entity"');
    expect(txt).not.toContain('ssm_humanoid_01_entity');
  });

  test('rig "sl_shared" explícito usa a mesma entity legada', () => {
    const txt = gerarConteudoTxt('ssm_teste', infoBase('sl_shared'));
    expect(txt).toContain('entity = "sl_humanoid_01_entity"');
  });

  test('rig "ssm_shared" usa a entity nova, com UV corrigida', () => {
    const txt = gerarConteudoTxt('ssm_teste', infoBase('ssm_shared'));
    expect(txt).toContain('entity = "ssm_humanoid_01_entity"');
    expect(txt).not.toContain('sl_humanoid_01_entity');
  });
});

describe('gerarConteudoTxt — fenotipos', () => {
  const png = (genero: string, n: number) =>
    Array.from({ length: n }, (_, i) => `assets/portraits/ssm_teste/${genero}/${String(i + 1).padStart(3, '0')}.png`);

  function infoComGenero(fenotipos?: Record<string, string[]>): SpeciesInfo {
    return {
      slug: 'ssm_teste',
      pastaAssets: '',
      config: {
        name: 'teste',
        rig: 'ssm_shared',
        species_classes: ['HUM'],
        categories: ['humanoids'],
        counts: { male: 4, female: 4 },
        fenotipos,
      },
      arquivos: { male: png('male', 4), female: png('female', 4) },
    };
  }

  /** As listas `portraits = { ... }` de cada `add` do escopo dado, na ordem
   * em que aparecem — female primeiro, male depois, como o gerador emite. */
  function portraitsDoEscopo(txt: string, escopo: string): { female: string[]; male: string[] } {
    const inicio = txt.indexOf(`    ${escopo} = {`);
    const fim = txt.indexOf('\n    }', inicio);
    const listas = [...txt.slice(inicio, fim).matchAll(/portraits = \{([^}]*)\}/g)].map((m) =>
      m[1]!.split('\n').map((l) => l.trim()).filter(Boolean)
    );
    return { female: listas[0]!, male: listas[1]! };
  }

  const SAZONAL = { verao: ['001', '003'], inverno: ['002', '004'] };

  test('gera um portrait por gênero × fenótipo, com só as texturas do fenótipo', () => {
    const txt = gerarConteudoTxt('ssm_teste', infoComGenero(SAZONAL));
    const inverno = txt.slice(txt.indexOf('  ssm_teste_female_inverno = {'));
    const texturas = inverno.slice(0, inverno.indexOf('    }'));
    expect(texturas).toContain('ssm_teste/female/002.dds');
    expect(texturas).toContain('ssm_teste/female/004.dds');
    expect(texturas).not.toContain('001.dds');
    for (const id of ['male_verao', 'male_inverno', 'female_verao', 'female_inverno']) {
      expect(txt).toContain(`  ssm_teste_${id} = {`);
    }
    expect(txt).not.toContain('ssm_teste_male_01');
    expect(txt).not.toContain('ssm_teste_female_01');
  });

  test.each([['game_setup'], ['pop'], ['leader'], ['ruler']])(
    '%s lista todos os fenótipos do gênero, na ordem declarada',
    (escopo) => {
      const txt = gerarConteudoTxt('ssm_teste', infoComGenero(SAZONAL));
      expect(portraitsDoEscopo(txt, escopo)).toEqual({
        female: ['ssm_teste_female_verao', 'ssm_teste_female_inverno'],
        male: ['ssm_teste_male_verao', 'ssm_teste_male_inverno'],
      });
    }
  );

  test('default e species apontam só para o primeiro fenótipo do male', () => {
    const txt = gerarConteudoTxt('ssm_teste', infoComGenero(SAZONAL));
    expect(txt).toContain('default = ssm_teste_male_verao');
    const species = txt.slice(txt.indexOf('    species = {'), txt.indexOf('    pop = {'));
    expect(species).toContain('ssm_teste_male_verao');
    expect(species).not.toContain('inverno');
  });

  test('espécie sem gênero gera ssm_<espécie>_<fenótipo>', () => {
    const info: SpeciesInfo = {
      ...infoComGenero(),
      config: { ...infoComGenero().config, counts: { genderless: 2 }, fenotipos: { a: ['002'], b: ['001'] } },
      arquivos: { genderless: png('genderless', 2) },
    };
    const txt = gerarConteudoTxt('ssm_teste', info);
    expect(txt).toContain('  ssm_teste_a = {');
    expect(txt).toContain('  ssm_teste_b = {');
    expect(txt).toContain('default = ssm_teste_a');
    expect(portraitsDoEscopo(txt, 'leader')).toEqual({
      female: ['ssm_teste_a', 'ssm_teste_b'],
      male: ['ssm_teste_a', 'ssm_teste_b'],
    });
  });

  test('sem fenotipos, gêneros com quantidades diferentes mantêm todas as texturas de cada um', () => {
    const info: SpeciesInfo = {
      ...infoComGenero(),
      config: { ...infoComGenero().config, counts: { male: 3, female: 2 } },
      arquivos: { male: png('male', 3), female: png('female', 2) },
    };
    const txt = gerarConteudoTxt('ssm_teste', info);
    expect(txt).toContain('ssm_teste/male/003.dds');
    expect(txt).not.toContain('ssm_teste/female/003.dds');
    expect(portraitsDoEscopo(txt, 'ruler')).toEqual({ female: ['ssm_teste_female_01'], male: ['ssm_teste_male_01'] });
  });
});
