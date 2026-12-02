import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GeracaoArtModelo } from '../portrait-schema';
import { PASTA_RAIZ } from '../shared/paths';
import { montarPrompt, type PromptComfyUI } from './workflow';

/** Templates mínimos (só os nodes que `montarPrompt` toca) representando o
 * formato real dos templates de `scripts/comfyui/` — não precisa do grafo
 * inteiro (loaders, remoção de fundo) pra testar a lógica de injeção. O
 * último bloco deste arquivo roda os templates reais. */
function templateBase(): PromptComfyUI {
  return {
    '3': { class_type: 'VAELoader', inputs: {} },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: '' } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: '' } },
    '6': { class_type: 'EmptyFlux2LatentImage', inputs: { width: 1024, height: 1024 } },
    '7': { class_type: 'RandomNoise', inputs: { noise_seed: 0 } },
    '9': { class_type: 'Flux2Scheduler', inputs: { steps: 20, width: 1024, height: 1024 } },
    '10': { class_type: 'CFGGuider', inputs: { cfg: 5, positive: ['4', 0], negative: ['5', 0] } },
    '17': { class_type: 'SaveImage', inputs: { filename_prefix: 'x' } },
  };
}

function templateDistilled(): PromptComfyUI {
  const t = templateBase();
  t['5'] = { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } };
  t['9']!.inputs.steps = 4;
  t['10']!.inputs.cfg = 1;
  return t;
}

function templateFlux3(): PromptComfyUI {
  return {
    '3': { class_type: 'VAELoader', inputs: {} },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: '' } },
    '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    '6': { class_type: 'EmptyFlux2LatentImage', inputs: { width: 1024, height: 1024 } },
    '7': {
      class_type: 'KSampler',
      inputs: { seed: 0, steps: 16, cfg: 1, positive: ['4', 0], negative: ['5', 0], latent_image: ['6', 0] },
    },
    '17': { class_type: 'SaveImage', inputs: { filename_prefix: 'x' } },
  };
}

const PROMPTS = { positive: 'POSITIVO', negative: 'NEGATIVO' };
const FLUX2: GeracaoArtModelo = { familia: 'flux2' };
const FLUX3: GeracaoArtModelo = { familia: 'flux3' };

describe('montarPrompt — flux2', () => {
  test('injeta texto/seed/prefixo nos dois CLIPTextEncode (variante base)', () => {
    const w = montarPrompt(templateBase(), PROMPTS, { seed: 42, filenamePrefix: 'pref', modelo: FLUX2 });
    expect(w['4']!.inputs.text).toBe('POSITIVO');
    expect(w['5']!.inputs.text).toBe('NEGATIVO');
    expect(w['7']!.inputs.noise_seed).toBe(42);
    expect(w['17']!.inputs.filename_prefix).toBe('pref');
  });

  test('variante distilled: NÃO escreve .text no node negativo (ConditioningZeroOut não tem esse input)', () => {
    const w = montarPrompt(templateDistilled(), PROMPTS, { seed: 1, filenamePrefix: 'pref', modelo: FLUX2 });
    expect(w['4']!.inputs.text).toBe('POSITIVO');
    expect(w['5']!.inputs.text).toBeUndefined();
    expect(w['5']!.class_type).toBe('ConditioningZeroOut');
    // a conditioning de entrada do ConditioningZeroOut continua intacta
    expect(w['5']!.inputs.conditioning).toEqual(['4', 0]);
  });

  test('steps/cfg vêm de modelo quando declarados, senão preservam o valor do template', () => {
    const semOverride = montarPrompt(templateBase(), PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: FLUX2 });
    expect(semOverride['9']!.inputs.steps).toBe(20);
    expect(semOverride['10']!.inputs.cfg).toBe(5);

    const comOverride = montarPrompt(templateBase(), PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: { familia: 'flux2', steps: 8, cfg: 1.5 },
    });
    expect(comOverride['9']!.inputs.steps).toBe(8);
    expect(comOverride['10']!.inputs.cfg).toBe(1.5);
  });

  test('aspectRatio ausente cai no padrão 1:1 (1024x1024) nos nodes 6 e 9', () => {
    const w = montarPrompt(templateBase(), PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: FLUX2 });
    expect(w['6']!.inputs.width).toBe(1024);
    expect(w['6']!.inputs.height).toBe(1024);
    expect(w['9']!.inputs.width).toBe(1024);
    expect(w['9']!.inputs.height).toBe(1024);
  });

  test('aspectRatio declarado deriva width/height iguais nos nodes 6 e 9', () => {
    const w = montarPrompt(templateBase(), PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: { familia: 'flux2', aspectRatio: '2:3' },
    });
    expect(w['6']!.inputs.width).toBe(832);
    expect(w['6']!.inputs.height).toBe(1248);
    expect(w['9']!.inputs.width).toBe(832);
    expect(w['9']!.inputs.height).toBe(1248);
  });

  test('sem referência: CFGGuider continua ligado direto nos CLIPTextEncode do template, nenhum node novo criado', () => {
    const w = montarPrompt(templateBase(), PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: FLUX2 });
    expect(Object.keys(w).length).toBe(Object.keys(templateBase()).length);
    expect(w['10']!.inputs.positive).toEqual(['4', 0]);
    expect(w['10']!.inputs.negative).toEqual(['5', 0]);
  });

  test('uma referência: cria 5 nodes novos (LoadImage/ImageScaleToTotalPixels/VAEEncode/2x ReferenceLatent) e religa o CFGGuider', () => {
    const base = templateBase();
    const w = montarPrompt(base, PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: FLUX2,
      imagensReferenciaEnviadas: ['ref1.png'],
    });
    expect(Object.keys(w).length).toBe(Object.keys(base).length + 5);

    const [idPos] = w['10']!.inputs.positive as [string, number];
    const [idNeg] = w['10']!.inputs.negative as [string, number];
    expect(w[idPos]!.class_type).toBe('ReferenceLatent');
    expect(w[idNeg]!.class_type).toBe('ReferenceLatent');
    // a primeira referência da cadeia parte do CLIPTextEncode original (4/5)
    expect(w[idPos]!.inputs.conditioning).toEqual(['4', 0]);
    expect(w[idNeg]!.inputs.conditioning).toEqual(['5', 0]);
  });

  test('duas referências: encadeia (a segunda ReferenceLatent parte da saída da primeira, não do CLIPTextEncode de novo)', () => {
    const base = templateBase();
    const w = montarPrompt(base, PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: FLUX2,
      imagensReferenciaEnviadas: ['ref1.png', 'ref2.png'],
    });
    expect(Object.keys(w).length).toBe(Object.keys(base).length + 10);

    const [idPosFinal] = w['10']!.inputs.positive as [string, number];
    const referenceLatentFinal = w[idPosFinal]!;
    expect(referenceLatentFinal.class_type).toBe('ReferenceLatent');
    const [idConditioningEntrada] = referenceLatentFinal.inputs.conditioning as [string, number];
    expect(w[idConditioningEntrada]!.class_type).toBe('ReferenceLatent');
    expect(idConditioningEntrada).not.toBe('4');
  });

  test('cada referência da cadeia usa o mesmo latente codificado nos dois ramos (positivo e negativo)', () => {
    const w = montarPrompt(templateBase(), PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: FLUX2,
      imagensReferenciaEnviadas: ['ref1.png'],
    });
    const [idPos] = w['10']!.inputs.positive as [string, number];
    const [idNeg] = w['10']!.inputs.negative as [string, number];
    expect(w[idPos]!.inputs.latent).toEqual(w[idNeg]!.inputs.latent);
  });

  test('imagensReferenciaEnviadas vazio ([]) se comporta igual a undefined (sem cadeia)', () => {
    const base = templateBase();
    const w = montarPrompt(base, PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: FLUX2, imagensReferenciaEnviadas: [] });
    expect(Object.keys(w).length).toBe(Object.keys(base).length);
  });
});

describe('montarPrompt — flux3', () => {
  test('seed vai pro KSampler; steps/cfg do template são preservados sem override', () => {
    const w = montarPrompt(templateFlux3(), PROMPTS, { seed: 42, filenamePrefix: 'pref', modelo: FLUX3 });
    expect(w['4']!.inputs.text).toBe('POSITIVO');
    expect(w['5']!.inputs.text).toBeUndefined();
    expect(w['7']!.inputs.seed).toBe(42);
    expect(w['7']!.inputs.steps).toBe(16);
    expect(w['7']!.inputs.cfg).toBe(1);
    expect(w['17']!.inputs.filename_prefix).toBe('pref');
  });

  test('steps/cfg declarados sobrescrevem o KSampler', () => {
    const w = montarPrompt(templateFlux3(), PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: { familia: 'flux3', steps: 12, cfg: 1.5 },
    });
    expect(w['7']!.inputs.steps).toBe(12);
    expect(w['7']!.inputs.cfg).toBe(1.5);
  });

  test('aspectRatio vai só pro latente (não existe scheduler com width/height)', () => {
    const w = montarPrompt(templateFlux3(), PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: { familia: 'flux3', aspectRatio: '2:3' },
    });
    expect(w['6']!.inputs.width).toBe(832);
    expect(w['6']!.inputs.height).toBe(1248);
    expect(w['9']).toBeUndefined();
  });

  test('sem referência: KSampler continua ligado direto no positivo/negativo, nenhum node novo', () => {
    const base = templateFlux3();
    const w = montarPrompt(base, PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: FLUX3 });
    expect(Object.keys(w).length).toBe(Object.keys(base).length);
    expect(w['7']!.inputs.positive).toEqual(['4', 0]);
    expect(w['7']!.inputs.negative).toEqual(['5', 0]);
  });

  test('uma referência: LoadImage + ReferenceMultiLatent (resize 1 MP), com as duas saídas de conditioning no KSampler', () => {
    const base = templateFlux3();
    const w = montarPrompt(base, PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: FLUX3,
      imagensReferenciaEnviadas: ['ref1.png'],
    });
    expect(Object.keys(w).length).toBe(Object.keys(base).length + 2);

    const [idRef, saidaPos] = w['7']!.inputs.positive as [string, number];
    const [idRefNeg, saidaNeg] = w['7']!.inputs.negative as [string, number];
    expect(idRefNeg).toBe(idRef);
    expect([saidaPos, saidaNeg]).toEqual([0, 1]);

    const referencias = w[idRef]!;
    expect(referencias.class_type).toBe('ReferenceMultiLatent');
    expect(referencias.inputs.positive).toEqual(['4', 0]);
    expect(referencias.inputs.negative).toEqual(['5', 0]);
    expect(referencias.inputs.vae).toEqual(['3', 0]);
    expect(referencias.inputs.resolution).toBe('resize');
    expect(referencias.inputs['resolution.megapixels']).toBe(1);

    const [idLoad] = referencias.inputs['images.image0'] as [string, number];
    expect(w[idLoad]).toEqual({ class_type: 'LoadImage', inputs: { image: 'ref1.png' } });
    // o latente continua vindo do aspectRatio da espécie, não do empty_latent do node
    expect(w['7']!.inputs.latent_image).toEqual(['6', 0]);
  });

  test('N referências: um único ReferenceMultiLatent com images.image0..N-1 na ordem declarada', () => {
    const base = templateFlux3();
    const imagens = ['a.png', 'b.png', 'c.png'];
    const w = montarPrompt(base, PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: FLUX3, imagensReferenciaEnviadas: imagens });
    expect(Object.keys(w).length).toBe(Object.keys(base).length + imagens.length + 1);
    expect(Object.values(w).filter((n) => n.class_type === 'ReferenceMultiLatent')).toHaveLength(1);

    const [idRef] = w['7']!.inputs.positive as [string, number];
    imagens.forEach((nome, indice) => {
      const [idLoad] = w[idRef]!.inputs[`images.image${indice}`] as [string, number];
      expect(w[idLoad]!.inputs.image).toBe(nome);
    });
  });
});

describe('montarPrompt — modelo.referenceEnd', () => {
  // [família, template, id do nó que recebe o positivo (CFGGuider no flux2, KSampler no flux3)]
  const FAMILIAS: Array<[GeracaoArtModelo['familia'], () => PromptComfyUI, string]> = [
    ['flux2', templateBase, '10'],
    ['flux3', templateFlux3, '7'],
  ];

  test.each(FAMILIAS)('%s: referência em [0, 0.5] e texto puro em [0.5, 1], combinados no positivo', (familia, template, idSampler) => {
    const w = montarPrompt(template(), PROMPTS, {
      seed: 1,
      filenamePrefix: 'p',
      modelo: { familia, referenceEnd: 0.5 },
      imagensReferenciaEnviadas: ['ref1.png'],
    });
    const [idCombinado] = w[idSampler]!.inputs.positive as [string, number];
    const combinado = w[idCombinado]!;
    expect(combinado.class_type).toBe('ConditioningCombine');

    const inicio = w[(combinado.inputs.conditioning_1 as [string, number])[0]]!;
    const resto = w[(combinado.inputs.conditioning_2 as [string, number])[0]]!;
    expect(inicio.class_type).toBe('ConditioningSetTimestepRange');
    expect([inicio.inputs.start, inicio.inputs.end]).toEqual([0, 0.5]);
    const [idComReferencia] = inicio.inputs.conditioning as [string, number];
    expect(w[idComReferencia]!.class_type).toMatch(/^Reference(Multi)?Latent$/);
    expect(resto).toEqual({
      class_type: 'ConditioningSetTimestepRange',
      inputs: { conditioning: ['4', 0], start: 0.5, end: 1 },
    });
  });

  test.each(FAMILIAS)('%s: referenceEnd 1 monta o mesmo grafo que sem o campo', (familia, template) => {
    const opcoes = { seed: 1, filenamePrefix: 'p', imagensReferenciaEnviadas: ['ref1.png'] };
    const semCampo = montarPrompt(template(), PROMPTS, { ...opcoes, modelo: { familia } });
    const comUm = montarPrompt(template(), PROMPTS, { ...opcoes, modelo: { familia, referenceEnd: 1 } });
    expect(comUm).toEqual(semCampo);
  });

  test.each(FAMILIAS)('%s: sem referência, referenceEnd não cria nó nenhum', (familia, template) => {
    const base = template();
    const w = montarPrompt(base, PROMPTS, { seed: 1, filenamePrefix: 'p', modelo: { familia, referenceEnd: 0.5 } });
    expect(Object.keys(w).length).toBe(Object.keys(base).length);
  });
});

describe('montarPrompt — templates reais de scripts/comfyui/', () => {
  const CASOS: Array<[string, GeracaoArtModelo, string]> = [
    ['ssm_species_portrait_workflow.json', { familia: 'flux2', variant: 'base' }, 'ReferenceLatent'],
    ['ssm_species_portrait_workflow_distilled.json', { familia: 'flux2' }, 'ReferenceLatent'],
    ['ssm_species_portrait_workflow_flux3.json', { familia: 'flux3' }, 'ReferenceMultiLatent'],
  ];

  test.each(CASOS)('%s: os IDs fixos batem e toda ligação aponta pra um node existente', async (arquivo, modelo, noReferencia) => {
    const template = (await Bun.file(join(PASTA_RAIZ, 'scripts/comfyui', arquivo)).json()) as PromptComfyUI;
    const w = montarPrompt(template, PROMPTS, {
      seed: 7,
      filenamePrefix: 'p',
      modelo: { ...modelo, aspectRatio: '4:5' },
      imagensReferenciaEnviadas: ['a.png', 'b.png'],
    });

    expect(w['4']!.inputs.text).toBe('POSITIVO');
    expect(w['6']!.inputs.width).toBe(912);
    expect(w['17']!.inputs.filename_prefix).toBe('p');
    expect(Object.values(w).some((n) => n.class_type === noReferencia)).toBe(true);

    for (const [id, node] of Object.entries(w)) {
      for (const valor of Object.values(node.inputs)) {
        if (Array.isArray(valor) && typeof valor[0] === 'string' && typeof valor[1] === 'number') {
          expect(w[valor[0]], `${id} (${node.class_type}) liga em ${valor[0]}, que não existe`).toBeDefined();
        }
      }
    }
  });
});
