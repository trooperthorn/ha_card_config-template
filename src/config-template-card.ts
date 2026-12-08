import { LitElement, html, type TemplateResult, type PropertyValues } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { computeCardSize } from 'custom-card-helpers';
import type { HomeAssistant, LovelaceCard } from 'custom-card-helpers';

import type {
  CardHelpers,
  ConfigObject,
  ConfigTemplateConfig,
  CreatedElement,
  EvalContext,
  EvalVars,
  LovelacePanelWithVars,
  TemplateVars,
  WindowWithCardHelpers,
} from './types';
import { CARD_VERSION } from './const';
import { splitTemplate } from './template';

/* eslint no-console: 0 */
console.info(
  `%c  CONFIG-TEMPLATE-CARD  \n%c  Version ${CARD_VERSION}         `,
  'color: orange; font-weight: bold; background: black',
  'color: white; font-weight: bold; background: dimgray',
);

// `__code` carries the template source and `eval` must stay the global; binding a
// variable under either name would break every template on the card.
const UNBINDABLE_NAMES = new Set(['__code', 'eval']);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const bindableNameCache = new Map<string, boolean>();
const NESTED_CARD_TYPE = 'custom:config-template-card';
// Shown in place of a template embedded in a longer string when that template fails.
const EMBEDDED_ERROR_TEXT = '<error>';
const EMBEDDED_ERROR = Symbol('embedded-error');

/**
 * Whether a named variable can be passed as a function parameter, so templates can
 * use it bare. Names that cannot (`my-var`, `class`) stay reachable as `vars['my-var']`.
 */
const isBindableName = (name: string): boolean => {
  let bindable = bindableNameCache.get(name);
  if (bindable === undefined) {
    bindable = !UNBINDABLE_NAMES.has(name) && IDENTIFIER.test(name);
    if (bindable) {
      try {
        // Rejects reserved words such as `class` or `return`.
        new Function(name, '');
      } catch {
        bindable = false;
      }
    }
    if (!bindable) {
      console.warn(
        `config-template-card: variable '${name}' is not a valid JavaScript name; use vars['${name}'] to read it`,
      );
    }
    bindableNameCache.set(name, bindable);
  }
  return bindable;
};

type ChildKind = 'card' | 'row' | 'element';

interface CachedChild {
  element: CreatedElement;
  // Undefined when the configuration cannot be compared, which forces a new element every render.
  key: string | undefined;
  helpers: CardHelpers;
}

const UNCOMPARABLE = Symbol('uncomparable');

/**
 * A stable key for an evaluated configuration, or undefined when it holds values JSON cannot
 * compare faithfully (functions, bigints, cycles); such a configuration is never reused.
 */
const configKey = (kind: ChildKind, config: ConfigObject): string | undefined => {
  try {
    return (
      kind +
      ':' +
      JSON.stringify(config, (_key, value: unknown) => {
        if (typeof value === 'function' || typeof value === 'symbol') {
          throw UNCOMPARABLE;
        }
        return value;
      })
    );
  } catch {
    return undefined;
  }
};

@customElement('config-template-card')
export class ConfigTemplateCard extends LitElement {
  private static readonly _HELPERS_TIMEOUT_MS = 10000;
  // Shared by every instance: the helpers are global, and setConfig runs on every editor keystroke.
  private static _helpersPromise?: Promise<CardHelpers>;
  private _hass?: HomeAssistant;

  @property({ attribute: false })
  public set hass(value: HomeAssistant | undefined) {
    const oldValue = this._hass;
    this._hass = value;
    // Every push reaches the wrapped element, even when shouldUpdate then skips the render.
    if (value && this._child) {
      this._child.element.hass = value;
    }
    this.requestUpdate('hass', oldValue);
  }

  public get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  @state() private _config?: ConfigTemplateConfig;
  @state() private _helpers?: CardHelpers;

  // Evaluated variables per hass snapshot, so shouldUpdate and render share one evaluation.
  private _contexts = new WeakMap<HomeAssistant, EvalContext>();
  private _contextConfig?: ConfigTemplateConfig;
  private _entitiesFailing = false;
  private _appliedStyleKeys: string[] = [];
  // The wrapped element and the evaluated configuration it was created from, reused while that is unchanged.
  private _child?: CachedChild;
  // Settles once loadCardHelpers has finished, whether or not it found the helpers.
  private _helpersLoading?: Promise<void>;

  public setConfig(config: ConfigTemplateConfig): void {
    if (!config) {
      throw new Error('Invalid configuration');
    }

    if (!config.card && !config.row && !config.element) {
      throw new Error('No card or row or element defined');
    }

    if (config.card && !config.card.type) {
      throw new Error('No card type defined');
    }

    if (config.card && config.card.type === 'picture-elements') {
      console.warn(
        'WARNING: config-template-card should not be used with the picture-elements card itself. Instead use it as one of the elements. Check the README for details',
      );
    }

    if (config.element && !config.element.type) {
      throw new Error('No element type defined');
    }

    if (!config.entities) {
      throw new Error('No entities defined');
    }

    this._config = config;

    this._helpersLoading = this.loadCardHelpers();
  }

  private getLovelacePanel() {
    const ha = document.querySelector('home-assistant');

    if (ha && ha.shadowRoot) {
      const haMain = ha.shadowRoot.querySelector('home-assistant-main');

      if (haMain && haMain.shadowRoot) {
        return haMain.shadowRoot.querySelector('ha-panel-lovelace');
      }
    }

    return null;
  }

  private getLovelaceConfig(): TemplateVars | undefined {
    const panel = this.getLovelacePanel() as LovelacePanelWithVars | null;
    const localVars = panel?.lovelace?.config?.config_template_card_vars;

    if (Array.isArray(localVars)) {
      return localVars as string[];
    }

    if (localVars && typeof localVars === 'object') {
      return localVars as { [key: string]: string };
    }

    return undefined;
  }

  protected shouldUpdate(changedProps: PropertyValues): boolean {
    if (changedProps.has('_config') || changedProps.has('_helpers')) {
      return true;
    }

    const oldHass = changedProps.get('hass') as HomeAssistant | undefined;
    if (!this._config || !this.hass || !oldHass) {
      return true;
    }

    return this._watchedEntitiesChanged(oldHass, this.hass);
  }

  private _watchedEntitiesChanged(oldHass: HomeAssistant, hass: HomeAssistant): boolean {
    let currentIds: string[];
    try {
      currentIds = this._resolveEntityIds(hass);
    } catch {
      // Template failures no longer throw: the evaluator logs them and substitutes a fallback,
      // and _resolveEntityIds drops entries that failed. This guards anything else that throws:
      // render once so it surfaces, then hold until the list resolves again.
      const firstFailure = !this._entitiesFailing;
      this._entitiesFailing = true;
      return firstFailure;
    }

    if (this._entitiesFailing) {
      this._entitiesFailing = false;
      return true;
    }

    let oldIds: string[];
    try {
      oldIds = this._resolveEntityIds(oldHass);
    } catch {
      return true;
    }

    if (oldIds.length !== currentIds.length) {
      return true;
    }

    // Home Assistant replaces a state object whenever the entity changes, so identity is enough.
    return currentIds.some((id, i) => id !== oldIds[i] || hass.states[id] !== oldHass.states[id]);
  }

  private _resolveEntityIds(hass: HomeAssistant): string[] {
    const rawEntities = this._config?.entities ?? [];
    let entityList: unknown[];

    if (typeof rawEntities === 'string') {
      const resolved = this._evaluateTemplate(rawEntities, hass);
      entityList = Array.isArray(resolved) ? resolved : [resolved];
    } else {
      entityList = rawEntities;
    }

    // A failing entity template evaluates to null and is left out rather than watched as 'null'.
    return entityList
      .map((entity) => (typeof entity === 'string' ? this._evaluateTemplate(entity, hass) : entity))
      .filter((entity) => entity !== null && entity !== undefined)
      .map((entity) => String(entity));
  }

  public getCardSize(): number | Promise<number> {
    const element = this.shadowRoot?.querySelector('#card > *') as LovelaceCard | null | undefined;
    if (element) {
      return computeCardSize(element);
    }

    // A masonry view sizes each card before adding it to the page, and Lit does not render until
    // then, so measure the wrapped card off the page instead of reporting 1 (upstream 6646e09).
    if (this._config?.card) {
      return this._measureUnrendered();
    }

    return 1;
  }

  /**
   * Builds the wrapped card through the same cache render uses, so the first render reuses the
   * measured element instead of creating another.
   */
  private async _measureUnrendered(): Promise<number> {
    if (!this._helpers) {
      await this._helpersLoading;
    }
    const hass = this.hass;
    const helpers = this._helpers;
    const sourceConfig = this._config?.card;
    if (!hass || !helpers || !sourceConfig) {
      return 1;
    }

    try {
      const element = this._getChild('card', this._evaluateConfig(sourceConfig as ConfigObject), helpers);
      element.hass = hass;
      return await computeCardSize(element as unknown as LovelaceCard);
    } catch (error) {
      console.error('config-template-card: unable to measure the card before its first render', error);
      return 1;
    }
  }

  protected render(): TemplateResult | void {
    const sourceConfig = this._config?.card ?? this._config?.row ?? this._config?.element;
    if (!this._config || !this.hass || !this._helpers || !sourceConfig) {
      return html``;
    }

    const config = this._evaluateConfig(sourceConfig as ConfigObject);
    const kind: ChildKind = this._config.card ? 'card' : this._config.row ? 'row' : 'element';
    const element = this._getChild(kind, config, this._helpers);
    element.hass = this.hass;

    if (this._config.element) {
      // The host style only applies to picture-elements elements, so only evaluate it there.
      const hostStyle = this._config.style
        ? this._asStyleRecord(this._evaluateConfig(this._config.style as ConfigObject))
        : undefined;
      this._applyHostStyle(hostStyle);

      const configStyle = this._asStyleRecord(config.style);
      if (configStyle) {
        for (const [prop, value] of Object.entries(configStyle)) {
          element.style.setProperty(prop, value);
        }
      }
    }

    return html` <div id="card" style="height: 100%;">${element}</div> `;
  }

  /**
   * Returns the cached wrapped element when the kind, evaluated configuration and helpers are
   * unchanged, so Lit keeps the same node; otherwise creates a new element and caches it.
   */
  private _getChild(kind: ChildKind, config: ConfigObject, helpers: CardHelpers): CreatedElement {
    const key = configKey(kind, config);
    const cached = this._child;
    if (key !== undefined && cached && cached.key === key && cached.helpers === helpers) {
      return cached.element;
    }

    const element =
      kind === 'card'
        ? helpers.createCardElement(config)
        : kind === 'row'
          ? helpers.createRowElement(config)
          : helpers.createHuiElement(config);
    this._child = { element, key, helpers };
    return element;
  }

  /** Sets the host style properties and removes any a previous render set that are now gone. */
  private _applyHostStyle(style: Record<string, string> | undefined): void {
    const keys = style ? Object.keys(style) : [];

    for (const prop of this._appliedStyleKeys) {
      if (!keys.includes(prop)) {
        this.style.removeProperty(prop);
      }
    }

    if (style) {
      for (const prop of keys) {
        this.style.setProperty(prop, style[prop]);
      }
    }

    this._appliedStyleKeys = keys;
  }

  private async loadCardHelpers(): Promise<void> {
    if (this._helpers) {
      return;
    }

    ConfigTemplateCard._helpersPromise ??= this._resolveCardHelpers();
    const pending = ConfigTemplateCard._helpersPromise;

    try {
      this._helpers = await pending;
      this.requestUpdate();
    } catch (error) {
      // Let the next setConfig try again instead of caching the failure.
      if (ConfigTemplateCard._helpersPromise === pending) {
        ConfigTemplateCard._helpersPromise = undefined;
      }
      console.error('Unable to load Home Assistant card helpers', error);
    }
  }

  private async _resolveCardHelpers(): Promise<CardHelpers> {
    const helpersFactory = await this._waitForCardHelpers(ConfigTemplateCard._HELPERS_TIMEOUT_MS);
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race<CardHelpers>([
        helpersFactory(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Timed out while resolving card helpers')),
            ConfigTemplateCard._HELPERS_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async _waitForCardHelpers(timeoutMs: number): Promise<() => Promise<CardHelpers>> {
    const start = Date.now();

    while (Date.now() - start < timeoutMs) {
      const maybeLoader = (window as WindowWithCardHelpers).loadCardHelpers;
      if (typeof maybeLoader === 'function') {
        return maybeLoader;
      }

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    throw new Error('window.loadCardHelpers was not available in time');
  }

  private _asStyleRecord(value: unknown): Record<string, string> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return undefined;
    }

    const style: Record<string, string> = {};
    Object.entries(value as Record<string, unknown>).forEach(([key, entry]) => {
      if (entry !== undefined && entry !== null) {
        style[key] = String(entry);
      }
    });

    return style;
  }

  /** Returns a new configuration with every template string evaluated; the input is not modified. */
  private _evaluateConfig(config: ConfigObject): ConfigObject {
    return this._evaluateValue(config) as ConfigObject;
  }

  private _evaluateValue(value: unknown): unknown {
    if (typeof value === 'string') {
      return this._evaluateTemplate(value);
    }

    if (Array.isArray(value)) {
      return value.map((item) => this._evaluateValue(item));
    }

    if (value !== null && typeof value === 'object') {
      // A nested config-template-card evaluates its own templates with its own variables; the
      // outer card evaluating them would fail on the inner card's variable names (upstream c0ecba8).
      if ((value as ConfigObject).type === NESTED_CARD_TYPE) {
        return value;
      }

      const result: ConfigObject = {};
      for (const [key, item] of Object.entries(value)) {
        result[key] = this._evaluateValue(item);
      }
      return result;
    }

    return value;
  }

  /**
   * Returns the evaluation context for a hass snapshot, building it on first use.
   * Variables are evaluated once per snapshot and configuration, not once per template.
   */
  private _getContext(hass: HomeAssistant | undefined, template: string): EvalContext {
    if (this._contextConfig !== this._config) {
      this._contexts = new WeakMap();
      this._contextConfig = this._config;
    }

    const cached = hass ? this._contexts.get(hass) : undefined;
    if (cached) {
      return cached;
    }

    const namedVars: Record<string, string> = {};
    const arrayVars: string[] = [];

    for (const source of [this.getLovelaceConfig(), this._config?.variables]) {
      if (Array.isArray(source)) {
        arrayVars.push(...source);
      } else if (source) {
        Object.assign(namedVars, source);
      }
    }

    const boundNames = Object.keys(namedVars).filter(isBindableName);
    // eval inside the function scope returns the completion value; see docs/design.md.
    const evaluator = new Function(
      'hass',
      'states',
      'user',
      'vars',
      ...boundNames,
      '__code',
      'return eval(__code);',
    ) as EvalContext['evaluator'];

    const context: EvalContext = {
      hass,
      states: hass?.states,
      user: hass?.user,
      namedVars,
      arrayVars,
      vars: [] as unknown as EvalVars,
      boundNames,
      evaluator,
    };

    // A variable that fails is logged and set to null, so the templates that do not depend on it
    // still render (upstream 0396ead).
    arrayVars.forEach((expression, index) => {
      context.vars.push(this._runExpression(context, expression, template, `variables[${index}]`, null));
    });

    for (const [name, expression] of Object.entries(namedVars)) {
      context.vars[name] = this._runExpression(context, expression, template, name, null);
    }

    if (hass) {
      this._contexts.set(hass, context);
    }

    return context;
  }

  /** Runs one expression with the context's variables bound; throws what the expression throws. */
  private _invoke(context: EvalContext, expression: string): unknown {
    const boundValues = context.boundNames.map((name) => context.vars[name]);
    return context.evaluator(context.hass, context.states, context.user, context.vars, ...boundValues, expression);
  }

  /**
   * Runs one template or variable expression. A failure is logged with its context and replaced
   * by `fallback`, so one broken template does not blank the whole card (upstream 0396ead).
   */
  private _runExpression(
    context: EvalContext,
    expression: unknown,
    template: string,
    variableName: string,
    fallback: unknown,
  ): unknown {
    if (typeof expression !== 'string') {
      return expression;
    }

    try {
      return this._invoke(context, expression);
    } catch (error) {
      this._logFailure(context, template, expression, variableName, error);
      return fallback;
    }
  }

  private _logFailure(
    context: EvalContext,
    template: string,
    expression: string,
    variableName: string,
    error: unknown,
  ): void {
    console.error('Failed to evaluate template expression', {
      template,
      expression,
      variableName,
      namedVariables: context.namedVars,
      arrayVariables: context.arrayVars,
      evaluatedVariables: context.vars,
      error,
    });
  }

  private _evaluateTemplate(template: string, hassOverride?: HomeAssistant): unknown {
    if (!template.includes('${')) {
      return template;
    }

    const context = this._getContext(hassOverride ?? this.hass, template);

    const isSingleExpression =
      template.startsWith('${') && template.endsWith('}') && !template.slice(2, -1).includes('${');

    if (isSingleExpression) {
      // A bare expression keeps its JavaScript type; a failure becomes null so the wrapped card
      // falls back to its default for that option.
      return this._runExpression(context, template.substring(2, template.length - 1), template, 'template', null);
    }

    // Anything else is one template literal and becomes a string.
    const literal = '`' + template.replace(/`/g, '\\`') + '`';
    try {
      return this._invoke(context, literal);
    } catch (literalError) {
      return this._evaluateParts(context, template, literal, literalError);
    }
  }

  /**
   * Evaluates an embedded template part by part after the whole literal failed, so only the
   * failing parts become `<error>` and the rest of the string still renders.
   */
  private _evaluateParts(context: EvalContext, template: string, literal: string, literalError: unknown): string {
    let partFailed = false;
    const result = splitTemplate(template)
      .map((part) => {
        if (part.kind === 'text') {
          return part.value;
        }
        const value = this._runExpression(context, part.value, template, 'template', EMBEDDED_ERROR);
        if (value === EMBEDDED_ERROR) {
          partFailed = true;
          return EMBEDDED_ERROR_TEXT;
        }
        return String(value);
      })
      .join('');

    if (!partFailed) {
      // Every part evaluated on its own, so the literal itself was at fault (an invalid escape
      // sequence in the text, say); report that so the difference does not pass silently.
      this._logFailure(context, template, literal, 'template', literalError);
    }

    return result;
  }
}
