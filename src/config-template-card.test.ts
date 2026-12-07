import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigTemplateCard } from './config-template-card';
import { splitTemplate } from './template';

describe('ConfigTemplateCard logic', () => {
  const baseConfig = {
    type: 'custom:config-template-card',
    entities: ['light.kitchen'],
    card: { type: 'entities' },
  };

  let card: ConfigTemplateCard;

  beforeEach(() => {
    card = new ConfigTemplateCard();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { loadCardHelpers?: unknown }).loadCardHelpers;
    (ConfigTemplateCard as unknown as { _helpersPromise?: unknown })._helpersPromise = undefined;
    vi.restoreAllMocks();
  });

  it('setConfig throws for invalid config shapes', () => {
    expect(() => card.setConfig(undefined as unknown as never)).toThrow('Invalid configuration');
    expect(() => card.setConfig({ type: 'x', entities: [] } as never)).toThrow('No card or row or element defined');
    expect(() =>
      card.setConfig({
        type: 'x',
        entities: ['light.kitchen'],
        card: {} as never,
      } as never),
    ).toThrow('No card type defined');
  });

  it('setConfig calls loadCardHelpers on valid config', () => {
    const spy = vi
      .spyOn(card as unknown as { loadCardHelpers: () => void }, 'loadCardHelpers')
      .mockImplementation(() => {
        return undefined;
      });

    card.setConfig(baseConfig as never);

    expect(spy).toHaveBeenCalledOnce();
  });

  it('_asStyleRecord stringifies scalar values and ignores nullish', () => {
    const styleRecord = (
      card as unknown as { _asStyleRecord: (value: unknown) => Record<string, string> | undefined }
    )._asStyleRecord({
      '--x': 10,
      '--y': true,
      '--z': null,
    });

    expect(styleRecord).toEqual({ '--x': '10', '--y': 'true' });
    expect(
      (card as unknown as { _asStyleRecord: (value: unknown) => Record<string, string> | undefined })._asStyleRecord(
        [],
      ),
    ).toBeUndefined();
  });

  it('_evaluateTemplate resolves vars from config array variables', () => {
    card.hass = {
      user: { name: 'Dev' },
      states: {
        'light.kitchen': { state: 'on' },
      },
    } as never;
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: ["states['light.kitchen'].state"],
    };

    const value = (
      card as unknown as {
        _evaluateTemplate: (template: string) => unknown;
      }
    )._evaluateTemplate("${vars[0] === 'on' ? 'Light On' : 'Light Off'}");

    expect(value).toBe('Light On');
  });

  it('_evaluateTemplate works when _config.variables is undefined', () => {
    card.hass = {
      states: {
        'light.kitchen': { state: 'on' },
      },
    } as never;

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: undefined,
    };

    const value = (
      card as unknown as {
        _evaluateTemplate: (template: string) => unknown;
      }
    )._evaluateTemplate("${states['light.kitchen'].state}");

    expect(value).toBe('on');
  });

  it('_evaluateConfig recursively evaluates template strings', () => {
    card.hass = {
      user: { name: 'Dev' },
      states: {
        'light.kitchen': { state: 'on' },
      },
    } as never;
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: ["states['light.kitchen'].state"],
    };

    const evaluated = (
      card as unknown as {
        _evaluateConfig: (config: Record<string, unknown>) => Record<string, unknown>;
      }
    )._evaluateConfig({
      title: "${vars[0] === 'on' ? 'Enabled' : 'Disabled'}",
      nested: {
        array: ['${user.name}', 1],
      },
    });

    expect(evaluated.title).toBe('Enabled');
    expect((evaluated.nested as { array: unknown[] }).array[0]).toBe('Dev');
  });

  it('shouldUpdate returns true when watched entity state changes', () => {
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      entities: ['light.kitchen'],
    };

    card.hass = {
      states: {
        'light.kitchen': {
          state: 'on',
          last_changed: '2',
          last_updated: '2',
        },
      },
    } as never;

    const changedProps = new Map([
      [
        'hass',
        {
          states: {
            'light.kitchen': {
              state: 'off',
              last_changed: '1',
              last_updated: '1',
            },
          },
        },
      ],
    ]);

    const result = (
      card as unknown as {
        shouldUpdate: (props: Map<string, unknown>) => boolean;
      }
    ).shouldUpdate(changedProps);

    expect(result).toBe(true);
  });

  it('shouldUpdate returns false when watched entity state is unchanged', () => {
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      entities: ['light.kitchen'],
    };

    const state = {
      state: 'on',
      last_changed: '2',
      last_updated: '2',
    };

    card.hass = {
      states: {
        'light.kitchen': state,
      },
    } as never;

    const changedProps = new Map([
      [
        'hass',
        {
          states: {
            'light.kitchen': state,
          },
        },
      ],
    ]);

    const result = (
      card as unknown as {
        shouldUpdate: (props: Map<string, unknown>) => boolean;
      }
    ).shouldUpdate(changedProps);

    expect(result).toBe(false);
  });

  it('shouldUpdate returns true when templated entity id changes across hass snapshots', () => {
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      entities: ['${vars.device}'],
      variables: {
        device: "states['sensor.target_light'].state",
      },
    };

    card.hass = {
      states: {
        'sensor.target_light': { state: 'light.beta' },
        'light.alpha': { state: 'on' },
        'light.beta': { state: 'off' },
      },
    } as never;

    const changedProps = new Map([
      [
        'hass',
        {
          states: {
            'sensor.target_light': { state: 'light.alpha' },
            'light.alpha': { state: 'on' },
            'light.beta': { state: 'off' },
          },
        },
      ],
    ]);

    const result = (
      card as unknown as {
        shouldUpdate: (props: Map<string, unknown>) => boolean;
      }
    ).shouldUpdate(changedProps);

    expect(result).toBe(true);
  });

  it('render dispatches to card, row, or element helper based on config type', () => {
    const helperElementFactory = () => document.createElement('div');
    const helpers = {
      createCardElement: vi.fn(helperElementFactory),
      createRowElement: vi.fn(helperElementFactory),
      createHuiElement: vi.fn(helperElementFactory),
    };

    (card as unknown as { _helpers: unknown })._helpers = helpers;
    card.hass = {
      states: {},
    } as never;

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      card: { type: 'entities' },
      row: undefined,
      element: undefined,
    };
    (card as unknown as { render: () => unknown }).render();
    expect(helpers.createCardElement).toHaveBeenCalledTimes(1);
    expect(helpers.createRowElement).toHaveBeenCalledTimes(0);
    expect(helpers.createHuiElement).toHaveBeenCalledTimes(0);

    helpers.createCardElement.mockClear();
    helpers.createRowElement.mockClear();
    helpers.createHuiElement.mockClear();

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      card: undefined,
      row: { type: 'section' },
      element: undefined,
    };
    (card as unknown as { render: () => unknown }).render();
    expect(helpers.createCardElement).toHaveBeenCalledTimes(0);
    expect(helpers.createRowElement).toHaveBeenCalledTimes(1);
    expect(helpers.createHuiElement).toHaveBeenCalledTimes(0);

    helpers.createCardElement.mockClear();
    helpers.createRowElement.mockClear();
    helpers.createHuiElement.mockClear();

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      card: undefined,
      row: undefined,
      element: { type: 'state-icon' },
    };
    (card as unknown as { render: () => unknown }).render();
    expect(helpers.createCardElement).toHaveBeenCalledTimes(0);
    expect(helpers.createRowElement).toHaveBeenCalledTimes(0);
    expect(helpers.createHuiElement).toHaveBeenCalledTimes(1);
  });

  it('_evaluateTemplate merges dashboard-level and local variables', () => {
    card.hass = {
      user: { name: 'Dev' },
      states: {
        'sensor.global': { state: 'GLOBAL' },
        'sensor.local': { state: 'LOCAL' },
      },
    } as never;

    vi.spyOn(card as unknown as { getLovelaceConfig: () => unknown }, 'getLovelaceConfig').mockReturnValue([
      "states['sensor.global'].state",
    ]);

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: ["states['sensor.local'].state"],
    };

    const value = (
      card as unknown as {
        _evaluateTemplate: (template: string) => unknown;
      }
    )._evaluateTemplate("${vars[0] + '-' + vars[1]}");

    expect(value).toBe('GLOBAL-LOCAL');
  });

  it('_evaluateTemplate evaluates multi-statement block templates with let declarations', () => {
    card.hass = {
      user: { name: 'Dev' },
      states: {
        'light.kitchen': { state: 'on' },
        'light.bedroom': { state: 'off' },
      },
    } as never;

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: {
        LIGHTS: "Object.keys(states).filter(k => k.startsWith('light'))",
      },
    };

    const value = (
      card as unknown as {
        _evaluateTemplate: (template: string) => unknown;
      }
    )._evaluateTemplate('${\n  let result = [];\n  LIGHTS.forEach(e => result.push(e));\n  result;\n}');

    expect(Array.isArray(value)).toBe(true);
    expect(value).toContain('light.kitchen');
    expect(value).toContain('light.bedroom');
  });

  it('shouldUpdate handles entities as a string template that evaluates to an array', () => {
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      entities: "${Object.keys(states).filter(k => k.startsWith('light'))}",
      variables: {},
    };

    card.hass = {
      states: {
        'light.kitchen': {
          state: 'on',
          last_changed: '2',
          last_updated: '2',
        },
      },
    } as never;

    const changedProps = new Map([
      [
        'hass',
        {
          states: {
            'light.kitchen': {
              state: 'off',
              last_changed: '1',
              last_updated: '1',
            },
          },
        },
      ],
    ]);

    const result = (
      card as unknown as {
        shouldUpdate: (props: Map<string, unknown>) => boolean;
      }
    ).shouldUpdate(changedProps);

    expect(result).toBe(true);
  });

  it('_evaluateTemplate interpolates templates embedded in a longer string', () => {
    card.hass = {
      states: {
        'sensor.best_model': { state: 'Linear' },
      },
    } as never;
    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: { best_model: "states['sensor.best_model'].state.toLowerCase()" },
    };
    const evaluate = (card as unknown as { _evaluateTemplate: (template: string) => unknown })._evaluateTemplate.bind(
      card,
    );

    expect(evaluate('sensor.${best_model}_p_pv_forecast')).toBe('sensor.linear_p_pv_forecast');
    expect(evaluate('Model ${best_model} (${best_model.length})')).toBe('Model linear (6)');
    expect(evaluate('${1 + 1}')).toBe(2);
    expect(evaluate('plain `backtick` text with ${best_model}')).toBe('plain `backtick` text with linear');
  });

  it('shouldUpdate returns true when card helpers arrive after the first hass update', () => {
    (card as unknown as { _config: unknown })._config = { ...baseConfig };
    card.hass = {
      states: { 'light.kitchen': { state: 'on', last_changed: '1', last_updated: '1' } },
    } as never;

    const changedProps = new Map<string, unknown>([['_helpers', undefined]]);
    const result = (card as unknown as { shouldUpdate: (props: Map<string, unknown>) => boolean }).shouldUpdate(
      changedProps,
    );

    expect(result).toBe(true);
  });

  it('passes a static wrapped card config through unchanged and re-renders on a watched sensor change', () => {
    // Mirrors the tablet dashboard gauge: two watched power sensors, no template in the child.
    const gauge = {
      type: 'custom:modern-circular-gauge',
      entity: 'sensor.meter_200a_power',
      name: 'Home',
      min: -15000,
      max: 15000,
      needle: true,
      secondary: { entity: 'sensor.solar_125a_power', state_size: 'big', show_gauge: 'outter' },
      segments: [
        { from: -6000, color: 'green' },
        { from: -2000, color: 'yellow' },
        { from: 6000, color: 'red' },
      ],
    };
    (card as unknown as { _config: unknown })._config = {
      type: 'custom:config-template-card',
      entities: ['sensor.meter_200a_power', 'sensor.solar_125a_power'],
      card: gauge,
    };
    card.hass = {
      states: {
        'sensor.meter_200a_power': { state: '1200', last_changed: '2', last_updated: '2' },
        'sensor.solar_125a_power': { state: '300', last_changed: '1', last_updated: '1' },
      },
    } as never;

    const evaluated = (
      card as unknown as { _evaluateConfig: (config: Record<string, unknown>) => Record<string, unknown> }
    )._evaluateConfig(structuredClone(gauge));
    expect(evaluated).toEqual(gauge);

    const oldHass = {
      states: {
        'sensor.meter_200a_power': { state: '1100', last_changed: '1', last_updated: '1' },
        'sensor.solar_125a_power': { state: '300', last_changed: '1', last_updated: '1' },
      },
    };
    const changed = (card as unknown as { shouldUpdate: (props: Map<string, unknown>) => boolean }).shouldUpdate(
      new Map<string, unknown>([['hass', oldHass]]),
    );
    expect(changed).toBe(true);

    const unchanged = (card as unknown as { shouldUpdate: (props: Map<string, unknown>) => boolean }).shouldUpdate(
      new Map<string, unknown>([['hass', card.hass]]),
    );
    expect(unchanged).toBe(false);
  });

  it('_evaluateTemplate logs context and returns null when expression evaluation fails', () => {
    card.hass = {
      states: {},
    } as never;

    (card as unknown as { _config: unknown })._config = {
      ...baseConfig,
      variables: {
        room: "'kitchen'",
      },
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      return undefined;
    });

    const value = (
      card as unknown as {
        _evaluateTemplate: (template: string) => unknown;
      }
    )._evaluateTemplate('${missing.value}');

    expect(value).toBeNull();

    expect(errorSpy).toHaveBeenCalledWith(
      'Failed to evaluate template expression',
      expect.objectContaining({
        template: '${missing.value}',
        expression: 'missing.value',
        namedVariables: { room: "'kitchen'" },
        arrayVariables: [],
        evaluatedVariables: expect.objectContaining({ room: 'kitchen' }),
        error: expect.any(Error),
      }),
    );
  });

  it('_waitForCardHelpers resolves when loader appears', async () => {
    vi.useFakeTimers();

    const waitPromise = (
      card as unknown as { _waitForCardHelpers: (timeoutMs: number) => Promise<() => Promise<unknown>> }
    )._waitForCardHelpers(1_000);

    setTimeout(() => {
      (window as { loadCardHelpers?: () => Promise<unknown> }).loadCardHelpers = async () => ({
        createCardElement: vi.fn(),
      });
    }, 150);

    await vi.advanceTimersByTimeAsync(200);

    const loader = await waitPromise;
    expect(typeof loader).toBe('function');
  });

  it('_waitForCardHelpers rejects on timeout when loader is missing', async () => {
    vi.useFakeTimers();

    const waitPromise = (
      card as unknown as { _waitForCardHelpers: (timeoutMs: number) => Promise<() => Promise<unknown>> }
    )._waitForCardHelpers(250);

    const rejectionExpectation = expect(waitPromise).rejects.toThrow(
      'window.loadCardHelpers was not available in time',
    );

    await vi.advanceTimersByTimeAsync(400);

    await rejectionExpectation;
  });

  it('loadCardHelpers sets _helpers and requests update on success', async () => {
    vi.useFakeTimers();

    const helpers = {
      createCardElement: vi.fn(),
      createRowElement: vi.fn(),
      createHuiElement: vi.fn(),
    };

    (window as { loadCardHelpers?: () => Promise<unknown> }).loadCardHelpers = async () => helpers;

    const requestUpdateSpy = vi.spyOn(card, 'requestUpdate');

    const promise = (card as unknown as { loadCardHelpers: () => Promise<void> }).loadCardHelpers();
    await vi.runAllTimersAsync();
    await promise;

    expect((card as unknown as { _helpers?: unknown })._helpers).toBe(helpers);
    expect(requestUpdateSpy).toHaveBeenCalled();
  });

  it('loadCardHelpers catches timeout and keeps helpers undefined', async () => {
    vi.useFakeTimers();

    (window as { loadCardHelpers?: () => Promise<unknown> }).loadCardHelpers = async () => {
      return new Promise(() => {
        // Intentionally never resolves
      });
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
      return undefined;
    });

    const promise = (card as unknown as { loadCardHelpers: () => Promise<void> }).loadCardHelpers();
    await vi.advanceTimersByTimeAsync(10_100);
    await promise;

    expect((card as unknown as { _helpers?: unknown })._helpers).toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();
  });

  type Internals = {
    _config: unknown;
    _helpers: unknown;
    _evaluateConfig: (config: Record<string, unknown>) => Record<string, unknown>;
    _evaluateTemplate: (template: string) => unknown;
    shouldUpdate: (props: Map<string, unknown>) => boolean;
    render: () => unknown;
    loadCardHelpers: () => Promise<void>;
  };
  const internals = (c: ConfigTemplateCard) => c as unknown as Internals;

  it('keeps reactive fields as Lit accessors rather than shadowing class fields', () => {
    // With define semantics the class fields hide Lit's accessors and setConfig no longer re-renders.
    expect(Object.hasOwn(card, '_config')).toBe(false);
    expect(Object.hasOwn(card, '_helpers')).toBe(false);
  });

  it('_evaluateConfig keeps null entries inside arrays', () => {
    card.hass = { states: { 'light.kitchen': { state: 'on' } } } as never;
    internals(card)._config = { ...baseConfig };

    const evaluated = internals(card)._evaluateConfig({
      list: [null, "${states['light.kitchen'].state}", { nested: null }],
    });

    expect(evaluated.list).toEqual([null, 'on', { nested: null }]);
  });

  it('_evaluateConfig returns a new object and leaves its input untouched', () => {
    card.hass = { states: { 'light.kitchen': { state: 'on' } } } as never;
    internals(card)._config = { ...baseConfig };
    const input = { title: "${states['light.kitchen'].state}", rows: ['${1 + 1}'] };

    const evaluated = internals(card)._evaluateConfig(input);

    expect(evaluated).toEqual({ title: 'on', rows: [2] });
    expect(input).toEqual({ title: "${states['light.kitchen'].state}", rows: ['${1 + 1}'] });
  });

  it('a variable name that is not a JavaScript identifier stays reachable through vars', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    card.hass = { states: {} } as never;
    internals(card)._config = {
      ...baseConfig,
      variables: { 'my-var': "'dashed'", class: "'reserved'", plain: "'ok'" },
    };

    expect(internals(card)._evaluateTemplate('${plain}')).toBe('ok');
    expect(internals(card)._evaluateTemplate("${vars['my-var']}")).toBe('dashed');
    expect(internals(card)._evaluateTemplate("${vars['class']}")).toBe('reserved');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("'my-var'"));
  });

  it('evaluates variables once per hass snapshot across shouldUpdate and render', () => {
    let evaluations = 0;
    (globalThis as { __countEval?: () => number }).__countEval = () => ++evaluations;
    const helpers = { createCardElement: vi.fn(() => document.createElement('div')) };
    internals(card)._helpers = helpers;
    internals(card)._config = {
      type: 'custom:config-template-card',
      entities: ['${A}'],
      variables: { A: "(__countEval(), 'light.kitchen')", B: '(__countEval(), 2)', C: '(__countEval(), 3)' },
      card: { type: 'entities', t1: '${A}', t2: '${B}', t3: 'x ${C}', t4: '${B + C}', rows: ['${A}'] },
    };
    const oldHass = { states: { 'light.kitchen': { state: 'off' } } };
    card.hass = { states: { 'light.kitchen': { state: 'on' } } } as never;

    expect(internals(card).shouldUpdate(new Map([['hass', oldHass]]))).toBe(true);
    internals(card).render();

    // Three variables for each of the two snapshots, regardless of how many templates use them.
    expect(evaluations).toBe(6);
    expect(helpers.createCardElement).toHaveBeenCalledWith(
      expect.objectContaining({ t1: 'light.kitchen', t2: 2, t3: 'x 3', t4: 5, rows: ['light.kitchen'] }),
    );
    delete (globalThis as { __countEval?: unknown }).__countEval;
  });

  it('re-evaluates variables after the configuration changes', () => {
    card.hass = { states: {} } as never;
    internals(card)._config = { ...baseConfig, variables: { A: "'first'" } };
    expect(internals(card)._evaluateTemplate('${A}')).toBe('first');

    internals(card)._config = { ...baseConfig, variables: { A: "'second'" } };
    expect(internals(card)._evaluateTemplate('${A}')).toBe('second');
  });

  it('shouldUpdate returns true when a templated entity list switches to other entities', () => {
    internals(card)._config = {
      ...baseConfig,
      entities: "${states['input_select.room'].state === 'a' ? ['light.a'] : ['light.b']}",
    };
    const lightA = { state: 'on' };
    const lightB = { state: 'off' };
    const oldHass = { states: { 'input_select.room': { state: 'a' }, 'light.a': lightA, 'light.b': lightB } };
    card.hass = {
      states: { 'input_select.room': { state: 'b' }, 'light.a': lightA, 'light.b': lightB },
    } as never;

    expect(internals(card).shouldUpdate(new Map([['hass', oldHass]]))).toBe(true);
  });

  it('shouldUpdate ignores a failing entity template, then re-renders when it resolves', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    internals(card)._config = { ...baseConfig, entities: ["${states['sensor.target'].state}", 'light.kitchen'] };
    const kitchen = { state: 'on' };
    const empty = () => ({ states: { 'light.kitchen': kitchen } });
    const withTarget = () => ({ states: { 'light.kitchen': kitchen, 'sensor.target': { state: 'light.kitchen' } } });

    card.hass = empty() as never;
    expect(internals(card).shouldUpdate(new Map([['hass', empty()]]))).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
    card.hass = withTarget() as never;
    expect(internals(card).shouldUpdate(new Map([['hass', empty()]]))).toBe(true);
  });

  it('render removes host style properties that are no longer configured', () => {
    internals(card)._helpers = { createHuiElement: () => document.createElement('div') };
    card.hass = { states: {} } as never;
    internals(card)._config = {
      ...baseConfig,
      card: undefined,
      element: { type: 'state-icon' },
      style: { '--a': '1', '--b': '2' },
    };
    internals(card).render();
    expect(card.style.getPropertyValue('--b')).toBe('2');

    internals(card)._config = {
      ...baseConfig,
      card: undefined,
      element: { type: 'state-icon' },
      style: { '--a': '3' },
    };
    internals(card).render();
    expect(card.style.getPropertyValue('--a')).toBe('3');
    expect(card.style.getPropertyValue('--b')).toBe('');
  });

  it('loads card helpers once for every instance and every setConfig', async () => {
    const helpers = { createCardElement: vi.fn() };
    const loader = vi.fn(async () => helpers);
    (window as { loadCardHelpers?: unknown }).loadCardHelpers = loader;
    const other = new ConfigTemplateCard();

    await Promise.all([
      internals(card).loadCardHelpers(),
      internals(card).loadCardHelpers(),
      internals(other).loadCardHelpers(),
    ]);
    await internals(card).loadCardHelpers();

    expect(loader).toHaveBeenCalledOnce();
    expect(internals(card)._helpers).toBe(helpers);
    expect(internals(other)._helpers).toBe(helpers);
  });

  describe('wrapped element reuse', () => {
    const setup = () => {
      const helpers = {
        createCardElement: vi.fn(() => document.createElement('div') as HTMLElement & { hass?: unknown }),
      };
      internals(card)._helpers = helpers;
      internals(card)._config = {
        ...baseConfig,
        card: { type: 'entities', title: "${states['light.kitchen'].state}" },
      };
      const created = () => helpers.createCardElement.mock.results.map((r) => r.value);
      return { helpers, created };
    };

    it('creates the element once when two renders produce the same configuration', () => {
      const { helpers, created } = setup();
      card.hass = { states: { 'light.kitchen': { state: 'on' } } } as never;
      internals(card).render();

      const nextHass = { states: { 'light.kitchen': { state: 'on' } } };
      card.hass = nextHass as never;
      internals(card).render();

      expect(helpers.createCardElement).toHaveBeenCalledOnce();
      expect(created()[0].hass).toBe(nextHass);
    });

    it('pushes hass into the element even when shouldUpdate skips the render', () => {
      const { created } = setup();
      const kitchen = { state: 'on' };
      const firstHass = { states: { 'light.kitchen': kitchen, 'sensor.other': { state: '1' } } };
      card.hass = firstHass as never;
      internals(card).render();

      const unwatchedHass = { states: { 'light.kitchen': kitchen, 'sensor.other': { state: '2' } } };
      card.hass = unwatchedHass as never;

      expect(internals(card).shouldUpdate(new Map([['hass', firstHass]]))).toBe(false);
      expect(created()[0].hass).toBe(unwatchedHass);
    });

    it('recreates the element when the evaluated configuration changes', () => {
      const { helpers, created } = setup();
      card.hass = { states: { 'light.kitchen': { state: 'on' } } } as never;
      internals(card).render();

      card.hass = { states: { 'light.kitchen': { state: 'off' } } } as never;
      internals(card).render();

      expect(helpers.createCardElement).toHaveBeenCalledTimes(2);
      expect(helpers.createCardElement).toHaveBeenLastCalledWith({ type: 'entities', title: 'off' });
      expect(created()[1]).not.toBe(created()[0]);
    });

    it('recreates the element when the configuration holds a function', () => {
      const { helpers } = setup();
      internals(card)._config = { ...baseConfig, card: { type: 'entities', fn: '${() => 1}' } };
      card.hass = { states: {} } as never;
      internals(card).render();
      internals(card).render();

      expect(helpers.createCardElement).toHaveBeenCalledTimes(2);
    });
  });

  it('retries loading card helpers after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const helpers = { createCardElement: vi.fn() };
    const loader = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(helpers);
    (window as { loadCardHelpers?: unknown }).loadCardHelpers = loader;

    await internals(card).loadCardHelpers();
    expect(internals(card)._helpers).toBeUndefined();

    await internals(card).loadCardHelpers();
    expect(internals(card)._helpers).toBe(helpers);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

// Ported from upstream c0ecba8 (#205).
describe('nested config-template-cards', () => {
  const states = {
    'input_boolean.switch': { state: 'on' },
    'input_number.level': { state: '80' },
  };

  const inner = {
    type: 'custom:config-template-card',
    variables: { LEVEL: "states['input_number.level'].state" },
    entities: ['input_number.level'],
    card: { type: 'entities', entities: [{ entity: 'input_number.level', name: 'Inner: level ${parseInt(LEVEL)}' }] },
  };

  const renderWith = (config: Record<string, unknown>) => {
    const card = new ConfigTemplateCard();
    const internals = card as unknown as { _config: unknown; _helpers: unknown; render: () => unknown };
    const createCardElement = vi.fn((_config: unknown) => document.createElement('div'));
    card.hass = { states, user: { name: 'Dev' } } as never;
    internals._helpers = { createCardElement };
    internals._config = config;
    internals.render();
    return createCardElement;
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leaves a nested card config for the inner card to evaluate', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const createCardElement = renderWith({
      type: 'custom:config-template-card',
      variables: { SWITCH: "states['input_boolean.switch'].state" },
      entities: ['input_boolean.switch'],
      card: {
        type: 'vertical-stack',
        cards: [{ type: 'markdown', content: 'Outer: switch is ${SWITCH}' }, inner],
      },
    });

    expect(createCardElement).toHaveBeenCalledWith({
      type: 'vertical-stack',
      cards: [{ type: 'markdown', content: 'Outer: switch is on' }, inner],
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('lets the inner card render its own templates with its own variables', () => {
    const createCardElement = renderWith(inner);

    expect(createCardElement).toHaveBeenCalledWith({
      type: 'entities',
      entities: [{ entity: 'input_number.level', name: 'Inner: level 80' }],
    });
  });
});

// Ported from upstream 6646e09 (#236, issue 45).
describe('card size before the first render', () => {
  type SizeInternals = {
    _config: unknown;
    _helpers: unknown;
    _helpersLoading?: Promise<void>;
    render: () => unknown;
  };

  const setup = () => {
    const card = new ConfigTemplateCard();
    const internals = card as unknown as SizeInternals;
    const createCardElement = vi.fn((config: { rows?: number }) =>
      Object.assign(document.createElement('div'), { getCardSize: () => config.rows ?? 0 }),
    );
    card.hass = { states: { 'sun.sun': { state: 'above_horizon' } }, user: { name: 'Dev' } } as never;
    internals._helpers = { createCardElement };
    internals._config = {
      type: 'custom:config-template-card',
      entities: ['sun.sun'],
      card: { type: 'entities', rows: '${4 + 3}' },
    };
    return { card, internals, createCardElement };
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('measures the evaluated wrapped card instead of reporting 1', async () => {
    const { card } = setup();
    await expect(card.getCardSize()).resolves.toBe(7);
  });

  it('reuses the measured card for the first render', async () => {
    const { card, internals, createCardElement } = setup();
    await card.getCardSize();
    const measured = createCardElement.mock.results[0].value;
    internals.render();

    expect(createCardElement).toHaveBeenCalledOnce();
    expect((measured as { hass?: unknown }).hass).toBe(card.hass);
  });

  it('waits for the card helpers to load', async () => {
    const { card, internals } = setup();
    const createCardElement = vi.fn(() => Object.assign(document.createElement('div'), { getCardSize: () => 5 }));
    internals._helpers = undefined;
    internals._helpersLoading = Promise.resolve().then(() => {
      internals._helpers = { createCardElement };
    });
    await expect(card.getCardSize()).resolves.toBe(5);
  });

  it('reports 1 when the helpers never load', async () => {
    const { card, internals } = setup();
    internals._helpers = undefined;
    internals._helpersLoading = Promise.resolve();
    await expect(card.getCardSize()).resolves.toBe(1);
  });

  it('reports 1 and logs when building the card throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { card, internals } = setup();
    internals._helpers = {
      createCardElement: () => {
        throw new Error('boom');
      },
    };
    await expect(card.getCardSize()).resolves.toBe(1);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('reports 1 for rows and elements', () => {
    const { card, internals } = setup();
    internals._config = { type: 'custom:config-template-card', entities: ['sun.sun'], row: { type: 'section' } };
    expect(card.getCardSize()).toBe(1);
  });
});

// Ported from upstream 0396ead (from upstream PR 159).
describe('template errors keep the card rendering', () => {
  const renderWith = (config: Record<string, unknown>) => {
    const card = new ConfigTemplateCard();
    const internals = card as unknown as { _config: unknown; _helpers: unknown; render: () => unknown };
    const createCardElement = vi.fn((_config: unknown) => document.createElement('div'));
    card.hass = { states: { 'sun.sun': { state: 'above_horizon' } }, user: { name: 'Dev' } } as never;
    internals._helpers = { createCardElement };
    internals._config = { type: 'custom:config-template-card', entities: ['sun.sun'], ...config };
    const result = internals.render();
    return { result, config: createCardElement.mock.calls[0]?.[0] as unknown as Record<string, unknown> };
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('replaces a failing whole-value template with null and a failing embedded one with <error>', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result, config } = renderWith({
      card: {
        type: 'entities',
        title: "${states['sensor.missing'].state}",
        entities: [{ entity: 'sun.sun', name: "Sun is ${states['sun.sun'].state}, ${states['sensor.missing'].state}" }],
      },
    });

    expect(result).toBeDefined();
    expect(config).toEqual({
      type: 'entities',
      title: null,
      entities: [{ entity: 'sun.sun', name: 'Sun is above_horizon, <error>' }],
    });
    // One log for the whole-value template and one for the failing embedded part, each with context.
    expect(errorSpy).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledWith(
      'Failed to evaluate template expression',
      expect.objectContaining({
        template: "Sun is ${states['sun.sun'].state}, ${states['sensor.missing'].state}",
        expression: "states['sensor.missing'].state",
        error: expect.any(TypeError),
      }),
    );
  });

  it('keeps rendering when a variable fails, with the variable set to null', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { config } = renderWith({
      variables: { BROKEN: "states['sensor.missing'].state", OK: "states['sun.sun'].state" },
      card: { type: 'entities', title: '${BROKEN === null ? "fallback" : BROKEN} / ${OK}' },
    });

    expect(config.title).toBe('fallback / above_horizon');
    expect(errorSpy).toHaveBeenCalledWith(
      'Failed to evaluate template expression',
      expect.objectContaining({ variableName: 'BROKEN' }),
    );
  });

  it('sets a failing array variable to null and keeps the others', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { config } = renderWith({
      variables: ["states['sensor.missing'].state", "states['sun.sun'].state"],
      card: { type: 'entities', a: '${vars[0]}', b: '${vars[1]}' },
    });

    expect(config).toEqual({ type: 'entities', a: null, b: 'above_horizon' });
  });

  it('logs a template literal that fails as a whole even when each part evaluates', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // A backslash-u without hex digits is a syntax error inside a template literal.
    const { config } = renderWith({ card: { type: 'entities', title: "C:\\users ${states['sun.sun'].state}" } });

    expect(config.title).toBe('C:\\users above_horizon');
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy).toHaveBeenCalledWith(
      'Failed to evaluate template expression',
      expect.objectContaining({ error: expect.any(SyntaxError) }),
    );
  });
});

describe('splitTemplate', () => {
  it('splits text and code parts, skipping braces inside strings and nested literals', () => {
    expect(splitTemplate("a ${'}'} b ${`x${1}`} c ${{ k: 1 }.k}")).toEqual([
      { kind: 'text', value: 'a ' },
      { kind: 'code', value: "'}'" },
      { kind: 'text', value: ' b ' },
      { kind: 'code', value: '`x${1}`' },
      { kind: 'text', value: ' c ' },
      { kind: 'code', value: '{ k: 1 }.k' },
    ]);
  });

  it('keeps an unterminated template as text', () => {
    expect(splitTemplate('a ${b')).toEqual([{ kind: 'text', value: 'a ${b' }]);
  });
});
