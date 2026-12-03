import type { GeneroAlvo } from '../portrait-schema';
import { pad } from '../utils';
import { RIGS, RIG_PADRAO } from './types';
import { type SpeciesInfo } from '../shared/species';

/** Sufixo do portrait único de uma espécie sem `fenotipos`. */
const SUFIXO_SEM_FENOTIPOS = '01';

interface Fenotipo {
  /** Sufixo do ID do portrait: o nome do fenótipo, ou `01` sem `fenotipos`. */
  sufixo: string;
  /** Índices zero-padded ("001") das variantes que viram as texturas dele. */
  indices: string[];
}

function blocoPortraitEntry(
  groupId: string,
  greetingSound: string,
  texturas: string[],
  entity: string
): string {
  const lista = texturas.map((t) => `      "${t}"`).join('\n');
  return [
    `  ${groupId} = {`,
    `    entity = "${entity}"`,
    `    clothes_selector = "no_texture"`,
    `    attachment_selector = "no_texture"`,
    `    greeting_sound = "${greetingSound}"`,
    `    custom_attachment_label = "HAIR_STYLE"`,
    `    character_textures = {`,
    lista,
    `    }`,
    `  }`,
  ].join('\n');
}

function blocoAddComTrigger(triggerLinhas: string[], grupos: string[]): string {
  const trigger = triggerLinhas.map((linha) => `          ${linha}`).join('\n');
  return [
    `      add = {`,
    `        trigger = {`,
    trigger,
    `        }`,
    `        portraits = {`,
    ...grupos.map((grupo) => `          ${grupo}`),
    `        }`,
    `      }`,
  ].join('\n');
}

function triggerGeneroRuler(genero: 'female' | 'male'): string[] {
  return [
    `ruler = {`,
    `  OR = {`,
    `    gender = ${genero}`,
    `    gender = indeterminable`,
    `  }`,
    `}`,
  ];
}

function triggerGenero(genero: 'female' | 'male'): string[] {
  return [`OR = {`, `  gender = ${genero}`, `  gender = indeterminable`, `}`];
}

function triggerPopExclui(genero: 'male' | 'female'): string[] {
  return [`NOR = {`, `  species = {`, `    species_gender = ${genero}`, `  }`, `}`];
}

/** `species` e `default` apontam só para `grupoPadrao`: no escopo `species`
 * o jogo usa sempre o primeiro portrait, então listar os outros não muda nada. */
function blocoPortraitGroups(
  slug: string,
  grupoPadrao: string,
  gruposMale: string[],
  gruposFemale: string[]
): string {
  return [
    `portrait_groups = {`,
    `  ${slug} = {`,
    `    default = ${grupoPadrao}`,
    `    game_setup = {`,
    blocoAddComTrigger(triggerGeneroRuler('female'), gruposFemale),
    blocoAddComTrigger(triggerGeneroRuler('male'), gruposMale),
    `    }`,
    `    species = {`,
    `      # generic portrait for a species`,
    `      add = {`,
    `        portraits = {`,
    `          ${grupoPadrao}`,
    `        }`,
    `      }`,
    `    }`,
    `    pop = {`,
    `      #for a specific pop`,
    blocoAddComTrigger(triggerPopExclui('male'), gruposFemale),
    blocoAddComTrigger(triggerPopExclui('female'), gruposMale),
    `    }`,
    `    leader = {`,
    `      # scientists, generals, admirals, governor`,
    blocoAddComTrigger(triggerGenero('female'), gruposFemale),
    blocoAddComTrigger(triggerGenero('male'), gruposMale),
    `    }`,
    `    ruler = {`,
    `      # portraits used for rulers`,
    blocoAddComTrigger(triggerGenero('female'), gruposFemale),
    blocoAddComTrigger(triggerGenero('male'), gruposMale),
    `    }`,
    `  }`,
    `}`,
  ].join('\n');
}

/** Os fenótipos de um gênero, na ordem declarada; sem `fenotipos`, um único
 * que cobre todas as variantes do gênero (que podem ser em número diferente
 * entre male e female). Com `fenotipos`, o schema garante a mesma quantidade
 * em todo gênero, então a divisão declarada serve para qualquer um deles. */
function fenotiposDe(info: SpeciesInfo, genero: GeneroAlvo): Fenotipo[] {
  const declarados = info.config.fenotipos;
  if (declarados === undefined) {
    const indices = info.arquivos[genero]!.map((_, i) => pad(i + 1));
    return [{ sufixo: SUFIXO_SEM_FENOTIPOS, indices }];
  }
  return Object.entries(declarados).map(([sufixo, indices]) => ({ sufixo, indices }));
}

export function gerarConteudoTxt(slug: string, info: SpeciesInfo): string {
  const entity = RIGS[info.config.rig ?? RIG_PADRAO].entity;

  // Toda textura vive sob a pasta do gênero a que pertence, `genderless/`
  // inclusive — o caminho aqui é o mesmo de `assets/portraits/<slug>/<gênero>/`,
  // porque o staging e a conversão só espelham o caminho relativo.
  const texturas = (genero: GeneroAlvo, fenotipo: Fenotipo) =>
    fenotipo.indices.map((indice) => `gfx/models/portraits/${slug}/${genero}/${indice}.dds`);

  // A espécie sem gênero gera um portrait por fenótipo, usado nas três
  // posições de portrait_groups; a com gênero gera um por gênero × fenótipo,
  // cada gênero com seu trigger. A diferença é de estrutura do arquivo
  // gerado, não de iteração.
  if (info.arquivos.genderless === undefined) {
    const id = (genero: 'male' | 'female', fenotipo: Fenotipo) => `${slug}_${genero}_${fenotipo.sufixo}`;
    const entradas = (genero: 'male' | 'female', greetingSound: string) =>
      fenotiposDe(info, genero).map((f) =>
        blocoPortraitEntry(id(genero, f), greetingSound, texturas(genero, f), entity)
      );

    const portraits = [
      `portraits = {`,
      ...entradas('male', 'human_male_greetings_01'),
      ...entradas('female', 'human_female_greetings_01'),
      `}`,
    ].join('\n');

    const gruposMale = fenotiposDe(info, 'male').map((f) => id('male', f));
    const gruposFemale = fenotiposDe(info, 'female').map((f) => id('female', f));
    const portraitGroups = blocoPortraitGroups(slug, gruposMale[0]!, gruposMale, gruposFemale);

    return `${portraits}\n\n${portraitGroups}\n`;
  }

  const fenotipos = fenotiposDe(info, 'genderless');
  const grupos = fenotipos.map((f) => `${slug}_${f.sufixo}`);

  const portraits = [
    `portraits = {`,
    ...fenotipos.map((f, i) =>
      blocoPortraitEntry(grupos[i]!, 'human_male_greetings_01', texturas('genderless', f), entity)
    ),
    `}`,
  ].join('\n');

  const portraitGroups = blocoPortraitGroups(slug, grupos[0]!, grupos, grupos);

  return `${portraits}\n\n${portraitGroups}\n`;
}
