import type {
  HomeAssistant,
  LovelaceCardConfig,
  EntitiesCardEntityConfig,
  LovelaceElementConfigBase,
} from 'custom-card-helpers';

export interface ConfigTemplateConfig {
  type: string;
  entities: string[] | string;
  variables?: string[] | { [key: string]: string };
  card?: LovelaceCardConfig;
  row?: EntitiesCardEntityConfig;
  element?: LovelaceElementConfigBase;
  style?: Record<string, string>;
}

export type TemplateVars = ConfigTemplateConfig['variables'];
export type ConfigObject = Record<string, unknown>;
export type CreatedElement = HTMLElement & { hass?: HomeAssistant };
export type EvalVars = Array<unknown> & { [key: string]: unknown };

/**
 * Everything a template needs, built once per `hass` snapshot and configuration:
 * the merged variable definitions, their evaluated values, and one compiled evaluator.
 */
export interface EvalContext {
  hass?: HomeAssistant;
  states?: HomeAssistant['states'];
  user?: HomeAssistant['user'];
  namedVars: Record<string, string>;
  arrayVars: string[];
  vars: EvalVars;
  /** Named variables that are valid parameter names, bound so templates can use them bare. */
  boundNames: string[];
  evaluator: (...args: unknown[]) => unknown;
}

export interface CardHelpers {
  createCardElement(config: unknown): CreatedElement;
  createRowElement(config: unknown): CreatedElement;
  createHuiElement(config: unknown): CreatedElement;
}

export interface LovelacePanelWithVars extends Element {
  lovelace?: {
    config?: {
      config_template_card_vars?: unknown;
    };
  };
}

export interface WindowWithCardHelpers extends Window {
  loadCardHelpers?: () => Promise<CardHelpers>;
}
